import type { ClientConfig } from '../config.js';
import type { ClientScope } from '../db/scoped.js';
import type { Llm } from '../llm/types.js';
import { checkHealth, type HealthReport } from '../monitor/health.js';
import type { Escalation, Recommendation } from '../types.js';
import { BriefContext } from './context.js';
import { rankPost } from './rank.js';
import { recommendAngles } from './recommend.js';

export interface Notifier {
  recommendation(rec: Recommendation): Promise<void>;
  escalation(esc: Escalation, health: HealthReport): Promise<void>;
}

export const silentNotifier: Notifier = { recommendation: async () => {}, escalation: async () => {} };

export interface RunSummary {
  ranked: number;
  surfaced: number;
  skipped: number;
  needsHuman: number;
  failed: number;
  heldBack: number;
  errors: string[];
  health: HealthReport;
}

/**
 * One pass for one client. If the monitor says the agent is not healthy, it keeps ranking
 * (so evidence keeps accumulating) but holds every would-be recommendation for a person.
 */
export async function runOnce(
  scope: ClientScope, client: ClientConfig, llm: Llm,
  opts: { limit?: number; notifier?: Notifier; source?: string } = {},
): Promise<RunSummary> {
  const notifier = opts.notifier ?? silentNotifier;
  const brief = new BriefContext(client.brief);
  let health = checkHealth(scope, client.thresholds);
  await escalateIfNeeded(scope, health, notifier);

  const summary: RunSummary = { ranked: 0, surfaced: 0, skipped: 0, needsHuman: 0, failed: 0, heldBack: 0, errors: [], health };

  for (const post of scope.listUnrankedPosts(opts.limit ?? 20, opts.source)) {
    const outcome = await rankPost(llm, client, brief, post);
    scope.logLlmCall({ purpose: 'rank', model: llm.name, ok: !!outcome.result, latencyMs: outcome.latencyMs });
    if (!outcome.result) {
      summary.failed++;
      summary.errors.push(`${post.id}: ${outcome.error ?? 'unknown error'}`);
      continue;
    }
    summary.ranked++;
    const rank = outcome.result;

    if (rank.decision === 'skip') {
      scope.saveRecommendation({ postId: post.id, rank, angles: [], status: 'skipped' });
      summary.skipped++;
      continue;
    }

    const held = health.status !== 'healthy';
    let angles: Recommendation['angles'] = [];
    if (rank.decision === 'surface') {
      try {
        angles = await recommendAngles(llm, client, brief, post);
        scope.logLlmCall({ purpose: 'recommend', model: llm.name, ok: true, latencyMs: 0 });
      } catch {
        scope.logLlmCall({ purpose: 'recommend', model: llm.name, ok: false, latencyMs: 0 });
      }
    }
    const status = held ? 'escalated' : 'pending';
    const rec = scope.saveRecommendation({ postId: post.id, rank, angles, status });
    if (held) summary.heldBack++;
    else await notifier.recommendation(rec);
    if (rank.decision === 'surface') summary.surfaced++;
    else summary.needsHuman++;

    health = checkHealth(scope, client.thresholds);
    await escalateIfNeeded(scope, health, notifier);
  }
  summary.health = health;
  return summary;
}

async function escalateIfNeeded(scope: ClientScope, health: HealthReport, notifier: Notifier): Promise<void> {
  if (health.status === 'healthy' || scope.openEscalation()) return;
  const esc = scope.createEscalation(health.status, health.reasons.join('; '));
  await notifier.escalation(esc, health);
}
