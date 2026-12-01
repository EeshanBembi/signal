import type { ClientConfig } from '../config.js';
import type { ClientScope } from '../db/scoped.js';
import { recordDecision, type DecisionInput } from '../feedback/record.js';
import { checkHealth, type HealthReport } from '../monitor/health.js';
import type { Escalation } from '../types.js';

/**
 * The single entry point for a human decision, whichever surface it came from.
 * After recording it, re-checks health so a run of rejections escalates straight away.
 */
export function decide(
  scope: ClientScope, client: ClientConfig, input: DecisionInput,
): { health: HealthReport; newEscalation: Escalation | null } {
  recordDecision(scope, input);
  const health = checkHealth(scope, client.thresholds);
  let newEscalation: Escalation | null = null;
  if (health.status !== 'healthy' && !scope.openEscalation()) {
    newEscalation = scope.createEscalation(health.status, health.reasons.join('; '));
  }
  return { health, newEscalation };
}
