import { Hono } from 'hono';
import { serve } from '@hono/node-server';
import type { App } from '../app.js';
import { Autopilot } from '../agent/autopilot.js';
import { parseKeywords, saveClient, slugify, briefTemplate } from '../clients/store.js';
import { SourceIdSchema, ThresholdsSchema, type ClientConfig } from '../config.js';
import { compareRuns } from '../evals/compare.js';
import { SOURCES } from '../ingest/index.js';
import { fetchXPosts } from '../ingest/xembed.js';
import { checkHealth } from '../monitor/health.js';
import { REJECT_REASONS, type EvalRun, type FeedStatus, type Recommendation, type RejectReason, type Verdict } from '../types.js';
import { decide } from './actions.js';
import { chunkBrief } from '../retrieval/chunk.js';
import { ago, esc, layout, pct, type NavClient, type Page } from './html.js';
import {
  STATUS_TEXT, clientCard, expectedLabel, promptLabel, reasonLabel, riskLabel, columns, feedTable, hbars, initials, label, overviewActivity, runButton, runHistory,
  settingsForm, srcBadge,
} from './pages.js';

/** The brief's own heading for a cited section id, e.g. "What we want from engagement". */
function sectionName(brief: string, id: string): string {
  return chunkBrief(brief).find((c) => c.id === id)?.heading ?? id.replace(/-/g, ' ');
}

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
      ${r.risks.map((k) => `<span class="pill ${['legal', 'crisis', 'competitor_attack', 'safety_incident'].includes(k) ? 'risk' : ''}">${esc(riskLabel(k))}</span>`).join('')}
      <span class="muted tiny" style="margin-left:auto">${esc(r.model.replace(/^[^/]+\//, ''))} · ${esc(promptLabel(r.promptVersion))}</span>
    </div>
    <div class="post">${esc(post?.text)}</div>
    <div class="byline"><span class="avatar">${esc(initials(post?.author ?? '?'))}</span>${esc(post?.author)} on ${esc(post?.source)} ·
      ${post ? ago(post.createdAt) : ''} ago · <a href="${esc(post?.url)}" target="_blank" rel="noreferrer" style="color:var(--brand)">Open thread ↗</a></div>

    <div class="grid2">
      <div class="card why"><h2>Why it's here</h2><ul>${r.reasons.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
        ${r.citedChunkIds.length ? `<div class="chips"><span class="muted tiny">From the brief:</span>${r.citedChunkIds.map((c) => `<span class="chip">${esc(sectionName(config.brief, c))}</span>`).join('')}</div>` : ''}</div>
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
        <select id="reject-reason" name="reason" class="btn" aria-label="Reject reason">${REJECT_REASONS.map((x) => `<option value="${x}">${reasonLabel(x)}</option>`).join('')}</select>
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

export function webApp(app: App, autopilot?: Autopilot): Hono {
  const web = new Hono();
  const live = () => {
    const st = autopilot?.status();
    return { enabled: st?.enabled ?? false, everyMinutes: st?.everyMinutes ?? 0, running: st?.running ?? false, model: `${app.env.llm} / ${app.env.model}` };
  };
  const page = (p: Omit<Page, 'clients' | 'live'>) => layout({ ...p, clients: navClients(app), live: live(), readOnly: app.env.readOnly });

  web.use('*', async (c, next) => {
    if (app.env.readOnly && c.req.method !== 'GET') return c.text('This is a read-only demo.', 403);
    await next();
  });
  const running = (id: string) => autopilot?.isRunning(id) ?? false;

  web.onError((err, c) => {
    const unknown = /Unknown client/.test(err.message);
    return c.html(page({ title: unknown ? 'Not found' : 'Error', body: `<div class="hero"><h1>${unknown ? 'No such brand' : 'Something went wrong'}</h1>
      <p>${esc(err.message)}</p></div><a class="btn" href="/">Back to overview</a>` }), unknown ? 404 : 500);
  });

  web.get('/', (c) => {
    const cards = [...app.clients.values()].map((cfg) => clientCard(app, cfg, reviewable(app, cfg.id).length)).join('');
    const totals = { posts: 0, ranked: 0, review: 0, cases: 0 };
    for (const cfg of app.clients.values()) {
      const { scope } = app.client(cfg.id);
      totals.posts += scope.countPosts();
      const recs = scope.listRecommendations({ limit: 100000 }).filter((r) => r.rank.model !== 'seed');
      totals.ranked += recs.length;
      totals.review += recs.filter((r) => r.rank.decision !== 'skip').length;
      totals.cases += scope.listEvalCases().length;
    }
    const step = (ico: string, n: number, t: string, d: string) =>
      `<div class="step"><div class="ico">${ico}</div><div class="n">${n}</div><div class="t">${t}</div><div class="d">${d}</div></div>`;
    const how = (n: string, t: string, d: string) => `<div class="card"><div class="num">${n}</div><h3>${t}</h3><p>${d}</p></div>`;
    return c.html(page({ title: 'Overview', nav: 'overview', body: `
      <div class="hero"><h1>Find the conversations worth joining.</h1>
        <p>Signal listens to public posts for each brand, picks the few worth replying to, drafts replies from the brand’s own brief,
        and asks a person to approve. Every approve and reject teaches it, and is measured.</p></div>
      <div class="how">
        ${how('1 · LISTEN', 'Collect posts', 'Pulls new posts from X, Hacker News, Mastodon and Lemmy that mention the brand’s keywords.')}
        ${how('2 · JUDGE', 'Rank against the brief', 'An AI scores each post for relevance, reply value and risk. Plain code makes the final call.')}
        ${how('3 · DRAFT', 'Suggest replies', 'Two or three replies in the brand’s voice. Figures the brief doesn’t back are flagged.')}
        ${how('4 · LEARN', 'A person decides', 'Approve, edit or reject. Each decision becomes a test the AI is graded on next time.')}
      </div>
      <div class="card flow">
        ${step('↓', totals.posts, 'Posts collected', 'Across every brand and source')}
        ${step('◎', totals.ranked, 'Ranked by the agent', 'Scored against each brand’s brief')}
        ${step('✓', totals.review, 'Sent to a person', 'With drafts, or flagged as risky')}
        ${step('∑', totals.cases, 'Test cases', 'Reviewer decisions the AI is graded on')}
      </div>
      <div class="grid-2" style="grid-template-columns:1.6fr 1fr;align-items:start">
        <div><h2 style="margin:4px 0 12px">Brands</h2>
          <div class="cards">${cards}<a class="card add-card" href="/new"><div><div class="plus">+</div><b>Add a brand</b><div class="tiny">Name, keywords, sources. Live in a minute.</div></div></a></div></div>
        <div><h2 style="margin:4px 0 12px">Recent activity</h2><div class="card panel">${overviewActivity(app)}</div></div>
      </div>` }));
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
      : done ? `<span id="just-rejected" hidden data-reason="${esc(reasonLabel(c.req.query('reason') ?? ''))}"></span>` : '';

    const list = recs.map((r) => row(id, r, scope.getPost(r.postId), r.id === selected?.id)).join('');
    const body = `${banner}
      <div class="queue">
        <section class="list"><div class="list-head"><b>${esc(config.name)}</b><span class="muted tiny">${recs.length} to review</span></div>
          ${list || ''}</section>
        <section class="detail">${selected ? detail(app, id, selected) : `<div class="empty"><div><div class="orb"></div>
          <h1 style="font-size:22px">Inbox zero</h1><p class="muted">Nothing waiting for ${esc(config.name)}. Signal checks for new posts${live().enabled ? ` every ${live().everyMinutes} minutes` : ' when you ask'}.</p>
          ${runButton(id, running(id))}</div></div>`}</section>
      </div>${doneMarker}`;
    return c.html(page({ title: config.name, activeClient: id, activeTab: 'queue', body, wide: true,
      help: 'Posts the agent thinks this brand should reply to (green) or that are risky and need a human call (orange). Pick a draft, edit it if you like, then approve or reject.' }));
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

  web.post('/c/:id/run', (c) => {
    const id = c.req.param('id');
    app.client(id);
    autopilot?.trigger(id, 'manual');
    return c.redirect(`/c/${id}/feed`);
  });

  web.post('/c/:id/x-links', async (c) => {
    const id = c.req.param('id');
    const { scope } = app.client(id);
    const form = await c.req.parseBody();
    const { added, failed } = await fetchXPosts(String(form.links ?? ''));
    const before = scope.countPosts();
    scope.transaction(() => added.forEach((p) => scope.upsertPost(p)));
    const fresh = scope.countPosts() - before;
    if (added.length) autopilot?.trigger(id, 'manual', { rankOnly: true, rankLimit: added.length, source: 'x' });
    const qs = new URLSearchParams({ imported: String(added.length), fresh: String(fresh), failed: String(failed.length) });
    if (failed[0]) qs.set('why', failed[0].slice(0, 160));
    return c.redirect(`/c/${id}/feed?${qs}`);
  });

  web.get('/api/c/:id/status', (c) => {
    const id = c.req.param('id');
    const { scope } = app.client(id);
    return c.json({ running: running(id), lastRun: scope.listPipelineRuns(1)[0] ?? null, toReview: reviewable(app, id).length });
  });

  web.get('/c/:id/feed', (c) => {
    const id = c.req.param('id');
    const { config, scope } = app.client(id);
    const src = c.req.query('source') || undefined;
    const status = (c.req.query('status') || undefined) as FeedStatus | undefined;
    const items = scope.feed({ source: src, status, limit: 150 });
    const qs = (k: string, v?: string) => {
      const q = new URLSearchParams();
      if (k !== 'source' && src) q.set('source', src);
      if (k !== 'status' && status) q.set('status', status);
      if (v) q.set(k, v);
      return `/c/${esc(id)}/feed${q.size ? `?${q}` : ''}`;
    };
    const srcFilter = [['', 'All sources'], ...scope.stats().bySource.map((s) => [s.source, `${s.source === 'fixture' ? 'Demo' : SOURCES.find((x) => x.id === s.source)?.name ?? s.source} · ${s.n}`])]
      .map(([v, t]) => `<a class="${(src ?? '') === v ? 'on' : ''}" href="${qs('source', v)}">${esc(t)}</a>`).join('');
    const stFilter = [['', 'Any outcome'], ...Object.entries(STATUS_TEXT)]
      .map(([v, t]) => `<a class="${(status ?? '') === v ? 'on' : ''}" href="${qs('status', v)}">${esc(t)}</a>`).join('');
    const runs = scope.listPipelineRuns(6);
    const imported = c.req.query('imported');
    const importNote = imported === undefined ? '' : Number(imported) || Number(c.req.query('failed'))
      ? `<div class="notice ${Number(imported) ? '' : 'err'}">Fetched ${esc(imported)} X post${imported === '1' ? '' : 's'} (${esc(c.req.query('fresh'))} new)${Number(c.req.query('failed')) ? `; ${esc(c.req.query('failed'))} failed: ${esc(c.req.query('why'))}` : ''}.${Number(imported) ? ' The AI is ranking them now; this page refreshes when it’s done.' : ''}</div>`
      : '<div class="notice err">No X post links found. Paste links like https://x.com/name/status/123…</div>';
    const xBox = `<form class="card panel" method="post" action="/c/${esc(id)}/x-links" style="margin-top:14px">
        <h2>${srcBadge('x')} Add X posts by link</h2>
        <textarea class="input" name="links" rows="4" placeholder="https://x.com/someone/status/1234567890…  (one per line, as many as you like)"></textarea>
        <div style="display:flex;align-items:center;gap:10px;margin-top:10px"><button class="btn primary">Fetch and rank</button>
          <span class="muted tiny">Uses X’s public embed endpoint: real posts, no login, no token.</span></div></form>`;
    const body = `${importNote}<div class="toolbar"><h1 style="font-size:22px">${esc(config.name)} · live feed</h1><span class="spacer"></span>
        <span class="muted tiny">Listening on ${config.sources.map(srcBadge).join(' ')} for ${config.keywords.length} keywords</span>
        ${runButton(id, running(id))}</div>
      <div class="grid-2" style="grid-template-columns:2fr 1fr;align-items:start">
        <div>${app.env.readOnly ? '' : `<div class="filters">${srcFilter}</div><div class="filters">${stFilter}</div>`}${feedTable(id, items)}</div>
        <div><div class="card panel"><h2>Recent runs</h2>${runHistory(runs)}
          ${runs[0]?.errors.length ? `<details style="margin-top:12px"><summary class="tiny muted">Problems in the last run (${runs[0].errors.length})</summary>
            <ul class="tiny muted">${runs[0].errors.map((e) => `<li>${esc(e.slice(0, 220))}</li>`).join('')}</ul></details>` : ''}</div>
        ${xBox}</div>
      </div>`;
    return c.html(page({ title: `${config.name} feed`, activeClient: id, activeTab: 'feed', body,
      help: 'Everything Signal collected for this brand, newest first, and what happened to each post. Only posts that mention a keyword are kept; the agent ranks them and sends the best to the review queue.' }));
  });

  web.get('/c/:id/insights', (c) => {
    const id = c.req.param('id');
    const { config, scope } = app.client(id);
    const st = scope.stats();
    const count = (s: string) => st.byStatus.find((x) => x.status === s)?.n ?? 0;
    const total = scope.countPosts();
    const ranked = st.byStatus.reduce((n, x) => n + x.n, 0);
    const toPerson = ranked - count('skipped');
    const approved = count('approved') + count('edited');
    const decided = approved + count('rejected');
    const edits = st.byVerdict.filter((v) => v.verdict === 'edited').reduce((n, v) => n + v.n, 0);
    const h = checkHealth(scope, config.thresholds);
    const kpi = (t: string, v: string, d: string) => `<div class="card kpi"><div class="label">${t}</div><div class="value">${v}</div><div class="delta muted">${d}</div></div>`;
    const f = (n: number, t: string, sub = '') => `<div class="f"><b>${n}</b><span>${t}</span>${sub ? `<div><em>${sub}</em></div>` : ''}</div>`;
    const ratio = (a: number, b: number) => (b ? pct(a / b) : '—');
    const body = `<div class="hero"><h1>${esc(config.name)} insights</h1><p>What the agent found, what reviewers did with it, and why they said no.</p></div>
      <div class="kpis">
        ${kpi('Posts collected', String(total), `${st.bySource.length} sources`)}
        ${kpi('Sent to a person', ratio(toPerson, ranked), `${toPerson} of ${ranked} ranked`)}
        ${kpi('Approval rate', ratio(approved, decided), decided ? `${approved} of ${decided} decided · ${edits} edited` : 'No decisions yet: approve or reject in the queue')}
        ${kpi('Agent health', h.status, h.reasons[0] ?? `reject rate ${pct(h.rejectRate)} · confidence ${h.meanConfidence?.toFixed(2) ?? '—'}`)}
      </div>
      <div class="card panel" style="margin-bottom:14px"><h2>Funnel</h2><div class="funnel">
        ${f(total, 'collected')}${f(ranked, 'ranked', ratio(ranked, total))}${f(toPerson, 'sent to a person', ratio(toPerson, ranked))}
        ${f(decided, 'decided', ratio(decided, toPerson))}${f(approved, 'approved', ratio(approved, decided))}</div></div>
      <div class="grid-3">
        <div class="card panel"><h2>Posts per day</h2>${columns(st.byDay.map((d) => ({ label: d.day.slice(5), n: d.n })))}</div>
        <div class="card panel"><h2>By source</h2>${hbars(st.bySource.map((s) => ({ label: s.source === 'fixture' ? 'Demo posts' : SOURCES.find((x) => x.id === s.source)?.name ?? s.source, n: s.n })))}</div>
        <div class="card panel"><h2>Why reviewers rejected <span class="muted tiny" style="font-weight:400">all time</span></h2>${hbars(st.byReason.map((r) => ({ label: reasonLabel(r.reason ?? 'other'), n: r.n })))}</div>
      </div>`;
    return c.html(page({ title: `${config.name} insights`, activeClient: id, activeTab: 'insights', body,
      help: 'The funnel shows how many posts survive each step. Rejection reasons tell you what to fix: “off strategy” means the ranking is wrong, “wrong tone” means the drafts are.' }));
  });

  const readForm = async (c: { req: { parseBody: (o: { all: true }) => Promise<Record<string, unknown>> } }) => {
    const f = await c.req.parseBody({ all: true });
    const str = (k: string) => (typeof f[k] === 'string' ? (f[k] as string) : '');
    const sources = ([] as unknown[]).concat(f.sources ?? []).map(String).filter((x) => SourceIdSchema.safeParse(x).success);
    return { f, str, sources: sources as ClientConfig['sources'] };
  };

  web.get('/c/:id/settings', (c) => {
    const id = c.req.param('id');
    const { config } = app.client(id);
    const note = c.req.query('saved') ? '<div class="notice">Saved. The next run uses these settings.</div>'
      : c.req.query('created') ? '<div class="notice">Brand created and a first run started. Make the brief yours: add facts the team can quote, and topics to avoid.</div>' : '';
    const err = c.req.query('error') ? `<div class="notice err">${esc(c.req.query('error'))}</div>` : '';
    return c.html(page({ title: `${config.name} settings`, activeClient: id, activeTab: 'settings',
      help: 'What the agent listens for, where, and the brief it judges every post against. Changes apply from the next run.',
      body: `${note}${err}${settingsForm(app.env, config, `/c/${esc(id)}/settings`, 'Save changes')}` }));
  });

  web.post('/c/:id/settings', async (c) => {
    const id = c.req.param('id');
    const { config } = app.client(id);
    const { f, str, sources } = await readForm(c);
    try {
      const thresholds = ThresholdsSchema.parse({
        surface: Number(f.surface), minConfidence: Number(f.minConfidence), riskFloor: Number(f.riskFloor), maxRejectRate: Number(f.maxRejectRate),
      });
      saveClient({ id, name: str('name').trim() || config.name, description: str('description').trim(), keywords: parseKeywords(str('keywords')), sources, thresholds },
        str('brief').replace(/\r\n/g, '\n'));
      app.reload?.();
      return c.redirect(`/c/${id}/settings?saved=1`);
    } catch (e) {
      return c.redirect(`/c/${id}/settings?error=${encodeURIComponent(errorText(e))}`);
    }
  });

  web.get('/new', (c) => {
    const blank: ClientConfig = {
      id: '', name: '', description: '', keywords: [], brief: '',
      sources: SOURCES.filter((s) => s.live && !s.blocker(app.env)).map((s) => s.id),
      thresholds: { surface: 0.6, minConfidence: 0.5, maxRejectRate: 0.6, riskFloor: 0.25 },
    };
    const err = c.req.query('error') ? `<div class="notice err">${esc(c.req.query('error'))}</div>` : '';
    return c.html(page({ title: 'Add a brand', nav: 'new',
      help: 'Tell Signal who the brand is and what to listen for. It writes a starter brief and starts collecting posts straight away.',
      body: `<div class="hero"><h1>Add a brand</h1><p>Three things: a name, the topics to listen for, and where. You can refine the brief afterwards.</p></div>${err}
        ${settingsForm(app.env, blank, '/new', 'Create brand and start listening', true)}` }));
  });

  web.post('/new', async (c) => {
    const { str, sources } = await readForm(c);
    try {
      const name = str('name').trim();
      const id = slugify(name);
      if (!id) throw new Error('Give the brand a name');
      const keywords = parseKeywords(str('keywords'));
      const description = str('description').trim();
      saveClient({ id, name, description, keywords, sources: sources.length ? sources : ['hn'],
        thresholds: { surface: 0.6, minConfidence: 0.5, maxRejectRate: 0.6, riskFloor: 0.25 } },
      briefTemplate(name, description, keywords), { create: true });
      app.reload?.();
      autopilot?.trigger(id, 'manual');
      return c.redirect(`/c/${id}/settings?created=1`);
    } catch (e) {
      return c.redirect(`/new?error=${encodeURIComponent(errorText(e))}`);
    }
  });

  web.get('/sources', (c) => {
    const rows = SOURCES.map((s) => {
      const blocker = s.blocker(app.env);
      const users = [...app.clients.values()].filter((cfg) => cfg.sources.includes(s.id));
      let posts = 0;
      for (const cfg of users) posts += app.client(cfg.id).scope.stats().bySource.find((x) => x.source === (s.id === 'fixtures' ? 'fixture' : s.id))?.n ?? 0;
      return `<div class="card srcrow">${srcBadge(s.id === 'fixtures' ? 'fixture' : s.id)}
        <div class="meta"><h3>${esc(s.name)}</h3><div class="muted tiny">${esc(s.description)}</div>
          ${blocker ? `<div class="tiny" style="color:var(--warn);margin-top:4px">${esc(blocker)}</div>` : ''}</div>
        <div class="muted tiny" style="text-align:right">${users.length ? users.map((u) => esc(u.name)).join(', ') : 'No brands'}<br><b style="color:var(--ink)">${posts}</b> posts</div>
        <span class="pill ${blocker ? 'degraded' : 'healthy'}">${blocker ? 'Needs setup' : s.live ? 'Connected' : 'Sample data'}</span></div>`;
    }).join('');
    return c.html(page({ title: 'Sources', nav: 'sources',
      help: 'Where Signal listens. Public sources need no account. X uses its official API, so it needs a developer token; Signal never logs in to anyone’s account or posts.',
      body: `<div class="hero"><h1>Sources</h1><p>Each brand chooses its own sources in Settings. Posts are only kept if they mention one of the brand’s keywords.</p></div>
        <div class="srcs">${rows}</div>
        <div class="card panel" style="margin-top:14px"><h2>Connect X</h2><p class="muted" style="margin:0">Create a project at developer.x.com, copy its bearer token, and start Signal with
        <span class="mono">X_BEARER_TOKEN=… ./bin/signal review --live</span>. Signal uses the recent-search endpoint (last 7 days) and only reads.</p></div>` }));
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
      const li = (xs: typeof cmp.fixed) => xs.map((x) => `<li>${esc(scope.getPost(x.postId)?.text.slice(0, 120))} <span class="muted">· expected ${expectedLabel(x.expected)}</span></li>`).join('') || '<li class="muted">None</li>';
      flips = `<div class="card" style="padding:18px 20px;margin-top:14px">
        <div style="display:flex;align-items:center;gap:10px;margin-bottom:14px"><h2 style="margin:0">What changed</h2>
          <span class="muted tiny">${esc(latest.model)} · ${esc(promptLabel(previous.promptVersion))} → ${esc(promptLabel(latest.promptVersion))}</span>
          <span class="pill ${cmp.regressed ? 'risk' : 'healthy'}" style="margin-left:auto">${cmp.regressed ? `Regression: ${esc(cmp.regressions.join('; '))}` : 'No regression'}</span></div>
        <div class="flips"><div><div class="up tiny" style="font-weight:600;margin-bottom:8px">NOW RIGHT · ${cmp.fixed.length}</div><ul>${li(cmp.fixed)}</ul></div>
          <div><div class="down tiny" style="font-weight:600;margin-bottom:8px">NOW WRONG · ${cmp.broken.length}</div><ul>${li(cmp.broken)}</ul></div></div></div>`;
    }

    const rows = runs.map((r) => `<tr><td class="muted">${esc(r.createdAt.slice(5, 16).replace('T', ' '))}</td>
      <td><b>${esc(r.model.replace(/^[^/]+\//, ''))}</b></td><td><span class="chip">${esc(promptLabel(r.promptVersion))}</span></td>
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
        ${flips}` : `<div class="card" style="padding:24px"><h2>No runs yet</h2><p class="muted" style="margin:0">Evals need reviewer decisions. Approve or reject a few posts in the review queue, then run <span class="mono">signal eval -c ${esc(id)}</span>.</p></div>`}`;
    return c.html(page({ title: `${config.name} evals`, activeClient: id, activeTab: 'evals', body,
      help: 'Every approve and reject becomes a test question. Each run re-asks the AI all of them, so you can see whether a new model or prompt got better or worse. Purple = picks the right posts; orange = sends risky posts to a person.' }));
  });

  return web;
}

function errorText(e: unknown): string {
  const issues = (e as { issues?: { path: (string | number)[]; message: string }[] }).issues;
  return issues ? issues.map((i) => `${i.path.join('.') || 'value'}: ${i.message}`).join('; ') : (e as Error).message;
}

export function serveWeb(app: App): void {
  const autopilot = new Autopilot(app);
  serve({ fetch: webApp(app, autopilot).fetch, port: app.env.port });
  autopilot.start();
  console.log(`Signal on http://localhost:${app.env.port}${app.env.autopilotMinutes > 0 ? ` · autopilot every ${app.env.autopilotMinutes} min` : ''} · model ${app.env.llm}/${app.env.model}`);
}
