import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';

export const ThresholdsSchema = z.object({
  surface: z.number().min(0).max(1).default(0.6),
  minConfidence: z.number().min(0).max(1).default(0.5),
  maxRejectRate: z.number().min(0).max(1).default(0.6),
  riskFloor: z.number().min(0).max(1).default(0.25),
});

export const SourceIdSchema = z.enum(['x', 'hn', 'mastodon', 'lemmy', 'fixtures']);
export type SourceId = z.infer<typeof SourceIdSchema>;

export const ClientConfigSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/),
  name: z.string().min(1),
  keywords: z.array(z.string()).min(1),
  description: z.string().default(''),
  sources: z.array(SourceIdSchema).default(['fixtures']),
  thresholds: ThresholdsSchema.default({ surface: 0.6, minConfidence: 0.5, maxRejectRate: 0.6, riskFloor: 0.25 }),
});

export type ClientConfig = z.infer<typeof ClientConfigSchema> & { brief: string };
export type Thresholds = z.infer<typeof ThresholdsSchema>;

export const ROOT = process.env.SIGNAL_ROOT ?? process.cwd();

export function loadClient(id: string, root = ROOT): ClientConfig {
  const dir = join(root, 'clients', id);
  if (!existsSync(dir)) throw new Error(`Unknown client "${id}" (no ${dir})`);
  const raw = JSON.parse(readFileSync(join(dir, 'client.json'), 'utf8'));
  const config = ClientConfigSchema.parse(raw);
  if (config.id !== id) throw new Error(`client.json id "${config.id}" does not match folder "${id}"`);
  return { ...config, brief: readFileSync(join(dir, 'brief.md'), 'utf8') };
}

export function listClientIds(root = ROOT): string[] {
  const dir = join(root, 'clients');
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && existsSync(join(dir, d.name, 'client.json')))
    .map((d) => d.name)
    .sort();
}

export type LlmProvider = 'anthropic' | 'opencode' | 'openai' | 'fake';

export interface Env {
  dbPath: string;
  llm: LlmProvider;
  model: string;
  openaiBaseUrl?: string;
  openaiApiKey?: string;
  slackBotToken?: string;
  slackAppToken?: string;
  slackChannel?: string;
  xBearerToken?: string;
  port: number;
  /** Minutes between automatic ingest-and-rank cycles; 0 turns autopilot off. */
  autopilotMinutes: number;
  /** Public demo: pages render, but nothing can be approved, run or edited. */
  readOnly?: boolean;
}

const DEFAULT_MODELS: Record<LlmProvider, string> = {
  anthropic: 'claude-opus-5-5',
  opencode: 'opencode-go/kimi-k3.1-pro',
  openai: 'gpt-5.4-mini',
  fake: 'fake',
};

export function readEnv(env: NodeJS.ProcessEnv = process.env): Env {
  const llm = z.enum(['anthropic', 'opencode', 'openai', 'fake']).parse(
    env.SIGNAL_LLM ?? (env.ANTHROPIC_API_KEY ? 'anthropic' : 'opencode'),
  );
  return {
    dbPath: env.SIGNAL_DB ?? join(ROOT, 'signal.db'),
    llm,
    model: env.SIGNAL_MODEL ?? DEFAULT_MODELS[llm],
    openaiBaseUrl: env.OPENAI_BASE_URL,
    openaiApiKey: env.OPENAI_API_KEY,
    slackBotToken: env.SLACK_BOT_TOKEN,
    slackAppToken: env.SLACK_APP_TOKEN,
    slackChannel: env.SLACK_CHANNEL,
    xBearerToken: env.X_BEARER_TOKEN || undefined,
    port: Number(env.SIGNAL_PORT ?? 4321),
    autopilotMinutes: Number(env.SIGNAL_AUTOPILOT_MINUTES ?? 0),
    readOnly: env.SIGNAL_READONLY === '1',
  };
}
