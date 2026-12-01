# Signal — spec

Signal finds public conversations a brand should join, drafts reply angles, routes them to a
human reviewer (Slack or a local web page), and turns every reviewer decision into an eval case.
Evals then decide which model / prompt ships, and a monitor decides when the agent must stop
and ask a person.

The loop: **ingest → rank → recommend → review → feedback becomes evals → monitor**.

## Non-goals
- Never publishes anything. A human approves and posts.
- No log-in to any social account.

## Stack
- Node 22, TypeScript (ESM, `"type": "module"`), run with `tsx`. Tests with `vitest`.
- SQLite via `better-sqlite3`. Raw SQL in one place (`src/db`). No ORM.
- CLI: `commander`. Web review page: `hono` + `@hono/node-server`, server-rendered HTML, no build step.
- Slack: `@slack/bolt` in Socket Mode (optional; app works fully without it).
- Validation: `zod` for every LLM JSON output and every config file.

## Layout
```
clients/<clientId>/brief.md        # strategy brief, written like a CMO would
clients/<clientId>/client.json     # { id, name, keywords[], sources[], thresholds{} }
fixtures/posts/<clientId>.json     # offline posts for demo + tests
fixtures/labels/<clientId>.json    # seed reviewer decisions (bootstrap eval set)
src/
  config.ts                        # env + client.json loading (zod)
  types.ts                         # shared domain types (below)
  db/schema.sql  db/index.ts       # open db, migrate
  db/scoped.ts                     # ClientScope repository — the ONLY data access API
  llm/types.ts                     # LLM interface
  llm/openaiCompat.ts              # any OpenAI-compatible endpoint
  llm/opencode.ts                  # calls `opencode run --format json` (uses the user's OpenCode models)
  llm/fake.ts                      # deterministic, for tests
  llm/json.ts                      # extract + zod-validate JSON from model text, 1 repair retry
  retrieval/chunk.ts  retrieval/bm25.ts
  ingest/hn.ts  ingest/fixtures.ts  ingest/index.ts
  agent/rank.ts  agent/recommend.ts  agent/claims.ts  agent/pipeline.ts
  feedback/record.ts
  evals/dataset.ts  evals/metrics.ts  evals/run.ts  evals/compare.ts
  monitor/health.ts
  review/web.ts  review/slack.ts  review/actions.ts
  cli.ts
tests/
```

## Domain types (`src/types.ts`)
```ts
type ClientId = string;
interface Post { id: string; source: 'hn'|'fixture'|'bluesky'; url: string; author: string;
  text: string; createdAt: string; }
interface BriefChunk { id: string; heading: string; text: string; }
interface RankResult { postId: string; score: number /*0..1*/; confidence: number /*0..1*/;
  reasons: string[]; risks: string[]; citedChunkIds: string[];
  decision: 'surface'|'skip'|'needs_human'; model: string; promptVersion: string; }
interface Angle { title: string; draft: string; claims: Claim[]; }
interface Claim { text: string; supported: boolean; sourceChunkId: string | null; }
interface Recommendation { id: string; clientId: ClientId; postId: string; rank: RankResult;
  angles: Angle[]; status: 'pending'|'approved'|'rejected'|'edited'|'escalated'; createdAt: string; }
interface Decision { recommendationId: string; reviewer: string; verdict: 'approved'|'rejected'|'edited';
  reason?: RejectReason; note?: string; editedText?: string; channel: 'slack'|'web'|'seed'; at: string; }
type RejectReason = 'off_strategy'|'wrong_tone'|'risky_topic'|'factually_wrong'|'too_late'|'low_value'|'other';
interface EvalCase { id: string; clientId: ClientId; postId: string; expected: 'surface'|'skip'|'needs_human';
  reason?: RejectReason; goldDraft?: string; fromDecisionId: string; createdAt: string; }
```

## Client isolation (hard requirement)
- Every table except `posts` has `client_id NOT NULL`. `posts` is shared raw input; anything derived is scoped.
- `db/scoped.ts` exports `scope(db, clientId): ClientScope`. Every query inside appends `client_id = ?`.
  Nothing outside `src/db` may run SQL.
