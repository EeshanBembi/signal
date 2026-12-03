import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { CompleteOptions, Llm } from './types.js';

interface OpencodeEvent {
  type: string;
  part?: { type?: string; text?: string };
  error?: { name?: string; data?: { message?: string } };
}

/** Parses `opencode run --format json` output: one JSON event per line. */
export function parseOpencodeEvents(stdout: string): string {
  let text = '';
  for (const line of stdout.split('\n')) {
    if (!line.trim().startsWith('{')) continue;
    const event = JSON.parse(line) as OpencodeEvent;
    if (event.type === 'error') {
      throw new Error(`opencode: ${event.error?.data?.message ?? event.error?.name ?? 'unknown error'}`);
    }
    if (event.type === 'text' && event.part?.text) text += event.part.text;
  }
  return text;
}

const children = new Set<ChildProcess>();
let cleanupInstalled = false;

/** Child CLIs outlive a killed parent unless we stop them; earlier runs left dozens behind. */
function installCleanup(): void {
  if (cleanupInstalled) return;
  cleanupInstalled = true;
  const killAll = () => children.forEach((c) => c.kill('SIGTERM'));
  process.on('exit', killAll);
  for (const sig of ['SIGINT', 'SIGTERM'] as const) {
    process.once(sig, () => {
      killAll();
      process.exit(128 + (sig === 'SIGINT' ? 2 : 15));
    });
  }
}

/**
 * Runs a prompt through the OpenCode CLI, so any model the user has in OpenCode works
 * without a separate API key. The agent runs in an empty temp dir with no tools to use.
 */
export class OpencodeLlm implements Llm {
  private cwd = mkdtempSync(join(tmpdir(), 'signal-oc-'));
  constructor(readonly name: string, private timeoutMs = 120_000) {}

  complete(prompt: string, opts: CompleteOptions = {}): Promise<string> {
    const full = opts.system ? `${opts.system}\n\n${prompt}` : prompt;
    return new Promise((resolve, reject) => {
      // stdin must be closed: `opencode run` reads piped stdin as part of the message and waits for EOF.
      const child = spawn('opencode', ['run', '--pure', '-m', this.name, '--format', 'json', full], {
        cwd: this.cwd, stdio: ['ignore', 'pipe', 'pipe'],
      });
      installCleanup();
      children.add(child);
      let stdout = '';
      let stderr = '';
      child.stdout.on('data', (d: Buffer) => { stdout += d; });
      child.stderr.on('data', (d: Buffer) => { stderr += d; });
      const timer = setTimeout(() => child.kill('SIGTERM'), this.timeoutMs);
      child.on('error', (e) => { clearTimeout(timer); reject(e); });
      child.on('close', (code) => {
        clearTimeout(timer);
        children.delete(child);
        try {
          const text = parseOpencodeEvents(stdout);
          if (text) return resolve(text);
          reject(new Error(`opencode exited ${code} with no text${stderr ? `: ${stderr.slice(0, 300)}` : ''}`));
        } catch (e) {
          reject(e);
        }
      });
    });
  }
}
