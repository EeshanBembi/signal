import { z } from 'zod';
import type { Post } from '../types.js';

const HitSchema = z.object({
  objectID: z.string(),
  author: z.string().nullable(),
  created_at: z.string(),
  title: z.string().nullable().optional(),
  story_title: z.string().nullable().optional(),
  story_text: z.string().nullable().optional(),
  comment_text: z.string().nullable().optional(),
  url: z.string().nullable().optional(),
});
const ResponseSchema = z.object({ hits: z.array(HitSchema) });

const stripHtml = (s: string) =>
  s.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&')
    .replace(/&gt;/g, '>').replace(/&lt;/g, '<').replace(/&#x2F;/g, '/').replace(/\s+/g, ' ').trim();

export function hitToPost(hit: z.infer<typeof HitSchema>): Post | null {
  const body = hit.comment_text ?? hit.story_text ?? '';
  const title = hit.title ?? hit.story_title ?? '';
  const text = stripHtml(hit.comment_text ? body : `${title}. ${body}`).slice(0, 1200);
  if (text.length < 40) return null;
  return {
    id: `hn:${hit.objectID}`, source: 'hn', url: `https://news.ycombinator.com/item?id=${hit.objectID}`,
    author: hit.author ?? 'unknown', text, createdAt: hit.created_at,
  };
}

/** Recent Hacker News stories and comments matching any keyword. Public API, no key needed. */
export async function fetchHn(keywords: string[], opts: { hoursBack?: number; perKeyword?: number } = {}): Promise<Post[]> {
  const since = Math.floor(Date.now() / 1000) - (opts.hoursBack ?? 72) * 3600;
  const posts = new Map<string, Post>();
  for (const keyword of keywords) {
    const url = new URL('https://hn.algolia.com/api/v1/search_by_date');
    url.searchParams.set('query', `"${keyword}"`);
    url.searchParams.set('tags', '(story,comment)');
    url.searchParams.set('numericFilters', `created_at_i>${since}`);
    url.searchParams.set('hitsPerPage', String(opts.perKeyword ?? 10));
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HN search failed for "${keyword}": HTTP ${res.status}`);
    for (const hit of ResponseSchema.parse(await res.json()).hits) {
      const post = hitToPost(hit);
      if (post) posts.set(post.id, post);
    }
  }
  return [...posts.values()];
}
