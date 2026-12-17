import type { DashboardDoc, DashEvent, Layout, LeadState, MetricRowStored, NewEvent, Task, TaskMap, TaskWithId } from '@mc/contract';
import pg from 'pg';
import { MIGRATIONS } from './migrations.js';
import type { Repository } from './repository.js';

type Queryable = Pick<pg.PoolClient, 'query'>;

const iso = (v: unknown): string | null => (v ? new Date(v as string | Date).toISOString() : null);

function toEvent(row: Record<string, unknown>): DashEvent {
  return {
    id: Number(row.id),
    ts: new Date(row.ts as string | Date).toISOString(),
    kind: row.kind as string,
    ticket: (row.ticket as string | null) ?? null,
    summary: row.summary as string,
    payload: (row.payload as Record<string, unknown>) ?? {},
  };
}

function toMetric(row: Record<string, unknown>): MetricRowStored {
  return {
    ticket: row.ticket as string,
    outcome: row.outcome as MetricRowStored['outcome'],
    started_at: iso(row.started_at),
    ready_at: iso(row.ready_at),
    closed_at: iso(row.closed_at),
    fail_loops: (row.fail_loops as number | null) ?? null,
    hop_count: (row.hop_count as number | null) ?? null,
    pr: (row.pr as number | null) ?? null,
  };
}

export class PostgresRepository implements Repository {
  private pool: pg.Pool;

  constructor(connectionString: string) {
    this.pool = new pg.Pool({ connectionString, max: 8 });
    this.pool.on('error', (err) => console.error('[db] idle client error', err.message));
  }

  async migrate() {
    await this.pool.query('CREATE TABLE IF NOT EXISTS _migrations (id text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())');
    for (const m of MIGRATIONS) {
      const client = await this.pool.connect();
      try {
        await client.query('BEGIN');
        // Serialise concurrent starters (e.g. tsx watch restarts).
        await client.query('SELECT pg_advisory_xact_lock(727274)');
        const done = await client.query('SELECT 1 FROM _migrations WHERE id = $1', [m.id]);
        if (done.rowCount === 0) {
          await client.query(m.sql);
          await client.query('INSERT INTO _migrations (id) VALUES ($1)', [m.id]);
          console.log(`[db] applied ${m.id}`);
        }
        await client.query('COMMIT');
      } catch (e) {
        await client.query('ROLLBACK');
        throw e;
      } finally {
        client.release();
      }
    }
  }

  ping() {
    return this.pool.query('SELECT 1').then(() => true, () => false);
  }

  close() {
    return this.pool.end();
  }

  private async transact<T>(fn: (c: pg.PoolClient) => Promise<T>): Promise<T> {
    const c = await this.pool.connect();
    try {
      await c.query('BEGIN');
      const out = await fn(c);
      await c.query('COMMIT');
      return out;
    } catch (e) {
      await c.query('ROLLBACK');
      throw e;
    } finally {
      c.release();
    }
  }

  private async insertEvents(client: Queryable, events: NewEvent[]): Promise<DashEvent[]> {
    const stored: DashEvent[] = [];
    for (const e of events) {
      const ts = e.ts && !Number.isNaN(Date.parse(e.ts)) ? e.ts : null;
      const r = await client.query(
        `INSERT INTO events (ts, kind, ticket, summary, payload)
         VALUES (COALESCE($1::timestamptz, now()), $2, $3, $4, $5)
         RETURNING id, ts, kind, ticket, summary, payload`,
        [ts, e.kind, e.ticket, e.summary, JSON.stringify(e.payload)],
      );
      stored.push(toEvent(r.rows[0]));
    }
    return stored;
  }

  appendEvents(events: NewEvent[]) {
    return this.transact((c) => this.insertEvents(c, events));
  }

  async listEvents({ limit, kind, ticket }: { limit: number; kind?: string; ticket?: string }) {
    const where: string[] = [];
    const args: unknown[] = [];
    if (kind) where.push(`kind = $${args.push(kind)}`);
    if (ticket) where.push(`ticket = $${args.push(ticket)}`);
    const r = await this.pool.query(
      `SELECT id, ts, kind, ticket, summary, payload FROM events
       ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
       ORDER BY ts DESC, id DESC LIMIT $${args.push(limit)}`,
      args,
    );
    return r.rows.map(toEvent);
  }

