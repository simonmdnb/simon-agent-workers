import { GitBranch, GitPullRequest } from 'lucide-react';
import { Link } from 'react-router-dom';
import { ago, clock } from '../../lib/format';
import { useEvents, useTasks, useWorktrees } from '../../lib/queries';
import { EVENT_LABEL } from '../../lib/status';
import { useLive } from '../../lib/store';
import { ChecksDot, TicketCard } from '../TicketCard';
import { Empty, Skeleton, StatusBadge, TicketLink } from '../ui';

export function NeedsYou() {
  const { data } = useTasks();
  if (!data) return <Skeleton className="m-4 h-24" />;
  const items = data.filter((t) => t.status === 'waiting_simon' || t.status === 'blocked');
  if (!items.length) return <Empty title="All clear" hint="No ticket is waiting for your merge or a decision." />;
  return (
    <ul className="grid gap-2 p-3">
      {items.map((t) => (
        <li key={t.id}><TicketCard t={t} /></li>
      ))}
    </ul>
  );
}

export function ActivityFeed({ limit = 12 }: { limit?: number }) {
  const { data } = useEvents(60);
  const fresh = useLive((s) => s.fresh);
  if (!data) return <Skeleton className="m-4 h-32" />;
  const freshIds = new Set(fresh.slice(0, 5).map((e) => e.id));
  const items = data.slice(0, limit);
  if (!items.length) return <Empty title="No activity yet" hint="Events appear here as tickets move." />;
  return (
    <ol className="divide-y divide-line">
      {items.map((e) => (
        <li key={e.id} className={`flex items-start gap-3 px-4 py-2.5 ${freshIds.has(e.id) ? 'fresh' : ''}`}>
          <span className="num mt-0.5 w-11 shrink-0 text-xs text-faint">{clock(e.ts)}</span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm">{e.summary}</p>
            <p className="text-xs text-muted">{EVENT_LABEL[e.kind] ?? e.kind} · {ago(e.ts)}</p>
          </div>
          {e.ticket ? <TicketLink id={e.ticket} className="mt-0.5" /> : null}
        </li>
      ))}
    </ol>
  );
}

export function PrWatch() {
  const { data } = useTasks();
  if (!data) return <Skeleton className="m-4 h-24" />;
  const items = data.filter((t) => t.pr && t.pr_outcome !== 'merged' && t.pr_outcome !== 'closed');
  if (!items.length) return <Empty title="No open PRs" />;
  return (
    <ul className="divide-y divide-line">
      {items.map((t) => (
        <li key={t.id} className="flex items-center gap-3 px-4 py-2.5">
          <GitPullRequest size={15} className="text-muted" aria-hidden />
          <div className="min-w-0 flex-1">
            <Link to={`/tickets/${t.id}`} className="block truncate text-sm hover:underline">#{t.pr} · {t.summary || t.id}</Link>
            <p className="text-xs text-muted">{t.id} · {t.pr_comments_seen ?? 0} comments</p>
          </div>
          <ChecksDot checks={t.pr_checks} />
          <StatusBadge status={t.status} compact />
        </li>
      ))}
    </ul>
  );
}

export function Worktrees() {
  const { data } = useWorktrees();
  if (!data) return <Skeleton className="m-4 h-24" />;
  if (!data.length) return <Empty title="No worktrees found" />;
  return (
    <ul className="divide-y divide-line">
      {data.map((w) => (
        <li key={w.path} className="flex items-center gap-3 px-4 py-2.5">
          <GitBranch size={15} className="shrink-0 text-muted" aria-hidden />
          <div className="min-w-0 flex-1">
            <p className="truncate font-mono text-xs">{w.branch ?? 'detached'}</p>
            <p className="truncate text-xs text-faint">{w.path}</p>
          </div>
          <span className="font-mono text-xs text-faint">{w.head}</span>
        </li>
      ))}
    </ul>
  );
}
