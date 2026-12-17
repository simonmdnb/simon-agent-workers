import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { dur } from '../../lib/format';
import { useMetrics, useOverview, useTasks } from '../../lib/queries';
import { AGENT_LABEL, STATUS_META } from '../../lib/status';
import { STATUSES } from '@mc/contract';
import { TicketCard } from '../TicketCard';
import { Empty, Skeleton } from '../ui';

const tip = {
  contentStyle: { background: 'var(--panel)', border: '1px solid var(--line)', borderRadius: 10, color: 'var(--fg)', fontSize: 12 },
  cursor: { fill: 'var(--raised)' },
};
const axis = { stroke: 'var(--faint)', fontSize: 11, tickLine: false, axisLine: false } as const;

export function StatusFlow() {
  const { data } = useOverview();
  if (!data) return <Skeleton className="m-4 h-32" />;
  const total = Math.max(1, data.counts.total);
  return (
    <div className="space-y-3 p-4">
      <div className="flex h-3 overflow-hidden rounded-full bg-raised" role="img" aria-label="Tickets by status">
        {STATUSES.map((s) => {
          const n = data.counts.byStatus[s];
          return n ? <div key={s} style={{ width: `${(n / total) * 100}%`, background: STATUS_META[s].color }} title={`${STATUS_META[s].label}: ${n}`} /> : null;
        })}
      </div>
      <ul className="grid grid-cols-2 gap-x-6 gap-y-2">
        {STATUSES.map((s) => {
          const m = STATUS_META[s];
          return (
            <li key={s} className="flex items-center justify-between text-sm">
              <span className="flex items-center gap-2 text-muted"><span className="size-2.5 rounded-sm" style={{ background: m.color }} aria-hidden />{m.label}</span>
              <span className="num font-medium">{data.counts.byStatus[s]}</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export function AgentLoad() {
  const { data } = useOverview();
  if (!data) return <Skeleton className="m-4 h-32" />;
  const rows = Object.entries(data.counts.byAgent).map(([agent, n]) => ({ agent: AGENT_LABEL[agent] ?? agent, n })).sort((a, b) => b.n - a.n);
  if (!rows.length) return <Empty title="Everyone is idle" hint="Active tickets per agent show here." />;
  return (
    <div className="h-48 p-3">
      <ResponsiveContainer>
        <BarChart data={rows} layout="vertical" margin={{ left: 8, right: 16 }}>
          <XAxis type="number" allowDecimals={false} {...axis} />
          <YAxis type="category" dataKey="agent" width={80} {...axis} stroke="var(--muted)" />
          <Tooltip {...tip} />
          <Bar dataKey="n" name="Active tickets" fill="var(--accent)" radius={[0, 6, 6, 0]} barSize={16} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function Throughput() {
  const { data } = useMetrics(14);
  if (!data) return <Skeleton className="m-4 h-40" />;
  if (!data.tickets.length) return <Empty title="No finished tickets yet" hint="Throughput appears once a ticket completes." />;
  const rows = data.throughput.map((d) => ({ ...d, label: d.day.slice(5) }));
  return (
    <div className="h-48 p-3">
      <ResponsiveContainer>
        <BarChart data={rows} margin={{ left: -18, right: 8 }}>
          <CartesianGrid vertical={false} stroke="var(--line)" />
          <XAxis dataKey="label" {...axis} />
          <YAxis allowDecimals={false} {...axis} />
          <Tooltip {...tip} />
          <Bar dataKey="finished" name="Finished" fill="var(--accent)" radius={[5, 5, 0, 0]} />
          <Bar dataKey="merged" name="Merged" fill="var(--s-done)" radius={[5, 5, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function CycleTime() {
  const { data } = useMetrics(14);
  if (!data) return <Skeleton className="m-4 h-40" />;
  const rows = data.tickets.filter((t) => t.cycleMin != null).slice(-12).map((t) => ({ ticket: t.ticket, min: t.cycleMin as number, outcome: t.outcome }));
  if (!rows.length) return <Empty title="No cycle data yet" />;
  return (
    <div className="h-48 p-3">
      <ResponsiveContainer>
        <BarChart data={rows} margin={{ left: -10, right: 8 }}>
          <CartesianGrid vertical={false} stroke="var(--line)" />
          <XAxis dataKey="ticket" {...axis} />
          <YAxis {...axis} tickFormatter={(v: number) => dur(v)} />
          <Tooltip {...tip} formatter={(v) => [dur(Number(v)), 'Start to close']} />
          <Bar dataKey="min" radius={[5, 5, 0, 0]}>
            {rows.map((r) => <Cell key={r.ticket} fill={r.outcome === 'merged' ? 'var(--s-done)' : 'var(--faint)'} />)}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function MiniBoard() {
  const { data } = useTasks();
  if (!data) return <Skeleton className="m-4 h-32" />;
  const cols = (['in_progress', 'waiting_qa', 'waiting_simon', 'blocked'] as const).map((s) => ({ s, items: data.filter((t) => t.status === s) }));
  return (
    <div className="grid grid-cols-1 gap-3 p-3 md:grid-cols-2 xl:grid-cols-4">
      {cols.map(({ s, items }) => (
        <div key={s} className="space-y-2">
          <p className="flex items-center gap-2 text-xs font-medium text-muted"><span className="size-2 rounded-sm" style={{ background: STATUS_META[s].color }} />{STATUS_META[s].label} <span className="num">{items.length}</span></p>
          {items.map((t) => <TicketCard key={t.id} t={t} showStatus={false} />)}
        </div>
      ))}
    </div>
  );
}
