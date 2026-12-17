import type { LeadState, MetricRowStored as MetricRow, Task } from '@mc/contract';
import { describe, expect, it } from 'vitest';
import { buildOverview, cycleMinutes, diffLead, diffTasks, median, metricsSummary, throughputByDay } from './domain.js';

const task = (over: Partial<Task> = {}): Task => ({
  slack_channel_id: 'C1',
  slack_thread_ts: '1.1',
  linear_issue: 'X-1',
  branch: 'b',
  worktree: '/w',
  status: 'in_progress',
  assigned_agent: 'frontend-dev',
  hop_count: 0,
  fail_loops: 0,
  notes_file: 'state/tickets/X-1.md',
  ...over,
});

describe('diffTasks', () => {
  it('emits ticket_created with the start time for a new ticket', () => {
    const ev = diffTasks({}, { 'X-1': task({ started_at: '2026-01-01T10:00:00Z', summary: 'do it' }) });
    expect(ev).toHaveLength(1);
    expect(ev[0]).toMatchObject({ kind: 'ticket_created', ticket: 'X-1', ts: '2026-01-01T10:00:00Z' });
  });

  it('emits status, pr, qa and checks changes', () => {
    const prev = { 'X-1': task() };
    const next = {
      'X-1': task({ status: 'waiting_qa', pr: 12, fail_loops: 1, pr_checks: 'pass' }),
    };
    const kinds = diffTasks(prev, next).map((e) => e.kind);
    expect(kinds).toEqual(['status_changed', 'pr_linked', 'qa_failed', 'checks_changed']);
  });

  it('is silent when nothing changed', () => {
    const t = { 'X-1': task() };
    expect(diffTasks(t, t)).toEqual([]);
  });
});

describe('diffLead', () => {
  const lead = (o: Partial<LeadState> = {}): LeadState => ({ channel_id: 'C1', halted: false, ...o });
  it('does nothing on first read', () => {
    expect(diffLead(null, lead())).toEqual([]);
  });
  it('detects halt, resume and setting changes', () => {
    expect(diffLead(lead(), lead({ halted: true, halt_reason: 'stop_all' }))[0]?.kind).toBe('halted');
    expect(diffLead(lead({ halted: true }), lead())[0]?.kind).toBe('resumed');
    const ev = diffLead(lead({ max_active: 3 }), lead({ max_active: 2 }));
    expect(ev[0]).toMatchObject({ kind: 'setting_changed', payload: { name: 'max_active', from: 3, to: 2 } });
  });
});

describe('metrics', () => {
  const row = (o: Partial<MetricRow>): MetricRow => ({
    ticket: 'T-1',
    outcome: 'merged',
    started_at: '2026-01-01T10:00:00Z',
    ready_at: null,
    closed_at: '2026-01-01T11:30:00Z',
    fail_loops: 0,
    hop_count: 0,
    pr: null,
    ...o,
  });

  it('computes cycle minutes and rejects negative or missing spans', () => {
    expect(cycleMinutes(row({}))).toBe(90);
    expect(cycleMinutes(row({ closed_at: null }))).toBeNull();
    expect(cycleMinutes(row({ closed_at: '2025-01-01T00:00:00Z' }))).toBeNull();
  });

  it('computes median for odd and even sets', () => {
    expect(median([])).toBeNull();
    expect(median([3, 1, 2])).toBe(2);
    expect(median([1, 2, 3, 4])).toBe(3);
  });

  it('summarises', () => {
    const s = metricsSummary([row({}), row({ outcome: 'closed', fail_loops: 2 })]);
    expect(s).toMatchObject({ finished: 2, merged: 1, mergeRate: 0.5, avgFailLoops: 1 });
  });

  it('buckets throughput per local day and zero-fills', () => {
    const now = new Date(2026, 0, 10, 12);
    const closed = new Date(2026, 0, 9, 9).toISOString();
    const out = throughputByDay([row({ closed_at: closed })], 3, now);
    expect(out.map((b) => b.finished)).toEqual([0, 1, 0]);
    expect(out[1]?.merged).toBe(1);
  });
});

describe('buildOverview', () => {
  it('counts statuses, agents and uses 0 for a stale day', () => {
    const tasks = {
      'A-1': task({ status: 'waiting_simon' }),
      'A-2': task({ status: 'blocked', assigned_agent: 'backend-dev' }),
      'A-3': task({ status: 'done' }),
    };
    const o = buildOverview(tasks, { channel_id: 'C1', halted: false, day: '2020-01-01', started_today: 5, max_active: 3 }, '2026-01-01');
    expect(o.counts.active).toBe(2);
    expect(o.counts.byStatus.done).toBe(1);
    expect(o.limits.startedToday).toBe(0);
    expect(o.attention.sort()).toEqual(['A-1', 'A-2']);
  });
});
