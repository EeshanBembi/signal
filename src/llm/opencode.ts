import { execFile } from 'node:child_process';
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
      execFile(
        'opencode',
        ['run', '--pure', '-m', this.name, '--format', 'json', full],
        { cwd: this.cwd, timeout: this.timeoutMs, maxBuffer: 10 * 1024 * 1024 },
        (err, stdout) => {
          try {
            const text = parseOpencodeEvents(stdout);
            if (text) return resolve(text);
            reject(err ?? new Error('opencode returned no text'));
          } catch (e) {
            reject(e);
          }
        },
      );
    });
  }
}
