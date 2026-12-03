import { describe, expect, it } from 'vitest';
import { checkClaims, figures } from '../src/agent/claims.js';
import { BriefContext } from '../src/agent/context.js';
import { decide } from '../src/agent/policy.js';
import { rankPost } from '../src/agent/rank.js';
import { FakeLlm } from '../src/llm/fake.js';
import { chunkBrief } from '../src/retrieval/chunk.js';
import { client, post } from './helpers.js';

const t = { surface: 0.6, minConfidence: 0.5, riskFloor: 0 };

describe('decision policy', () => {
  it('surfaces confident, high-scoring posts and skips low ones', () => {
    expect(decide({ score: 0.7, confidence: 0.9, risks: [] }, t)).toBe('surface');
    expect(decide({ score: 0.3, confidence: 0.9, risks: [] }, t)).toBe('skip');
  });
  it('asks a person when unsure, whatever the score', () => {
    expect(decide({ score: 0.95, confidence: 0.3, risks: [] }, t)).toBe('needs_human');
  });
  it('asks a person for legal, crisis, competitor and safety risks', () => {
    for (const risk of ['legal', 'crisis', 'competitor_attack', 'safety_incident']) {
      expect(decide({ score: 0.9, confidence: 0.9, risks: [risk] }, t)).toBe('needs_human');
    }
    expect(decide({ score: 0.9, confidence: 0.9, risks: ['politics'] }, t)).toBe('surface');
    expect(decide({ score: 0.9, confidence: 0.9, risks: ['stale'] }, t)).toBe('skip');
  });
});

describe('claim checking', () => {
  const chunks = chunkBrief(client().brief);
  it('extracts figures that make claims and ignores bare digits', () => {
    expect(figures('Falcon costs $14,900, lifts 3 kg, ROS 2, 94% picks, 0.1 mm')).toEqual(['14900', '3', '94%', '0.1']);
    expect(figures('File 1099-NEC and W-2 forms by January 31')).toEqual(['31']);
  });
  it('supports a claim only when its cited section contains its figures', () => {
    const claims = checkClaims('It lifts 3 kg and costs $14,900.', [
      { text: 'payload is 3 kg', sourceChunkId: 'facts-we-can-state' },
      { text: 'costs $14,900', sourceChunkId: 'voice' },
    ], chunks);
    expect(claims[0]!.supported).toBe(true);
    expect(claims[1]!.supported).toBe(false);
    expect(claims.some((c) => c.text.includes('14900') && !c.supported)).toBe(true);
  });
  it('flags figures the model never declared as claims', () => {
    const claims = checkClaims('We hit a 99% pick rate.', [], chunks);
    expect(claims).toEqual([{ text: 'Figure "99%" is not backed by the brief', supported: false, sourceChunkId: null }]);
  });
});

describe('ranking', () => {
  const brief = new BriefContext(client().brief);
  it('applies the policy to the model output and drops unknown citations', async () => {
    const llm = new FakeLlm(() => '{"score":0.8,"relevance":0.9,"confidence":0.9,"reasons":["fits"],"risks":[],"citedChunkIds":["topics-to-join","made-up"]}');
    const { result } = await rankPost(llm, client(), brief, post('p', 'suction grippers fail on polybags'));
    expect(result!.decision).toBe('surface');
    expect(result!.citedChunkIds).toEqual(['topics-to-join']);
    expect(llm.calls[0]!.prompt).toContain('suction grippers fail on polybags');
    expect(llm.calls[0]!.prompt).toContain('<section id="topics-to-avoid"');
  });
  it('reports a parse failure instead of throwing', async () => {
    const outcome = await rankPost(new FakeLlm(() => 'I think it is good'), client(), brief, post('p'));
    expect(outcome).toMatchObject({ result: null, parseFailed: true });
  });
});

describe('risk floor', () => {
  it('skips irrelevant posts even when tagged risky, but escalates relevant risky ones', () => {
    const tf = { surface: 0.6, minConfidence: 0.5, riskFloor: 0.25 };
    expect(decide({ score: 0.03, confidence: 0.85, risks: ['crisis'] }, tf)).toBe('skip');
    expect(decide({ score: 0.4, confidence: 0.85, risks: ['legal'] }, tf)).toBe('needs_human');
  });
  it('gates escalation on relevance, not on how worthwhile a reply is', () => {
    const tf = { surface: 0.6, minConfidence: 0.5, riskFloor: 0.25 };
    expect(decide({ score: 0, relevance: 0.9, confidence: 1, risks: ['safety_incident'] }, tf)).toBe('needs_human');
    expect(decide({ score: 0, relevance: 0.05, confidence: 0.85, risks: ['crisis'] }, tf)).toBe('skip');
  });
});
