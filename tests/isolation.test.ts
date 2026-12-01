import { describe, expect, it } from 'vitest';
import { recordDecision } from '../src/feedback/record.js';
import { memDb, post, rank, scope } from './helpers.js';

describe('client isolation', () => {
  const db = memDb();
  const a = scope(db, 'a');
  const b = scope(db, 'b');
  a.upsertPost(post('p1'));
  const rec = a.saveRecommendation({ postId: 'p1', rank: rank('p1'), angles: [], status: 'pending' });
  recordDecision(a, { recommendationId: rec.id, reviewer: 'r', verdict: 'approved', channel: 'web' });
  a.saveEvalRun({ model: 'm', promptVersion: 'v', metrics: {} as never, results: [] });
  a.logLlmCall({ purpose: 'rank', model: 'm', ok: true, latencyMs: 5 });
  a.createEscalation('degraded', 'x');

  it('client A sees its own data', () => {
    expect(a.getPost('p1')).toBeDefined();
    expect(a.listRecommendations()).toHaveLength(1);
    expect(a.listDecisions()).toHaveLength(1);
    expect(a.listEvalCases()).toHaveLength(1);
    expect(a.listEvalRuns()).toHaveLength(1);
  });

  it('client B sees none of it, by any read path', () => {
    expect(b.getPost('p1')).toBeUndefined();
    expect(b.listPosts()).toHaveLength(0);
    expect(b.listUnrankedPosts()).toHaveLength(0);
    expect(b.getRecommendation(rec.id)).toBeUndefined();
    expect(b.getRecommendationByPost('p1')).toBeUndefined();
    expect(b.listRecommendations()).toHaveLength(0);
    expect(b.listDecisions()).toHaveLength(0);
    expect(b.listEvalCases()).toHaveLength(0);
    expect(b.listEvalRuns()).toHaveLength(0);
    expect(b.getEvalRun(a.listEvalRuns()[0]!.id)).toBeUndefined();
    expect(b.recentLlmCalls()).toHaveLength(0);
    expect(b.openEscalation()).toBeUndefined();
  });

  it('client B cannot write against client A records', () => {
    expect(() => b.updateRecommendationStatus(rec.id, 'rejected')).toThrow();
    expect(() => recordDecision(b, { recommendationId: rec.id, reviewer: 'r', verdict: 'approved', channel: 'web' })).toThrow();
    expect(a.getRecommendation(rec.id)!.status).toBe('approved');
  });

  it('a shared public post ingested by both clients stays separately scoped downstream', () => {
    b.upsertPost(post('p1'));
    expect(b.getPost('p1')).toBeDefined();
    expect(b.listUnrankedPosts().map((p) => p.id)).toEqual(['p1']);
    expect(b.listRecommendations()).toHaveLength(0);
  });
});
