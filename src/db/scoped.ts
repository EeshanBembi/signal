import { randomUUID } from 'node:crypto';
import type { Db } from './index.js';
import type {
  ClientId, Post, Recommendation, RecommendationStatus, Decision, EvalCase, EvalRun,
  Escalation, HealthStatus, RankResult, Angle, Expected, RejectReason,
} from '../types.js';

const now = () => new Date().toISOString();

type Row = Record<string, unknown>;

function toPost(r: Row): Post {
  return {
    id: r.id as string, source: r.source as Post['source'], url: r.url as string,
    author: r.author as string, text: r.text as string, createdAt: r.created_at as string,
  };
}

function toRec(r: Row): Recommendation {
  return {
    id: r.id as string, clientId: r.client_id as string, postId: r.post_id as string,
    rank: JSON.parse(r.rank_json as string) as RankResult,
    angles: JSON.parse(r.angles_json as string) as Angle[],
    status: r.status as RecommendationStatus, createdAt: r.created_at as string,
  };
}

function toDecision(r: Row): Decision {
  return {
    id: r.id as string, recommendationId: r.recommendation_id as string,
    reviewer: r.reviewer as string, verdict: r.verdict as Decision['verdict'],
    reason: (r.reason as RejectReason | null) ?? undefined, note: (r.note as string | null) ?? undefined,
    editedText: (r.edited_text as string | null) ?? undefined,
    channel: r.channel as Decision['channel'], at: r.at as string,
  };
}

function toCase(r: Row): EvalCase {
  return {
    id: r.id as string, clientId: r.client_id as string, postId: r.post_id as string,
    expected: r.expected as Expected, reason: (r.reason as RejectReason | null) ?? undefined,
    goldDraft: (r.gold_draft as string | null) ?? undefined,
    fromDecisionId: r.from_decision_id as string, createdAt: r.created_at as string,
  };
}

function toRun(r: Row): EvalRun {
  return {
    id: r.id as string, clientId: r.client_id as string, model: r.model as string,
    promptVersion: r.prompt_version as string, metrics: JSON.parse(r.metrics_json as string),
    results: JSON.parse(r.results_json as string), createdAt: r.created_at as string,
  };
}

function toEscalation(r: Row): Escalation {
  return {
    id: r.id as string, clientId: r.client_id as string, status: r.status as HealthStatus,
    summary: r.summary as string, createdAt: r.created_at as string,
    resolvedAt: (r.resolved_at as string | null) ?? null,
  };
}

/**
 * The only data-access API outside src/db. Every read and write is bound to one client,
 * so a bug elsewhere cannot leak one customer's posts, feedback or evals into another's.
 */