- Prompts are built only from the scoped client's brief chunks.
- Tests prove client A cannot read client B's recommendations, decisions, eval cases or runs.

## Ranking (`agent/rank.ts`)
1. Retrieve top-k (k=4) brief chunks for the post with BM25.
2. Prompt the model (prompt versioned as `PROMPT_VERSION = 'rank-v1'`) to return JSON
   `{score, confidence, reasons[], risks[], citedChunkIds[]}`; validate with zod.
3. Decision policy (pure function, unit tested): `confidence < client.thresholds.minConfidence` →
   `needs_human`; else `score >= client.thresholds.surface` → `surface`; else `skip`.
   Any risk tagged `legal|crisis|competitor_attack` → `needs_human` regardless.

## Recommend (`agent/recommend.ts`, `agent/claims.ts`)
- For `surface` posts: 2–3 angles, each ≤ 280 chars, in the brief's voice.
- Claim check: extract factual claims from each draft; a claim is `supported` only if a cited brief
  chunk backs it. Drafts with unsupported claims are kept but flagged in review UI.

## Feedback → evals (`feedback/record.ts`)
- `recordDecision(scope, decision)` writes the decision, updates recommendation status, and creates an
  EvalCase: approved/edited → expected `surface` (edited text stored as `goldDraft`); rejected with
  reason `off_strategy|low_value|too_late|other` → expected `skip`; rejected with `risky_topic` → expected `needs_human` (the agent should have escalated, not drafted); rejected with `wrong_tone|factually_wrong`
  → expected `surface` (post was right, draft was wrong) and stored as a draft-quality case.
- Idempotent per decision id.

## Evals (`evals/*`)
- `signal eval --client <id> [--model m] [--limit n]` runs the ranker over the client's eval cases.
- Metrics: precision, recall, F1 for `surface`; escalation recall (risky cases routed to `needs_human`); `needs_human` rate on non-risky cases (over-escalation); confusion matrix; mean latency; JSON-parse failure rate.
- Each run stored in `eval_runs` (client_id, model, prompt_version, metrics json, per-case results json).
- `signal eval compare --client <id> --a <runId> --b <runId>` prints a table and the cases that flipped.
- Regression gate: `--baseline <runId>` exits 1 if F1 drops by more than 0.03 or parse failures rise.

## Monitor (`monitor/health.ts`)
Rolling window (last 50 decisions per client):
- rejection rate > `thresholds.maxRejectRate` → status `degraded`
- mean rank confidence over last 50 recs < `thresholds.minConfidence` → `degraded`
- JSON parse failures > 10% of last 50 LLM calls → `failing`
When not `healthy`, the pipeline stops surfacing new recommendations for that client, marks them
`escalated`, and posts one escalation message (Slack if configured, else logged + shown in web UI)
with the top rejection reasons. `signal health --client <id>` prints status.

## Review surfaces
- Web (`signal review`): http://localhost:4321 — list per client, each card shows post, score,
  reasons, cited brief chunks, angles with unsupported-claim flags, buttons Approve / Edit / Reject (reason dropdown).
- Slack (`signal slack`): same card as Block Kit; buttons; reject opens a modal with reason select;
  edit opens a modal with the draft. Both call `review/actions.ts` → `recordDecision`.

## CLI
```
signal init                 # migrate db, load clients
signal ingest --client acme [--source hn|fixtures]
signal run --client acme    # rank + recommend new posts (respects monitor)
signal review               # web UI
signal slack                # slack bot
signal seed --client acme   # import fixtures/labels as seed decisions -> eval cases
signal eval ... / signal eval compare ...
signal health --client acme
```

## Env
```
SIGNAL_DB=./signal.db
SIGNAL_LLM=opencode|openai|fake       (default opencode)
SIGNAL_MODEL=opencode/deepseek-v4.1-flash-free
OPENAI_BASE_URL / OPENAI_API_KEY      (for SIGNAL_LLM=openai)
SLACK_BOT_TOKEN / SLACK_APP_TOKEN / SLACK_CHANNEL
```
