import type { Thresholds } from '../config.js';
import type { ClientScope } from '../db/scoped.js';
import type { HealthStatus, RejectReason } from '../types.js';

export const WINDOW = 50;
export const MIN_SAMPLE = 10;
export const MAX_FAILURE_RATE = 0.1;

export interface HealthReport {
  status: HealthStatus;
  reasons: string[];
  rejectRate: number | null;
  meanConfidence: number | null;
  llmFailureRate: number | null;
  topRejectReasons: { reason: RejectReason; count: number }[];
}

/**
 * Health is judged on live reviewer feedback only (seeded history is excluded) and only once
 * there is enough of it to mean something. Failing beats degraded.
 */
export function checkHealth(scope: ClientScope, t: Thresholds): HealthReport {
  const decisions = scope.listDecisions({ limit: WINDOW * 4 }).filter((d) => d.channel !== 'seed').slice(0, WINDOW);
  const recs = scope.listRecommendations({ limit: WINDOW * 4 }).filter((r) => r.rank.model !== 'seed').slice(0, WINDOW);
  const calls = scope.recentLlmCalls(WINDOW);

  const rejected = decisions.filter((d) => d.verdict === 'rejected');
  const rejectRate = decisions.length >= MIN_SAMPLE ? rejected.length / decisions.length : null;
  const meanConfidence = recs.length >= MIN_SAMPLE ? recs.reduce((s, r) => s + r.rank.confidence, 0) / recs.length : null;
  const llmFailureRate = calls.length >= MIN_SAMPLE ? calls.filter((c) => !c.ok).length / calls.length : null;

  const counts = new Map<RejectReason, number>();
  for (const d of rejected) if (d.reason) counts.set(d.reason, (counts.get(d.reason) ?? 0) + 1);
  const topRejectReasons = [...counts].map(([reason, count]) => ({ reason, count })).sort((a, b) => b.count - a.count).slice(0, 3);

  const reasons: string[] = [];
  let status: HealthStatus = 'healthy';
  if (llmFailureRate !== null && llmFailureRate > MAX_FAILURE_RATE) {
    status = 'failing';
    reasons.push(`${pct(llmFailureRate)} of the last ${calls.length} model calls failed`);
  }
  if (rejectRate !== null && rejectRate > t.maxRejectRate) {
    if (status === 'healthy') status = 'degraded';
    reasons.push(`reviewers rejected ${pct(rejectRate)} of the last ${decisions.length} recommendations`);
  }
  if (meanConfidence !== null && meanConfidence < t.minConfidence) {
    if (status === 'healthy') status = 'degraded';
    reasons.push(`mean ranking confidence fell to ${meanConfidence.toFixed(2)}`);
  }
  return { status, reasons, rejectRate, meanConfidence, llmFailureRate, topRejectReasons };
}

const pct = (x: number) => `${Math.round(x * 100)}%`;
