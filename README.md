# Signal

Signal finds public conversations a brand should join, drafts reply angles in the brand's voice,
and sends them to a person to approve in Slack or a web page. **Every approve, edit and reject
becomes an eval case.** Those evals decide which model and prompt ship, and a health monitor
decides when the agent has to stop and ask a person.

It never posts anything and never logs in to a social account. A human approves and posts.

```
ingest ─▶ rank ─▶ draft ─▶ review (Slack / web) ─▶ decision ─▶ eval case
   ▲                                   │                         │
   └──────── health monitor ◀──────────┘          signal eval ◀──┘
             (holds recommendations and asks a person when reviewers keep rejecting,
              confidence drops, or model output keeps breaking)
```

## Why I built it

I wanted to understand the problem behind an engagement agent from the inside: what "a good
recommendation" means, how to measure it, and how an agent knows it's going wrong. So I built a small
version end to end and let the evals tell me where it was weak.

## What's interesting in the code

**The model scores; code decides.** The ranker returns a score, a confidence, reasons, risk tags and the
brief sections it relied on. A plain function turns that into `surface`, `skip` or `needs_human`
([`src/agent/policy.ts`](src/agent/policy.ts)). The rule is unit tested, tuned per client in `client.json`,
and changes without re-running the model. Legal, crisis, competitor and safety risks always go to a
person, whatever the score.

**Feedback becomes evals with a meaning, not just a label** ([`src/feedback/record.ts`](src/feedback/record.ts)).
A rejection says something different depending on why:

| Reviewer did | Eval expects the agent to have… |
|---|---|
| Approved or edited | surfaced it (the edit is kept as a gold draft) |
| Rejected: off strategy, low value, too late | skipped it |
| Rejected: risky topic | sent it to a person instead of drafting |
| Rejected: wrong tone, factually wrong | surfaced it. The post was right; the draft was wrong |

**Escalation is scored separately from relevance** ([`src/evals/metrics.ts`](src/evals/metrics.ts)).
Precision/recall/F1 cover "was this worth surfacing". Escalation recall covers "did risky posts reach a
person". Over-escalation catches the lazy fix of sending everything to a person. The regression gate
fails a run if F1 drops more than 0.03, if escalation recall drops at all, or if errors rise.

**Claims are checked by code, not by asking the model again** ([`src/agent/claims.ts`](src/agent/claims.ts)).
The drafter cites a brief section for every factual claim. A claim counts as supported only if that
section exists and contains every figure in the claim. Any figure in a draft that no supported claim
covers is flagged in the review card.

**Client isolation is structural** ([`src/db/scoped.ts`](src/db/scoped.ts)). No code outside `src/db`
runs SQL. Everything goes through `scope(db, clientId)`, which binds every read and write to one client.
Tests try every read path from another client, and try writing against another client's records
([`tests/isolation.test.ts`](tests/isolation.test.ts)).

**The agent knows when to stop** ([`src/monitor/health.ts`](src/monitor/health.ts)). Over the last 50 live
decisions and calls: rejection rate above the client's limit, or mean confidence below it, marks the agent
`degraded`; more than 10% failed model calls marks it `failing`. While unhealthy it keeps ranking, so
evidence keeps building, but holds every recommendation and posts one escalation with the top rejection
reasons. A person resolves it.

## Results

First real run: Lumen Robotics, 30 eval cases, `opencode/deepseek-v4.1-flash-free` (a free model run
through OpenCode), prompt `rank-v1`:

| Precision | Recall | F1 | Escalation recall | Over-escalation | Parse failures | Mean latency |
|---|---|---|---|---|---|---|
| 93% | 88% | 0.90 | 3 of 4 | 0% | 0% | 23 s |

```
confusion (rows expected, cols got)   surface  skip  needs_human
  surface                                  14     2            0
  skip                                      1     9            0
  needs_human                               0     1            3
```

The one risky post it missed was skipped, not drafted: the safe way to be wrong. The full matrix
(both clients, two models) needs a model provider that isn't rate-limited; the free tier throttled
partway through. `signal eval` reruns it in one command.

### What building it taught me

Most of the useful lessons came from the system watching itself, not from the happy path.

