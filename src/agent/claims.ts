import type { BriefChunk, Claim } from '../types.js';

const NUMBER = /(?<![A-Za-z]-?)(\$?)(\d[\d,]*(?:\.\d+)?)(\s?%|\s?(?:kg|mm|cm|ms|days?|weeks?|minutes?|hours?|months?|years?|people|per)\b)?/gi;

/**
 * Figures that make a factual claim: money, percentages, decimals, numbers with units, or
 * numbers of two or more digits. Bare single digits ("ROS 2", "1 idea") and names like "1099-NEC" or
 * "W-2" are ignored.
 */
export function figures(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(NUMBER)) {
    if (/^-[A-Za-z]/.test(text.slice((m.index ?? 0) + m[0].length))) continue;
    const [, dollar, num = '', suffix = ''] = m;
    const digits = num.replace(/,/g, '');
    const percent = suffix.trim() === '%';
    if (dollar || suffix || digits.includes('.') || digits.length >= 2) out.push(percent ? `${digits}%` : digits);
  }
  return out;
}

/**
 * The model cites a brief section for each claim; code checks the citation.
 * A claim is supported only if it cites a real section and every figure in it appears there.
 * Any figure in the draft that no supported claim covers becomes an unsupported claim.
 */
export function checkClaims(
  draft: string,
  claimed: { text: string; sourceChunkId: string | null }[],
  chunks: BriefChunk[],
): Claim[] {
  const byId = new Map(chunks.map((c) => [c.id, c]));
  const checked: Claim[] = claimed.map((c) => {
    const chunk = c.sourceChunkId ? byId.get(c.sourceChunkId) : undefined;
    const chunkFigures = new Set(chunk ? figures(chunk.text) : []);
    const supported = !!chunk && figures(c.text).every((f) => chunkFigures.has(f));
    return { text: c.text, supported, sourceChunkId: chunk ? chunk.id : null };
  });
  const covered = new Set(checked.filter((c) => c.supported).flatMap((c) => figures(c.text)));
  for (const f of new Set(figures(draft))) {
    if (!covered.has(f)) checked.push({ text: `Figure "${f}" is not backed by the brief`, supported: false, sourceChunkId: null });
  }
  return checked;
}
