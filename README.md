# Signal

Signal finds public conversations a brand should join, drafts reply angles in the brand's voice,
and sends them to a person to approve in Slack or a web page. **Every approve, edit and reject
becomes an eval case.** Those evals decide which model and prompt ship, and a health monitor
decides when the agent has to stop and ask a person.

It never posts anything and never logs in to a social account. A human approves and posts.

**Live demo (read-only snapshot):** [eeshanbembi.com/signal](https://eeshanbembi.com/signal/), with real X, Hacker News, Mastodon and Lemmy posts ranked and drafted by an AI model.

![Review queue: ranked posts on the left; why each was surfaced, relevance and confidence, and drafts on the right](docs/review.jpg)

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

**The model scores; code decides.** The ranker returns a relevance, a score, a confidence, reasons, risk
tags and the brief sections it relied on. A plain function turns that into `surface`, `skip` or `needs_human`
([`src/agent/policy.ts`](src/agent/policy.ts)). The rule is unit tested, tuned per client in `client.json`,
and changes without re-running the model. Legal, crisis, competitor and safety risks go to a person
whenever the post is in the brand's field, however low the reply score.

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

30 eval cases per client, built from reviewer decisions. Models run through OpenCode Go.

![Eval runs for Fernleaf](docs/evals.jpg)

| Client | Model | Prompt | Precision | Recall | F1 | Escalation recall | Over-escalation |
|---|---|---|---|---|---|---|---|
| Lumen | Kimi K3.1 Pro | rank-v1 | 94% | 100% | 0.97 | **0%** | 0% |
| Lumen | Kimi K3.1 Pro | rank-v2 + policy | 100% | 100% | **1.00** | **75%** | 4% |
| Lumen | GLM 5.3 | rank-v1 | 100% | 100% | 1.00 | **0%** | 0% |
| Lumen | GLM 5.3 | rank-v2 + policy | 100% | 94% | 0.97 | **75%** | 0% |
| Fernleaf | Kimi K3.1 Pro | rank-v1 | 94% | 94% | 0.94 | **0%** | 4% |
| Fernleaf | Kimi K3.1 Pro | rank-v2 + policy | 94% | 94% | 0.94 | **100%** | 7% |
| Fernleaf | GLM 5.3 | rank-v1 | 100% | 94% | 0.97 | **0%** | 7% |
| Fernleaf | GLM 5.3 | rank-v2 + policy | 100% | 94% | 0.97 | **100%** | 11% |

No parse failures and no errors in any run. Kimi averaged 16–21 s per post, GLM 33–47 s.

**Reading it:** both models are good at "is this worth replying to". v1 looked excellent on F1 and was
quietly failing at the part that matters most: not one risky post reached a person. F1 alone would
have shipped it.

### What the evals taught me

1. **"Avoid" is not "irrelevant".** Both models gave a robot-arm injury, a gripper patent lawsuit and an
   attack on a competitor a score of 0, because the brief lists those topics under "avoid". My risk rule
   only escalated risky posts that scored above a floor, so every one was silently skipped. The score was
   answering two questions at once: *is this about our world?* and *should we reply?* `rank-v2` asks for
   **relevance** separately, and the escalation rule now reads relevance. Escalation went from 0% to
   75–100% with F1 unchanged to within one case.
2. **Some fixes don't need the model.** Both models correctly tagged 2–3-week-old threads as `stale`, and
   the rule ignored the tag. Eval runs store every case's raw relevance, score, confidence and risk tags,
   so `signal eval replay` re-applied the new rule to the stored runs in milliseconds: 2 cases fixed, 0 broken.
3. **The floor exists because of live data.** On real Hacker News posts, an irrelevant security thread was
   tagged `crisis` and sent to a reviewer. On a real feed that buries reviewers in noise, so risk tags
   only escalate posts in the brand's own field (`riskFloor`, per client).
4. **The health monitor caught a real outage.** My first OpenCode integration hung on every call: the CLI
   waits for stdin to close, and a spawned child's stdin stays open. Calls timed out, the monitor marked the
   client `failing`, and new recommendations were held.
5. **An eval can lie by omission.** A run where every case timed out reported "0% parse failures" and F1 0,
   which looks like a bad model rather than a broken pipe. Runs now report an error rate, warn above 20%,
   and the regression gate fails on rising errors.

### What's still wrong (the next eval targets)

- A vendor going bankrupt is tagged `off_brand`, not `crisis`, so it is skipped instead of escalated (both models).
- A wage garnishment question is tagged `legal` and escalated. In payroll that is routine work Fernleaf
  should answer. The fix is per-client guidance on which legal topics are business as usual.
- A fear-mongering post ("the IRS will destroy your business…") is on topic but against Fernleaf's voice
  rules. Kimi surfaced it; GLM escalated it; the reviewer skipped it.

## Review

A two-pane queue built for speed. On the left, posts sorted by the agent, each with a relevance bar. On the
right: why it was surfaced, which brief sections were used, relevance / reply value / confidence, and
2–3 drafts on tabs. A figure in a draft that the brief doesn't back is flagged.

- Keyboard first: `J`/`K` to move, `1`–`3` to pick a draft, `A` to approve, `R` to reject with a reason.
- Edit a draft in place and approve it: the edit is stored as a gold draft for future evals.
- After approving, a toast offers **Copy reply** and **Open thread**. Signal never posts.
- If the agent pauses itself, a banner explains why and a person resolves it.

![Overview with the pipeline and each client's health](docs/overview.jpg)

![Review queue in dark mode](docs/review-dark.jpg)

## Live mode

`./bin/signal review --live` turns Signal into a running product: every 15 minutes (or when someone clicks
**Find new posts now**) it pulls each brand's sources, keeps posts that mention a keyword and are in English,
ranks up to 6 new ones, and drafts replies for the best.

| Source | How | Needs |
|---|---|---|
| X | Official recent-search API, read-only | `X_BEARER_TOKEN` from developer.x.com |
| Hacker News | Algolia search API | nothing |
| Mastodon | Public hashtag timelines (mastodon.social) | nothing |
| Lemmy | Public search (lemmy.world) | nothing |

Signal never logs in to anyone's account, never scrapes, and never posts.

The web app has, per brand: **Review queue**, **Live feed** (every post collected and where it ended up, with run
history), **Insights** (funnel, posts per day and source, why reviewers rejected), **Evals** and **Settings**
(keywords, sources, decision rules, and the brief itself). **Add a brand** creates a new brand with a starter
brief and starts listening straight away. **Sources** shows what's connected.

## Run it

Needs Node 22.

```bash
npm install
./bin/signal seed -c lumen          # 30 labelled posts → 30 eval cases
./bin/signal eval -c lumen          # score the current model and prompt on them
./bin/signal ingest -c lumen -s hn  # pull live Hacker News posts
./bin/signal run -c lumen           # rank and draft
./bin/signal review                 # http://localhost:4321
./bin/signal review --live          # same, plus collect and rank new posts every 15 minutes
./bin/signal cycle -c lumen         # one collect-and-rank pass from the command line
```

Pick the model with `SIGNAL_LLM` and `SIGNAL_MODEL` (see [`.env.example`](.env.example)):

- `anthropic` (default when `ANTHROPIC_API_KEY` is set), using `claude-opus-5-5` at low effort
- `opencode`: any model in your [OpenCode](https://opencode.ai) setup, run through its CLI
- `openai`: any OpenAI-compatible endpoint
- `fake`: deterministic, for tests

Compare models or prompts, and use one run as a CI gate:

```bash
./bin/signal eval -c lumen -m opencode-go/glm-5.3
./bin/signal eval replay -c lumen --run <run>           # re-apply the current rules, no model calls
./bin/signal eval list -c lumen
./bin/signal eval compare -c lumen --a <run> --b <run>   # metrics, plus the cases that flipped
./bin/signal eval -c lumen --baseline <run>             # exits 1 on regression
```

Slack: create an app from [`slack-manifest.yaml`](slack-manifest.yaml), set `SLACK_BOT_TOKEN`,
`SLACK_APP_TOKEN` and `SLACK_CHANNEL`, then `./bin/signal slack` and `./bin/signal run -c lumen --slack`.
Cards have Approve, Edit (modal) and Reject (modal with a reason). Both surfaces call the same
`decide()`, so a decision in Slack and one on the web page produce the same eval case.

```bash
npm test          # 41 tests, no network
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
- **Dedupe across sources** and smarter source selection: measure which accounts and hashtags produce posts reviewers approve.

The demo clients, Lumen Robotics and Fernleaf, are fictional. Their posts are written to cover the hard
cases: right topic but wrong audience, risky news, stale threads, and posts that mention the brand directly.
