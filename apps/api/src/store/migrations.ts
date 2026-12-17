export const MIGRATIONS: { id: string; sql: string }[] = [
  {
    id: '001_init',
    sql: `
      CREATE TABLE tasks (
        ticket     text PRIMARY KEY,
        status     text NOT NULL,
        agent      text NOT NULL,
        data       jsonb NOT NULL,
        updated_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE TABLE events (
        id      bigserial PRIMARY KEY,
        ts      timestamptz NOT NULL DEFAULT now(),
        kind    text NOT NULL,
        ticket  text,
        summary text NOT NULL,
        payload jsonb NOT NULL DEFAULT '{}'
      );
      CREATE INDEX events_ts_idx ON events (ts DESC);
      CREATE INDEX events_ticket_idx ON events (ticket, ts DESC);
      CREATE TABLE metrics (
        ticket     text PRIMARY KEY,
        outcome    text NOT NULL,
        started_at timestamptz,
        ready_at   timestamptz,
        closed_at  timestamptz,
        fail_loops int,
        hop_count  int,
        pr         int
      );
      CREATE TABLE dashboards (
        id         text PRIMARY KEY,
        name       text NOT NULL,
        layout     jsonb NOT NULL,
        updated_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE TABLE kv (
        key   text PRIMARY KEY,
        value jsonb NOT NULL
      );
    `,
  },
];
