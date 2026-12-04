import { describe, expect, it } from 'vitest';
import { webApp } from '../src/review/web.js';
import type { App } from '../src/app.js';
import { client, memDb, post, rank, scope } from './helpers.js';

function makeApp(): App {
  const db = memDb();
  const cfg = client();
  return {
    env: { dbPath: ':memory:', llm: 'fake', model: 'fake', port: 0, autopilotMinutes: 0 }, db,
    clients: new Map([[cfg.id, cfg]]),
    client: (id) => ({ config: cfg, scope: scope(db, id) }),
  };
}

describe('web review', () => {
  it('shows a pending recommendation, escaped, and records an edit as an eval case', async () => {
    const app = makeApp();
    const s = app.client('acme').scope;
    s.upsertPost(post('p1', '<script>alert(1)</script> suction help?'));
    const rec = s.saveRecommendation({
      postId: 'p1', rank: rank('p1'), status: 'pending',
      angles: [{ title: 'Share data', draft: 'We see this too.', claims: [] }],
    });
    const web = webApp(app);
    const page = await (await web.request('/c/acme')).text();
    expect(page).toContain('&lt;script&gt;');
    expect(page).not.toContain('<script>alert');

    const body = new URLSearchParams({ verdict: 'approved', text: 'We see this too, mostly on polybags.', original: 'We see this too.', angle: '0' });
    const res = await web.request(`/c/acme/r/${rec.id}`, { method: 'POST', body, headers: { 'content-type': 'application/x-www-form-urlencoded' } });
    expect(res.status).toBe(302);
    expect(s.getRecommendation(rec.id)!.status).toBe('edited');
    expect(s.listEvalCases()[0]).toMatchObject({ expected: 'surface', goldDraft: 'We see this too, mostly on polybags.' });
  });
});

describe('client script', () => {
  it('parses', async () => {
    const { layout } = await import('../src/review/html.js');
    const html = layout({ title: 't', clients: [], body: '' });
    const js = html.split('<script>')[1]!.split('</script>')[0]!;
    expect(() => new Function(js)).not.toThrow();
  });
});
