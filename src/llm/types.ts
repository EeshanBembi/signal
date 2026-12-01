export interface CompleteOptions {
  system?: string;
  maxTokens?: number;
}

export interface Llm {
  readonly name: string;
  complete(prompt: string, opts?: CompleteOptions): Promise<string>;
}

export class LlmRefusal extends Error {}
