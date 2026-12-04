import { z } from 'zod';
import type { Post } from '../types.js';
import { stripHtml, toHashtag } from './text.js';

const StatusSchema = z.object({
  id: z.string(),
  created_at: z.string(),
  url: z.string().nullable(),
  uri: z.string(),
  language: z.string().nullable().optional(),
  content: z.string(),
  account: z.object({ acct: z.string() }),
  reblog: z.unknown().nullable().optional(),
});
export type MastodonStatus = z.infer<typeof StatusSchema>;

export function statusToPost(s: MastodonStatus, instance: string): Post | null {
  if (s.reblog) return null;
  if (s.language && s.language !== 'en') return null;
  const text = stripHtml(s.content).slice(0, 1200);
  if (text.length < 40) return null;
  const host = new URL(instance).host;
  return {
    id: `mastodon:${host}:${s.id}`, source: 'mastodon', url: s.url ?? s.uri,
    author: s.account.acct.includes('@') ? s.account.acct : `${s.account.acct}@${host}`, text, createdAt: s.created_at,
  };
}

/** Public hashtag timelines, one per keyword. No account or key needed. */
export async function fetchMastodon(keywords: string[], opts: { instance?: string; perKeyword?: number } = {}): Promise<Post[]> {
  const instance = opts.instance ?? 'https://mastodon.social';
  const posts = new Map<string, Post>();
  for (const tag of new Set(keywords.map(toHashtag).filter(Boolean))) {
    const url = new URL(`/api/v1/timelines/tag/${encodeURIComponent(tag)}`, instance);
    url.searchParams.set('limit', String(opts.perKeyword ?? 20));
    const res = await fetch(url, { signal: AbortSignal.timeout(15_000) });
    if (!res.ok) throw new Error(`Mastodon #${tag}: HTTP ${res.status}`);
    for (const s of z.array(StatusSchema).parse(await res.json())) {
      const post = statusToPost(s, instance);
      if (post) posts.set(post.id, post);
    }
  }
  return [...posts.values()];
}
