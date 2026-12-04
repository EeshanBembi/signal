import { Command } from 'commander';
import { openApp } from './app.js';
import { runCycle } from './agent/cycle.js';
import { readEnv } from './config.js';
import { fetchXPosts } from './ingest/xembed.js';
import { readFileSync } from 'node:fs';
import { runOnce, silentNotifier, type Notifier } from './agent/pipeline.js';
import { compareRuns } from './evals/compare.js';
import { replayPolicy, runEval } from './evals/run.js';
import { seedLabels } from './feedback/seed.js';
import { ingest, type IngestSource } from './ingest/index.js';
import { makeLlm } from './llm/index.js';
import { checkHealth } from './monitor/health.js';
import { serveWeb } from './review/web.js';
import { startSlack } from './review/slack.js';
import type { EvalMetrics, EvalRun } from './types.js';

const program = new Command().name('signal')
  .description('Find conversations worth joining, draft replies, and turn every reviewer decision into an eval.');

const pct = (x: number | null) => (x === null ? '  —' : `${Math.round(x * 100)}%`.padStart(4));

function printMetrics(run: EvalRun): void {
  const m: EvalMetrics = run.metrics;
  console.log(`\n${run.id}  ${run.model}  ${run.promptVersion}  n=${m.n}`);
  console.log(`  precision ${pct(m.precision)}   recall ${pct(m.recall)}   F1 ${m.f1.toFixed(3)}`);
  console.log(`  escalation recall ${pct(m.escalationRecall)}   over-escalation ${pct(m.overEscalationRate)}   parse failures ${pct(m.parseFailureRate)}   errors ${pct(m.errorRate ?? 0)}   mean latency ${(m.meanLatencyMs / 1000).toFixed(1)}s`);
  console.log('  confusion (rows expected, cols got):            surface  skip  needs_human  error');
  for (const [exp, row] of Object.entries(m.confusion)) {
    console.log(`    ${exp.padEnd(44)} ${String(row.surface).padStart(7)} ${String(row.skip).padStart(5)} ${String(row.needs_human).padStart(12)} ${String(row.error).padStart(6)}`);
  }
}

program.command('init').description('Create the database and list clients').action(() => {
  const app = openApp();
  console.log(`Database: ${app.env.dbPath}\nClients: ${[...app.clients.keys()].join(', ') || '(none)'}\nModel: ${app.env.llm} / ${app.env.model}`);
});

program.command('ingest').requiredOption('-c, --client <id>').option('-s, --source <source>', 'x | hn | mastodon | lemmy | fixtures', 'fixtures')
  .description('Pull public posts for a client').action(async (o) => {
    const app = openApp();
    const { config, scope } = app.client(o.client);
    const r = await ingest(scope, config, o.source as IngestSource, app.env);
    if (r.error) throw new Error(r.error);
    console.log(`${config.name}: fetched ${r.fetched} from ${o.source}, ${r.kept} mention a keyword, ${r.added} new`);
  });

program.command('add-x').requiredOption('-c, --client <id>').requiredOption('-f, --file <path>', 'text file with X post links')
  .option('--no-rank', 'only fetch, do not rank').option('-n, --limit <n>', 'max posts to rank', '100')
  .description('Fetch X posts by link (official embed endpoint, no token) and rank them').action(async (o) => {
    const app = openApp();
    const { config, scope } = app.client(o.client);
    const { added, failed } = await fetchXPosts(readFileSync(o.file, 'utf8'));
    scope.transaction(() => added.forEach((p) => scope.upsertPost(p)));
    console.log(`${config.name}: fetched ${added.length} X posts${failed.length ? `, ${failed.length} failed (${failed[0]})` : ''}`);
    if (!o.rank) return;
    const r = await runCycle(scope, config, app.env, makeLlm(app.env), { trigger: 'cli', rankOnly: true, rankLimit: Number(o.limit), source: 'x' });
    console.log(`ranked ${r.ranked}, surfaced ${r.surfaced}, needs a person ${r.needsHuman}, skipped ${r.skipped}, failed ${r.failed}`);
  });

