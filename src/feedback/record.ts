import { randomUUID } from 'node:crypto';
import type { ClientScope } from '../db/scoped.js';
import type { Decision, EvalCase, Expected, RejectReason, Verdict } from '../types.js';

export interface DecisionInput {
  recommendationId: string;
  reviewer: string;
  verdict: Verdict;
  reason?: RejectReason;
  note?: string;
  editedText?: string;
  channel: Decision['channel'];
  id?: string;
}

/**
 * What a reviewer's decision says the agent should have done with the post.
 * A rejection for tone or a wrong fact means the post was right and the draft was wrong.
 */
export function expectedFor(verdict: Verdict, reason?: RejectReason): Expected {
  if (verdict !== 'rejected') return 'surface';
  if (reason === 'risky_topic') return 'needs_human';
  if (reason === 'wrong_tone' || reason === 'factually_wrong') return 'surface';
  return 'skip';
}

/** Records a reviewer decision and turns it into an eval case, atomically and idempotently. */
export function recordDecision(scope: ClientScope, input: DecisionInput): { decision: Decision; evalCase: EvalCase } {
  if (input.verdict === 'rejected' && !input.reason) throw new Error('A rejection needs a reason');
  if (input.verdict === 'edited' && !input.editedText?.trim()) throw new Error('An edit needs the edited text');

  return scope.transaction(() => {
    const rec = scope.getRecommendation(input.recommendationId);
    if (!rec) throw new Error(`No recommendation ${input.recommendationId} for ${scope.clientId}`);
    const decision: Decision = {
      id: input.id ?? randomUUID(), recommendationId: rec.id, reviewer: input.reviewer, verdict: input.verdict,
      reason: input.reason, note: input.note, editedText: input.editedText, channel: input.channel,
      at: new Date().toISOString(),
    };
    scope.saveDecision(decision);
    scope.updateRecommendationStatus(rec.id, input.verdict);
    const evalCase = scope.saveEvalCase({
      postId: rec.postId,
      expected: expectedFor(input.verdict, input.reason),
      reason: input.reason,
      goldDraft: input.verdict === 'edited' ? input.editedText : undefined,
      fromDecisionId: decision.id,
    });
    return { decision, evalCase };
  });
}
