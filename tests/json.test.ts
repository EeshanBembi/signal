import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { FakeLlm } from '../src/llm/fake.js';
import { completeJson, JsonParseError, parseJson } from '../src/llm/json.js';
import { parseOpencodeEvents } from '../src/llm/opencode.js';

const S = z.object({ score: z.number(), tags: z.array(z.string()) });

describe('model JSON handling', () => {
  it('reads fenced and chatty output', () => {
    expect(parseJson('Sure!\n```json\n{"score": 0.4, "tags": ["a}"]}\n```\nHope that helps', S)).toEqual({ score: 0.4, tags: ['a}'] });
  });

  it('rejects output that does not match the schema', () => {
    expect(() => parseJson('{"score": "high", "tags": []}', S)).toThrow(JsonParseError);
    expect(() => parseJson('no json here', S)).toThrow(JsonParseError);
  });

  it('gives the model one repair attempt with the validation error', async () => {
    const llm = new FakeLlm((_, i) => (i === 0 ? '{"score": "x"}' : '{"score": 1, "tags": []}'));
    const r = await completeJson(llm, 'rank this', S);
    expect(r).toEqual({ value: { score: 1, tags: [] }, attempts: 2 });
    expect(llm.calls[1]!.prompt).toContain('schema mismatch');
  });

  it('gives up after the repair attempt fails', async () => {
    await expect(completeJson(new FakeLlm(() => 'nope'), 'p', S)).rejects.toThrow(JsonParseError);
  });

  it('parses opencode JSON event streams', () => {
    const out = ['{"type":"step_start"}', '{"type":"text","part":{"type":"text","text":"{\\"ok\\":"}}', '{"type":"text","part":{"type":"text","text":"true}"}}', ''].join('\n');
    expect(parseOpencodeEvents(out)).toBe('{"ok":true}');
    expect(() => parseOpencodeEvents('{"type":"error","error":{"data":{"message":"key expired"}}}')).toThrow('key expired');
  });
});

describe('retries', () => {
  it('retries transient failures and then succeeds', async () => {
    const { RetryingLlm } = await import('../src/llm/retry.js');
    let n = 0;
    const flaky = { name: 'f', complete: async () => { if (n++ < 2) throw new Error('timeout'); return 'ok'; } };
    expect(await new RetryingLlm(flaky, 2, 1).complete('p')).toBe('ok');
    expect(n).toBe(3);
  });
});
