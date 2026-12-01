import { z } from 'zod';
import type { ClientConfig } from '../config.js';
import { completeJson } from '../llm/json.js';
import type { Llm } from '../llm/types.js';
import type { Angle, Post } from '../types.js';
import { checkClaims } from './claims.js';
import { BriefContext, renderChunks } from './context.js';

export const RECOMMEND_PROMPT_VERSION = 'recommend-v1';

const AnglesSchema = z.object({
  angles: z.array(z.object({
    title: z.string().min(1),
    draft: z.string().min(1),
    claims: z.array(z.object({ text: z.string(), sourceChunkId: z.string().nullable() })),
  })).min(1).max(3),
});

const SYSTEM = `You draft replies for a brand's social team. A human reviews every draft before anything is posted.
Write in the brand's voice from its brief. Only state facts the brief gives you. Answer with one JSON object.`;

export async function recommendAngles(
  llm: Llm, client: ClientConfig, brief: BriefContext, post: Post,
): Promise<Angle[]> {
  const factChunks = brief.chunks.filter((c) => /facts/i.test(c.heading));
  const context = [...brief.forPost(post.text), ...factChunks].filter((c, i, all) => all.findIndex((x) => x.id === c.id) === i);
  const prompt = `Brand: ${client.name}

Brief sections you may use:
${renderChunks(context)}

Post to reply to (by ${post.author}):
"""
${post.text}
"""

Write 2 or 3 distinct reply angles. Each draft is at most 280 characters, one idea, useful even to someone who never buys from ${client.name}.
For every factual claim in a draft (numbers, prices, product capabilities), list it with the id of the brief section that states it, or null if none does.

Return exactly: {"angles": [{"title": string, "draft": string, "claims": [{"text": string, "sourceChunkId": string | null}]}]}`;

  const { value } = await completeJson(llm, prompt, AnglesSchema, { system: SYSTEM, maxTokens: 3000 });
  return value.angles.map((a) => ({
    title: a.title,
    draft: a.draft.slice(0, 280),
    claims: checkClaims(a.draft, a.claims, brief.chunks),
  }));
}
