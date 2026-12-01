import type { CaseResult, EvalRun } from '../types.js';

export const F1_TOLERANCE = 0.03;

export interface Comparison {
  a: EvalRun;
  b: EvalRun;
  fixed: CaseResult[];
  broken: CaseResult[];
  regressed: boolean;
  regressions: string[];
}

const correct = (r: CaseResult) => r.got === r.expected;

/** Compares run b against baseline a, case by case. */
export function compareRuns(a: EvalRun, b: EvalRun): Comparison {
  const before = new Map(a.results.map((r) => [r.caseId, r]));
  const fixed: CaseResult[] = [];
  const broken: CaseResult[] = [];
  for (const r of b.results) {
    const prev = before.get(r.caseId);
    if (!prev) continue;
    if (!correct(prev) && correct(r)) fixed.push(r);
    if (correct(prev) && !correct(r)) broken.push(r);
  }
  const regressions: string[] = [];
  if (b.metrics.f1 < a.metrics.f1 - F1_TOLERANCE) {
    regressions.push(`F1 fell from ${a.metrics.f1.toFixed(3)} to ${b.metrics.f1.toFixed(3)}`);
  }
  if (b.metrics.parseFailureRate > a.metrics.parseFailureRate) {
    regressions.push(`parse failures rose from ${pct(a.metrics.parseFailureRate)} to ${pct(b.metrics.parseFailureRate)}`);
  }
  if ((b.metrics.errorRate ?? 0) > (a.metrics.errorRate ?? 0) + 0.05) {
    regressions.push(`errors rose from ${pct(a.metrics.errorRate ?? 0)} to ${pct(b.metrics.errorRate ?? 0)}`);
  }
  if ((a.metrics.escalationRecall ?? 0) > (b.metrics.escalationRecall ?? 0)) {
    regressions.push(`escalation recall fell from ${pct(a.metrics.escalationRecall ?? 0)} to ${pct(b.metrics.escalationRecall ?? 0)}`);
  }
  return { a, b, fixed, broken, regressed: regressions.length > 0, regressions };
}

const pct = (x: number) => `${Math.round(x * 100)}%`;
