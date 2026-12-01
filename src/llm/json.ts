import type { z } from 'zod';
import type { CompleteOptions, Llm } from './types.js';

export class JsonParseError extends Error {}

function firstJsonObject(text: string): string {
  const unfenced = text.replace(/```(?:json)?/gi, '');
  const start = unfenced.indexOf('{');
  if (start === -1) throw new JsonParseError('no JSON object in model output');
  let depth = 0;
  let inString = false;
  for (let i = start; i < unfenced.length; i++) {
    const ch = unfenced[i];
    if (inString) {
      if (ch === '\\') i++;
      else if (ch === '"') inString = false;
    } else if (ch === '"') inString = true;
    else if (ch === '{') depth++;
    else if (ch === '}' && --depth === 0) return unfenced.slice(start, i + 1);
  }
  throw new JsonParseError('unterminated JSON object in model output');
}

export function parseJson<T>(text: string, schema: z.ZodType<T>): T {
  let raw: unknown;
  try {
    raw = JSON.parse(firstJsonObject(text));
  } catch (e) {
    throw e instanceof JsonParseError ? e : new JsonParseError(`invalid JSON: ${(e as Error).message}`);
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) throw new JsonParseError(`schema mismatch: ${parsed.error.message}`);
  return parsed.data;
}

export interface JsonResult<T> {
  value: T;
  attempts: number;
}

/** Asks for JSON, validates it, and gives the model one chance to repair invalid output. */
export async function completeJson<T>(
  llm: Llm, prompt: string, schema: z.ZodType<T>, opts?: CompleteOptions,
): Promise<JsonResult<T>> {
  const first = await llm.complete(prompt, opts);
  try {
    return { value: parseJson(first, schema), attempts: 1 };
  } catch (e) {
    if (!(e instanceof JsonParseError)) throw e;
    const repair = `${prompt}\n\nYour previous answer was:\n${first}\n\nIt was rejected: ${e.message}\nReturn only the corrected JSON object.`;
    return { value: parseJson(await llm.complete(repair, opts), schema), attempts: 2 };
  }
}
