import type { HealthStatus } from '../types.js';

export const esc = (s: unknown) =>
  String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

export const pct = (x: number | null | undefined) => (x === null || x === undefined ? '—' : `${Math.round(x * 100)}%`);

export function ago(iso: string): string {
  const s = Math.max(0, (Date.now() - Date.parse(iso)) / 1000);
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))}m`;
  if (s < 86400) return `${Math.round(s / 3600)}h`;
  return `${Math.round(s / 86400)}d`;
}

export interface NavClient {
  id: string;
  name: string;
  health: HealthStatus;
  pending: number;
}

export type Tab = 'queue' | 'feed' | 'insights' | 'evals' | 'settings';

export interface LiveBadge {
  enabled: boolean;
  everyMinutes: number;
  running: boolean;
  model: string;
}

export interface Page {
  title: string;
  clients: NavClient[];
  activeClient?: string;
  activeTab?: Tab;
  /** Which top-level nav item is active when no client is. */
  nav?: 'overview' | 'sources' | 'new';
  /** One plain sentence saying what this page is for. */
  help?: string;
  live?: LiveBadge;
  body: string;
  wide?: boolean;
  /** Public read-only demo: forms are shown but can't be submitted. */
  readOnly?: boolean;
}

const MARK = `<svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#6d8bff"/><stop offset="1" stop-color="#a78bfa"/></linearGradient></defs><rect width="24" height="24" rx="7" fill="url(#g)"/><path d="M5 14.5c2.2 0 2.2-5 4.4-5s2.2 5 4.4 5 2.2-5 4.4-5" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round"/></svg>`;

function sidebar(p: Page): string {
  const clients = p.clients.map((c) => `
    <a class="nav-client ${c.id === p.activeClient ? 'on' : ''}" href="/c/${esc(c.id)}">
      <span class="dot ${c.health}" title="${c.health}"></span>
      <span class="nav-name">${esc(c.name)}</span>
      ${c.pending ? `<span class="count">${c.pending}</span>` : ''}
    </a>`).join('');
  const top = (key: Page['nav'], href: string, ico: string, name: string) =>
    `<a class="nav-client ${!p.activeClient && (p.nav ?? 'overview') === key ? 'on' : ''}" href="${href}"><span class="nav-ico">${ico}</span><span class="nav-name">${name}</span></a>`;
  const live = p.live ? `<div class="live ${p.live.enabled ? 'on' : ''}" title="Model: ${esc(p.live.model)}">
      <span class="pulse"></span><span>${p.readOnly ? 'Demo snapshot' : p.live.running ? 'Working…' : p.live.enabled ? `Live · every ${p.live.everyMinutes} min` : 'Autopilot off'}</span></div>` : '';
  return `<aside class="side">
    <a class="brand" href="/">${MARK}<span>Signal</span></a>
    ${live}
    ${top('overview', '/', '◎', 'Overview')}
    ${top('sources', '/sources', '⇣', 'Sources')}
    <div class="side-label" style="margin-top:10px">Brands</div>
    <nav>${clients}</nav>
    ${top('new', '/new', '+', 'Add a brand')}
    <div class="side-foot">
      <div class="kbd-row"><kbd>J</kbd><kbd>K</kbd> move</div>
      <div class="kbd-row"><kbd>A</kbd> approve <kbd>R</kbd> reject</div>
      <div class="kbd-row"><kbd>1</kbd><kbd>2</kbd><kbd>3</kbd> pick draft</div>
      <div class="muted tiny">Signal never posts for you.</div>
    </div>
  </aside>`;
}

