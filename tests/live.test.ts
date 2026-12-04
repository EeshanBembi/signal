import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { runCycle } from '../src/agent/cycle.js';
import { briefTemplate, parseKeywords, saveClient, slugify } from '../src/clients/store.js';
import { loadClient, type Env } from '../src/config.js';
import { ingest } from '../src/ingest/index.js';
import { lemmyToPost } from '../src/ingest/lemmy.js';
import { statusToPost } from '../src/ingest/mastodon.js';
import { looksEnglish, mentionsAny, stripHtml, toHashtag } from '../src/ingest/text.js';
import { buildXQuery, xToPosts } from '../src/ingest/x.js';
import { embedText, parseXLinks, snowflakeTime } from '../src/ingest/xembed.js';
import { FakeLlm } from '../src/llm/fake.js';
import { webApp } from '../src/review/web.js';
import type { App } from '../src/app.js';
import { client, memDb, post, scope } from './helpers.js';

const env: Env = { dbPath: ':memory:', llm: 'fake', model: 'fake', port: 0, autopilotMinutes: 0 };

describe('live sources', () => {
  it('maps a Mastodon status, dropping reblogs and other languages', () => {
    const s = {
      id: '1', created_at: '2026-12-03T10:00:00Z', url: 'https://mastodon.social/@a/1', uri: 'u', language: 'en',
      content: '<p>Our warehouse robotics pilot taught us that &amp; grasping matters more than speed.</p>', account: { acct: 'a' },
    };
    expect(statusToPost(s, 'https://mastodon.social')).toMatchObject({
      id: 'mastodon:mastodon.social:1', source: 'mastodon', author: 'a@mastodon.social',
      text: 'Our warehouse robotics pilot taught us that & grasping matters more than speed.',
    });
    expect(statusToPost({ ...s, reblog: {} }, 'https://mastodon.social')).toBeNull();
    expect(statusToPost({ ...s, language: 'de' }, 'https://mastodon.social')).toBeNull();
  });

  it('maps a Lemmy post and an X search response', () => {
    const p = lemmyToPost({ post: { id: 7, name: 'Payroll for contractors', body: 'Anyone paying **contractors** abroad monthly?', ap_id: 'https://lemmy.world/post/7', published: '2026-12-03T10:00:00' }, creator: { name: 'b' } }, 'https://lemmy.world');
    expect(p).toMatchObject({ id: 'lemmy:lemmy.world:7', text: 'Payroll for contractors. Anyone paying contractors abroad monthly?', createdAt: '2026-12-03T10:00:00Z' });

    const posts = xToPosts({ data: [{ id: '9', text: 'cobot payload question', created_at: '2026-12-03T10:00:00Z', author_id: 'u1' }], includes: { users: [{ id: 'u1', username: 'robo' }] } });
    expect(posts[0]).toMatchObject({ id: 'x:9', url: 'https://x.com/robo/status/9', author: '@robo' });
    expect(buildXQuery(['robot arm', 'cobot'])).toBe('("robot arm" OR cobot) -is:retweet lang:en');
  });

  it('cleans text and gates on keywords', () => {
    expect(stripHtml('a<br>b &lt;3')).toBe('a b <3');
    expect(toHashtag('Warehouse Robotics')).toBe('warehouserobotics');
    expect(mentionsAny('Our ROBOT ARM jammed', ['robot arm'])).toBe(true);
    expect(mentionsAny('lunch', ['robot arm'])).toBe(false);
    expect(looksEnglish('Mensch und Maschine – ein starkes Team! Aber wie unterstützen kollaborative Roboter Menschen bei ihrer Arbeit?')).toBe(false);
    expect(looksEnglish('Can a cobot with a 3kg payload realistically handle grocery totes in our warehouse?')).toBe(true);
  });

  it('reports X as blocked without a token instead of failing the run', async () => {
    const s = scope(memDb(), 'acme');
    const r = await ingest(s, client({ sources: ['x'] }), 'x', env);
    expect(r.error).toMatch(/X_BEARER_TOKEN/);
    expect(r.added).toBe(0);
  });
});

