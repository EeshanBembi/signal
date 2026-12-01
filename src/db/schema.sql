PRAGMA foreign_keys = ON;

-- Raw public posts are shared input. Which client ingested which post is scoped.
CREATE TABLE IF NOT EXISTS posts (
  id TEXT PRIMARY KEY,
  source TEXT NOT NULL,
  url TEXT NOT NULL,
  author TEXT NOT NULL,
  text TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS client_posts (
  client_id TEXT NOT NULL,
  post_id TEXT NOT NULL REFERENCES posts(id),
  ingested_at TEXT NOT NULL,
  PRIMARY KEY (client_id, post_id)
);

CREATE TABLE IF NOT EXISTS recommendations (
  id TEXT PRIMARY KEY,
  client_id TEXT NOT NULL,
  post_id TEXT NOT NULL REFERENCES posts(id),
  rank_json TEXT NOT NULL,
  angles_json TEXT NOT NULL,
  status TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE (client_id, post_id)
);
CREATE INDEX IF NOT EXISTS recs_by_client ON recommendations (client_id, status, created_at);

CREATE TABLE IF NOT EXISTS decisions (
  id TEXT PRIMARY KEY,
  client_id TEXT NOT NULL,
  recommendation_id TEXT NOT NULL REFERENCES recommendations(id),
  reviewer TEXT NOT NULL,
  verdict TEXT NOT NULL,
  reason TEXT,
  note TEXT,
  edited_text TEXT,
  channel TEXT NOT NULL,
  at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS decisions_by_client ON decisions (client_id, at);

CREATE TABLE IF NOT EXISTS eval_cases (
  id TEXT PRIMARY KEY,
  client_id TEXT NOT NULL,
  post_id TEXT NOT NULL REFERENCES posts(id),
  expected TEXT NOT NULL,
  reason TEXT,
  gold_draft TEXT,
  from_decision_id TEXT NOT NULL UNIQUE REFERENCES decisions(id),
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS cases_by_client ON eval_cases (client_id, created_at);

CREATE TABLE IF NOT EXISTS eval_runs (
  id TEXT PRIMARY KEY,
  client_id TEXT NOT NULL,
  model TEXT NOT NULL,
  prompt_version TEXT NOT NULL,
  metrics_json TEXT NOT NULL,
  results_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS llm_calls (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  client_id TEXT NOT NULL,
  purpose TEXT NOT NULL,
  model TEXT NOT NULL,
  ok INTEGER NOT NULL,
  latency_ms INTEGER NOT NULL,
  at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS calls_by_client ON llm_calls (client_id, id);

CREATE TABLE IF NOT EXISTS escalations (
  id TEXT PRIMARY KEY,
  client_id TEXT NOT NULL,
  status TEXT NOT NULL,
  summary TEXT NOT NULL,
  created_at TEXT NOT NULL,
  resolved_at TEXT
);
