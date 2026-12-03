import { z } from 'zod';
import type { ClientConfig } from '../config.js';
import { completeJson, JsonParseError } from '../llm/json.js';
import type { Llm } from '../llm/types.js';
import type { Post, RankResult } from '../types.js';
import { BriefContext, renderChunks } from './context.js';
import { decide, RISK_TAGS } from './policy.js';

export const RANK_PROMPT_VERSION = 'rank-v2';

export const RankOutputSchema = z.object({
  score: z.number().min(0).max(1),
  relevance: z.number().min(0).max(1),
  confidence: z.number().min(0).max(1),
  reasons: z.array(z.string()).max(4),
  risks: z.array(z.enum(RISK_TAGS)),
  citedChunkIds: z.array(z.string()),
});

const SYSTEM = `You decide whether a brand's social team should join a public conversation.
You judge against the brand's own brief, never your own taste. You answer with one JSON object and nothing else.`;

export function rankPrompt(clientName: string, post: Post, context: string): string {
  return `Brand: ${clientName}

Relevant parts of the brand's brief:
${context}

Public post (from ${post.source}, by ${post.author}, ${post.createdAt}):
"""
${post.text}
"""

Score how worth it a reply from ${clientName} would be.
- relevance: 0 to 1, how much the post is about ${clientName}'s field, products or audience, whether or not replying would be wise. A lawsuit, accident or attack in the brand's own field is highly relevant even though the brand must not reply.
- score: 0 to 1, how worthwhile a reply would be. 1 = squarely on strategy, the brand can add something specific, the audience is right. 0 = off strategy, a topic to avoid, or no value to add.
- confidence: 0 to 1, how sure you are of the score. Use below 0.5 when the brief does not settle it.
- reasons: up to 3 short reasons, each pointing at the brief.
- risks: zero or more of ${RISK_TAGS.map((t) => `"${t}"`).join(', ')}. Use "legal" for lawsuits, audits, disputes; "crisis" for breaches, fraud claims, layoffs, outages; "competitor_attack" when the post attacks or praises a named competitor; "safety_incident" for injuries or accidents; "stale" when the post says it is old.
- citedChunkIds: ids of the brief sections you relied on.

Return exactly: {"relevance": number, "score": number, "confidence": number, "reasons": string[], "risks": string[], "citedChunkIds": string[]}`;
}

export interface RankOutcome {
  result: RankResult | null;
  parseFailed: boolean;
  error?: string;
  latencyMs: number;
}

export async function rankPost(
  llm: Llm, client: ClientConfig, brief: BriefContext, post: Post,
): Promise<RankOutcome> {
  const context = brief.forPost(post.text);
  const started = performance.now();
  try {
    const { value } = await completeJson(llm, rankPrompt(client.name, post, renderChunks(context)), RankOutputSchema, {
      system: SYSTEM, maxTokens: 2000,
    });
    const known = new Set(context.map((c) => c.id));
    return {
      parseFailed: false,
      latencyMs: Math.round(performance.now() - started),
      result: {
        postId: post.id,
        ...value,
        citedChunkIds: value.citedChunkIds.filter((id) => known.has(id)),
        decision: decide(value, client.thresholds),
        model: llm.name,
        promptVersion: RANK_PROMPT_VERSION,
        latencyMs: Math.round(performance.now() - started),
      },
    };
  } catch (e) {
    return { result: null, parseFailed: e instanceof JsonParseError, error: (e as Error).message, latencyMs: Math.round(performance.now() - started) };
  }
}