describe('X by link', () => {
  it('finds post links in pasted text, dedupes them, and reads the embed', () => {
    const links = parseXLinks('see https://twitter.com/robo/status/1866000000000000000?s=20, https://x.com/robo/status/1866000000000000000\nhttps://x.com/a_b/status/42424242424 junk https://x.com/home');
    expect(links.map((l) => l.url)).toEqual(['https://x.com/robo/status/1866000000000000000', 'https://x.com/a_b/status/42424242424']);
    expect(snowflakeTime('1866000000000000000')).toMatch(/^2024-12-/);
    const html = '<blockquote class="twitter-tweet"><p lang="en" dir="ltr">Our cobot &amp; grippers<br><br>thread <a href="https://t.co/abc">pic.twitter.com/abc</a></p>&mdash; Robo (@robo) <a href="https://x.com/robo/status/1">Dec 1, 2024</a></blockquote>';
    expect(embedText(html)).toBe('Our cobot & grippers thread');
  });
});

describe('cycle', () => {
  it('records a pipeline run with per-source results, and runs stay per client', async () => {
    const db = memDb();
    const a = scope(db, 'acme');
    a.upsertPost(post('p1'));
    const llm = new FakeLlm(() => '{"score":0.1,"relevance":0.2,"confidence":0.9,"reasons":["meh"],"risks":[],"citedChunkIds":[]}');
    const run = await runCycle(a, client({ sources: ['x'] }), env, llm, { trigger: 'manual' });
    expect(run).toMatchObject({ trigger: 'manual', ranked: 1, skipped: 1 });
    expect(run.sources[0]).toMatchObject({ source: 'x' });
    expect(run.errors[0]).toMatch(/X_BEARER_TOKEN/);
    expect(a.feed()[0]).toMatchObject({ status: 'skipped' });
    expect(scope(db, 'other').listPipelineRuns()).toEqual([]);
    expect(scope(db, 'other').feed()).toEqual([]);
  });
});

describe('client store', () => {
  it('writes a valid brand that loads back, and refuses duplicates', () => {
    const root = mkdtempSync(join(tmpdir(), 'signal-'));
    const keywords = parseKeywords('robot arm, cobot\ncobot');
    expect(keywords).toEqual(['robot arm', 'cobot']);
    const id = slugify('Kite Arms Inc.');
    expect(id).toBe('kite-arms-inc');
    const brief = briefTemplate('Kite Arms', 'We make arms.', keywords);
    saveClient({ id, name: 'Kite Arms', description: 'We make arms.', keywords, sources: ['hn'], thresholds: { surface: 0.6, minConfidence: 0.5, maxRejectRate: 0.6, riskFloor: 0.25 } }, brief, { root, create: true });
    const loaded = loadClient(id, root);
    expect(loaded).toMatchObject({ name: 'Kite Arms', keywords, sources: ['hn'] });
    expect(readFileSync(join(root, 'clients', id, 'brief.md'), 'utf8')).toContain('## Topics to avoid');
    expect(() => saveClient({ ...loaded }, brief, { root, create: true })).toThrow(/already exists/);
  });
});

describe('product pages', () => {
  function makeApp(): App {
    const db = memDb();
    const cfg = client();
    return { env, db, clients: new Map([[cfg.id, cfg]]), client: (id) => {
      if (id !== cfg.id) throw new Error(`Unknown client "${id}"`);
      return { config: cfg, scope: scope(db, id) };
    } };
  }

  it('renders every page, escaped, and 404s an unknown brand', async () => {
    const app = makeApp();
    app.client('acme').scope.upsertPost(post('p1', '<img src=x onerror=alert(1)> robot arm news'));
    const web = webApp(app);
    for (const path of ['/', '/sources', '/new', '/c/acme', '/c/acme/feed', '/c/acme/insights', '/c/acme/evals', '/c/acme/settings']) {
      const res = await web.request(path);
      expect(res.status, path).toBe(200);
      expect(await res.text(), path).not.toContain('<img src=x');
    }
    expect((await web.request('/c/acme/feed')).status).toBe(200);
    expect(await (await web.request('/c/acme/feed')).text()).toContain('Waiting to be ranked');
    expect((await web.request('/c/nope')).status).toBe(404);
  });
});
