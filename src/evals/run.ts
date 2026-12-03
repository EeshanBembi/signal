import type { ClientConfig } from '../config.js';
import type { ClientScope } from '../db/scoped.js';
import type { Llm } from '../llm/types.js';
import { BriefContext } from '../agent/context.js';
import { RANK_PROMPT_VERSION, rankPost } from '../agent/rank.js';
import type { CaseResult, EvalCase, EvalRun } from '../types.js';
import { decide } from '../agent/policy.js';
import { computeMetrics } from './metrics.js';

async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]!);
    }
  });
  await Promise.all(workers);
  return out;
}

/** Re-ranks every eval case with the given model and current prompt, then stores the run. */
export async function runEval(
  scope: ClientScope, client: ClientConfig, llm: Llm,
  opts: { limit?: number; concurrency?: number; onCase?: (r: CaseResult) => void } = {},
): Promise<EvalRun> {
  const brief = new BriefContext(client.brief);
  const cases = scope.listEvalCases().slice(0, opts.limit);
  if (cases.length === 0) throw new Error(`No eval cases for ${client.id}. Run "signal seed" or review some recommendations first.`);

  const results = await mapLimit(cases, opts.concurrency ?? 4, async (c: EvalCase): Promise<CaseResult> => {
    const post = scope.getPost(c.postId);
    if (!post) throw new Error(`Eval case ${c.id} points at missing post ${c.postId}`);
    const started = performance.now();
    const outcome = await rankPost(llm, client, brief, post);
    scope.logLlmCall({ purpose: 'eval', model: llm.name, ok: !!outcome.result, latencyMs: performance.now() - started });
    const result: CaseResult = {
      caseId: c.id, postId: c.postId, expected: c.expected,
      got: outcome.result?.decision ?? 'error',
      score: outcome.result?.score ?? null, confidence: outcome.result?.confidence ?? null, risks: outcome.result?.risks ?? [], relevance: outcome.result?.relevance ?? null,
      latencyMs: Math.round(performance.now() - started), parseFailed: outcome.parseFailed,
    };
    opts.onCase?.(result);
    return result;
  });

  return scope.saveEvalRun({ model: llm.name, promptVersion: RANK_PROMPT_VERSION, metrics: computeMetrics(results), results });
}

/**
 * Re-applies the current decision policy to a stored run's model outputs, with no model calls.
 * Policy and threshold changes can be judged in milliseconds against the same evidence.
 */
export function replayPolicy(scope: ClientScope, client: ClientConfig, base: EvalRun): EvalRun {
  const results = base.results.map((r): CaseResult => {
    if (r.got === 'error' || r.score === null || r.confidence === null || !r.risks) return r;
    return { ...r, got: decide({ score: r.score, relevance: r.relevance ?? undefined, confidence: r.confidence, risks: r.risks }, client.thresholds) };
  });
  return scope.saveEvalRun({ model: base.model, promptVersion: `${base.promptVersion}+policy-replay`, metrics: computeMetrics(results), results });
}
