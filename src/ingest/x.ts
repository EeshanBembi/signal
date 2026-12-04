import { z } from 'zod';
import type { Post } from '../types.js';

const ResponseSchema = z.object({
  data: z.array(z.object({ id: z.string(), text: z.string(), created_at: z.string(), author_id: z.string() })).optional(),
  includes: z.object({ users: z.array(z.object({ id: z.string(), username: z.string() })).optional() }).optional(),
  errors: z.array(z.object({ message: z.string().optional(), detail: z.string().optional() })).optional(),
});
export type XSearchResponse = z.infer<typeof ResponseSchema>;

/** One recent-search query for all keywords, English, no retweets or replies-to-self noise. */
export function buildXQuery(keywords: string[]): string {
  const terms = keywords.map((k) => (k.includes(' ') ? `"${k}"` : k)).join(' OR ');
  return `(${terms}) -is:retweet lang:en`;
}

export function xToPosts(body: XSearchResponse): Post[] {
  const users = new Map((body.includes?.users ?? []).map((u) => [u.id, u.username]));
  return (body.data ?? []).map((t) => {
    const username = users.get(t.author_id) ?? t.author_id;
    return {
      id: `x:${t.id}`, source: 'x' as const, url: `https://x.com/${username}/status/${t.id}`,
      author: `@${username}`, text: t.text.slice(0, 1200), createdAt: t.created_at,
    };
  });
}

/**
 * X's official recent-search endpoint (last 7 days). Needs a bearer token from an X developer
 * account; Signal never logs in to X or scrapes it.
 */
export async function fetchX(keywords: string[], bearerToken: string, opts: { max?: number } = {}): Promise<Post[]> {
  const url = new URL('https://api.x.com/2/tweets/search/recent');
  url.searchParams.set('query', buildXQuery(keywords));
  url.searchParams.set('max_results', String(Math.min(100, Math.max(10, opts.max ?? 25))));
  url.searchParams.set('tweet.fields', 'created_at,author_id');
  url.searchParams.set('expansions', 'author_id');
  url.searchParams.set('user.fields', 'username');
  const res = await fetch(url, { headers: { authorization: `Bearer ${bearerToken}` }, signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new Error(`X recent search: HTTP ${res.status}${res.status === 401 ? ' (check X_BEARER_TOKEN)' : res.status === 429 ? ' (rate limited)' : ''}`);
  const body = ResponseSchema.parse(await res.json());
  if (!body.data && body.errors?.length) throw new Error(`X recent search: ${body.errors[0]?.detail ?? body.errors[0]?.message}`);
  return xToPosts(body);
}
