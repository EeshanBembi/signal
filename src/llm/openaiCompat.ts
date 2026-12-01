import { z } from 'zod';
import type { CompleteOptions, Llm } from './types.js';

const ResponseSchema = z.object({
  choices: z.array(z.object({ message: z.object({ content: z.string().nullable() }) })).min(1),
});

export class OpenAiCompatLlm implements Llm {
  constructor(readonly name: string, private baseUrl: string, private apiKey: string) {}

  async complete(prompt: string, opts: CompleteOptions = {}): Promise<string> {
    const messages = [
      ...(opts.system ? [{ role: 'system', content: opts.system }] : []),
      { role: 'user', content: prompt },
    ];
    const res = await fetch(`${this.baseUrl.replace(/\/$/, '')}/chat/completions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${this.apiKey}` },
      body: JSON.stringify({ model: this.name, messages, max_tokens: opts.maxTokens ?? 4000 }),
    });
    if (!res.ok) throw new Error(`${this.name}: HTTP ${res.status} ${await res.text()}`);
    return ResponseSchema.parse(await res.json()).choices[0]!.message.content ?? '';
  }
}
