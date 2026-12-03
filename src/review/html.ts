export const esc = (s: unknown) =>
  String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

export const pct = (x: number | null | undefined) => (x === null || x === undefined ? '—' : `${Math.round(x * 100)}%`);

export function layout(title: string, body: string): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)} · Signal</title>
<style>
  :root { --bg:#fafaf9; --card:#fff; --ink:#1c1917; --muted:#78716c; --line:#e7e5e4; --accent:#0f766e;
          --warn:#b45309; --bad:#b91c1c; --ok:#15803d; }
  @media (prefers-color-scheme: dark) { :root { --bg:#0c0a09; --card:#1c1917; --ink:#f5f5f4; --muted:#a8a29e;
          --line:#292524; --accent:#2dd4bf; --warn:#f59e0b; --bad:#f87171; --ok:#4ade80; } }
  * { box-sizing: border-box; }
  a { color: var(--accent); }
  body { margin:0; font:15px/1.5 ui-sans-serif, system-ui, -apple-system, sans-serif; background:var(--bg); color:var(--ink); }
  header { border-bottom:1px solid var(--line); padding:14px 24px; display:flex; gap:20px; align-items:baseline; }
  header b { font-size:17px; letter-spacing:-0.01em; }
  header a { color:var(--muted); text-decoration:none; } header a:hover { color:var(--ink); }
  main { max-width:960px; margin:0 auto; padding:24px; }
  h1 { font-size:22px; margin:0 0 4px; letter-spacing:-0.02em; } h2 { font-size:16px; margin:28px 0 10px; }
  .muted { color:var(--muted); } .small { font-size:13px; }
  .card { background:var(--card); border:1px solid var(--line); border-radius:10px; padding:16px 18px; margin:12px 0; }
  .post { white-space:pre-wrap; border-left:3px solid var(--line); padding-left:12px; margin:8px 0 12px; }
  .pill { display:inline-block; font-size:12px; padding:1px 8px; border-radius:99px; border:1px solid var(--line); margin-right:4px; }
  .pill.surface { color:var(--ok); border-color:currentColor; } .pill.needs_human { color:var(--warn); border-color:currentColor; }
  .pill.healthy { color:var(--ok); border-color:currentColor; } .pill.degraded { color:var(--warn); border-color:currentColor; }
  .pill.failing, .pill.risk { color:var(--bad); border-color:currentColor; }
  .angle { border:1px solid var(--line); border-radius:8px; padding:10px 12px; margin:8px 0; }
  .angle textarea { width:100%; font:inherit; background:transparent; color:inherit; border:1px solid var(--line); border-radius:6px; padding:8px; }
  .claim-bad { color:var(--bad); font-size:13px; } .claim-ok { color:var(--muted); font-size:13px; }
  form.inline { display:inline; } .row { display:flex; gap:8px; flex-wrap:wrap; align-items:center; margin-top:8px; }
  button, select { font:inherit; font-size:14px; padding:5px 12px; border-radius:6px; border:1px solid var(--line);
    background:var(--card); color:var(--ink); cursor:pointer; }
  button.primary { background:var(--accent); border-color:var(--accent); color:#fff; }
  table { border-collapse:collapse; width:100%; font-size:14px; } td, th { text-align:left; padding:6px 8px; border-bottom:1px solid var(--line); }
  th { color:var(--muted); font-weight:500; } .nowrap { white-space:nowrap; } td.num, th.num { text-align:right; font-variant-numeric:tabular-nums; }
  .banner { border:1px solid var(--warn); color:var(--warn); border-radius:10px; padding:12px 16px; margin:12px 0; }
  details summary { cursor:pointer; color:var(--muted); font-size:13px; }
</style></head><body>
<header><b>Signal</b><a href="/">Clients</a></header>
<main>${body}</main></body></html>`;
}
