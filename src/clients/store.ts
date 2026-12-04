import { mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { ClientConfigSchema, ROOT, type ClientConfig } from '../config.js';

export const slugify = (name: string) =>
  name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);

/** Splits "a, b\nc" into trimmed, de-duplicated keywords. */
export const parseKeywords = (raw: string) =>
  [...new Set(raw.split(/[,\n]/).map((k) => k.trim()).filter(Boolean))];

/** A starting brief with the sections the ranker always reads. The brand edits it from there. */
export function briefTemplate(name: string, description: string, keywords: string[]): string {
  return `# ${name} — engagement brief

## Who we are
${description || `${name} — describe what you make and who it's for.`}

## What we want from engagement
Be the most useful voice in conversations about ${keywords.slice(0, 3).join(', ') || 'our field'}. Earn attention by
helping, not pitching. A good reply teaches something specific or shares a real number.

## Audience
Who we want to reach, and who we don't.

## Voice
Plain, specific, generous. One idea per reply. No emojis, no "great question". Never mock a competitor.

## Facts we can state
- Add facts the team may quote: prices, specs, results. Drafts may only use figures listed here.

## Topics to join
${keywords.join(', ')}

## Topics to avoid
Politics, lawsuits, layoffs, anything about competitors' failures. Escalate to a person if a post mentions
an accident, a legal dispute, or attacks a named competitor.
`;
}

/** Validates and writes clients/<id>/client.json and brief.md. Returns the stored config. */
export function saveClient(input: Omit<ClientConfig, 'brief'>, brief: string, opts: { root?: string; create?: boolean } = {}): ClientConfig {
  const config = ClientConfigSchema.parse(input);
  if (!brief.includes('## ')) throw new Error('The brief needs at least one "## " section');
  const dir = join(opts.root ?? ROOT, 'clients', config.id);
  if (opts.create && existsSync(dir)) throw new Error(`A brand with id "${config.id}" already exists`);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'client.json'), `${JSON.stringify(config, null, 2)}\n`);
  writeFileSync(join(dir, 'brief.md'), brief.endsWith('\n') ? brief : `${brief}\n`);
  return { ...config, brief };
}
