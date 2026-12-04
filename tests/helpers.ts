import { openDb } from '../src/db/index.js';
import { scope } from '../src/db/scoped.js';
import type { ClientConfig } from '../src/config.js';
import type { Post, RankResult } from '../src/types.js';

export const memDb = () => openDb(':memory:');

export const post = (id: string, text = `post ${id} about robot grasping`): Post => ({
  id, source: 'fixture', url: `https://example.com/${id}`, author: 'someone', text, createdAt: '2026-11-20T10:00:00Z',
});

export const rank = (postId: string, over: Partial<RankResult> = {}): RankResult => ({
  postId, score: 0.8, confidence: 0.9, reasons: ['on strategy'], risks: [], citedChunkIds: [],
  decision: 'surface', model: 'fake', promptVersion: 'rank-v1', latencyMs: 1, ...over,
});

export const client = (over: Partial<ClientConfig> = {}): ClientConfig => ({
  id: 'acme', name: 'Acme Arms', description: '', keywords: ['robot arm'], sources: ['fixtures'],
  thresholds: { surface: 0.6, minConfidence: 0.5, maxRejectRate: 0.6, riskFloor: 0.25 },
  brief: `# Acme brief

## Who we are
Acme makes the Falcon robot arm.

## Voice
Plain and technical.

## Facts we can state
- Falcon payload is 3 kg.
- Falcon costs $14,900.

## Topics to join
Robot grasping, suction grippers, ROS 2 migration.

## Topics to avoid
Lawsuits, injuries, politics.
`,
  ...over,
});

export { scope };