  async tasksSnapshot(): Promise<TaskMap> {
    const r = await this.pool.query('SELECT ticket, data FROM tasks');
    return Object.fromEntries(r.rows.map((x) => [x.ticket as string, x.data as Task]));
  }

  async listTasks(): Promise<TaskWithId[]> {
    const r = await this.pool.query('SELECT ticket, data FROM tasks ORDER BY updated_at DESC');
    return r.rows.map((x) => ({ id: x.ticket as string, ...(x.data as Task) }));
  }

  async getTask(id: string) {
    const r = await this.pool.query('SELECT data FROM tasks WHERE ticket = $1', [id]);
    return r.rowCount ? (r.rows[0].data as Task) : null;
  }

  applyTasks(next: TaskMap, events: NewEvent[]) {
    return this.transact(async (c) => {
      const stored = await this.insertEvents(c, events);
      for (const [id, t] of Object.entries(next)) {
        await c.query(
          `INSERT INTO tasks (ticket, status, agent, data) VALUES ($1,$2,$3,$4)
           ON CONFLICT (ticket) DO UPDATE SET status=$2, agent=$3, data=$4, updated_at=now()`,
          [id, t.status, t.assigned_agent, JSON.stringify(t)],
        );
      }
      await c.query('DELETE FROM tasks WHERE NOT (ticket = ANY($1::text[]))', [Object.keys(next)]);
      return stored;
    });
  }

  async getLead() {
    const r = await this.pool.query("SELECT value FROM kv WHERE key = 'lead'");
    return (r.rows[0]?.value as LeadState | undefined) ?? null;
  }

  applyLead(next: LeadState, events: NewEvent[]) {
    return this.transact(async (c) => {
      const stored = await this.insertEvents(c, events);
      await c.query(`INSERT INTO kv (key, value) VALUES ('lead', $1) ON CONFLICT (key) DO UPDATE SET value = $1`, [JSON.stringify(next)]);
      return stored;
    });
  }

  async knownMetricTickets() {
    const r = await this.pool.query('SELECT ticket FROM metrics');
    return new Set(r.rows.map((x) => x.ticket as string));
  }

  async listMetrics() {
    const r = await this.pool.query('SELECT * FROM metrics ORDER BY closed_at ASC NULLS LAST');
    return r.rows.map(toMetric);
  }

  async getMetric(ticket: string) {
    const r = await this.pool.query('SELECT * FROM metrics WHERE ticket = $1', [ticket]);
    return r.rowCount ? toMetric(r.rows[0]) : null;
  }

  applyMetrics(rows: MetricRowStored[], events: NewEvent[]) {
    return this.transact(async (c) => {
      for (const m of rows) {
        await c.query(
          `INSERT INTO metrics (ticket, outcome, started_at, ready_at, closed_at, fail_loops, hop_count, pr)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
           ON CONFLICT (ticket) DO UPDATE SET outcome=$2, started_at=$3, ready_at=$4, closed_at=$5, fail_loops=$6, hop_count=$7, pr=$8`,
          [m.ticket, m.outcome, m.started_at, m.ready_at, m.closed_at, m.fail_loops, m.hop_count, m.pr],
        );
      }
      return this.insertEvents(c, events);
    });
  }

  async getDashboard(id: string): Promise<DashboardDoc | null> {
    const r = await this.pool.query('SELECT id, name, layout, updated_at FROM dashboards WHERE id = $1', [id]);
    if (!r.rowCount) return null;
    const row = r.rows[0];
    return { id: row.id, name: row.name, layout: row.layout as Layout, updated_at: iso(row.updated_at) };
  }

  async saveDashboard(id: string, layout: Layout) {
    await this.pool.query(
      `INSERT INTO dashboards (id, name, layout) VALUES ($1, 'Overview', $2)
       ON CONFLICT (id) DO UPDATE SET layout = $2, updated_at = now()`,
      [id, JSON.stringify(layout)],
    );
  }

  async deleteDashboard(id: string) {
    await this.pool.query('DELETE FROM dashboards WHERE id = $1', [id]);
  }
}
