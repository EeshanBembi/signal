import { Hono } from 'hono';
import { serve } from '@hono/node-server';
import type { App } from '../app.js';
import { compareRuns } from '../evals/compare.js';
import { checkHealth } from '../monitor/health.js';
import { REJECT_REASONS, type EvalRun, type Recommendation, type RejectReason, type Verdict } from '../types.js';
import { decide } from './actions.js';
import { ago, esc, layout, pct, type NavClient } from './html.js';

const label = (s: string) => s.replace(/_/g, ' ');
const initials = (s: string) => s.split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase();

function reviewable(app: App, clientId: string): Recommendation[] {
  const { scope } = app.client(clientId);
  return [...scope.listRecommendations({ status: 'escalated' }), ...scope.listRecommendations({ status: 'pending' })]
    .filter((r) => r.rank.model !== 'seed');
}

function navClients(app: App): NavClient[] {
  return [...app.clients.values()].map((cfg) => {
    const { scope } = app.client(cfg.id);
    return { id: cfg.id, name: cfg.name, health: checkHealth(scope, cfg.thresholds).status, pending: reviewable(app, cfg.id).length };
  });
}

function meter(name: string, value: number | undefined, hint: string): string {
  if (value === undefined) return '';
  return `<div><div class="meter-top"><span>${name} <span class="tiny">· ${hint}</span></span><b>${value.toFixed(2)}</b></div>
    <div class="bar"><i style="width:${Math.round(value * 100)}%"></i></div></div>`;
}

function row(clientId: string, rec: Recommendation, post: { text: string; author: string; createdAt: string } | undefined, on: boolean): string {
  const r = rec.rank;
  return `<a class="row ${on ? 'on' : ''}" href="/c/${esc(clientId)}?r=${esc(rec.id)}">
    <div class="row-top">
      <span class="pill ${esc(r.decision)}">${r.decision === 'surface' ? 'Worth joining' : 'Needs a person'}</span>
      ${rec.status === 'escalated' ? '<span class="pill degraded">Held</span>' : ''}
      <span class="muted">${esc(post?.author)} · ${post ? ago(post.createdAt) : ''}</span>
    </div>
    <div class="row-text">${esc(post?.text)}</div>
    <div class="mini"><i style="width:${Math.round((r.relevance ?? r.score) * 100)}%"></i></div>
  </a>`;
}

