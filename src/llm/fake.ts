import type { CompleteOptions, Llm } from './types.js';

export class FakeLlm implements Llm {
  readonly calls: { prompt: string; opts?: CompleteOptions }[] = [];
  constructor(private respond: (prompt: string, callIndex: number) => string, readonly name = 'fake') {}

  async complete(prompt: string, opts?: CompleteOptions): Promise<string> {
    this.calls.push({ prompt, opts });
    return this.respond(prompt, this.calls.length - 1);
  }
}
