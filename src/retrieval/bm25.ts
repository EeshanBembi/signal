import type { BriefChunk } from '../types.js';

const STOPWORDS = new Set(
  'a an and are as at be but by for from has have i if in into is it its of on or our so that the their them then there these they this to was we what when which who will with you your how do does can not no any'.split(' '),
);

export function tokenize(text: string): string[] {
  return text.toLowerCase().replace(/[^a-z0-9\s-]/g, ' ').split(/[\s-]+/)
    .filter((t) => t.length > 1 && !STOPWORDS.has(t));
}

/** Okapi BM25 over brief chunks (heading + body). Small, deterministic, explainable. */
export class Bm25 {
  private docs: string[][];
  private df = new Map<string, number>();
  private avgLen: number;

  constructor(private chunks: BriefChunk[], private k1 = 1.2, private b = 0.75) {
    this.docs = chunks.map((c) => tokenize(`${c.heading} ${c.text}`));
    for (const doc of this.docs) for (const t of new Set(doc)) this.df.set(t, (this.df.get(t) ?? 0) + 1);
    this.avgLen = this.docs.reduce((s, d) => s + d.length, 0) / Math.max(1, this.docs.length);
  }

  search(query: string, k = 4): { chunk: BriefChunk; score: number }[] {
    const terms = tokenize(query);
    const n = this.docs.length;
    return this.docs
      .map((doc, i) => {
        let score = 0;
        for (const term of terms) {
          const tf = doc.filter((t) => t === term).length;
          if (!tf) continue;
          const df = this.df.get(term) ?? 0;
          const idf = Math.log(1 + (n - df + 0.5) / (df + 0.5));
          score += idf * ((tf * (this.k1 + 1)) / (tf + this.k1 * (1 - this.b + (this.b * doc.length) / this.avgLen)));
        }
        return { chunk: this.chunks[i]!, score };
      })
      .sort((a, b) => b.score - a.score)
      .slice(0, k);
  }
}
