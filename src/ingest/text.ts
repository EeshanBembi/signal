const ENTITIES: Record<string, string> = {
  '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&#x27;': "'", '&#x2F;': '/', '&nbsp;': ' ',
};

export function stripHtml(s: string): string {
  return s
    .replace(/<\/p>|<br\s*\/?>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&(amp|lt|gt|quot|#39|#x27|#x2F|nbsp);/g, (m) => ENTITIES[m] ?? m)
    .replace(/\s+/g, ' ')
    .trim();
}

export function stripMarkdown(s: string): string {
  return s.replace(/!\[[^\]]*\]\([^)]*\)/g, ' ').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[*_#>`]/g, '').replace(/\s+/g, ' ').trim();
}

/** Cheap gate before any model call: the post must mention at least one of the client's keywords. */
export function mentionsAny(text: string, keywords: string[]): boolean {
  const t = text.toLowerCase();
  return keywords.some((k) => t.includes(k.toLowerCase()));
}

/** "warehouse robotics" -> "warehouserobotics", the form Mastodon hashtags take. */
export const toHashtag = (keyword: string) => keyword.toLowerCase().replace(/[^a-z0-9]/g, '');

const COMMON_EN = new Set(['the', 'a', 'an', 'and', 'or', 'of', 'to', 'in', 'on', 'for', 'with', 'is', 'are', 'was', 'it', 'this',
  'that', 'we', 'you', 'i', 'my', 'our', 'your', 'be', 'have', 'has', 'not', 'but', 'at', 'by', 'from', 'as', 'how', 'what', 'do', 'can']);

/** Source language tags are unreliable (Mastodon users mislabel posts), so check the words themselves. */
export function looksEnglish(text: string): boolean {
  const words = text.toLowerCase().match(/[a-zà-ÿ']+/g) ?? [];
  if (words.length < 8) return true;
  const common = words.filter((w) => COMMON_EN.has(w)).length;
  return common / words.length >= 0.12;
}
