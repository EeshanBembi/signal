import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { ROOT } from '../config.js';
import type { ClientScope } from '../db/scoped.js';
import { REJECT_REASONS, type RankResult } from '../types.js';
import { recordDecision } from './record.js';

const LabelSchema = z.object({
  postId: z.string(),
  verdict: z.enum(['approved', 'rejected', 'edited']),
  reason: z.enum(REJECT_REASONS).optional(),
  editedText: z.string().optional(),
});

/**
 * Imports historical reviewer decisions so a new client starts with an eval set.
 * Each label becomes a placeholder recommendation (model "seed") plus a decision.
 */
export function seedLabels(scope: ClientScope, root = ROOT): number {
  const path = join(root, 'fixtures', 'labels', `${scope.clientId}.json`);
  if (!existsSync(path)) return 0;
  const labels = z.array(LabelSchema).parse(JSON.parse(readFileSync(path, 'utf8')));
  let n = 0;
  for (const label of labels) {
    if (!scope.getPost(label.postId)) throw new Error(`Label for ${label.postId}, but that post was not ingested for ${scope.clientId}`);
    const existing = scope.getRecommendationByPost(label.postId);
    const rank: RankResult = {
      postId: label.postId, score: 0, confidence: 0, reasons: [], risks: [], citedChunkIds: [],
      decision: 'surface', model: 'seed', promptVersion: 'seed', latencyMs: 0,
    };
    const rec = existing ?? scope.saveRecommendation({ postId: label.postId, rank, angles: [], status: 'pending' });
    recordDecision(scope, {
      id: `seed:${scope.clientId}:${label.postId}`, recommendationId: rec.id, reviewer: 'seed',
      verdict: label.verdict, reason: label.reason, editedText: label.editedText, channel: 'seed',
    });
    n++;
  }
  return n;
}
