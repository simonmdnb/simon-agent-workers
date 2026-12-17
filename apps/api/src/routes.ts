import { layoutSchema, SETTING_KEYS, type Health, type Layout, type MetricsPayload, type TaskDetail } from '@mc/contract';
import cors from '@fastify/cors';
import Fastify from 'fastify';
import { z } from 'zod';
import type { Bus, BusMessage } from './bus.js';
import type { Config } from './config.js';
import { buildOverview, cycleMinutes, EMPTY_LEAD, metricsSummary, throughputByDay } from './domain.js';
import type { Ingestor } from './ingest.js';
import type { StateSource } from './state-source.js';
import type { Repository } from './store/repository.js';

export const DEFAULT_LAYOUT: Layout = [
  { id: 'kpi-attention', widget: 'kpi-attention', span: 1 },
  { id: 'kpi-active', widget: 'kpi-active', span: 1 },
  { id: 'kpi-daily', widget: 'kpi-daily', span: 1 },
  { id: 'kpi-health', widget: 'kpi-health', span: 1 },
  { id: 'needs-you', widget: 'needs-you', span: 2 },
  { id: 'activity', widget: 'activity', span: 2 },
  { id: 'status-flow', widget: 'status-flow', span: 2 },
  { id: 'agent-load', widget: 'agent-load', span: 2 },
  { id: 'pr-watch', widget: 'pr-watch', span: 2 },
  { id: 'throughput', widget: 'throughput', span: 2 },
  { id: 'cycle-time', widget: 'cycle-time', span: 2 },
  { id: 'worktrees', widget: 'worktrees', span: 2 },
];

const settingBody = z.object({
  name: z.enum(SETTING_KEYS),
  value: z.string().regex(/^[A-Za-z0-9:._-]{1,16}$/),
});

interface Deps {
  repo: Repository;
  state: StateSource;
  cfg: Config;
  bus: Bus;
  ingestor: Ingestor;
}

export function buildServer({ repo, state, cfg, bus, ingestor }: Deps) {
  const app = Fastify({ logger: { level: process.env.LOG_LEVEL ?? 'info' } });
  void app.register(cors, { origin: cfg.webOrigins, methods: ['GET', 'PUT', 'POST'] });

  const readLead = async () => (await state.readLead()) ?? EMPTY_LEAD;

  app.get('/api/health', async (): Promise<Health> => {
    const db = await repo.ping();
    return { ok: db, db, repoRoot: state.root, listeners: bus.size, time: new Date().toISOString() };
  });

  app.get('/api/overview', async () => {
    const [tasks, lead] = await Promise.all([repo.tasksSnapshot(), readLead()]);
    return buildOverview(tasks, lead);
  });

  app.get('/api/tasks', async () => repo.listTasks());

  app.get<{ Params: { id: string } }>('/api/tasks/:id', async (req, reply) => {
    const id = req.params.id;
    if (!/^[A-Za-z][A-Za-z0-9]*-[0-9]+$/.test(id)) return reply.code(400).send({ error: 'bad ticket id' });
    const task = await repo.getTask(id);
    if (!task) return reply.code(404).send({ error: 'not found' });
    const [notes, events, metric] = await Promise.all([
      state.readNotes(task),
      repo.listEvents({ ticket: id, limit: 200 }),
      repo.getMetric(id),
    ]);
    return { id, task, notes, events, metric } satisfies TaskDetail;
  });

  app.get<{ Querystring: { limit?: string; kind?: string } }>('/api/events', async (req) => {
    const limit = Math.min(Math.max(Number(req.query.limit ?? 50) || 50, 1), 500);
    return repo.listEvents({ limit, kind: req.query.kind });
  });

  app.get<{ Querystring: { days?: string } }>('/api/metrics', async (req): Promise<MetricsPayload> => {
    const days = Math.min(Math.max(Number(req.query.days ?? 14) || 14, 1), 90);
    const rows = await repo.listMetrics();
    return {
      summary: metricsSummary(rows),
      throughput: throughputByDay(rows, days),
      tickets: rows.map((m) => ({ ...m, cycleMin: cycleMinutes(m) })),
    };
  });

  app.get('/api/worktrees', async () => state.listWorktrees());

  app.get('/api/settings', async () => {
    const lead = await readLead();
    return Object.fromEntries(SETTING_KEYS.map((k) => [k, lead[k] ?? null]));
  });

  // Settings go through the Lead's script (see StateSource.setSetting) so range checks stay in one place.
  app.put('/api/settings', async (req, reply) => {
    const parsed = settingBody.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: 'invalid setting' });
    const result = await state.setSetting(parsed.data.name, parsed.data.value);
    if (!result.ok) return reply.code(422).send({ error: result.message });
    await ingestor.syncAll();
    return { ok: true, message: result.message };
  });

  const dashboardId = z.string().regex(/^[a-z0-9-]{1,32}$/);

  app.get<{ Params: { id: string } }>('/api/dashboards/:id', async (req, reply) => {
    if (!dashboardId.safeParse(req.params.id).success) return reply.code(400).send({ error: 'bad id' });
    return (await repo.getDashboard(req.params.id)) ?? { id: req.params.id, name: 'Overview', layout: DEFAULT_LAYOUT, updated_at: null };
  });

  app.put<{ Params: { id: string } }>('/api/dashboards/:id', async (req, reply) => {
    if (!dashboardId.safeParse(req.params.id).success) return reply.code(400).send({ error: 'bad id' });
    const parsed = layoutSchema.safeParse((req.body as { layout?: unknown } | null)?.layout);
    if (!parsed.success) return reply.code(400).send({ error: 'invalid layout' });
    await repo.saveDashboard(req.params.id, parsed.data);
    return { ok: true };
  });

  app.delete<{ Params: { id: string } }>('/api/dashboards/:id', async (req) => {
    await repo.deleteDashboard(req.params.id);
    return { ok: true, layout: DEFAULT_LAYOUT };
  });

  app.get('/api/stream', (req, reply) => {
    reply.hijack();
    const res = reply.raw;
    const origin = req.headers.origin;
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
      ...(origin && cfg.webOrigins.includes(origin) ? { 'Access-Control-Allow-Origin': origin } : {}),
    });
    const send = (m: BusMessage) => res.write(`event: mc\ndata: ${JSON.stringify(m)}\n\n`);
    res.write('retry: 2000\n\n');
    const off = bus.subscribe(send);
    const hb = setInterval(() => res.write(': hb\n\n'), 25_000);
    req.raw.on('close', () => {
      clearInterval(hb);
      off();
    });
    send({ type: 'hello', at: new Date().toISOString() });
  });

  return app;
}
