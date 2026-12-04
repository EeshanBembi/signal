import type { App } from '../app.js';
import { makeLlm } from '../llm/index.js';
import type { Llm } from '../llm/types.js';
import { runCycle } from './cycle.js';
import type { Notifier } from './pipeline.js';

export interface AutopilotStatus {
  enabled: boolean;
  everyMinutes: number;
  running: boolean;
  nextAt: string | null;
}

/**
 * Runs ingest-and-rank cycles in the background: on a timer when enabled, or on demand from the UI.
 * One cycle per client at a time, and clients run one after another so the model isn't flooded.
 */
export class Autopilot {
  private running = new Set<string>();
  private queue: Promise<unknown> = Promise.resolve();
  private timer: NodeJS.Timeout | null = null;
  private nextAt: number | null = null;
  private llm: Llm | null = null;

  constructor(private app: App, private opts: { notifier?: Notifier; llm?: Llm } = {}) {}

  private model(): Llm {
    this.llm ??= this.opts.llm ?? makeLlm(this.app.env);
    return this.llm;
  }

  start(): void {
    const minutes = this.app.env.autopilotMinutes;
    if (minutes <= 0 || this.timer) return;
    const tick = () => {
      this.nextAt = Date.now() + minutes * 60_000;
      for (const id of this.app.clients.keys()) this.trigger(id, 'autopilot');
    };
    this.timer = setInterval(tick, minutes * 60_000);
    this.timer.unref();
    tick();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.nextAt = null;
  }

  isRunning(clientId: string): boolean {
    return this.running.has(clientId);
  }

  /** Queues a cycle; returns false if one is already queued or running for this client. */
  trigger(clientId: string, trigger: 'manual' | 'autopilot' = 'manual', opts: { rankOnly?: boolean; rankLimit?: number; source?: string } = {}): boolean {
    if (this.running.has(clientId)) return false;
    const { config, scope } = this.app.client(clientId);
    this.running.add(clientId);
    this.queue = this.queue
      .then(() => runCycle(scope, config, this.app.env, this.model(), { trigger, notifier: this.opts.notifier, ...opts }))
      .catch((e: Error) => console.error(`signal: cycle for ${clientId} failed: ${e.message}`))
      .finally(() => this.running.delete(clientId));
    return true;
  }

  idle(): Promise<unknown> {
    return this.queue;
  }

  status(): AutopilotStatus {
    return {
      enabled: this.timer !== null, everyMinutes: this.app.env.autopilotMinutes,
      running: this.running.size > 0, nextAt: this.nextAt ? new Date(this.nextAt).toISOString() : null,
    };
  }
}
