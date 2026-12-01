# Agent instructions

Read SPEC.md before doing anything. It is the source of truth.

Rules:
- TypeScript strict, ESM, Node 22. Imports use `.js` suffix for local files.
- Only `src/db/*` may contain SQL. Everything else goes through `ClientScope` from `src/db/scoped.ts`.
- Validate every LLM output and config file with zod.
- No network calls in tests: use `llm/fake.ts` and fixtures. Use an in-memory SQLite db (`:memory:`) in tests.
- Small, readable functions. No clever abstractions. No comments that restate code.
- After changes, run `npm run typecheck` and `npm test` and fix failures before finishing.
- Do not invent real company names; demo clients are fictional.
- Do only the task you were given; do not rewrite files outside its scope.