program.command('cycle').requiredOption('-c, --client <id>').option('-n, --limit <n>', 'max posts to rank', '6')
  .description('Pull every configured source, then rank and draft what is new').action(async (o) => {
    const app = openApp();
    const { config, scope } = app.client(o.client);
    const r = await runCycle(scope, config, app.env, makeLlm(app.env), { trigger: 'cli', rankLimit: Number(o.limit) });
    for (const x of r.sources) console.log(`  ${x.source.padEnd(9)} fetched ${x.fetched}, kept ${x.kept}, new ${x.added}${x.error ? `  (${x.error})` : ''}`);
    console.log(`${config.name}: ${r.added} new posts; ranked ${r.ranked}, surfaced ${r.surfaced}, needs a person ${r.needsHuman}, skipped ${r.skipped}, failed ${r.failed}`);
  });

program.command('seed').requiredOption('-c, --client <id>').description('Import historical reviewer decisions as eval cases')
  .action(async (o) => {
    const app = openApp();
    const { config, scope } = app.client(o.client);
    await ingest(scope, config, 'fixtures', app.env);
    console.log(`Seeded ${seedLabels(scope)} decisions; ${scope.listEvalCases().length} eval cases for ${config.name}`);
  });

program.command('run').requiredOption('-c, --client <id>').option('-n, --limit <n>', 'max posts', '20').option('--slack', 'post to Slack')
  .description('Rank new posts and draft replies for the ones worth joining').action(async (o) => {
    const app = openApp();
    const { config, scope } = app.client(o.client);
    let notifier: Notifier = silentNotifier;
    if (o.slack) notifier = startSlack(app).notifier;
    const s = await runOnce(scope, config, makeLlm(app.env), { limit: Number(o.limit), notifier });
    console.log(`${config.name}: ranked ${s.ranked}, surfaced ${s.surfaced}, needs a person ${s.needsHuman}, skipped ${s.skipped}, failed ${s.failed}`);
    for (const err of s.errors.slice(0, 3)) console.log(`  failed ${err.slice(0, 200)}`);
    if (s.health.status !== 'healthy') console.log(`Health ${s.health.status}: ${s.health.reasons.join('; ')}. Held back ${s.heldBack}.`);
  });

program.command('review').description('Open the web app').option('--live', 'pull and rank new posts on a timer (every SIGNAL_AUTOPILOT_MINUTES, default 15)')
  .action((o) => {
    const env = readEnv();
    if (o.live && env.autopilotMinutes <= 0) env.autopilotMinutes = 15;
    serveWeb(openApp(env));
  });

program.command('slack').description('Run the Slack bot (Socket Mode) and the web UI').action(async () => {
  const app = openApp();
  await startSlack(app).start();
  serveWeb(app);
});

program.command('health').requiredOption('-c, --client <id>').option('--resolve', 'resolve the open escalation')
  .description('Show whether the agent is fit to keep surfacing posts').action((o) => {
    const { config, scope } = openApp().client(o.client);
    if (o.resolve) {
      const open = scope.openEscalation();
      if (open) {
        scope.resolveEscalation(open.id);
        for (const r of scope.listRecommendations({ status: 'escalated' })) scope.updateRecommendationStatus(r.id, 'pending');
        console.log('Resolved.');
      }
    }
    const h = checkHealth(scope, config.thresholds);
    console.log(`${config.name}: ${h.status}${h.reasons.length ? ` (${h.reasons.join('; ')})` : ''}`);
    console.log(`  rejection rate ${pct(h.rejectRate)}  mean confidence ${h.meanConfidence?.toFixed(2) ?? '—'}  model failures ${pct(h.llmFailureRate)}`);
    const open = scope.openEscalation();
    if (open) console.log(`  open escalation since ${open.createdAt}: ${open.summary}`);
  });

const evalCmd = program.command('eval').description('Run and compare evals built from reviewer decisions');

