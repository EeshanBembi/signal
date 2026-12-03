import type { Env } from '../config.js';
import { AnthropicLlm } from './anthropic.js';
import { FakeLlm } from './fake.js';
import { OpenAiCompatLlm } from './openaiCompat.js';
import { OpencodeLlm } from './opencode.js';
import { RetryingLlm } from './retry.js';
import type { Llm } from './types.js';

export function makeLlm(env: Pick<Env, 'llm' | 'model' | 'openaiBaseUrl' | 'openaiApiKey'>): Llm {
  const llm = makeProvider(env);
  return env.llm === 'fake' ? llm : new RetryingLlm(llm);
}

function makeProvider(env: Pick<Env, 'llm' | 'model' | 'openaiBaseUrl' | 'openaiApiKey'>): Llm {
  switch (env.llm) {
    case 'anthropic':
      return new AnthropicLlm(env.model);
    case 'opencode':
      return new OpencodeLlm(env.model, 60_000);
    case 'openai':
      if (!env.openaiBaseUrl || !env.openaiApiKey) throw new Error('SIGNAL_LLM=openai needs OPENAI_BASE_URL and OPENAI_API_KEY');
      return new OpenAiCompatLlm(env.model, env.openaiBaseUrl, env.openaiApiKey);
    case 'fake':
      return new FakeLlm(() => '{"score":0,"relevance":0,"confidence":1,"reasons":[],"risks":[],"citedChunkIds":[]}');
  }
}

export type { Llm } from './types.js';
