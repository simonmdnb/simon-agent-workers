import { Columns3, Rows3, Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChecksDot, TicketCard } from '../components/TicketCard';
import { AgentChip, Card, Empty, ErrorNote, Segmented, Skeleton, StatusBadge } from '../components/ui';
import { ago } from '../lib/format';
import { useTasks } from '../lib/queries';
import { AGENT_LABEL, STATUS_META } from '../lib/status';
import { STATUSES, type Status } from '@mc/contract';

export function Tickets() {
  const { data, error } = useTasks();
  const [view, setView] = useState<'board' | 'table'>('board');
  const [q, setQ] = useState('');
  const [agent, setAgent] = useState('all');
  const [showDone, setShowDone] = useState(false);

  const agents = useMemo(() => [...new Set((data ?? []).map((t) => t.assigned_agent))].sort(), [data]);
  const items = useMemo(
    () =>
      (data ?? []).filter((t) => {
        if (!showDone && t.status === 'done') return false;
        if (agent !== 'all' && t.assigned_agent !== agent) return false;
        const needle = q.trim().toLowerCase();
        return !needle || `${t.id} ${t.summary ?? ''} ${t.branch}`.toLowerCase().includes(needle);
      }),
    [data, q, agent, showDone],
  );

  if (error) return <ErrorNote error={error} />;
  if (!data) return <Skeleton className="h-96" />;
  const cols: Status[] = STATUSES.filter((s) => showDone || s !== 'done');

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="mr-auto text-xl font-semibold tracking-tight">Tickets</h1>
        <label className="relative">
          <span className="sr-only">Filter tickets</span>
          <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-faint" aria-hidden />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filter…" className="w-48 rounded-lg border border-line bg-panel py-1.5 pl-8 pr-3 text-sm outline-none focus:border-accent" />
        </label>
        <select aria-label="Agent" value={agent} onChange={(e) => setAgent(e.target.value)} className="rounded-lg border border-line bg-panel px-2.5 py-1.5 text-sm">
          <option value="all">All agents</option>
          {agents.map((a) => <option key={a} value={a}>{AGENT_LABEL[a] ?? a}</option>)}
        </select>
        <label className="flex items-center gap-2 text-sm text-muted"><input type="checkbox" checked={showDone} onChange={(e) => setShowDone(e.target.checked)} className="accent-[var(--accent)]" /> Show done</label>
        <Segmented value={view} onChange={setView} options={[{ value: 'board', label: <Columns3 size={15} aria-label="Board" /> }, { value: 'table', label: <Rows3 size={15} aria-label="Table" /> }]} />
      </div>

      {items.length === 0 ? (
        <Card><Empty title="No tickets match" hint="Clear the filter or show done tickets." /></Card>
      ) : view === 'board' ? (
        <div className="grid gap-4 overflow-x-auto pb-2" style={{ gridTemplateColumns: `repeat(${cols.length}, minmax(240px, 1fr))` }}>
          {cols.map((s) => {
            const col = items.filter((t) => t.status === s);
            const m = STATUS_META[s];
            return (
              <section key={s} aria-label={m.label} className="space-y-2">
                <h2 className="flex items-center gap-2 px-1 text-xs font-medium uppercase tracking-wide text-muted">
                  <span className="size-2 rounded-sm" style={{ background: m.color }} aria-hidden />{m.label}<span className="num text-faint">{col.length}</span>
                </h2>
                {col.map((t) => <TicketCard key={t.id} t={t} showStatus={false} />)}
                {col.length === 0 ? <p className="rounded-xl border border-dashed border-line p-4 text-center text-xs text-faint">Empty</p> : null}
              </section>
            );
          })}
        </div>
      ) : (
        <Card className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="border-b border-line text-left text-xs uppercase tracking-wide text-muted">
              <tr><th className="p-3">Ticket</th><th>Summary</th><th>Status</th><th>Agent</th><th>PR</th><th>Rounds</th><th className="pr-3">Updated</th></tr>
            </thead>
            <tbody className="divide-y divide-line">
              {items.map((t) => (
                <tr key={t.id} className="hover:bg-raised">
                  <td className="p-3"><Link to={`/tickets/${t.id}`} className="font-mono text-xs font-semibold text-accent hover:underline">{t.id}</Link></td>
                  <td className="max-w-md truncate pr-3">{t.summary}</td>
                  <td><StatusBadge status={t.status} /></td>
                  <td><AgentChip agent={t.assigned_agent} /></td>
                  <td className="num">{t.pr ? <span className="inline-flex items-center gap-2">#{t.pr}<ChecksDot checks={t.pr_checks} /></span> : '–'}</td>
                  <td className="num">{t.fail_loops}</td>
                  <td className="pr-3 text-muted">{ago(t.last_activity ?? t.started_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
    </div>
  );
}
