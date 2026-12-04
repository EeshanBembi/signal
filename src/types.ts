export type ClientId = string;

export type PostSource = 'hn' | 'fixture' | 'bluesky' | 'mastodon' | 'lemmy' | 'x';

export interface Post {
  id: string;
  source: PostSource;
  url: string;
  author: string;
  text: string;
  createdAt: string;
}

export interface BriefChunk {
  id: string;
  heading: string;
  text: string;
}

export type RankDecision = 'surface' | 'skip' | 'needs_human';

export interface RankResult {
  postId: string;
  score: number;
  relevance?: number;
  confidence: number;
  reasons: string[];
  risks: string[];
  citedChunkIds: string[];
  decision: RankDecision;
  model: string;
  promptVersion: string;
  latencyMs: number;
}

export interface Claim {
  text: string;
  supported: boolean;
  sourceChunkId: string | null;
}

export interface Angle {
  title: string;
  draft: string;
  claims: Claim[];
}

export type RecommendationStatus = 'pending' | 'approved' | 'rejected' | 'edited' | 'escalated' | 'skipped';

export interface Recommendation {
  id: string;
  clientId: ClientId;
  postId: string;
  rank: RankResult;
  angles: Angle[];
  status: RecommendationStatus;
  createdAt: string;
}

export const REJECT_REASONS = [
  'off_strategy',
  'wrong_tone',
  'risky_topic',
  'factually_wrong',
  'too_late',
  'low_value',
  'other',
] as const;
export type RejectReason = (typeof REJECT_REASONS)[number];

export type Verdict = 'approved' | 'rejected' | 'edited';

export interface Decision {
  id: string;
  recommendationId: string;
  reviewer: string;
  verdict: Verdict;
  reason?: RejectReason;
  note?: string;
  editedText?: string;
  channel: 'slack' | 'web' | 'seed';
  at: string;
}

export type Expected = 'surface' | 'skip' | 'needs_human';

export interface EvalCase {
  id: string;
  clientId: ClientId;
  postId: string;
  expected: Expected;
  reason?: RejectReason;
  goldDraft?: string;
  fromDecisionId: string;
  createdAt: string;
}

export interface CaseResult {
  caseId: string;
  postId: string;
  expected: Expected;
  got: RankDecision | 'error';
  score: number | null;
  confidence: number | null;
  relevance?: number | null;
  risks?: string[];
  latencyMs: number;
  parseFailed: boolean;
}

export interface EvalMetrics {
  n: number;
  precision: number;
  recall: number;
  f1: number;
  escalationRecall: number | null;
  overEscalationRate: number;
  parseFailureRate: number;
  errorRate: number;
  meanLatencyMs: number;
  confusion: Record<Expected, Record<RankDecision | 'error', number>>;
}

export interface EvalRun {
  id: string;
  clientId: ClientId;
  model: string;
  promptVersion: string;
  metrics: EvalMetrics;
  results: CaseResult[];
  createdAt: string;
}

export type HealthStatus = 'healthy' | 'degraded' | 'failing';

export interface Escalation {
  id: string;
  clientId: ClientId;
  status: HealthStatus;
  summary: string;
  createdAt: string;
  resolvedAt: string | null;
}

export interface PipelineRun {
  id: string;
  clientId: ClientId;
  trigger: 'manual' | 'autopilot' | 'cli';
  startedAt: string;
  finishedAt: string | null;
  sources: { source: string; fetched: number; kept: number; added: number; error?: string }[];
  added: number;
  ranked: number;
  surfaced: number;
  needsHuman: number;
  skipped: number;
  failed: number;
  errors: string[];
}

export type FeedStatus = 'queued' | 'skipped' | 'review' | 'approved' | 'rejected' | 'held';

export interface FeedItem {
  post: Post;
  ingestedAt: string;
  status: FeedStatus;
  recommendationId?: string;
  decision?: RankDecision;
  score?: number;
  relevance?: number;
  reason?: string;
}
