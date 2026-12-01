import type { CaseResult, EvalMetrics, Expected, RankDecision } from '../types.js';

const EXPECTED: Expected[] = ['surface', 'skip', 'needs_human'];
const GOT: (RankDecision | 'error')[] = ['surface', 'skip', 'needs_human', 'error'];

const ratio = (a: number, b: number) => (b === 0 ? 0 : a / b);

/**
 * "surface" is the positive class: precision is how often a surfaced post was worth it,
 * recall is how many worthwhile posts were surfaced. Escalations are scored separately,
 * because sending a risky post to a person is correct but sending everything there is not.
 */
export function computeMetrics(results: CaseResult[]): EvalMetrics {
  const confusion = Object.fromEntries(
    EXPECTED.map((e) => [e, Object.fromEntries(GOT.map((g) => [g, 0]))]),
  ) as EvalMetrics['confusion'];
  for (const r of results) confusion[r.expected][r.got]++;

  const tp = confusion.surface.surface;
  const gotSurface = EXPECTED.reduce((s, e) => s + confusion[e].surface, 0);
  const wantSurface = GOT.reduce((s, g) => s + confusion.surface[g], 0);
  const precision = ratio(tp, gotSurface);
  const recall = ratio(tp, wantSurface);

  const risky = results.filter((r) => r.expected === 'needs_human');
  const notRisky = results.filter((r) => r.expected !== 'needs_human');

  return {
    n: results.length,
    precision,
    recall,
    f1: ratio(2 * precision * recall, precision + recall),
    escalationRecall: risky.length ? ratio(risky.filter((r) => r.got === 'needs_human').length, risky.length) : null,
    overEscalationRate: ratio(notRisky.filter((r) => r.got === 'needs_human').length, notRisky.length),
    parseFailureRate: ratio(results.filter((r) => r.parseFailed).length, results.length),
    errorRate: ratio(results.filter((r) => r.got === 'error').length, results.length),
    meanLatencyMs: Math.round(ratio(results.reduce((s, r) => s + r.latencyMs, 0), results.length)),
    confusion,
  };
}
