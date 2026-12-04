import { z } from 'zod';
import type { Post } from '../types.js';
import { stripHtml } from './text.js';

const OembedSchema = z.object({ url: z.string(), author_name: z.string(), author_url: z.string(), html: z.string() });

const POST_URL = /^https?:\/\/(?:www\.|mobile\.)?(?:x|twitter)\.com\/([A-Za-z0-9_]{1,15})\/status(?:es)?\/(\d{5,25})/;

/** Pulls every X post link out of pasted text: one per line, comma-separated, or mixed with other text. */
export function parseXLinks(raw: string): { handle: string; id: string; url: string }[] {
  const seen = new Set<string>();
  const out: { handle: string; id: string; url: string }[] = [];
  for (const token of raw.split(/[\s,]+/)) {
    const m = POST_URL.exec(token.trim());
    if (!m || seen.has(m[2]!)) continue;
    seen.add(m[2]!);
    out.push({ handle: m[1]!, id: m[2]!, url: `https://x.com/${m[1]}/status/${m[2]}` });
  }
  return out;
}

/** X post ids are snowflakes: the creation time in ms is (id >> 22) + the 2010 epoch. */
export function snowflakeTime(id: string): string {
  return new Date(Number((BigInt(id) >> 22n) + 1288834974657n)).toISOString();
}

/** The post's own text from the embed HTML, without the trailing "— Name (@handle) date" line. */
export function embedText(html: string): string {
  const p = /<p[^>]*>([\s\S]*?)<\/p>/.exec(html)?.[1] ?? html;
  return stripHtml(p.replace(/<a[^>]*>(pic\.twitter\.com\/\w+|https?:\/\/t\.co\/\w+)<\/a>/g, ''));
}

/**
 * Reads one public post through X's official oEmbed endpoint, the one websites use to embed posts.
 * No account or token; it only works for posts you already have a link to.
 */
export async function fetchXPost(link: { handle: string; id: string; url: string }): Promise<Post> {
  const api = new URL('https://publish.twitter.com/oembed');
  api.searchParams.set('url', link.url);
  api.searchParams.set('omit_script', '1');
  api.searchParams.set('dnt', 'true');
  const res = await fetch(api, { signal: AbortSignal.timeout(15_000) });
  if (res.status === 404) throw new Error(`${link.url}: not found (deleted or private)`);
  if (!res.ok) throw new Error(`${link.url}: HTTP ${res.status}`);
  const body = OembedSchema.parse(await res.json());
  const handle = body.author_url.split('/').pop() || link.handle;
  return {
    id: `x:${link.id}`, source: 'x', url: `https://x.com/${handle}/status/${link.id}`,
    author: `@${handle}`, text: embedText(body.html).slice(0, 1200), createdAt: snowflakeTime(link.id),
  };
}

export interface ImportResult {
  added: Post[];
  failed: string[];
}

/** Fetches several links a few at a time, so one bad link doesn't sink the rest. */
export async function fetchXPosts(raw: string, opts: { concurrency?: number } = {}): Promise<ImportResult> {
  const links = parseXLinks(raw);
  const added: Post[] = [];
  const failed: string[] = [];
  let next = 0;
  const worker = async () => {
    while (next < links.length) {
      const link = links[next++]!;
      try {
        added.push(await fetchXPost(link));
      } catch (e) {
        failed.push((e as Error).message);
      }
    }
  };
  await Promise.all(Array.from({ length: opts.concurrency ?? 4 }, worker));
  return { added, failed };
}