evalCmd.command('run', { isDefault: true }).requiredOption('-c, --client <id>').option('-m, --model <model>')
  .option('-n, --limit <n>').option('-j, --concurrency <n>', 'parallel calls', '4').option('-b, --baseline <runId>', 'exit 1 on regression vs this run')
  .action(async (o) => {
    const app = openApp();
    const { config, scope } = app.client(o.client);
    const llm = makeLlm({ ...app.env, model: o.model ?? app.env.model });
    let done = 0;
    const total = Math.min(scope.listEvalCases().length, o.limit ? Number(o.limit) : Infinity);
    const run = await runEval(scope, config, llm, {
      limit: o.limit ? Number(o.limit) : undefined, concurrency: Number(o.concurrency),
      onCase: (r) => process.stderr.write(`\r  ${++done}/${total} ${r.got === r.expected ? '✓' : '✗'}   `),
    });
    process.stderr.write('\n');
    printMetrics(run);
    if ((run.metrics.errorRate ?? 0) > 0.2) {
      console.log(`\nWARNING: ${Math.round(run.metrics.errorRate * 100)}% of cases errored (timeouts or provider failures). These metrics are not a judgment of the model.`);
      process.exitCode = 1;
    }
    if (o.baseline) {
      const base = scope.getEvalRun(o.baseline);
      if (!base) throw new Error(`No run ${o.baseline} for ${o.client}`);
      const cmp = compareRuns(base, run);
      console.log(cmp.regressed ? `\nREGRESSION vs ${base.id}: ${cmp.regressions.join('; ')}` : `\nNo regression vs ${base.id}.`);
      if (cmp.regressed) process.exitCode = 1;
    }
  });

evalCmd.command('compare').requiredOption('-c, --client <id>').requiredOption('--a <runId>').requiredOption('--b <runId>')
  .action((o) => {
    const { scope } = openApp().client(o.client);
    const a = scope.getEvalRun(o.a);
    const b = scope.getEvalRun(o.b);
    if (!a || !b) throw new Error('Both runs must exist for this client');
    printMetrics(a);
    printMetrics(b);
    const cmp = compareRuns(a, b);
    const show = (label: string, xs: typeof cmp.fixed) => {
      console.log(`\n${label} (${xs.length})`);
      for (const x of xs) console.log(`  expected ${x.expected.padEnd(11)} got ${String(x.got).padEnd(11)} ${scope.getPost(x.postId)?.text.slice(0, 80)}`);
    };
    show('Now right', cmp.fixed);
    show('Now wrong', cmp.broken);
    console.log(cmp.regressed ? `\nREGRESSION: ${cmp.regressions.join('; ')}` : '\nNo regression.');
    if (cmp.regressed) process.exitCode = 1;
  });

evalCmd.command('replay').requiredOption('-c, --client <id>').requiredOption('--run <runId>')
  .description('Re-apply the current decision policy to a stored run, without calling the model')
  .action((o) => {
    const { config, scope } = openApp().client(o.client);
    const base = scope.getEvalRun(o.run);
    if (!base) throw new Error(`No run ${o.run} for ${o.client}`);
    if (!base.results.some((r) => r.risks)) throw new Error('That run predates stored risk tags; re-run it once to enable replay');
    const run = replayPolicy(scope, config, base);
    printMetrics(base);
    printMetrics(run);
    const cmp = compareRuns(base, run);
    console.log(`\nNow right ${cmp.fixed.length}, now wrong ${cmp.broken.length}.${cmp.regressed ? ` REGRESSION: ${cmp.regressions.join('; ')}` : ''}`);
  });

evalCmd.command('list').requiredOption('-c, --client <id>').action((o) => {
  const { scope } = openApp().client(o.client);
  for (const r of scope.listEvalRuns()) {
    console.log(`${r.id}  ${r.createdAt.slice(0, 16)}  ${r.model.padEnd(36)} F1 ${r.metrics.f1.toFixed(3)}  esc ${pct(r.metrics.escalationRecall)}  n=${r.metrics.n}`);
  }
});

program.parseAsync().catch((e: Error) => {
  console.error(`signal: ${e.message}`);
  process.exit(1);
});
