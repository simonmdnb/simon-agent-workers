import { ArrowLeft, ExternalLink, GitBranch, GitPullRequest, RotateCcw } from 'lucide-react';
import Markdown from 'react-markdown';
import { Link, useParams } from 'react-router-dom';
import { ChecksDot } from '../components/TicketCard';
import { AgentChip, Card, Empty, ErrorNote, Skeleton, StatusBadge } from '../components/ui';
import { ago, clock, dur } from '../lib/format';
import { useTask } from '../lib/queries';
import { EVENT_LABEL } from '../lib/status';

const Field = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <div className="min-w-0">
    <dt className="text-xs uppercase tracking-wide text-faint">{label}</dt>
    <dd className="mt-0.5 truncate text-sm">{children}</dd>
  </div>
);

export function TicketDetail() {
  const { id } = useParams();
  const { data, error } = useTask(id);
  if (error) return <div className="space-y-3"><BackLink /><ErrorNote error={error} /></div>;
  if (!data) return <Skeleton className="h-96" />;
  const { task: t, notes, events } = data;
  const started = t.started_at ? Date.parse(t.started_at) : null;

  return (
    <div className="space-y-4">
      <BackLink />
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-mono text-sm font-semibold text-accent">{data.id}</p>
          <h1 className="text-xl font-semibold tracking-tight">{t.summary || 'No summary yet'}</h1>
        </div>
        <StatusBadge status={t.status} />
      </div>

      <Card className="p-4">
        <dl className="grid grid-cols-2 gap-4 md:grid-cols-4">
          <Field label="Agent"><AgentChip agent={t.assigned_agent} /></Field>
          <Field label="Branch"><span className="inline-flex items-center gap-1 font-mono text-xs"><GitBranch size={12} aria-hidden />{t.branch}</span></Field>
          <Field label="Pull request">{t.pr ? <span className="inline-flex items-center gap-2"><GitPullRequest size={13} aria-hidden />#{t.pr}<ChecksDot checks={t.pr_checks} /></span> : '–'}</Field>
          <Field label="Age">{started ? dur(Math.round((Date.now() - started) / 60000)) : '–'}</Field>
          <Field label="Review rounds failed"><span className="inline-flex items-center gap-1"><RotateCcw size={12} aria-hidden />{t.fail_loops} / 3</span></Field>
          <Field label="Relay hops">{t.hop_count} / 6</Field>
          <Field label="Last activity">{ago(t.last_activity ?? t.started_at)}</Field>
          <Field label="Links">
            <span className="flex gap-3">
              {t.slack_thread_url ? <a className="inline-flex items-center gap-1 text-accent hover:underline" href={t.slack_thread_url} target="_blank" rel="noreferrer">Slack <ExternalLink size={11} aria-hidden /></a> : null}
              {t.linear_issue && t.linear_issue !== 'none' ? <span className="text-muted">Linear {t.linear_issue}</span> : null}
            </span>
          </Field>
        </dl>
      </Card>

      <div className="grid gap-4 lg:grid-cols-[1fr_340px]">
        <Card className="p-5">
          <h2 className="mb-2 text-sm font-medium text-muted">Agent notes</h2>
          {notes ? <div className="md"><Markdown>{notes}</Markdown></div> : <Empty title="No notes yet" hint={`The agent writes ${t.notes_file} before it reports.`} />}
        </Card>
        <Card className="h-fit">
          <h2 className="border-b border-line px-4 py-3 text-sm font-medium text-muted">Timeline</h2>
          {events.length === 0 ? <Empty title="No events recorded" /> : (
            <ol className="divide-y divide-line">
              {events.map((e) => (
                <li key={e.id} className="px-4 py-2.5">
                  <p className="text-sm">{e.summary}</p>
                  <p className="text-xs text-muted">{EVENT_LABEL[e.kind] ?? e.kind} · {new Date(e.ts).toLocaleDateString()} {clock(e.ts)}</p>
                </li>
              ))}
            </ol>
          )}
        </Card>
      </div>
    </div>
  );
}

const BackLink = () => (
  <Link to="/tickets" className="inline-flex items-center gap-1.5 text-sm text-muted hover:text-fg"><ArrowLeft size={14} aria-hidden /> Tickets</Link>
);
