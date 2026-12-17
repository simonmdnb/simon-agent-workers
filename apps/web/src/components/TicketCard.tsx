import { GitPullRequest, RotateCcw } from 'lucide-react';
import { Link } from 'react-router-dom';
import { ago } from '../lib/format';
import type { TaskWithId as Task } from '@mc/contract';
import { AgentChip, StatusBadge } from './ui';

export function ChecksDot({ checks }: { checks?: string }) {
  if (!checks) return null;
  const color = checks === 'pass' ? 'var(--ok)' : checks === 'fail' ? 'var(--bad)' : 'var(--warn)';
  return (
    <span className="inline-flex items-center gap-1 text-xs text-muted" title={`CI ${checks}`}>
      <span className="size-2 rounded-full" style={{ background: color }} aria-hidden />
      CI {checks}
    </span>
  );
}

export function TicketCard({ t, showStatus = true }: { t: Task; showStatus?: boolean }) {
  return (
    <Link to={`/tickets/${t.id}`} className="block rounded-xl border border-line bg-panel p-3 transition-colors hover:border-accent/50 hover:bg-raised">
      <div className="flex items-center justify-between gap-2">
        <span className="font-mono text-xs font-semibold text-accent">{t.id}</span>
        {showStatus ? <StatusBadge status={t.status} /> : <AgentChip agent={t.assigned_agent} />}
      </div>
      <p className="mt-1.5 line-clamp-2 text-sm leading-snug">{t.summary || 'No summary yet'}</p>
      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
        {showStatus ? <AgentChip agent={t.assigned_agent} /> : null}
        {t.pr ? (
          <span className="inline-flex items-center gap-1">
            <GitPullRequest size={12} aria-hidden /> #{t.pr}
          </span>
        ) : null}
        <ChecksDot checks={t.pr_checks} />
        {t.fail_loops > 0 ? (
          <span className="inline-flex items-center gap-1 text-warn" title="Review rounds that failed">
            <RotateCcw size={12} aria-hidden /> {t.fail_loops}
          </span>
        ) : null}
        <span className="ml-auto">{ago(t.last_activity ?? t.started_at)}</span>
      </div>
    </Link>
  );
}
