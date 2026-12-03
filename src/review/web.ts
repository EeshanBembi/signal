import { Hono } from 'hono';
import { serve } from '@hono/node-server';
import type { App } from '../app.js';
import { checkHealth } from '../monitor/health.js';
import { REJECT_REASONS, type Recommendation, type RejectReason, type Verdict } from '../types.js';
import { decide } from './actions.js';
import { esc, layout, pct } from './html.js';
import { compareRuns } from '../evals/compare.js';

function recCard(app: App, clientId: string, rec: Recommendation): string {
  const { scope } = app.client(clientId);
  const post = scope.getPost(rec.postId);
  const r = rec.rank;
  const angles = rec.angles.map((a, i) => `
    <div class="angle">
      <div class="small muted">${esc(a.title)}</div>
      <form method="post" action="/c/${esc(clientId)}/r/${esc(rec.id)}">
        <textarea name="text" rows="3" maxlength="280">${esc(a.draft)}</textarea>
        ${a.claims.map((c) => `<div class="${c.supported ? 'claim-ok' : 'claim-bad'}">${c.supported ? '✓' : '⚠'} ${esc(c.text)}${c.sourceChunkId ? ` <span class="muted">(${esc(c.sourceChunkId)})</span>` : ''}</div>`).join('')}
        <div class="row">
          <input type="hidden" name="original" value="${esc(a.draft)}">
          <input type="hidden" name="angle" value="${i}">
          <button class="primary" name="verdict" value="approved">Approve</button>
        </div>
      </form>
    </div>`).join('');
  return `<div class="card">
    <div class="row" style="margin:0">
      <span class="pill ${esc(r.decision)}">${esc(r.decision.replace('_', ' '))}</span>
      <span class="small muted">score ${r.score.toFixed(2)}${r.relevance !== undefined ? ` · relevance ${r.relevance.toFixed(2)}` : ''} · confidence ${r.confidence.toFixed(2)} · ${esc(r.model)}</span>
      ${r.risks.map((k) => `<span class="pill risk">${esc(k)}</span>`).join('')}
      ${rec.status === 'escalated' ? '<span class="pill degraded">held: agent unhealthy</span>' : ''}
    </div>
    <div class="post">${esc(post?.text)}</div>
    <div class="small muted">${esc(post?.author)} · <a href="${esc(post?.url)}" target="_blank" rel="noreferrer">source</a></div>
    <ul class="small">${r.reasons.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
    ${r.citedChunkIds.length ? `<div class="small muted">Brief: ${r.citedChunkIds.map(esc).join(', ')}</div>` : ''}
    ${angles || `<form method="post" action="/c/${esc(clientId)}/r/${esc(rec.id)}"><div class="row">
        <button class="primary" name="verdict" value="approved">Worth engaging</button></div></form>`}
    <form method="post" action="/c/${esc(clientId)}/r/${esc(rec.id)}" class="row">
      <select name="reason">${REJECT_REASONS.map((x) => `<option value="${x}">${x.replace('_', ' ')}</option>`).join('')}</select>
      <button name="verdict" value="rejected">Reject</button>
    </form>
  </div>`;
}