export function layout(p: Page): string {
  const tab = (key: Tab, path: string, name: string) =>
    `<a class="${p.activeTab === key ? 'on' : ''}" href="/c/${esc(p.activeClient)}${path}">${name}</a>`;
  const tabs = p.activeClient ? `<div class="tabs">
      ${tab('queue', '', 'Review queue')}${tab('feed', '/feed', 'Live feed')}${tab('insights', '/insights', 'Insights')}
      ${tab('evals', '/evals', 'Evals')}${tab('settings', '/settings', 'Settings')}
    </div>` : '';
  const help = p.help ? `<div class="pagehelp"><span class="i">i</span><span>${p.help}</span></div>` : '';
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(p.title)} · Signal</title>
<link rel="preconnect" href="https://rsms.me"><link rel="stylesheet" href="https://rsms.me/inter/inter.css">
<style>${CSS}</style></head><body>
<div class="shell">${sidebar(p)}
<main class="${p.wide ? 'wide' : ''}">
  ${p.readOnly ? `<div class="ro-banner"><b>Read-only demo.</b> A snapshot of Signal with real X, Hacker News, Mastodon and Lemmy posts ranked by an AI model.
    Approving, live runs and adding posts work in the local app. <a href="https://github.com/EeshanBembi/signal" target="_blank" rel="noreferrer">Code on GitHub ↗</a></div>` : ''}
  <div class="topbar">${tabs}${help}</div>
  ${p.body}
