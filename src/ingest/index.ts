import type { ClientConfig, Env, SourceId } from '../config.js';
import type { ClientScope } from '../db/scoped.js';
import type { Post } from '../types.js';
import { loadFixturePosts } from './fixtures.js';
import { fetchHn } from './hn.js';
import { fetchLemmy } from './lemmy.js';
import { fetchMastodon } from './mastodon.js';
import { looksEnglish, mentionsAny } from './text.js';
import { fetchX } from './x.js';

export type IngestSource = SourceId;

export interface SourceInfo {
  id: SourceId;
  name: string;
  description: string;
  live: boolean;
  /** Why it can't run right now, or null if it can. */
  blocker(env: Env): string | null;
}

export const SOURCES: SourceInfo[] = [
  { id: 'x', name: 'X', live: true, description: 'Search via X’s official API (last 7 days). Without a token, add posts by link on any brand’s Live feed.',
    blocker: (env) => (env.xBearerToken ? null : 'Needs an X API bearer token (X_BEARER_TOKEN) from developer.x.com') },
  { id: 'hn', name: 'Hacker News', live: true, description: 'Stories and comments from the public Algolia API.', blocker: () => null },
  { id: 'mastodon', name: 'Mastodon', live: true, description: 'Public hashtag timelines on mastodon.social, one per keyword.', blocker: () => null },
  { id: 'lemmy', name: 'Lemmy', live: true, description: 'Newest posts from lemmy.world’s public search.', blocker: () => null },
  { id: 'fixtures', name: 'Demo posts', live: false, description: 'The labelled sample posts that seeded the first evals.', blocker: () => null },
];

export const sourceInfo = (id: string) => SOURCES.find((s) => s.id === id);

async function fetchSource(source: SourceId, client: ClientConfig, env: Env): Promise<Post[]> {
  switch (source) {
    case 'hn': return fetchHn(client.keywords);
    case 'mastodon': return fetchMastodon(client.keywords);
    case 'lemmy': return fetchLemmy(client.keywords);
    case 'x': return fetchX(client.keywords, env.xBearerToken!);
    case 'fixtures': return loadFixturePosts(client.id);
  }
}

export interface SourceResult {
  source: SourceId;
  fetched: number;
  kept: number;
  added: number;
  error?: string;
}

/**
 * Pulls from one source and stores posts that mention a keyword. Live sources are noisy
 * (Lemmy search matches loosely, Mastodon language tags are often wrong), so a keyword and language
 * gate keeps junk away from the model.
 */
export async function ingest(scope: ClientScope, client: ClientConfig, source: IngestSource, env: Env): Promise<SourceResult> {
  const blocker = sourceInfo(source)?.blocker(env);
  if (blocker) return { source, fetched: 0, kept: 0, added: 0, error: blocker };
  try {
    const posts = await fetchSource(source, client, env);
    const kept = source === 'fixtures' ? posts : posts.filter((p) => mentionsAny(p.text, client.keywords) && looksEnglish(p.text));
    const before = scope.countPosts();
    scope.transaction(() => kept.forEach((p) => scope.upsertPost(p)));
    return { source, fetched: posts.length, kept: kept.length, added: scope.countPosts() - before };
  } catch (e) {
    return { source, fetched: 0, kept: 0, added: 0, error: (e as Error).message };
  }
}
