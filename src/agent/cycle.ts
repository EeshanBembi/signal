import type { ClientConfig, Env } from '../config.js';
import type { ClientScope } from '../db/scoped.js';
import { ingest, type SourceResult } from '../ingest/index.js';
import type { Llm } from '../llm/types.js';
import type { PipelineRun } from '../types.js';
import { runOnce, type Notifier } from './pipeline.js';

export interface CycleOptions {
  trigger: PipelineRun['trigger'];
  /** Most posts to rank in one cycle; each one is a model call. */
  rankLimit?: number;
  notifier?: Notifier;
  /** Skip collecting; just rank what's already waiting (e.g. posts pasted in by link). */
  rankOnly?: boolean;
  /** Only rank posts from this source. */
  source?: string;
}

/** One full pass for one client: pull every configured source, then rank and draft what's new. */
export async function runCycle(scope: ClientScope, client: ClientConfig, env: Env, llm: Llm, opts: CycleOptions): Promise<PipelineRun> {
  const id = scope.startPipelineRun(opts.trigger);
  const sources: SourceResult[] = [];
  if (!opts.rankOnly) for (const source of client.sources) sources.push(await ingest(scope, client, source, env));

  const s = await runOnce(scope, client, llm, { limit: opts.rankLimit ?? 6, notifier: opts.notifier, source: opts.source });
  const errors = [...sources.filter((x) => x.error).map((x) => `${x.source}: ${x.error}`), ...s.errors];
  const result = {
    sources, added: sources.reduce((n, x) => n + x.added, 0), ranked: s.ranked, surfaced: s.surfaced,
    needsHuman: s.needsHuman, skipped: s.skipped, failed: s.failed, errors,
  };
  scope.finishPipelineRun(id, result);
  return scope.listPipelineRuns(1)[0]!;
}
