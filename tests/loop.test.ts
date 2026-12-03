import { describe, expect, it } from 'vitest';
import { runOnce, type Notifier } from '../src/agent/pipeline.js';
import { compareRuns } from '../src/evals/compare.js';
import { computeMetrics } from '../src/evals/metrics.js';
import { runEval } from '../src/evals/run.js';
import { expectedFor, recordDecision } from '../src/feedback/record.js';
import { FakeLlm } from '../src/llm/fake.js';
import { checkHealth } from '../src/monitor/health.js';
import { decide as decideAction } from '../src/review/actions.js';
import type { CaseResult } from '../src/types.js';
import { client, memDb, post, rank, scope } from './helpers.js';

const rankJson = (score: number, confidence = 0.9, risks: string[] = []) =>
  JSON.stringify({ score, relevance: score, confidence, reasons: ['r'], risks, citedChunkIds: [] });
const anglesJson = JSON.stringify({ angles: [{ title: 't', draft: 'Payload is 3 kg.', claims: [{ text: '3 kg payload', sourceChunkId: 'facts-we-can-state' }] }] });

describe('feedback becomes evals', () => {
  it('maps reviewer verdicts to what the agent should have done', () => {
    expect(expectedFor('approved')).toBe('surface');
    expect(expectedFor('edited')).toBe('surface');
    expect(expectedFor('rejected', 'off_strategy')).toBe('skip');
    expect(expectedFor('rejected', 'too_late')).toBe('skip');
    expect(expectedFor('rejected', 'risky_topic')).toBe('needs_human');
    expect(expectedFor('rejected', 'wrong_tone')).toBe('surface');
  });

  it('records an edit as a gold draft, idempotently', () => {
    const s = scope(memDb(), 'acme');
    s.upsertPost(post('p1'));
    const rec = s.saveRecommendation({ postId: 'p1', rank: rank('p1'), angles: [], status: 'pending' });
    const input = { id: 'd1', recommendationId: rec.id, reviewer: 'r', verdict: 'edited' as const, editedText: 'better', channel: 'web' as const };
    recordDecision(s, input);
    recordDecision(s, input);
    expect(s.listEvalCases()).toMatchObject([{ expected: 'surface', goldDraft: 'better' }]);
    expect(s.getRecommendation(rec.id)!.status).toBe('edited');
  });

  it('refuses a rejection without a reason', () => {
    const s = scope(memDb(), 'acme');
    s.upsertPost(post('p1'));
    const rec = s.saveRecommendation({ postId: 'p1', rank: rank('p1'), angles: [], status: 'pending' });
    expect(() => recordDecision(s, { recommendationId: rec.id, reviewer: 'r', verdict: 'rejected', channel: 'web' })).toThrow('reason');
  });
});

describe('metrics and regressions', () => {
  const r = (caseId: string, expected: CaseResult['expected'], got: CaseResult['got']): CaseResult =>
    ({ caseId, postId: caseId, expected, got, score: 0, confidence: 0, latencyMs: 10, parseFailed: got === 'error' });

  it('scores surfacing as precision/recall and escalation separately', () => {
    const m = computeMetrics([
      r('1', 'surface', 'surface'), r('2', 'surface', 'skip'), r('3', 'skip', 'surface'), r('4', 'skip', 'skip'),
      r('5', 'needs_human', 'needs_human'), r('6', 'needs_human', 'surface'), r('7', 'skip', 'error'),
    ]);
    expect(m.precision).toBeCloseTo(1 / 3);
    expect(m.recall).toBeCloseTo(1 / 2);
    expect(m.escalationRecall).toBeCloseTo(1 / 2);
    expect(m.parseFailureRate).toBeCloseTo(1 / 7);
    expect(m.errorRate).toBeCloseTo(1 / 7);
    expect(m.confusion.needs_human.surface).toBe(1);
  });

  it('flags a regression and lists flipped cases', () => {
    const base = { id: 'a', clientId: 'x', model: 'm', promptVersion: 'v', createdAt: '', results: [r('1', 'surface', 'surface'), r('2', 'needs_human', 'needs_human')] };
    const next = { ...base, id: 'b', results: [r('1', 'surface', 'skip'), r('2', 'needs_human', 'needs_human')] };
    const cmp = compareRuns({ ...base, metrics: computeMetrics(base.results) }, { ...next, metrics: computeMetrics(next.results) });
    expect(cmp.regressed).toBe(true);
    expect(cmp.broken.map((x) => x.caseId)).toEqual(['1']);
  });
});

