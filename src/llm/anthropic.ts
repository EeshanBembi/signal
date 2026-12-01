import Anthropic from '@anthropic-ai/sdk';
import { LlmRefusal, type CompleteOptions, type Llm } from './types.js';

export class AnthropicLlm implements Llm {
  private client = new Anthropic();
  constructor(readonly name: string) {}

  async complete(prompt: string, opts: CompleteOptions = {}): Promise<string> {
    const response = await this.client.messages.create({
      model: this.name,
      max_tokens: opts.maxTokens ?? 4000,
      output_config: { effort: 'low' },
      ...(opts.system ? { system: opts.system } : {}),
      messages: [{ role: 'user', content: prompt }],
    });
    if (response.stop_reason === 'refusal') throw new LlmRefusal(`${this.name} declined the request`);
    return response.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('');
  }
}
