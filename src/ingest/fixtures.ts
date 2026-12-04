import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { ROOT } from '../config.js';
import type { Post } from '../types.js';

export const PostSchema = z.object({
  id: z.string(), source: z.enum(['hn', 'fixture', 'bluesky', 'mastodon', 'lemmy', 'x']), url: z.string(),
  author: z.string(), text: z.string(), createdAt: z.string(),
});

export function loadFixturePosts(clientId: string, root = ROOT): Post[] {
  const path = join(root, 'fixtures', 'posts', `${clientId}.json`);
  if (!existsSync(path)) return [];
  return z.array(PostSchema).parse(JSON.parse(readFileSync(path, 'utf8')));
}