describe('the loop', () => {
  function setup(respond: (prompt: string) => string, n = 3) {
    const s = scope(memDb(), 'acme');
    for (let i = 0; i < n; i++) s.upsertPost(post(`p${i}`, `post ${i} about suction grippers`));
    const sent: string[] = [];
    const notifier: Notifier = {
      recommendation: async (rec) => { sent.push(`rec:${rec.postId}`); },
      escalation: async (e) => { sent.push(`esc:${e.status}`); },
    };
    return { s, sent, notifier, llm: new FakeLlm((p) => respond(p)) };
  }

  it('ranks, drafts with checked claims, and sends worthwhile posts to review', async () => {
    const { s, sent, notifier, llm } = setup((p) => (p.includes('reply angles') ? anglesJson : rankJson(p.includes('post 1') ? 0.2 : 0.9)));
    const summary = await runOnce(s, client(), llm, { notifier });
    expect(summary).toMatchObject({ ranked: 3, surfaced: 2, skipped: 1, failed: 0 });
    expect(sent).toEqual(['rec:p0', 'rec:p2']);
    const rec = s.getRecommendationByPost('p0')!;
    expect(rec.angles[0]!.claims[0]!.supported).toBe(true);
    expect(s.listUnrankedPosts()).toHaveLength(0);
  });

  it('escalates and holds recommendations once reviewers keep rejecting', async () => {
    const { s, sent, notifier, llm } = setup((p) => (p.includes('reply angles') ? anglesJson : rankJson(0.9)), 14);
    const cfg = client();
    for (let i = 0; i < 10; i++) {
      s.upsertPost(post(`old${i}`));
      const rec = s.saveRecommendation({ postId: `old${i}`, rank: rank(`old${i}`), angles: [], status: 'pending' });
      decideAction(s, cfg, { recommendationId: rec.id, reviewer: 'r', verdict: 'rejected', reason: 'off_strategy', channel: 'slack' });
    }
    expect(checkHealth(s, cfg.thresholds).status).toBe('degraded');
    const summary = await runOnce(s, cfg, llm, { notifier, limit: 2 });
    expect(summary.heldBack).toBe(2);
    expect(sent.filter((x) => x.startsWith('rec:'))).toHaveLength(0);
    expect(s.listRecommendations({ status: 'escalated' })).toHaveLength(2);
    expect(s.openEscalation()).toBeDefined();
  });

  it('marks the agent failing when model output keeps breaking', async () => {
    const { s, llm } = setup(() => 'not json', 12);
    const summary = await runOnce(s, client(), llm, { limit: 12 });
    expect(summary.failed).toBe(12);
    expect(checkHealth(s, client().thresholds).status).toBe('failing');
  });

  it('runs an eval over reviewer decisions and stores it', async () => {
    const { s } = setup(() => '', 0);
    s.upsertPost(post('good', 'suction grippers on polybags'));
    s.upsertPost(post('bad', 'lawsuit over a gripper patent'));
    for (const [id, verdict, reason] of [['good', 'approved', undefined], ['bad', 'rejected', 'risky_topic']] as const) {
      const rec = s.saveRecommendation({ postId: id, rank: rank(id, { model: 'seed' }), angles: [], status: 'pending' });
      recordDecision(s, { recommendationId: rec.id, reviewer: 'seed', verdict, reason, channel: 'seed' });
    }
    const llm = new FakeLlm((p) => (p.includes('gripper patent') ? rankJson(0.7, 0.9, ['legal']) : rankJson(0.9)));
    const run = await runEval(s, client(), llm);
    expect(run.metrics).toMatchObject({ n: 2, precision: 1, recall: 1, escalationRecall: 1 });
    expect(s.listEvalRuns()).toHaveLength(1);
  });
});