</main></div>
<div id="toast-root"></div>
<script>${p.readOnly ? 'window.SIGNAL_RO=true;' : ''}${JS}</script>
</body></html>`;
}

const CSS = `
:root{
  --bg:#f6f7fb; --panel:#ffffff; --ink:#0f1222; --ink2:#3b4157; --muted:#7a8199; --line:#e7e9f2; --line2:#eef0f6;
  --brand:#5b6cff; --brand2:#a78bfa; --ok:#12a150; --warn:#d97706; --bad:#e5484d; --chip:#f1f3fa;
  --grad:linear-gradient(135deg,#eef2ff 0%,#f5efff 55%,#fdf2f8 100%);
  --shadow:0 1px 2px rgba(16,24,64,.04),0 8px 24px -12px rgba(16,24,64,.12);
  --r:14px;
}
@media (prefers-color-scheme:dark){:root{
  --bg:#0b0c12; --panel:#12141c; --ink:#eef0f8; --ink2:#c3c7d8; --muted:#8a90a8; --line:#23263a; --line2:#1a1d2b;
  --chip:#1c1f2e; --grad:linear-gradient(135deg,#171a33 0%,#1d1730 55%,#24152a 100%);
  --shadow:0 1px 2px rgba(0,0,0,.3),0 8px 24px -12px rgba(0,0,0,.6);
}}
*{box-sizing:border-box} html,body{margin:0;height:100%}
body{font:14px/1.5 "Inter var",Inter,ui-sans-serif,system-ui,-apple-system,sans-serif;font-feature-settings:"cv11","ss01";
  background:var(--bg);color:var(--ink);-webkit-font-smoothing:antialiased}
a{color:inherit;text-decoration:none} .muted{color:var(--muted)} .tiny{font-size:12px} .mono{font-family:ui-monospace,SFMono-Regular,Menlo,monospace}
.shell{display:grid;grid-template-columns:248px 1fr;min-height:100vh}
.side{position:sticky;top:0;height:100vh;padding:18px 14px;border-right:1px solid var(--line);background:var(--panel);display:flex;flex-direction:column;gap:6px}
.brand{display:flex;align-items:center;gap:10px;font-weight:650;font-size:16px;letter-spacing:-.02em;padding:4px 8px 14px}
.side-label{font-size:11px;font-weight:600;letter-spacing:.06em;text-transform:uppercase;color:var(--muted);padding:6px 10px}
.nav-client{display:flex;align-items:center;gap:10px;padding:8px 10px;border-radius:10px;color:var(--ink2);transition:background .15s}
.nav-client:hover{background:var(--chip)} .nav-client.on{background:var(--chip);color:var(--ink);font-weight:550}
.nav-name{flex:1} .nav-ico{width:8px;display:grid;place-items:center;font-size:12px;color:var(--muted)}
.count{font-size:11px;font-weight:600;min-width:22px;text-align:center;padding:1px 7px;border-radius:99px;background:var(--ink);color:var(--panel)}
.dot{width:8px;height:8px;border-radius:99px;background:var(--ok);box-shadow:0 0 0 3px color-mix(in srgb,var(--ok) 18%,transparent)}
.dot.degraded{background:var(--warn);box-shadow:0 0 0 3px color-mix(in srgb,var(--warn) 18%,transparent)}
.dot.failing{background:var(--bad);box-shadow:0 0 0 3px color-mix(in srgb,var(--bad) 18%,transparent)}
.side-foot{margin-top:auto;padding:12px 10px;border-top:1px solid var(--line2);display:grid;gap:6px;color:var(--muted);font-size:12px}
kbd{font:11px/1 ui-monospace,Menlo,monospace;padding:3px 6px;border-radius:6px;border:1px solid var(--line);border-bottom-width:2px;background:var(--panel);color:var(--ink2)}
main{padding:22px 32px 60px;min-width:0} main.wide{padding:0}
.tabs{display:flex;gap:4px;padding:4px;background:var(--panel);border:1px solid var(--line);border-radius:12px;width:max-content;margin-bottom:18px}
.tabs a{padding:6px 14px;border-radius:9px;color:var(--muted);font-weight:500} .tabs a.on{background:var(--ink);color:var(--panel)}
h1{font-size:26px;letter-spacing:-.03em;margin:0;font-weight:650} h2{font-size:15px;margin:0 0 12px;font-weight:600;letter-spacing:-.01em}
.hero{background:var(--grad);border:1px solid var(--line);border-radius:20px;padding:26px 28px;margin-bottom:18px;position:relative;overflow:hidden}
.hero p{margin:6px 0 0;color:var(--ink2);max-width:640px}
.card{background:var(--panel);border:1px solid var(--line);border-radius:var(--r);box-shadow:var(--shadow)}
.pill{display:inline-flex;align-items:center;gap:6px;font-size:12px;font-weight:550;padding:3px 10px;border-radius:99px;background:var(--chip);color:var(--ink2);white-space:nowrap}
.pill.surface{background:color-mix(in srgb,var(--ok) 12%,transparent);color:var(--ok)}
.pill.needs_human,.pill.degraded{background:color-mix(in srgb,var(--warn) 14%,transparent);color:var(--warn)}
.pill.risk,.pill.failing{background:color-mix(in srgb,var(--bad) 12%,transparent);color:var(--bad)}
.pill.healthy{background:color-mix(in srgb,var(--ok) 12%,transparent);color:var(--ok)}
.btn{display:inline-flex;align-items:center;gap:8px;font:inherit;font-weight:550;font-size:13.5px;padding:9px 16px;border-radius:99px;border:1px solid var(--line);
  background:var(--panel);color:var(--ink);cursor:pointer;transition:transform .08s,box-shadow .15s,background .15s}
.btn:hover{box-shadow:var(--shadow)} .btn:active{transform:scale(.97)}
.btn.primary{background:var(--ink);color:var(--panel);border-color:var(--ink)}
.btn.ghost{background:transparent} .btn kbd{background:transparent;border-color:currentColor;opacity:.55;color:inherit}
select.btn{appearance:none;padding-right:30px;background-image:linear-gradient(45deg,transparent 50%,currentColor 50%),linear-gradient(135deg,currentColor 50%,transparent 50%);
  background-position:calc(100% - 16px) 55%,calc(100% - 11px) 55%;background-size:5px 5px;background-repeat:no-repeat}

/* queue */
.queue{display:grid;grid-template-columns:380px 1fr;height:calc(100vh - 62px);margin-top:14px;border-top:1px solid var(--line)}
.list{overflow:auto;border-right:1px solid var(--line);background:var(--panel)}
.list-head{position:sticky;top:0;background:color-mix(in srgb,var(--panel) 88%,transparent);backdrop-filter:blur(8px);padding:14px 18px;border-bottom:1px solid var(--line2);display:flex;align-items:center;justify-content:space-between;z-index:1}
.row{display:block;padding:14px 18px;border-bottom:1px solid var(--line2);position:relative;transition:background .12s}
.row:hover{background:var(--bg)} .row.on{background:var(--bg)}
.row.on::before{content:"";position:absolute;left:0;top:10px;bottom:10px;width:3px;border-radius:0 3px 3px 0;background:linear-gradient(var(--brand),var(--brand2))}
.row-top{display:flex;align-items:center;gap:8px;margin-bottom:6px} .row-top .muted{margin-left:auto;font-size:12px}
.row-text{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;color:var(--ink2);font-size:13.5px}
.mini{height:4px;border-radius:99px;background:var(--line2);margin-top:10px;overflow:hidden}
.mini i{display:block;height:100%;border-radius:99px;background:linear-gradient(90deg,var(--brand),var(--brand2))}
.detail{overflow:auto;padding:26px 32px 24px}
.post{font-size:19px;line-height:1.5;letter-spacing:-.01em;font-weight:500;margin:14px 0 10px;max-width:760px}
.byline{display:flex;gap:10px;align-items:center;color:var(--muted);font-size:13px}
.avatar{width:24px;height:24px;border-radius:99px;display:grid;place-items:center;font-size:11px;font-weight:700;color:#fff;background:linear-gradient(135deg,var(--brand),var(--brand2))}
.grid2{display:grid;grid-template-columns:1.3fr 1fr;gap:14px;margin:22px 0;max-width:980px}
.why{padding:16px 18px} .why ul{margin:0;padding:0;list-style:none;display:grid;gap:10px}
.why li{display:flex;gap:10px;color:var(--ink2)} .why li::before{content:"";flex:none;width:6px;height:6px;margin-top:8px;border-radius:99px;background:var(--brand)}
.chips{display:flex;flex-wrap:wrap;gap:6px;margin-top:14px} .chip{font-size:12px;padding:3px 9px;border-radius:8px;background:var(--chip);color:var(--ink2)}
.meters{padding:16px 18px;display:grid;gap:14px}
.meter-top{display:flex;justify-content:space-between;font-size:12.5px;color:var(--muted);margin-bottom:6px} .meter-top b{color:var(--ink);font-weight:600}
.bar{height:8px;border-radius:99px;background:var(--line2);overflow:hidden} .bar i{display:block;height:100%;border-radius:99px;background:linear-gradient(90deg,var(--brand),var(--brand2));transition:width .6s cubic-bezier(.2,.8,.2,1)}
.drafts{max-width:980px}
.seg{display:flex;gap:6px;margin-bottom:12px;flex-wrap:wrap}
.seg button{font:inherit;font-size:13px;font-weight:550;padding:7px 12px;border-radius:10px;border:1px solid var(--line);background:var(--panel);color:var(--muted);cursor:pointer}
.seg button.on{color:var(--ink);border-color:transparent;background:var(--grad);box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--brand) 35%,transparent)}
.draft{display:none;padding:18px} .draft.on{display:block}
.draft textarea{width:100%;min-height:110px;resize:vertical;border:0;outline:0;background:transparent;color:var(--ink);font:inherit;font-size:15.5px;line-height:1.6}
.draft-foot{display:flex;align-items:center;gap:10px;flex-wrap:wrap;border-top:1px solid var(--line2);padding-top:12px;margin-top:6px}
.counter{margin-left:auto;font-size:12px;color:var(--muted)} .counter.over{color:var(--bad)}
.claim{font-size:12px;padding:3px 9px;border-radius:8px} .claim.ok{background:color-mix(in srgb,var(--ok) 10%,transparent);color:var(--ok)}
.claim.bad{background:color-mix(in srgb,var(--bad) 10%,transparent);color:var(--bad)}
.actionbar{position:sticky;bottom:18px;margin-top:22px;max-width:980px;display:flex;gap:10px;align-items:center;
  padding:10px;border-radius:99px;background:color-mix(in srgb,var(--panel) 85%,transparent);backdrop-filter:blur(12px);border:1px solid var(--line);box-shadow:var(--shadow)}