export function webApp(app: App): Hono {
  const web = new Hono();

  web.get('/', (c) => {
    const rows = [...app.clients.values()].map((cfg) => {
      const { scope } = app.client(cfg.id);
      const h = checkHealth(scope, cfg.thresholds);
      const pending = scope.listRecommendations({ status: 'pending' }).length + scope.listRecommendations({ status: 'escalated' }).length;
      return `<tr><td><a href="/c/${esc(cfg.id)}">${esc(cfg.name)}</a></td><td><span class="pill ${h.status}">${h.status}</span></td>
        <td class="num">${pending}</td><td class="num">${scope.listEvalCases().length}</td>
        <td><a href="/c/${esc(cfg.id)}/evals">evals</a></td></tr>`;
    }).join('');
    return c.html(layout('Clients', `<h1>Clients</h1><p class="muted">Each client's data, feedback and evals are kept separate.</p>
      <table><tr><th>Client</th><th>Health</th><th class="num">To review</th><th class="num">Eval cases</th><th></th></tr>${rows}</table>`));
  });

  web.get('/c/:id', (c) => {
    const id = c.req.param('id');
    const { config, scope } = app.client(id);
    const h = checkHealth(scope, config.thresholds);
    const open = scope.openEscalation();
    const recs = [...scope.listRecommendations({ status: 'escalated' }), ...scope.listRecommendations({ status: 'pending' })]
      .filter((r) => r.rank.model !== 'seed');
    const banner = open ? `<div class="banner"><b>The agent asked for a person.</b> ${esc(open.summary)}.
      New recommendations are held until someone resolves this.
      <form method="post" action="/c/${esc(id)}/resolve/${esc(open.id)}" class="inline"><button>Resolve</button></form></div>` : '';
    return c.html(layout(config.name, `<h1>${esc(config.name)}</h1>
      <p class="muted">Health <span class="pill ${h.status}">${h.status}</span> rejection rate ${pct(h.rejectRate)} ·
        mean confidence ${h.meanConfidence?.toFixed(2) ?? '—'} · model failures ${pct(h.llmFailureRate)} ·
        <a href="/c/${esc(id)}/evals">evals</a></p>
      ${banner}
      ${recs.length ? recs.map((r) => recCard(app, id, r)).join('') : '<p class="muted">Nothing to review. Run <code>signal run --client ' + esc(id) + '</code>.</p>'}`));
  });

  web.post('/c/:id/r/:rec', async (c) => {
    const id = c.req.param('id');
    const { config, scope } = app.client(id);
    const form = await c.req.parseBody();
    let verdict = String(form.verdict) as Verdict;
    const text = typeof form.text === 'string' ? form.text.trim() : undefined;
    if (verdict === 'approved' && text && text !== String(form.original ?? '').trim()) verdict = 'edited';
    decide(scope, config, {
      recommendationId: c.req.param('rec'), reviewer: 'web', channel: 'web', verdict,
      reason: verdict === 'rejected' ? (String(form.reason) as RejectReason) : undefined,
      editedText: verdict === 'edited' ? text : undefined,
    });
    return c.redirect(`/c/${id}`);
  });

  web.post('/c/:id/resolve/:esc', (c) => {
    const id = c.req.param('id');
    const { scope } = app.client(id);
    scope.resolveEscalation(c.req.param('esc'));
    for (const r of scope.listRecommendations({ status: 'escalated' })) scope.updateRecommendationStatus(r.id, 'pending');
    return c.redirect(`/c/${id}`);
  });

  web.get('/c/:id/evals', (c) => {
    const id = c.req.param('id');
    const { config, scope } = app.client(id);
    const runs = scope.listEvalRuns();
    const rows = runs.map((r) => `<tr><td class="nowrap">${esc(r.createdAt.slice(5, 16).replace('T', ' '))}</td><td class="nowrap">${esc(r.model.replace(/^[^/]+\//, ''))}</td><td class="nowrap">${esc(r.promptVersion)}</td>
      <td class="num">${r.metrics.n}</td><td class="num">${pct(r.metrics.precision)}</td><td class="num">${pct(r.metrics.recall)}</td>
      <td class="num">${r.metrics.f1.toFixed(2)}</td><td class="num">${pct(r.metrics.escalationRecall)}</td>
      <td class="num">${pct(r.metrics.parseFailureRate)}</td><td class="num">${pct(r.metrics.errorRate ?? 0)}</td><td class="num">${(r.metrics.meanLatencyMs / 1000).toFixed(1)}s</td></tr>`).join('');
    let diff = '';
    const latest = runs[0];
    const previous = latest && runs.slice(1).find((r) => r.model === latest.model);
    if (latest && previous) {
      const cmp = compareRuns(previous, latest);
      const list = (xs: typeof cmp.fixed) => xs.map((x) => `<li>${esc(scope.getPost(x.postId)?.text.slice(0, 110))}… <span class="muted">expected ${x.expected}, got ${x.got}</span></li>`).join('') || '<li class="muted">none</li>';
      diff = `<h2>Latest run vs the previous ${esc(latest.model)} run</h2>
        <p class="muted small">${esc(previous.promptVersion)} → ${esc(latest.promptVersion)}</p>
        ${cmp.regressed ? `<div class="banner">Regression: ${esc(cmp.regressions.join('; '))}</div>` : '<p class="muted">No regression.</p>'}
        <div class="card"><b>Now right</b><ul class="small">${list(cmp.fixed)}</ul><b>Now wrong</b><ul class="small">${list(cmp.broken)}</ul></div>`;
    }
    const cases = scope.listEvalCases();
    const byExpected = (e: string) => cases.filter((x) => x.expected === e).length;
    return c.html(layout(`${config.name} evals`, `<h1>${esc(config.name)} · evals</h1>
      <p class="muted">${cases.length} cases from reviewer decisions: ${byExpected('surface')} worth engaging,
        ${byExpected('skip')} skip, ${byExpected('needs_human')} should go to a person.</p>
      <table><tr><th>When</th><th>Model</th><th>Prompt</th><th class="num">n</th><th class="num">Precision</th><th class="num">Recall</th>
        <th class="num">F1</th><th class="num">Escalation recall</th><th class="num">Parse fails</th><th class="num">Errors</th><th class="num">Latency</th></tr>${rows}</table>
      ${diff}`));
  });

  return web;
}

export function serveWeb(app: App): void {
  serve({ fetch: webApp(app).fetch, port: app.env.port });
  console.log(`Signal review UI on http://localhost:${app.env.port}`);
}
