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

export interface Page {
  title: string;
  clients: NavClient[];
  activeClient?: string;
  activeTab?: 'queue' | 'evals';
  body: string;
  wide?: boolean;
}

const MARK = `<svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#6d8bff"/><stop offset="1" stop-color="#a78bfa"/></linearGradient></defs><rect width="24" height="24" rx="7" fill="url(#g)"/><path d="M5 14.5c2.2 0 2.2-5 4.4-5s2.2 5 4.4 5 2.2-5 4.4-5" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round"/></svg>`;

function sidebar(p: Page): string {
  const clients = p.clients.map((c) => `
    <a class="nav-client ${c.id === p.activeClient ? 'on' : ''}" href="/c/${esc(c.id)}">
      <span class="dot ${c.health}" title="${c.health}"></span>
      <span class="nav-name">${esc(c.name)}</span>
      ${c.pending ? `<span class="count">${c.pending}</span>` : ''}
    </a>`).join('');
  return `<aside class="side">
    <a class="brand" href="/">${MARK}<span>Signal</span></a>
    <a class="nav-client ${p.activeClient ? '' : 'on'}" href="/"><span class="nav-ico">◎</span><span class="nav-name">Overview</span></a>
    <div class="side-label" style="margin-top:10px">Clients</div>
    <nav>${clients}</nav>
    <div class="side-foot">
      <div class="kbd-row"><kbd>J</kbd><kbd>K</kbd> move</div>
      <div class="kbd-row"><kbd>A</kbd> approve <kbd>R</kbd> reject</div>
      <div class="kbd-row"><kbd>1</kbd><kbd>2</kbd><kbd>3</kbd> pick draft</div>
      <div class="muted tiny">Signal never posts for you.</div>
    </div>
  </aside>`;
}

export function layout(p: Page): string {
  const tabs = p.activeClient ? `<div class="tabs">
      <a class="${p.activeTab === 'queue' ? 'on' : ''}" href="/c/${esc(p.activeClient)}">Queue</a>
      <a class="${p.activeTab === 'evals' ? 'on' : ''}" href="/c/${esc(p.activeClient)}/evals">Evals</a>
    </div>` : '';
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(p.title)} · Signal</title>
<link rel="preconnect" href="https://rsms.me"><link rel="stylesheet" href="https://rsms.me/inter/inter.css">
<style>${CSS}</style></head><body>
<div class="shell">${sidebar(p)}
<main class="${p.wide ? 'wide' : ''}">
  ${tabs}
  ${p.body}
</main></div>
<div id="toast-root"></div>
<script>${JS}</script>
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
main.wide .tabs{margin:18px 24px 0}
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

  const approve = () => {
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
  const rej = $('#just-rejected');
  if (rej) { const t = toast('<b>Rejected.</b> Logged as an eval case: <span></span>', 4000); t.querySelector('span').textContent = rej.dataset.reason; }
})();
`;