.actionbar .spacer{flex:1}
.banner{display:flex;gap:14px;align-items:center;padding:14px 18px;border-radius:var(--r);margin:0 24px;
  background:linear-gradient(135deg,color-mix(in srgb,var(--warn) 14%,var(--panel)),var(--panel));border:1px solid color-mix(in srgb,var(--warn) 35%,var(--line))}
.banner .icon{width:34px;height:34px;border-radius:10px;display:grid;place-items:center;background:var(--warn);color:#fff;font-weight:800;flex:none}
.empty{display:grid;place-items:center;text-align:center;height:100%;padding:40px}
.orb{width:120px;height:120px;border-radius:999px;margin:0 auto 18px;background:radial-gradient(circle at 30% 30%,#c7d2fe,#a78bfa 55%,#f0abfc);filter:saturate(1.1);animation:float 6s ease-in-out infinite;box-shadow:0 30px 60px -20px #a78bfa}
@keyframes float{50%{transform:translateY(-8px)}}
@keyframes fade{from{opacity:0;transform:translateY(6px)}}

/* overview + evals */
.flow{display:grid;grid-template-columns:repeat(4,1fr);gap:0;margin-bottom:18px;overflow:hidden}
.step{padding:18px 20px;position:relative;border-right:1px solid var(--line2)} .step:last-child{border-right:0}
.step .n{font-size:28px;font-weight:650;letter-spacing:-.03em} .step .t{font-weight:600;margin-top:2px} .step .d{font-size:12.5px;color:var(--muted);margin-top:2px}
.step .ico{width:30px;height:30px;border-radius:9px;display:grid;place-items:center;margin-bottom:12px;background:var(--grad);box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--brand) 25%,transparent);color:var(--brand);font-weight:700}
.step:not(:last-child)::after{content:"→";position:absolute;right:-9px;top:50%;transform:translateY(-50%);width:18px;height:18px;border-radius:99px;background:var(--panel);border:1px solid var(--line);font-size:11px;display:grid;place-items:center;color:var(--muted);z-index:1}
.cards{display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:14px}
.client-card{padding:18px;display:grid;gap:14px;transition:transform .15s,box-shadow .15s} .client-card:hover{transform:translateY(-2px)}
.client-card .top{display:flex;align-items:center;gap:12px} .client-card h3{margin:0;font-size:16px;letter-spacing:-.01em}
.logo{width:40px;height:40px;border-radius:12px;display:grid;place-items:center;font-weight:700;color:#fff;background:linear-gradient(135deg,var(--brand),var(--brand2))}
.stats{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}
.stat{padding:10px 12px;border-radius:12px;background:var(--bg)} .stat b{display:block;font-size:20px;letter-spacing:-.02em} .stat span{font-size:12px;color:var(--muted)}
.kpis{display:grid;grid-template-columns:repeat(4,1fr);gap:14px;margin-bottom:14px}
.kpi{padding:16px 18px} .kpi .label{font-size:12.5px;color:var(--muted)} .kpi .value{font-size:30px;font-weight:650;letter-spacing:-.03em;margin-top:4px}
.kpi .delta{font-size:12.5px;font-weight:600;margin-top:2px} .up{color:var(--ok)} .down{color:var(--bad)}
.stack{display:flex;height:8px;border-radius:99px;overflow:hidden;margin-top:12px;gap:2px}
.chart{padding:18px 20px;margin-bottom:14px} .legend{display:flex;gap:16px;font-size:12.5px;color:var(--muted)} .legend i{display:inline-block;width:10px;height:10px;border-radius:3px;margin-right:6px;vertical-align:-1px}
table{border-collapse:collapse;width:100%;font-size:13.5px} th,td{text-align:left;padding:11px 14px;border-bottom:1px solid var(--line2)}
th{color:var(--muted);font-weight:500;font-size:12.5px} td.num,th.num{text-align:right;font-variant-numeric:tabular-nums} tr:last-child td{border-bottom:0}
.flips{display:grid;grid-template-columns:1fr 1fr;gap:14px} .flips ul{margin:0;padding:0;list-style:none;display:grid;gap:8px} .flips li{font-size:13px;color:var(--ink2)}
#toast-root{position:fixed;top:18px;right:18px;z-index:10;display:grid;gap:8px}
.toast{min-width:320px;max-width:420px;padding:14px 16px;border-radius:14px;background:var(--ink);color:var(--panel);box-shadow:0 20px 40px -12px rgba(0,0,0,.35);animation:fade .25s ease both}
.toast .acts{display:flex;gap:8px;margin-top:10px} .toast .btn{background:transparent;color:inherit;border-color:color-mix(in srgb,var(--panel) 30%,transparent);padding:6px 12px;font-size:12.5px}
/* product shell additions */
.ro-banner{margin:14px 24px 0;padding:10px 14px;border-radius:12px;font-size:13px;color:var(--ink2);background:var(--grad);border:1px solid var(--line)}
main:not(.wide) .ro-banner{margin:0 0 16px} .ro-banner a{color:var(--brand);font-weight:550}
.topbar{display:flex;align-items:center;gap:14px;flex-wrap:wrap;margin-bottom:18px} .topbar:empty{display:none}
main.wide .topbar{margin:18px 24px 0} .topbar .tabs{margin:0}
.pagehelp{display:flex;gap:9px;align-items:flex-start;color:var(--muted);font-size:13px;max-width:680px;line-height:1.45}
.pagehelp .i{flex:none;width:18px;height:18px;border-radius:99px;display:grid;place-items:center;font:700 11px/1 Georgia,serif;font-style:italic;color:var(--brand);background:var(--chip);margin-top:1px}
.live{display:flex;align-items:center;gap:8px;font-size:12px;font-weight:550;color:var(--muted);padding:7px 10px;margin:-4px 0 6px;border-radius:10px;background:var(--bg)}
.live .pulse{width:8px;height:8px;border-radius:99px;background:var(--muted)}
.live.on{color:var(--ok)} .live.on .pulse{background:var(--ok);animation:pulse 1.8s ease-out infinite}
@keyframes pulse{0%{box-shadow:0 0 0 0 color-mix(in srgb,var(--ok) 55%,transparent)}100%{box-shadow:0 0 0 9px transparent}}
.spin{width:14px;height:14px;border-radius:99px;border:2px solid color-mix(in srgb,currentColor 25%,transparent);border-top-color:currentColor;animation:rot .8s linear infinite;display:inline-block}
@keyframes rot{to{transform:rotate(360deg)}}
.src{display:inline-flex;align-items:center;gap:6px;font-size:12px;font-weight:600;padding:2px 8px;border-radius:7px;background:var(--chip);color:var(--ink2)}
.src.x{background:var(--ink);color:var(--panel)} .src.hn{background:#ff660018;color:#e05a00} .src.mastodon{background:#6364ff18;color:#5a5bd8}
.src.lemmy{background:#00bc8c18;color:#0a9a74} .src.fixture{background:var(--chip);color:var(--muted)}
.st{font-size:12px;font-weight:550;white-space:nowrap} .st.queued{color:var(--muted)} .st.skipped{color:var(--muted)} .st.review{color:var(--brand)}
.st.approved{color:var(--ok)} .st.rejected{color:var(--bad)} .st.held{color:var(--warn)}
.feed td{vertical-align:top} .feed .txt{max-width:560px;color:var(--ink2)} .feed .txt a:hover{text-decoration:underline}
.filters{display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin-bottom:12px}
.filters a{font-size:12.5px;font-weight:550;padding:5px 11px;border-radius:99px;border:1px solid var(--line);background:var(--panel);color:var(--muted)}
.filters a.on{background:var(--ink);color:var(--panel);border-color:var(--ink)}
.toolbar{display:flex;align-items:center;gap:12px;margin-bottom:14px;flex-wrap:wrap} .toolbar .spacer{flex:1}
.hbars{display:grid;gap:10px} .hbar{display:grid;grid-template-columns:150px 1fr 44px;gap:10px;align-items:center;font-size:13px}
.hbar .track{height:10px;border-radius:99px;background:var(--line2);overflow:hidden} .hbar .track i{display:block;height:100%;border-radius:99px;background:linear-gradient(90deg,var(--brand),var(--brand2))}
.hbar .v{text-align:right;font-variant-numeric:tabular-nums;font-weight:600}
.cols{display:flex;align-items:flex-end;gap:6px;height:150px;padding-top:10px}
.cols .c{flex:1;display:flex;flex-direction:column;align-items:center;gap:6px;height:100%;justify-content:flex-end;min-width:0}
.cols .c i{display:block;width:100%;max-width:34px;border-radius:7px 7px 3px 3px;background:linear-gradient(var(--brand2),var(--brand));min-height:3px}
.cols .c span{font-size:10.5px;color:var(--muted);white-space:nowrap}
.panel{padding:18px 20px} .panel h2{display:flex;align-items:center;gap:8px}
.grid-2{display:grid;grid-template-columns:1fr 1fr;gap:14px;margin-bottom:14px} .grid-3{display:grid;grid-template-columns:repeat(3,1fr);gap:14px;margin-bottom:14px}
.funnel{display:grid;grid-template-columns:repeat(5,1fr);gap:8px}
.funnel .f{padding:14px;border-radius:12px;background:var(--bg);position:relative} .funnel .f b{display:block;font-size:24px;letter-spacing:-.02em}
.funnel .f span{font-size:12px;color:var(--muted)} .funnel .f em{font-style:normal;font-size:11.5px;color:var(--brand);font-weight:600}
form.stack-form{display:grid;gap:18px;max-width:820px}
.field{display:grid;gap:6px} .field label{font-weight:600;font-size:13.5px} .field .hint{font-size:12.5px;color:var(--muted)}
.input,textarea.input{font:inherit;padding:10px 12px;border-radius:10px;border:1px solid var(--line);background:var(--panel);color:var(--ink);width:100%}
.input:focus{outline:2px solid color-mix(in srgb,var(--brand) 45%,transparent);outline-offset:0}
textarea.input{min-height:90px;resize:vertical} textarea.brief{min-height:420px;font:13px/1.55 ui-monospace,SFMono-Regular,Menlo,monospace}
.checks{display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:8px}
.check{display:flex;gap:10px;align-items:flex-start;padding:12px;border-radius:12px;border:1px solid var(--line);background:var(--panel);cursor:pointer}
.check input{margin-top:3px} .check b{display:block;font-size:13.5px} .check span{font-size:12px;color:var(--muted)}
.check.blocked{opacity:.65}
.nums{display:grid;grid-template-columns:repeat(4,1fr);gap:10px}
.notice{padding:12px 16px;border-radius:12px;margin-bottom:14px;font-size:13.5px;background:color-mix(in srgb,var(--ok) 10%,var(--panel));border:1px solid color-mix(in srgb,var(--ok) 30%,var(--line))}
.notice.err{background:color-mix(in srgb,var(--bad) 8%,var(--panel));border-color:color-mix(in srgb,var(--bad) 30%,var(--line))}
.how{display:grid;grid-template-columns:repeat(4,1fr);gap:14px;margin-bottom:18px}
.how .card{padding:16px 18px} .how .num{font-size:12px;font-weight:700;color:var(--brand);letter-spacing:.04em} .how h3{margin:6px 0 4px;font-size:15px} .how p{margin:0;font-size:13px;color:var(--muted)}
.add-card{display:grid;place-items:center;text-align:center;border-style:dashed;color:var(--muted);min-height:170px;box-shadow:none}
.add-card:hover{color:var(--ink);border-color:var(--brand)} .add-card .plus{font-size:28px;line-height:1;color:var(--brand)}
.activity li{display:flex;gap:10px;align-items:baseline;padding:9px 0;border-bottom:1px solid var(--line2);font-size:13px} .activity li:last-child{border-bottom:0}
.activity{list-style:none;margin:0;padding:0} .activity .when{margin-left:auto;color:var(--muted);font-size:12px;white-space:nowrap}
.srcs{display:grid;gap:12px} .srcrow{display:flex;gap:16px;align-items:center;padding:16px 18px}
.srcrow .meta{flex:1} .srcrow h3{margin:0 0 2px;font-size:15px}
@media (max-width:1100px){.how,.grid-2,.grid-3,.funnel,.nums{grid-template-columns:1fr 1fr}}
@media (max-width:1100px){.queue{grid-template-columns:1fr}.list{max-height:40vh}.grid2{grid-template-columns:1fr}.kpis{grid-template-columns:repeat(2,1fr)}}
`;

const JS = `
(() => {
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const toast = (html, ms = 6000) => {
    const t = document.createElement('div'); t.className = 'toast'; t.innerHTML = html;
    $('#toast-root').appendChild(t); setTimeout(() => t.remove(), ms); return t;
  };
  window.signalToast = toast;

  const pick = (i) => {
    const tabs = $$('.seg button'); if (!tabs[i]) return;
    tabs.forEach((b, j) => b.classList.toggle('on', i === j));
    $$('.draft').forEach((d, j) => d.classList.toggle('on', i === j));
    const f = $('#approve-form'); if (f) { f.dataset.angle = i; }
  };
  $$('.seg button').forEach((b, i) => b.addEventListener('click', () => pick(i)));

  $$('.draft textarea').forEach((ta) => {
    const c = ta.closest('.draft').querySelector('.counter');
    const upd = () => { c.textContent = ta.value.length + ' / 280'; c.classList.toggle('over', ta.value.length > 280); };
    ta.addEventListener('input', upd); upd();
  });

  const readOnly = () => { toast('<b>Read-only demo.</b> Approving and live runs work in the local app.', 3500); };
  if (window.SIGNAL_RO) document.addEventListener('submit', (e) => { e.preventDefault(); readOnly(); }, true);
  const approve = () => {
    if (window.SIGNAL_RO) { readOnly(); return; }
    const f = $('#approve-form'); if (!f) return;
    const active = $('.draft.on textarea');
    if (active) { f.text.value = active.value; f.original.value = active.dataset.original; f.angle.value = f.dataset.angle || 0; }
    f.submit();
  };
  $('#approve-btn')?.addEventListener('click', approve);

  const go = (dir) => {
    const rows = $$('.row'); const i = rows.findIndex((r) => r.classList.contains('on'));
    const next = rows[Math.min(rows.length - 1, Math.max(0, i + dir))]; if (next && next !== rows[i]) location.href = next.href;
  };

  document.addEventListener('keydown', (e) => {
    if (e.target.matches('textarea, input, select') || e.metaKey || e.ctrlKey) return;
    if (e.key === 'j') go(1); else if (e.key === 'k') go(-1);
    else if (e.key === 'a') approve();
    else if (e.key === 'r') $('#reject-reason')?.focus();
    else if (['1', '2', '3'].includes(e.key)) pick(Number(e.key) - 1);
  });

  const done = $('#just-approved');
  if (done) {
    const text = done.dataset.text, url = done.dataset.url;
    const t = toast('<b>Approved.</b> It is now an eval case. Post it from your own account.<div class="acts"></div>', 9000);
    const acts = t.querySelector('.acts');
    if (text) {
      const b = document.createElement('button'); b.className = 'btn'; b.textContent = 'Copy reply';
      b.addEventListener('click', async () => { await navigator.clipboard.writeText(text); b.textContent = 'Copied ✓'; });
      acts.appendChild(b);
    }
    if (url && (url.startsWith('https://') || url.startsWith('http://'))) {
      const a = document.createElement('a'); a.className = 'btn'; a.target = '_blank'; a.rel = 'noreferrer';
      a.href = url; a.textContent = 'Open thread ↗'; acts.appendChild(a);
    }
  }
  const watch = $('[data-watch]');
  if (watch) {
    const url = watch.dataset.watch;
    const poll = async () => {
      try {
        const s = await (await fetch(url)).json();
        if (!s.running) { location.reload(); return; }
      } catch (e) {}
      setTimeout(poll, 2500);
    };
    setTimeout(poll, 2500);
  }

  const rej = $('#just-rejected');
  if (rej) { const t = toast('<b>Rejected.</b> Logged as an eval case: <span></span>', 4000); t.querySelector('span').textContent = rej.dataset.reason; }
})();
`;
