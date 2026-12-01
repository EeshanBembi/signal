import type { ClientConfig } from '../config.js';
import type { ClientScope } from '../db/scoped.js';
import { loadFixturePosts } from './fixtures.js';
import { fetchHn } from './hn.js';

export type IngestSource = 'hn' | 'fixtures';

export async function ingest(scope: ClientScope, client: ClientConfig, source: IngestSource): Promise<number> {
  const posts = source === 'hn' ? await fetchHn(client.keywords) : loadFixturePosts(client.id);
  scope.transaction(() => posts.forEach((p) => scope.upsertPost(p)));
  return posts.length;
}
