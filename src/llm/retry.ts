import { LlmRefusal, type CompleteOptions, type Llm } from './types.js';

/** Retries transient provider failures (timeouts, 5xx, rate limits) with exponential backoff. */
export class RetryingLlm implements Llm {
  constructor(private inner: Llm, private retries = 2, private baseDelayMs = 2000) {}

  get name(): string {
    return this.inner.name;
  }

  async complete(prompt: string, opts?: CompleteOptions): Promise<string> {
    for (let attempt = 0; ; attempt++) {
      try {
        return await this.inner.complete(prompt, opts);
      } catch (e) {
        if (e instanceof LlmRefusal || attempt >= this.retries) throw e;
        await new Promise((r) => setTimeout(r, this.baseDelayMs * 2 ** attempt));
      }
    }
  }
}
