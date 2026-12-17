import {
  ACTIVE,
  STATUSES,
  STATUS_LABEL,
  SETTING_KEYS,
  type LeadState,
  type MetricRowStored as MetricRow,
  type MetricsSummary,
  type NewEvent,
  type Overview,
  type Status,
  type Task,
} from '@mc/contract';

/** Used when state/lead.json is missing or unreadable. */
export const EMPTY_LEAD: LeadState = { channel_id: '', halted: false };

const label = (s: string) => STATUS_LABEL[s as Status] ?? s;

export function diffTasks(prev: Record<string, Task>, next: Record<string, Task>): NewEvent[] {
  const out: NewEvent[] = [];
  for (const [id, t] of Object.entries(next)) {
    const p = prev[id];
    if (!p) {
      out.push({
        kind: 'ticket_created',
        ticket: id,
        summary: `${id} started with ${t.assigned_agent}${t.summary ? `: ${t.summary}` : ''}`,
        payload: { agent: t.assigned_agent, status: t.status },
        ts: t.started_at,
      });
      continue;
    }
    if (p.status !== t.status) {
      out.push({
        kind: 'status_changed',
        ticket: id,
        summary: `${id}: ${label(p.status)} → ${label(t.status)}`,
        payload: { from: p.status, to: t.status },
      });
    }
    if (t.pr != null && p.pr !== t.pr) {
      out.push({ kind: 'pr_linked', ticket: id, summary: `${id}: PR #${t.pr} opened`, payload: { pr: t.pr } });
    }
    if (p.assigned_agent !== t.assigned_agent) {
      out.push({
        kind: 'agent_changed',
        ticket: id,
        summary: `${id}: handed to ${t.assigned_agent}`,
        payload: { from: p.assigned_agent, to: t.assigned_agent },
      });
    }
    if ((t.fail_loops ?? 0) > (p.fail_loops ?? 0)) {
      out.push({
        kind: 'qa_failed',
        ticket: id,
        summary: `${id}: failed review, round ${t.fail_loops}`,
        payload: { round: t.fail_loops },
      });
    }
    if (t.pr_checks && p.pr_checks !== t.pr_checks) {
      out.push({
        kind: 'checks_changed',
        ticket: id,
        summary: `${id}: CI ${t.pr_checks}`,
        payload: { checks: t.pr_checks },
      });
    }
  }
  return out;
}

export function diffLead(prev: LeadState | null, next: LeadState): NewEvent[] {
  if (!prev) return [];
  const out: NewEvent[] = [];
  if (!prev.halted && next.halted) {
    out.push({
      kind: 'halted',
      ticket: null,
      summary: `Team halted${next.halt_reason ? ` (${next.halt_reason})` : ''}`,
      payload: { reason: next.halt_reason ?? null },
    });
  } else if (prev.halted && !next.halted) {
    out.push({ kind: 'resumed', ticket: null, summary: 'Team resumed', payload: {} });
  }
  for (const k of SETTING_KEYS) {
    if (prev[k] !== next[k]) {
      out.push({
        kind: 'setting_changed',
        ticket: null,
        summary: `${k} ${String(prev[k] ?? 'unset')} → ${String(next[k] ?? 'unset')}`,
        payload: { name: k, from: prev[k] ?? null, to: next[k] ?? null },
      });
    }
  }
  return out;
}

export function cycleMinutes(m: Pick<MetricRow, 'started_at' | 'closed_at'>): number | null {
  if (!m.started_at || !m.closed_at) return null;
  const ms = Date.parse(m.closed_at) - Date.parse(m.started_at);
  return Number.isFinite(ms) && ms >= 0 ? Math.round(ms / 60000) : null;
}

export function median(xs: number[]): number | null {
  if (xs.length === 0) return null;
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? (s[mid] as number) : Math.round(((s[mid - 1] as number) + (s[mid] as number)) / 2);
}

const dayKey = (d: Date) => d.toLocaleDateString('sv-SE');

export function throughputByDay(rows: MetricRow[], days: number, now = new Date()) {
  const buckets = new Map<string, { day: string; finished: number; merged: number }>();
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(now);
    d.setDate(d.getDate() - i);
    const key = dayKey(d);
    buckets.set(key, { day: key, finished: 0, merged: 0 });
  }
  for (const r of rows) {
    if (!r.closed_at) continue;
    const b = buckets.get(dayKey(new Date(r.closed_at)));
    if (!b) continue;
    b.finished += 1;
    if (r.outcome === 'merged') b.merged += 1;
  }
  return [...buckets.values()];
}

export function metricsSummary(rows: MetricRow[]): MetricsSummary {
  const cycles = rows.map(cycleMinutes).filter((x): x is number => x != null);
  const merged = rows.filter((r) => r.outcome === 'merged').length;
  const fails = rows.map((r) => r.fail_loops ?? 0);
  return {
    finished: rows.length,
    merged,
    mergeRate: rows.length ? merged / rows.length : null,
    medianCycleMin: median(cycles),
    avgFailLoops: fails.length ? fails.reduce((a, b) => a + b, 0) / fails.length : null,
  };
}

export function buildOverview(tasks: Record<string, Task>, lead: LeadState, today = dayKey(new Date())): Overview {
  const list = Object.entries(tasks).map(([id, t]) => ({ id, ...t }));
  const byStatus = Object.fromEntries(STATUSES.map((s) => [s, 0])) as Record<Status, number>;
  const byAgent: Record<string, number> = {};
  for (const t of list) {
    byStatus[t.status] += 1;
    if ((ACTIVE as readonly string[]).includes(t.status)) {
      byAgent[t.assigned_agent] = (byAgent[t.assigned_agent] ?? 0) + 1;
    }
  }
  const active = list.filter((t) => (ACTIVE as readonly string[]).includes(t.status)).length;
  return {
    lead,
    counts: { byStatus, byAgent, active, total: list.length },
    limits: {
      startedToday: lead.day === today ? (lead.started_today ?? 0) : 0,
      maxPerDay: lead.max_tickets_per_day ?? null,
      active,
      maxActive: lead.max_active ?? null,
    },
    attention: list.filter((t) => t.status === 'waiting_simon' || t.status === 'blocked').map((t) => t.id),
  };
}
