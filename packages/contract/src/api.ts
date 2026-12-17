// Wire types of the Mission Control REST API. Defined once, imported by apps/api and apps/web.
import type { LeadState } from './generated/lead.js';
import type { MetricRow } from './generated/metrics.js';
import type { Task } from './generated/task.js';
import type { Status } from './domain.js';

export type TaskWithId = Task & { id: string };

export interface DashEvent {
  id: number;
  ts: string;
  kind: string;
  ticket: string | null;
  summary: string;
  payload: Record<string, unknown>;
}

export interface Overview {
  lead: LeadState;
  counts: { byStatus: Record<Status, number>; byAgent: Record<string, number>; active: number; total: number };
  limits: { startedToday: number; maxPerDay: number | null; active: number; maxActive: number | null };
  attention: string[];
}

export interface MetricsSummary {
  finished: number;
  merged: number;
  mergeRate: number | null;
  medianCycleMin: number | null;
  avgFailLoops: number | null;
}

export interface MetricsPayload {
  summary: MetricsSummary;
  throughput: { day: string; finished: number; merged: number }[];
  tickets: (MetricRowStored & { cycleMin: number | null })[];
}

/** A metrics row as stored: every optional field is explicit. */
export interface MetricRowStored {
  ticket: string;
  outcome: MetricRow['outcome'];
  started_at: string | null;
  ready_at: string | null;
  closed_at: string | null;
  fail_loops: number | null;
  hop_count: number | null;
  pr: number | null;
}

export interface TaskDetail {
  id: string;
  task: Task;
  notes: string | null;
  events: DashEvent[];
  metric: MetricRowStored | null;
}

export interface Worktree {
  path: string;
  branch: string | null;
  head: string | null;
}

export interface Health {
  ok: boolean;
  db: boolean;
  repoRoot: string;
  listeners: number;
  time: string;
}
