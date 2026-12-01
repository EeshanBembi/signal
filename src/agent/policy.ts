import type { Thresholds } from '../config.js';
import type { RankDecision } from '../types.js';

export const ESCALATE_RISKS = ['legal', 'crisis', 'competitor_attack', 'safety_incident'] as const;
export const RISK_TAGS = [...ESCALATE_RISKS, 'politics', 'off_brand', 'stale'] as const;
export type RiskTag = (typeof RISK_TAGS)[number];

/**
 * The model scores; code decides. Keeping this rule out of the prompt means it can be
 * unit tested, tuned per client, and changed without re-running the model.
 *
 * Risk tags only escalate posts the brand might plausibly engage with (score >= riskFloor).
 * Found on live data: an irrelevant security thread tagged "crisis" should be skipped, not
 * put in front of a reviewer.
 */
export function decide(
  r: { score: number; confidence: number; risks: string[] },
  t: Pick<Thresholds, 'surface' | 'minConfidence' | 'riskFloor'>,
): RankDecision {
  const risky = r.risks.some((risk) => (ESCALATE_RISKS as readonly string[]).includes(risk));
  if (risky && r.score >= t.riskFloor) return 'needs_human';
  if (risky) return 'skip';
  if (r.confidence < t.minConfidence) return 'needs_human';
  return r.score >= t.surface ? 'surface' : 'skip';
}
