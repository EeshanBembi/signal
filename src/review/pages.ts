import type { App } from '../app.js';
import type { ClientConfig, Env } from '../config.js';
import { SOURCES, sourceInfo } from '../ingest/index.js';
import { checkHealth } from '../monitor/health.js';
import type { FeedItem, FeedStatus, PipelineRun } from '../types.js';
import { ago, esc, pct } from './html.js';

export const label = (s: string) => s.replace(/_/g, ' ');

const RISK_TEXT: Record<string, string> = {
  legal: 'Legal', crisis: 'Crisis', competitor_attack: 'Competitor mentioned', safety_incident: 'Safety incident',
  politics: 'Politics', off_brand: 'Off brand', stale: 'Old thread',
};
export const riskLabel = (k: string) => RISK_TEXT[k] ?? label(k);

const REASON_TEXT: Record<string, string> = {
  off_strategy: 'Off strategy', wrong_tone: 'Wrong tone', risky_topic: 'Risky topic', factually_wrong: 'Factually wrong',
  too_late: 'Too late', low_value: 'Low value', other: 'Other',
};
export const reasonLabel = (k: string) => REASON_TEXT[k] ?? label(k);

/** "rank-v2+policy-replay" -> "rank v2 + rules". */
export const promptLabel = (v: string) => v.replace('+policy-replay', ' + rules').replace(/^rank-/, 'rank ').replace(/^recommend-/, 'drafts ');

const EXPECTED_TEXT: Record<string, string> = { surface: 'worth joining', skip: 'skip', needs_human: 'needs a person' };
export const expectedLabel = (k: string) => EXPECTED_TEXT[k] ?? label(k);
export const initials = (s: string) => s.split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase();

export const STATUS_TEXT: Record<FeedStatus, string> = {
  queued: 'Waiting to be ranked', skipped: 'Skipped by the agent', review: 'In the review queue',
  approved: 'Approved', rejected: 'Rejected', held: 'Held for a person',
};

export const srcBadge = (source: string) =>
  `<span class="src ${esc(source)}">${esc(sourceInfo(source === 'fixture' ? 'fixtures' : source)?.name ?? source)}</span>`;

export function hbars(rows: { label: string; n: number }[]): string {
  const max = Math.max(1, ...rows.map((r) => r.n));
  if (!rows.length) return '<p class="muted" style="margin:0">Nothing yet.</p>';
  return `<div class="hbars">${rows.map((r) => `<div class="hbar"><span>${esc(r.label)}</span>
    <div class="track"><i style="width:${Math.round((r.n / max) * 100)}%"></i></div><span class="v">${r.n}</span></div>`).join('')}</div>`;
}

export function columns(rows: { label: string; n: number }[]): string {
  const max = Math.max(1, ...rows.map((r) => r.n));
  if (!rows.length) return '<p class="muted" style="margin:0">Nothing yet.</p>';
  return `<div class="cols">${rows.map((r) => `<div class="c" title="${r.n} posts"><i style="height:${Math.max(2, Math.round((r.n / max) * 100))}%"></i><span>${esc(r.label)}</span></div>`).join('')}</div>`;
}

export function runButton(clientId: string, running: boolean): string {
  return running
    ? `<span class="btn" data-watch="/api/c/${esc(clientId)}/status"><span class="spin"></span> Looking for new posts…</span>`
    : `<form method="post" action="/c/${esc(clientId)}/run" style="display:inline"><button class="btn primary">Find new posts now</button></form>`;
}

function runLine(r: PipelineRun): string {
  const when = r.finishedAt ? `${ago(r.startedAt)} ago` : 'running';
  const srcs = r.sources.map((s) => `${srcBadge(s.source)} ${s.error ? `<span class="down tiny" title="${esc(s.error)}">failed</span>` : `<span class="tiny muted">+${s.added}</span>`}`).join(' ');
  return `<li><span>${srcs || '<span class="muted">no sources</span>'}</span>
    <span class="muted">${r.added} new · ${r.ranked} ranked · ${r.surfaced + r.needsHuman} to review${r.failed ? ` · <span class="down">${r.failed} failed</span>` : ''}</span>
    <span class="when">${esc(r.trigger)} · ${when}</span></li>`;
}

export function runHistory(runs: PipelineRun[]): string {
  return runs.length ? `<ul class="activity">${runs.map(runLine).join('')}</ul>`
    : '<p class="muted" style="margin:0">No runs yet. Click “Find new posts now”.</p>';
}

export function feedTable(clientId: string, items: FeedItem[]): string {
  if (!items.length) return '<div class="card panel"><p class="muted" style="margin:0">No posts match. Try another filter, or find new posts.</p></div>';
  const rows = items.map((i) => `<tr>
    <td>${srcBadge(i.post.source)}</td>
    <td class="txt"><a href="${esc(i.post.url)}" target="_blank" rel="noreferrer">${esc(i.post.text.slice(0, 220))}${i.post.text.length > 220 ? '…' : ''}</a>
      <div class="tiny muted">${esc(i.post.author)}${i.reason ? ` · ${esc(i.reason.slice(0, 120))}` : ''}</div></td>
    <td class="num">${i.relevance !== undefined ? i.relevance.toFixed(2) : i.score !== undefined ? i.score.toFixed(2) : '—'}</td>
    <td><span class="st ${i.status}">${STATUS_TEXT[i.status]}</span>
      ${i.status === 'review' || i.status === 'held' ? `<div><a class="tiny" style="color:var(--brand)" href="/c/${esc(clientId)}?r=${esc(i.recommendationId)}">Review →</a></div>` : ''}</td>
    <td class="muted tiny">${ago(i.post.createdAt)} ago</td></tr>`).join('');
  return `<div class="card" style="overflow:auto"><table class="feed"><tr><th>Source</th><th>Post</th><th class="num">Relevance</th><th>Where it went</th><th>Posted</th></tr>${rows}</table></div>`;
}