export function scope(db: Db, clientId: ClientId) {
  if (!clientId) throw new Error('scope() needs a clientId');

  return {
    clientId,

    transaction<T>(fn: () => T): T {
      return db.transaction(fn)();
    },

    upsertPost(post: Post): void {
      db.prepare(`INSERT INTO posts (id, source, url, author, text, created_at)
        VALUES (@id, @source, @url, @author, @text, @createdAt)
        ON CONFLICT(id) DO NOTHING`).run(post);
      db.prepare(`INSERT INTO client_posts (client_id, post_id, ingested_at) VALUES (?, ?, ?)
        ON CONFLICT DO NOTHING`).run(clientId, post.id, now());
    },

    getPost(postId: string): Post | undefined {
      const r = db.prepare(`SELECT p.* FROM posts p
        JOIN client_posts cp ON cp.post_id = p.id AND cp.client_id = ?
        WHERE p.id = ?`).get(clientId, postId) as Row | undefined;
      return r && toPost(r);
    },

    listPosts(): Post[] {
      return (db.prepare(`SELECT p.* FROM posts p
        JOIN client_posts cp ON cp.post_id = p.id AND cp.client_id = ?
        ORDER BY p.created_at`).all(clientId) as Row[]).map(toPost);
    },

    listUnrankedPosts(limit = 100): Post[] {
      return (db.prepare(`SELECT p.* FROM posts p
        JOIN client_posts cp ON cp.post_id = p.id AND cp.client_id = ?
        LEFT JOIN recommendations r ON r.post_id = p.id AND r.client_id = ?
        WHERE r.id IS NULL ORDER BY p.created_at DESC LIMIT ?`).all(clientId, clientId, limit) as Row[]).map(toPost);
    },

    saveRecommendation(rec: Omit<Recommendation, 'id' | 'clientId' | 'createdAt'> & { id?: string }): Recommendation {
      const full: Recommendation = { ...rec, id: rec.id ?? randomUUID(), clientId, createdAt: now() };
      db.prepare(`INSERT INTO recommendations (id, client_id, post_id, rank_json, angles_json, status, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(client_id, post_id) DO UPDATE SET
          rank_json = excluded.rank_json, angles_json = excluded.angles_json, status = excluded.status`)
        .run(full.id, clientId, full.postId, JSON.stringify(full.rank), JSON.stringify(full.angles), full.status, full.createdAt);
      return this.getRecommendationByPost(full.postId)!;
    },

    getRecommendation(id: string): Recommendation | undefined {
      const r = db.prepare('SELECT * FROM recommendations WHERE id = ? AND client_id = ?').get(id, clientId) as Row | undefined;
      return r && toRec(r);
    },

    getRecommendationByPost(postId: string): Recommendation | undefined {
      const r = db.prepare('SELECT * FROM recommendations WHERE post_id = ? AND client_id = ?').get(postId, clientId) as Row | undefined;
      return r && toRec(r);
    },

    listRecommendations(opts: { status?: RecommendationStatus; limit?: number } = {}): Recommendation[] {
      const rows = opts.status
        ? db.prepare(`SELECT * FROM recommendations WHERE client_id = ? AND status = ?
            ORDER BY created_at DESC LIMIT ?`).all(clientId, opts.status, opts.limit ?? 200)
        : db.prepare(`SELECT * FROM recommendations WHERE client_id = ?
            ORDER BY created_at DESC LIMIT ?`).all(clientId, opts.limit ?? 200);
      return (rows as Row[]).map(toRec);
    },

    updateRecommendationStatus(id: string, status: RecommendationStatus): void {
      const res = db.prepare('UPDATE recommendations SET status = ? WHERE id = ? AND client_id = ?').run(status, id, clientId);
      if (res.changes === 0) throw new Error(`No recommendation ${id} for client ${clientId}`);
    },

    saveDecision(d: Decision): void {
      if (!this.getRecommendation(d.recommendationId)) {
        throw new Error(`Recommendation ${d.recommendationId} does not belong to client ${clientId}`);
      }
      db.prepare(`INSERT INTO decisions (id, client_id, recommendation_id, reviewer, verdict, reason, note, edited_text, channel, at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO NOTHING`)
        .run(d.id, clientId, d.recommendationId, d.reviewer, d.verdict, d.reason ?? null, d.note ?? null,
          d.editedText ?? null, d.channel, d.at);
    },

    listDecisions(opts: { limit?: number } = {}): Decision[] {
      return (db.prepare(`SELECT * FROM decisions WHERE client_id = ? ORDER BY at DESC, rowid DESC LIMIT ?`)
        .all(clientId, opts.limit ?? 1000) as Row[]).map(toDecision);
    },

    saveEvalCase(c: Omit<EvalCase, 'id' | 'clientId' | 'createdAt'>): EvalCase {
      db.prepare(`INSERT INTO eval_cases (id, client_id, post_id, expected, reason, gold_draft, from_decision_id, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(from_decision_id) DO NOTHING`)
        .run(randomUUID(), clientId, c.postId, c.expected, c.reason ?? null, c.goldDraft ?? null, c.fromDecisionId, now());
      const r = db.prepare('SELECT * FROM eval_cases WHERE from_decision_id = ? AND client_id = ?')
        .get(c.fromDecisionId, clientId) as Row | undefined;
      if (!r) throw new Error(`Decision ${c.fromDecisionId} belongs to another client`);
      return toCase(r);
    },

    listEvalCases(): EvalCase[] {
      return (db.prepare('SELECT * FROM eval_cases WHERE client_id = ? ORDER BY created_at, rowid').all(clientId) as Row[]).map(toCase);
    },

    saveEvalRun(run: Omit<EvalRun, 'id' | 'clientId' | 'createdAt'>): EvalRun {
      const full: EvalRun = { ...run, id: `run_${Date.now().toString(36)}_${randomUUID().slice(0, 4)}`, clientId, createdAt: now() };
      db.prepare(`INSERT INTO eval_runs (id, client_id, model, prompt_version, metrics_json, results_json, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)`)
        .run(full.id, clientId, full.model, full.promptVersion, JSON.stringify(full.metrics), JSON.stringify(full.results), full.createdAt);
      return full;
    },

    getEvalRun(id: string): EvalRun | undefined {
      const r = db.prepare('SELECT * FROM eval_runs WHERE id = ? AND client_id = ?').get(id, clientId) as Row | undefined;
      return r && toRun(r);
    },

    listEvalRuns(): EvalRun[] {
      return (db.prepare('SELECT * FROM eval_runs WHERE client_id = ? ORDER BY created_at DESC').all(clientId) as Row[]).map(toRun);
    },

    logLlmCall(call: { purpose: string; model: string; ok: boolean; latencyMs: number }): void {
      db.prepare('INSERT INTO llm_calls (client_id, purpose, model, ok, latency_ms, at) VALUES (?, ?, ?, ?, ?, ?)')
        .run(clientId, call.purpose, call.model, call.ok ? 1 : 0, Math.round(call.latencyMs), now());
    },

    recentLlmCalls(limit = 50): { ok: boolean; latencyMs: number; model: string }[] {
      return (db.prepare('SELECT ok, latency_ms, model FROM llm_calls WHERE client_id = ? ORDER BY id DESC LIMIT ?')
        .all(clientId, limit) as Row[]).map((r) => ({ ok: r.ok === 1, latencyMs: r.latency_ms as number, model: r.model as string }));
    },

    openEscalation(): Escalation | undefined {
      const r = db.prepare('SELECT * FROM escalations WHERE client_id = ? AND resolved_at IS NULL ORDER BY created_at DESC LIMIT 1')
        .get(clientId) as Row | undefined;
      return r && toEscalation(r);
    },

    createEscalation(status: HealthStatus, summary: string): Escalation {
      const e: Escalation = { id: randomUUID(), clientId, status, summary, createdAt: now(), resolvedAt: null };
      db.prepare('INSERT INTO escalations (id, client_id, status, summary, created_at) VALUES (?, ?, ?, ?, ?)')
        .run(e.id, clientId, status, summary, e.createdAt);
      return e;
    },

    resolveEscalation(id: string): void {
      db.prepare('UPDATE escalations SET resolved_at = ? WHERE id = ? AND client_id = ?').run(now(), id, clientId);
    },
  };
}

export type ClientScope = ReturnType<typeof scope>;
