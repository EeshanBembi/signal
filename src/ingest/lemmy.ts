import { z } from 'zod';
import type { Post } from '../types.js';
import { stripMarkdown } from './text.js';

const ViewSchema = z.object({
  post: z.object({
    id: z.number(),
    name: z.string(),
    body: z.string().nullable().optional(),
    ap_id: z.string(),
    published: z.string(),
  }),
  creator: z.object({ name: z.string(), actor_id: z.string().optional() }),
});
const ResponseSchema = z.object({ posts: z.array(ViewSchema) });
export type LemmyPostView = z.infer<typeof ViewSchema>;

export function lemmyToPost(v: LemmyPostView, instance: string): Post | null {
  const body = stripMarkdown(v.post.body ?? '');
  const text = (body ? `${v.post.name}. ${body}` : v.post.name).slice(0, 1200);
  if (text.length < 40) return null;
  const published = v.post.published.endsWith('Z') ? v.post.published : `${v.post.published}Z`;
  return {
    id: `lemmy:${new URL(instance).host}:${v.post.id}`, source: 'lemmy', url: v.post.ap_id,
    author: v.creator.name, text, createdAt: published,
  };
}

/** Lemmy's public search API, newest first. No account or key needed. */
export async function fetchLemmy(keywords: string[], opts: { instance?: string; perKeyword?: number } = {}): Promise<Post[]> {
  const instance = opts.instance ?? 'https://lemmy.world';
  const posts = new Map<string, Post>();
  for (const keyword of keywords) {
    const url = new URL('/api/v3/search', instance);
    url.searchParams.set('q', keyword);
    url.searchParams.set('type_', 'Posts');
    url.searchParams.set('sort', 'New');
    url.searchParams.set('limit', String(opts.perKeyword ?? 10));
    const res = await fetch(url, { signal: AbortSignal.timeout(15_000) });
    if (!res.ok) throw new Error(`Lemmy "${keyword}": HTTP ${res.status}`);
    for (const v of ResponseSchema.parse(await res.json()).posts) {
      const post = lemmyToPost(v, instance);
      if (post) posts.set(post.id, post);
    }
  }
  return [...posts.values()];
}