export function sourceChecks(env: Env, selected: string[]): string {
  return `<div class="checks">${SOURCES.map((s) => {
    const blocker = s.blocker(env);
    return `<label class="check ${blocker ? 'blocked' : ''}"><input type="checkbox" name="sources" value="${s.id}" ${selected.includes(s.id) ? 'checked' : ''}>
      <span><b>${esc(s.name)}${s.live ? '' : ' (demo)'}</b><span>${esc(blocker ?? s.description)}</span></span></label>`;
  }).join('')}</div>`;
}

export function settingsForm(env: Env, c: ClientConfig, action: string, submit: string, isNew = false): string {
  const t = c.thresholds;
  const num = (name: string, value: number, title: string, hint: string) => `<div class="field"><label for="${name}">${title}</label>
    <input class="input" id="${name}" name="${name}" type="number" min="0" max="1" step="0.05" value="${value}"><span class="hint">${hint}</span></div>`;
  return `<form class="stack-form" method="post" action="${action}">
    <div class="field"><label for="name">Brand name</label><input class="input" id="name" name="name" required value="${esc(c.name)}"></div>
    <div class="field"><label for="description">What the brand does</label>
      <textarea class="input" id="description" name="description" placeholder="We make…, for…">${esc(c.description)}</textarea>
      <span class="hint">One or two sentences. Used to start the brief.</span></div>
    <div class="field"><label for="keywords">Keywords to listen for</label>
      <textarea class="input" id="keywords" name="keywords" required placeholder="robot arm, warehouse robotics, ROS 2">${esc(c.keywords.join(', '))}</textarea>
      <span class="hint">Comma-separated. A post must mention one of these before the agent spends a model call on it.</span></div>
    <div class="field"><label>Where to listen</label>${sourceChecks(env, c.sources)}</div>
    ${isNew ? '' : `<div class="field"><label>Decision rules</label><div class="nums">
      ${num('surface', t.surface, 'Reply value to surface', 'Posts scoring at least this go to review.')}
      ${num('minConfidence', t.minConfidence, 'Minimum confidence', 'Below this, a person decides.')}
      ${num('riskFloor', t.riskFloor, 'Risk relevance floor', 'Risky posts this relevant are escalated, not ignored.')}
      ${num('maxRejectRate', t.maxRejectRate, 'Pause above reject rate', 'If reviewers reject more than this, the agent pauses itself.')}
    </div></div>
    <div class="field"><label for="brief">Engagement brief</label>
      <textarea class="input brief" id="brief" name="brief" required>${esc(c.brief)}</textarea>
      <span class="hint">Markdown with <span class="mono">## </span>sections. The agent reads “What we want”, “Audience”, “Voice” and “Topics to avoid” for every post, and only quotes figures listed under “Facts we can state”.</span></div>`}
    <div><button class="btn primary">${submit}</button></div>
  </form>`;
}

export function overviewActivity(app: App): string {
  const items: { at: string; html: string }[] = [];
  for (const cfg of app.clients.values()) {
    const { scope } = app.client(cfg.id);
    for (const r of scope.listPipelineRuns(5)) {
      items.push({ at: r.startedAt, html: `<b>${esc(cfg.name)}</b> <span class="muted">collected ${r.added} new posts, ranked ${r.ranked}, sent ${r.surfaced + r.needsHuman} to review</span>` });
    }
    for (const d of scope.listDecisions({ limit: 5 }).filter((x) => x.channel !== 'seed')) {
      items.push({ at: d.at, html: `<b>${esc(cfg.name)}</b> <span class="muted">reviewer ${d.verdict === 'rejected' ? `rejected a post (${esc(reasonLabel(d.reason ?? 'other').toLowerCase())})` : `${d.verdict} a reply`}</span>` });
    }
  }
  items.sort((a, b) => b.at.localeCompare(a.at));
  return items.length ? `<ul class="activity">${items.slice(0, 8).map((i) => `<li>${i.html}<span class="when">${ago(i.at)} ago</span></li>`).join('')}</ul>`
    : '<p class="muted" style="margin:0">Nothing yet. Pick a brand and click “Find new posts now”.</p>';
}

export function clientCard(app: App, cfg: ClientConfig, toReview: number): string {
  const { scope } = app.client(cfg.id);
  const h = checkHealth(scope, cfg.thresholds);
  const latest = scope.listEvalRuns()[0];
  return `<a class="card client-card" href="/c/${esc(cfg.id)}">
    <div class="top"><span class="logo">${esc(initials(cfg.name))}</span><div><h3>${esc(cfg.name)}</h3>
      <span class="muted tiny">${cfg.sources.map(srcBadge).join(' ')}</span></div>
      <span class="pill ${h.status}" style="margin-left:auto" title="${esc(h.reasons.join('; ') || 'Reviewers agree with the agent and the model is responding')}">${h.status}</span></div>
    <div class="stats">
      <div class="stat"><b>${toReview}</b><span>to review</span></div>
      <div class="stat"><b>${scope.countPosts()}</b><span>posts collected</span></div>
      <div class="stat"><b>${latest ? latest.metrics.f1.toFixed(2) : '—'}</b><span>eval score (F1)</span></div>
    </div></a>`;
}

export { pct };
