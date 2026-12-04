/**
 * Writes a read-only snapshot of the web app as static HTML, for hosting under a path such as
 * https://example.com/signal. Usage: SIGNAL_DB=live.db npx tsx scripts/export-static.ts <outDir> [/base]
 */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { openApp } from '../src/app.js';
import { readEnv } from '../src/config.js';
import { webApp } from '../src/review/web.js';

const [outDir, base = '/signal'] = process.argv.slice(2);
if (!outDir) throw new Error('usage: export-static.ts <outDir> [/base]');

const app = openApp({ ...readEnv(), readOnly: true, autopilotMinutes: 0 });
const web = webApp(app);

/** "/c/lumen?r=abc" -> "/c/lumen/r/abc/": static hosts can't serve query strings as pages. */
function staticPath(href: string): string {
  const [path = '/', query = ''] = href.split('?');
  const r = new URLSearchParams(query.replace(/&amp;/g, '&')).get('r');
  const clean = path.endsWith('/') ? path : `${path}/`;
  return r ? `${clean}r/${r}/` : clean;
}

// Hosts with a strict content-security policy often allow Google Fonts but not rsms.me.
const FONT = '<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap">';

const rewrite = (html: string) =>
  html
    .replace(/<link rel="preconnect" href="https:\/\/rsms\.me"><link rel="stylesheet" href="https:\/\/rsms\.me\/inter\/inter\.css">/, FONT)
    .replace(/(href|action)="(\/[^"]*)"/g, (_, attr: string, href: string) => `${attr}="${base}${staticPath(href)}"`);

const pages = new Set(['/', '/sources', '/new']);
for (const id of app.clients.keys()) {
  for (const tab of ['', '/feed', '/insights', '/evals', '/settings']) pages.add(`/c/${id}${tab}`);
  const { scope } = app.client(id);
  const recs = [...scope.listRecommendations({ status: 'escalated' }), ...scope.listRecommendations({ status: 'pending' })]
    .filter((r) => r.rank.model !== 'seed');
  for (const r of recs) pages.add(`/c/${id}?r=${r.id}`);
}

rmSync(outDir, { recursive: true, force: true });
let n = 0;
for (const page of pages) {
  const res = await web.request(page);
  if (res.status !== 200) throw new Error(`${page}: HTTP ${res.status}`);
  const file = join(outDir, staticPath(page), 'index.html');
  mkdirSync(join(file, '..'), { recursive: true });
  writeFileSync(file, rewrite(await res.text()));
  n++;
}
console.log(`Wrote ${n} pages to ${outDir} for ${base}/`);