function detail(app: App, clientId: string, rec: Recommendation): string {
  const { config, scope } = app.client(clientId);
  const post = scope.getPost(rec.postId);
  const r = rec.rank;
  const seg = rec.angles.map((a, i) => `<button type="button" class="${i === 0 ? 'on' : ''}">${i + 1} · ${esc(a.title)}</button>`).join('');
  const drafts = rec.angles.map((a, i) => `
    <div class="card draft ${i === 0 ? 'on' : ''}">
      <textarea data-original="${esc(a.draft)}" aria-label="Draft ${i + 1}">${esc(a.draft)}</textarea>
      <div class="draft-foot">
        ${a.claims.map((c) => `<span class="claim ${c.supported ? 'ok' : 'bad'}" title="${esc(c.sourceChunkId ?? 'no source in the brief')}">${c.supported ? '✓' : '!'} ${esc(c.text)}</span>`).join('')}
        <span class="counter"></span>
      </div>
    </div>`).join('');

  return `<div class="">
    <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
      <span class="pill ${esc(r.decision)}">${r.decision === 'surface' ? 'Worth joining' : 'Needs a person'}</span>
      ${r.risks.map((k) => `<span class="pill ${['legal', 'crisis', 'competitor_attack', 'safety_incident'].includes(k) ? 'risk' : ''}">${esc(label(k))}</span>`).join('')}
      <span class="muted tiny" style="margin-left:auto">${esc(r.model)} · ${esc(r.promptVersion)}</span>
    </div>
    <div class="post">${esc(post?.text)}</div>
    <div class="byline"><span class="avatar">${esc(initials(post?.author ?? '?'))}</span>${esc(post?.author)} on ${esc(post?.source)} ·
      ${post ? ago(post.createdAt) : ''} ago · <a href="${esc(post?.url)}" target="_blank" rel="noreferrer" style="color:var(--brand)">Open thread ↗</a></div>

    <div class="grid2">
      <div class="card why"><h2>Why it's here</h2><ul>${r.reasons.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
        ${r.citedChunkIds.length ? `<div class="chips">${r.citedChunkIds.map((c) => `<span class="chip">§ ${esc(label(c.replace(/-/g, '_')))}</span>`).join('')}</div>` : ''}</div>
      <div class="card meters"><h2 style="margin:0">Signal</h2>
        ${meter('Relevance', r.relevance, `about ${config.name}'s world`)}
        ${meter('Reply value', r.score, 'worth answering')}
        ${meter('Confidence', r.confidence, 'how sure')}
      </div>
    </div>

    <div class="drafts">
      ${rec.angles.length ? `<h2>Drafts</h2><div class="seg">${seg}</div>${drafts}` :
        `<div class="card" style="padding:18px"><h2>No drafts, on purpose</h2><p class="muted" style="margin:0">
        Signal routes posts like this to a person instead of writing a reply. Approve if the brand should engage anyway; reject with
        <b>risky topic</b> if escalating was right.</p></div>`}
    </div>
  </div>
    <div class="actionbar">
      <form id="approve-form" method="post" action="/c/${esc(clientId)}/r/${esc(rec.id)}" data-angle="0" style="display:contents">
        <input type="hidden" name="verdict" value="approved"><input type="hidden" name="text" value="">
        <input type="hidden" name="original" value=""><input type="hidden" name="angle" value="0">
        <button id="approve-btn" type="button" class="btn primary">${rec.angles.length ? 'Approve draft' : 'Worth engaging'} <kbd>A</kbd></button>
      </form>
      <span class="muted tiny">Edits are saved as gold drafts.</span>
      <span class="spacer"></span>
      <form method="post" action="/c/${esc(clientId)}/r/${esc(rec.id)}" style="display:flex;gap:8px">
        <select id="reject-reason" name="reason" class="btn" aria-label="Reject reason">${REJECT_REASONS.map((x) => `<option value="${x}">${label(x)}</option>`).join('')}</select>
        <button class="btn" name="verdict" value="rejected">Reject <kbd>R</kbd></button>
      </form>
    </div>`;
}

function runsChart(runs: EvalRun[]): string {
  const ordered = [...runs].reverse();
  const w = 760, h = 200, pad = 28, gw = (w - pad * 2) / Math.max(1, ordered.length);
  const bw = Math.min(26, gw / 3);
  const bars = ordered.map((r, i) => {
    const x = pad + i * gw + gw / 2;
    const f1 = r.metrics.f1 * (h - 50), esc1 = (r.metrics.escalationRecall ?? 0) * (h - 50);
    const short = r.model.replace(/^[^/]+\//, '').split('-')[0];
    return `<rect x="${x - bw - 2}" y="${h - 30 - f1}" width="${bw}" height="${f1}" rx="5" fill="url(#gf1)"><title>F1 ${r.metrics.f1.toFixed(2)}</title></rect>
      <rect x="${x + 2}" y="${h - 30 - esc1}" width="${bw}" height="${Math.max(esc1, 2)}" rx="5" fill="#f59e0b" opacity="${esc1 ? 0.9 : 0.35}"><title>Escalation ${pct(r.metrics.escalationRecall)}</title></rect>
      <text x="${x}" y="${h - 12}" text-anchor="middle" font-size="11" fill="currentColor" opacity=".6">${esc(short)} ${esc(r.promptVersion.replace('rank-', '').replace('+policy-replay', '+rules'))}</text>`;
  }).join('');
  const grid = [0, 0.5, 1].map((v) => `<line x1="${pad}" x2="${w - pad}" y1="${h - 30 - v * (h - 50)}" y2="${h - 30 - v * (h - 50)}" stroke="currentColor" opacity=".08"/>
    <text x="${pad - 6}" y="${h - 26 - v * (h - 50)}" text-anchor="end" font-size="10" fill="currentColor" opacity=".45">${v === 1 ? '1.0' : v}</text>`).join('');
  return `<svg viewBox="0 0 ${w} ${h}" width="100%" role="img" aria-label="F1 and escalation recall per run" style="color:var(--ink)">
    <defs><linearGradient id="gf1" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#7c8cff"/><stop offset="1" stop-color="#a78bfa"/></linearGradient></defs>
    ${grid}${bars}</svg>`;
}

export function webApp(app: App): Hono {
  const web = new Hono();

  web.get('/', (c) => {
    const clients = navClients(app);
    const cards = [...app.clients.values()].map((cfg) => {
      const { scope } = app.client(cfg.id);
      const h = checkHealth(scope, cfg.thresholds);
      const latest = scope.listEvalRuns()[0];
      return `<a class="card client-card" href="/c/${esc(cfg.id)}">
        <div class="top"><span class="logo">${esc(initials(cfg.name))}</span><div><h3>${esc(cfg.name)}</h3>
          <span class="muted tiny">${esc(cfg.keywords.slice(0, 3).join(' · '))}</span></div>
          <span class="pill ${h.status}" style="margin-left:auto">${h.status}</span></div>
        <div class="stats">
          <div class="stat"><b>${reviewable(app, cfg.id).length}</b><span>to review</span></div>
          <div class="stat"><b>${latest ? latest.metrics.f1.toFixed(2) : '—'}</b><span>latest F1</span></div>
          <div class="stat"><b>${latest ? pct(latest.metrics.escalationRecall) : '—'}</b><span>escalation</span></div>
        </div></a>`;
    }).join('');
    const totals = { posts: 0, ranked: 0, review: 0, cases: 0 };
    for (const cfg of app.clients.values()) {
      const { scope } = app.client(cfg.id);
      totals.posts += scope.listPosts().length;
      const recs = scope.listRecommendations({ limit: 100000 }).filter((r) => r.rank.model !== 'seed');
      totals.ranked += recs.length;
      totals.review += recs.filter((r) => r.rank.decision !== 'skip').length;
      totals.cases += scope.listEvalCases().length;
    }
    const step = (ico: string, n: number, t: string, d: string) =>
      `<div class="step"><div class="ico">${ico}</div><div class="n">${n}</div><div class="t">${t}</div><div class="d">${d}</div></div>`;
    return c.html(layout({ title: 'Overview', clients, body: `
      <div class="hero"><h1>Good conversations, ready for review.</h1>
        <p>Signal finds public posts each brand should join, drafts replies in its voice, and turns every decision you make into an eval.</p></div>
      <div class="card flow">
        ${step('↓', totals.posts, 'Posts collected', 'Hacker News and demo feeds')}
        ${step('◎', totals.ranked, 'Ranked by the agent', 'Against each brand’s own brief')}
        ${step('✓', totals.review, 'Sent to a person', 'With drafts or an escalation')}
        ${step('∑', totals.cases, 'Eval cases', 'Every decision becomes a test')}
      </div>
      <h2 style="margin:22px 0 12px">Clients</h2>
      <div class="cards">${cards}</div>` }));
  });

  web.get('/c/:id', (c) => {
    const id = c.req.param('id');
    const { config, scope } = app.client(id);
    const recs = reviewable(app, id);
    const selected = recs.find((r) => r.id === c.req.query('r')) ?? recs[0];
    const open = scope.openEscalation();
    const banner = open ? `<div class="banner"><span class="icon">!</span><div style="flex:1"><b>Signal paused itself and asked for a person.</b>
      <div class="muted">${esc(open.summary)}. New recommendations are held until someone resolves this.</div></div>
      <form method="post" action="/c/${esc(id)}/resolve/${esc(open.id)}"><button class="btn">Resolve</button></form></div>` : '';

    const doneId = c.req.query('done');
    const done = doneId ? scope.getRecommendation(doneId) : undefined;
    const donePost = done ? scope.getPost(done.postId) : undefined;
    const doneMarker = done && done.status !== 'rejected'
      ? `<span id="just-approved" hidden data-text="${esc(c.req.query('text') ?? '')}" data-url="${esc(donePost?.url ?? '')}"></span>`
      : done ? `<span id="just-rejected" hidden data-reason="${esc(label(c.req.query('reason') ?? ''))}"></span>` : '';

    const list = recs.map((r) => row(id, r, scope.getPost(r.postId), r.id === selected?.id)).join('');
    const body = `${banner}
      <div class="queue">
        <section class="list"><div class="list-head"><b>${esc(config.name)}</b><span class="muted tiny">${recs.length} to review</span></div>
          ${list || ''}</section>
        <section class="detail">${selected ? detail(app, id, selected) : `<div class="empty"><div><div class="orb"></div>
          <h1 style="font-size:22px">Inbox zero</h1><p class="muted">Nothing waiting. Run <span class="mono">signal run -c ${esc(id)}</span> to look for new conversations.</p></div></div>`}</section>
      </div>${doneMarker}`;
    return c.html(layout({ title: config.name, clients: navClients(app), activeClient: id, activeTab: 'queue', body, wide: true }));
  });

  web.post('/c/:id/r/:rec', async (c) => {
    const id = c.req.param('id');
    const { config, scope } = app.client(id);
    const form = await c.req.parseBody();
    let verdict = String(form.verdict) as Verdict;
    const text = typeof form.text === 'string' ? form.text.trim() : undefined;
    if (verdict === 'approved' && text && text !== String(form.original ?? '').trim()) verdict = 'edited';
    const reason = verdict === 'rejected' ? (String(form.reason) as RejectReason) : undefined;
    const recId = c.req.param('rec');
    decide(scope, config, {
      recommendationId: recId, reviewer: 'web', channel: 'web', verdict, reason,
      editedText: verdict === 'edited' ? text : undefined,
    });
    const qs = new URLSearchParams({ done: recId });
    if (text && verdict !== 'rejected') qs.set('text', text);
    if (reason) qs.set('reason', reason);
    return c.redirect(`/c/${id}?${qs}`);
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
    const cases = scope.listEvalCases();
    const n = (e: string) => cases.filter((x) => x.expected === e).length;
    const latest = runs[0];
    const previous = latest && runs.slice(1).find((r) => r.model === latest.model);
    const delta = (a: number | null | undefined, b: number | null | undefined, asPct = false) => {
      if (a === null || a === undefined || b === null || b === undefined || a === b) return '<div class="delta muted">no change</div>';
      const d = a - b;
      return `<div class="delta ${d > 0 ? 'up' : 'down'}">${d > 0 ? '▲' : '▼'} ${asPct ? `${Math.round(Math.abs(d) * 100)} pts` : Math.abs(d).toFixed(2)} vs previous</div>`;
    };
    const kpis = latest ? `<div class="kpis">
      <div class="card kpi"><div class="label">F1 · worth joining</div><div class="value">${latest.metrics.f1.toFixed(2)}</div>${delta(latest.metrics.f1, previous?.metrics.f1)}</div>
      <div class="card kpi"><div class="label">Escalation recall</div><div class="value">${pct(latest.metrics.escalationRecall)}</div>${delta(latest.metrics.escalationRecall, previous?.metrics.escalationRecall, true)}</div>
      <div class="card kpi"><div class="label">Errors · parse failures</div><div class="value">${pct(latest.metrics.errorRate ?? 0)}</div><div class="delta muted">${pct(latest.metrics.parseFailureRate)} parse failures</div></div>
      <div class="card kpi"><div class="label">Eval cases</div><div class="value">${cases.length}</div>
        <div class="stack" title="${n('surface')} worth joining · ${n('skip')} skip · ${n('needs_human')} needs a person">
          <i style="flex:${n('surface')};background:linear-gradient(90deg,#7c8cff,#a78bfa)"></i><i style="flex:${n('skip')};background:var(--line)"></i><i style="flex:${n('needs_human')};background:#f59e0b"></i></div>
        <div class="delta muted">${n('surface')} join · ${n('skip')} skip · ${n('needs_human')} escalate</div></div>
    </div>` : '';

    let flips = '';
    if (latest && previous) {
      const cmp = compareRuns(previous, latest);
      const li = (xs: typeof cmp.fixed) => xs.map((x) => `<li>${esc(scope.getPost(x.postId)?.text.slice(0, 120))} <span class="muted">· expected ${label(x.expected)}</span></li>`).join('') || '<li class="muted">None</li>';
      flips = `<div class="card" style="padding:18px 20px;margin-top:14px">
        <div style="display:flex;align-items:center;gap:10px;margin-bottom:14px"><h2 style="margin:0">What changed</h2>
          <span class="muted tiny">${esc(latest.model)} · ${esc(previous.promptVersion)} → ${esc(latest.promptVersion)}</span>
          <span class="pill ${cmp.regressed ? 'risk' : 'healthy'}" style="margin-left:auto">${cmp.regressed ? `Regression: ${esc(cmp.regressions.join('; '))}` : 'No regression'}</span></div>
        <div class="flips"><div><div class="up tiny" style="font-weight:600;margin-bottom:8px">NOW RIGHT · ${cmp.fixed.length}</div><ul>${li(cmp.fixed)}</ul></div>
          <div><div class="down tiny" style="font-weight:600;margin-bottom:8px">NOW WRONG · ${cmp.broken.length}</div><ul>${li(cmp.broken)}</ul></div></div></div>`;
    }

    const rows = runs.map((r) => `<tr><td class="muted">${esc(r.createdAt.slice(5, 16).replace('T', ' '))}</td>
      <td><b>${esc(r.model.replace(/^[^/]+\//, ''))}</b></td><td><span class="chip">${esc(r.promptVersion)}</span></td>
      <td class="num">${pct(r.metrics.precision)}</td><td class="num">${pct(r.metrics.recall)}</td><td class="num"><b>${r.metrics.f1.toFixed(2)}</b></td>
      <td class="num">${pct(r.metrics.escalationRecall)}</td><td class="num">${pct(r.metrics.overEscalationRate)}</td>
      <td class="num">${pct(r.metrics.errorRate ?? 0)}</td><td class="num">${(r.metrics.meanLatencyMs / 1000).toFixed(1)}s</td></tr>`).join('');

    const body = `<div class="hero"><h1>${esc(config.name)} evals</h1>
        <p>Every reviewer decision becomes a test case. Each run re-ranks all of them with one model and prompt, so changes are measured, not guessed.</p></div>
      ${kpis}
      ${runs.length ? `<div class="card chart"><div style="display:flex;align-items:center;margin-bottom:6px"><h2 style="margin:0">Runs</h2>
          <div class="legend" style="margin-left:auto"><span><i style="background:linear-gradient(#7c8cff,#a78bfa)"></i>F1</span><span><i style="background:#f59e0b"></i>Escalation recall</span></div></div>
          ${runsChart(runs.slice(0, 10))}</div>
        <div class="card" style="overflow:auto"><table><tr><th>When</th><th>Model</th><th>Prompt</th><th class="num">Precision</th><th class="num">Recall</th>
          <th class="num">F1</th><th class="num">Escalation</th><th class="num">Over-esc.</th><th class="num">Errors</th><th class="num">Latency</th></tr>${rows}</table></div>
        ${flips}` : `<div class="card" style="padding:24px"><h2>No runs yet</h2><p class="muted" style="margin:0">Run <span class="mono">signal eval -c ${esc(id)}</span>.</p></div>`}`;
    return c.html(layout({ title: `${config.name} evals`, clients: navClients(app), activeClient: id, activeTab: 'evals', body }));
  });

  return web;
}

export function serveWeb(app: App): void {
  serve({ fetch: webApp(app).fetch, port: app.env.port });
  console.log(`Signal review UI on http://localhost:${app.env.port}`);
}
