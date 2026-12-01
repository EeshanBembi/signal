import { Bm25 } from '../retrieval/bm25.js';
import { chunkBrief } from '../retrieval/chunk.js';
import type { BriefChunk } from '../types.js';

/** Sections every judgment needs, whatever the post is about. */
const ALWAYS = /avoid|voice|audience|what we want/i;

export class BriefContext {
  readonly chunks: BriefChunk[];
  private index: Bm25;

  constructor(brief: string) {
    this.chunks = chunkBrief(brief);
    this.index = new Bm25(this.chunks);
  }

  forPost(text: string, k = 3): BriefChunk[] {
    const always = this.chunks.filter((c) => ALWAYS.test(c.heading));
    const retrieved = this.index.search(text, k).filter((r) => r.score > 0).map((r) => r.chunk);
    const seen = new Set<string>();
    return [...always, ...retrieved].filter((c) => !seen.has(c.id) && seen.add(c.id));
  }

  byId(id: string): BriefChunk | undefined {
    return this.chunks.find((c) => c.id === id);
  }
}

export function renderChunks(chunks: BriefChunk[]): string {
  return chunks.map((c) => `<section id="${c.id}" heading="${c.heading}">\n${c.text}\n</section>`).join('\n');
}
