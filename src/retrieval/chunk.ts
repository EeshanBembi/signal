import type { BriefChunk } from '../types.js';

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/** Splits a brief on `## ` headings. Text before the first heading is dropped (it's the title). */
export function chunkBrief(markdown: string): BriefChunk[] {
  const chunks: BriefChunk[] = [];
  let current: { heading: string; lines: string[] } | null = null;
  const flush = () => {
    if (current && current.lines.join('').trim()) {
      chunks.push({ id: slug(current.heading), heading: current.heading, text: current.lines.join('\n').trim() });
    }
  };
  for (const line of markdown.split('\n')) {
    const m = /^##\s+(.+)$/.exec(line);
    if (m) {
      flush();
      current = { heading: m[1]!.trim(), lines: [] };
    } else if (current) {
      current.lines.push(line);
    }
  }
  flush();
  return chunks;
}
