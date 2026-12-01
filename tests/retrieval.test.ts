import { describe, expect, it } from 'vitest';
import { Bm25 } from '../src/retrieval/bm25.js';
import { chunkBrief } from '../src/retrieval/chunk.js';
import { BriefContext } from '../src/agent/context.js';
import { client } from './helpers.js';

describe('brief retrieval', () => {
  const chunks = chunkBrief(client().brief);

  it('splits on ## headings and drops the title', () => {
    expect(chunks.map((c) => c.id)).toEqual(['who-we-are', 'voice', 'facts-we-can-state', 'topics-to-join', 'topics-to-avoid']);
  });

  it('ranks the obviously relevant section first', () => {
    expect(new Bm25(chunks).search('suction grippers keep failing on bags', 1)[0]!.chunk.id).toBe('topics-to-join');
    expect(new Bm25(chunks).search('how much is the falcon payload', 1)[0]!.chunk.id).toBe('facts-we-can-state');
  });

  it('always includes voice and avoid sections in judging context', () => {
    const ids = new BriefContext(client().brief).forPost('anything at all').map((c) => c.id);
    expect(ids).toContain('voice');
    expect(ids).toContain('topics-to-avoid');
  });
});