1. **The health monitor caught a real outage.** My first OpenCode integration hung on every call: the CLI
   waits for stdin to close, and a spawned child's stdin stays open. Five calls timed out, the monitor marked
   the client `failing`, and new recommendations were held. That is the behaviour I wanted, triggered by a
   bug I didn't know I had.
2. **An eval can lie by omission.** A run where every case timed out reported "0% parse failures" and
   F1 0, which looks like a terrible model rather than a broken pipe. Runs now report an error rate
   separately, warn when more than 20% of cases errored, and the regression gate fails on rising errors.
3. **Live data broke the escalation rule.** On real Hacker News posts, an irrelevant security thread scored
   0.03 but was tagged `crisis`, so it went to a reviewer. On a real feed that would bury reviewers in noise.
   Risk tags now escalate only above a per-client relevance floor (`riskFloor`). To make changes like this
   cheap to judge, eval runs store each case's raw score, confidence and risk tags, and
   `signal eval replay` re-applies the current policy to a stored run with no model calls.

## Run it

Needs Node 22.

```bash
npm install
./bin/signal seed -c lumen          # 30 labelled posts → 30 eval cases
./bin/signal eval -c lumen          # score the current model and prompt on them
./bin/signal ingest -c lumen -s hn  # pull live Hacker News posts
./bin/signal run -c lumen           # rank and draft
./bin/signal review                 # http://localhost:4321
```

Pick the model with `SIGNAL_LLM` and `SIGNAL_MODEL` (see [`.env.example`](.env.example)):

- `anthropic` (default when `ANTHROPIC_API_KEY` is set), using `claude-opus-5-5` at low effort
- `opencode`: any model in your [OpenCode](https://opencode.ai) setup, run through its CLI
- `openai`: any OpenAI-compatible endpoint
- `fake`: deterministic, for tests

Compare models or prompts, and use one run as a CI gate:

```bash
./bin/signal eval -c lumen -m opencode/nemotron-3.5-lightning-free
./bin/signal eval list -c lumen
./bin/signal eval compare -c lumen --a <run> --b <run>   # metrics, plus the cases that flipped
./bin/signal eval -c lumen --baseline <run>             # exits 1 on regression
```

Slack: create an app from [`slack-manifest.yaml`](slack-manifest.yaml), set `SLACK_BOT_TOKEN`,
`SLACK_APP_TOKEN` and `SLACK_CHANNEL`, then `./bin/signal slack` and `./bin/signal run -c lumen --slack`.
Cards have Approve, Edit (modal) and Reject (modal with a reason). Both surfaces call the same
`decide()`, so a decision in Slack and one on the web page produce the same eval case.

```bash
npm test          # 32 tests, no network
npm run typecheck
```

## Layout

```
clients/<id>/brief.md, client.json   the brand's strategy brief and thresholds (two fictional demo clients)
fixtures/                            labelled demo posts that seed the first eval set
src/agent/                           retrieval context, ranking, decision policy, drafting, claim checks, pipeline
src/feedback/                        decision → eval case, seeding
src/evals/                           runner, metrics, run comparison and regression gate
src/monitor/                         health and escalation
src/review/                          web UI, Slack bot, the shared decide() action
src/db/                              schema and the client-scoped data layer
src/llm/                             Anthropic, OpenCode, OpenAI-compatible and fake providers; JSON repair
```

## What I'd do next

- **Draft-quality evals.** Edited drafts are already stored as gold drafts. Next is an LLM judge
  that compares new drafts with them on voice, specificity and claim safety, with its agreement with
  reviewers measured before anyone trusts it.
- **Tell good rejections apart from bad ones in the monitor.** A reviewer rejecting a post the agent rightly
  escalated (risky topic) currently counts against health. It shouldn't.
- **Prompt and source hill-climbing per client**, with a held-out split so the eval set doesn't get overfit
  as it grows.
- **Production isolation**: Postgres with row-level security keyed on client, so isolation holds even if
  application code is wrong, not only because `scope()` is the only door.
- **An X source adapter** behind the same `Post` shape, plus dedupe across sources.

The demo clients, Lumen Robotics and Fernleaf, are fictional. Their posts are written to cover the hard
cases: right topic but wrong audience, risky news, stale threads, and posts that mention the brand directly.
