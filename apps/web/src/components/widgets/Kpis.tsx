import { Activity, Gauge, HeartPulse, Hourglass } from 'lucide-react';
import type { ReactNode } from 'react';
import { ago } from '../../lib/format';
import { useOverview } from '../../lib/queries';
import { ProgressBar, Skeleton } from '../ui';

function Kpi({ label, value, sub, icon, tone, children }: { label: string; value: ReactNode; sub?: ReactNode; icon: ReactNode; tone?: string; children?: ReactNode }) {
  return (
    <div className="flex h-full flex-col justify-between gap-3 p-4">
      <div className="flex items-center justify-between text-muted">
        <span className="text-xs font-medium uppercase tracking-wide">{label}</span>
        <span style={{ color: tone }}>{icon}</span>
      </div>
      <div>
        <div className="num text-3xl font-semibold leading-none" style={{ color: tone }}>{value}</div>
        {sub ? <div className="mt-1.5 text-xs text-muted">{sub}</div> : null}
      </div>
      {children}
    </div>
  );
}

const Loading = () => (
  <div className="space-y-3 p-4">
    <Skeleton className="h-3 w-20" />
    <Skeleton className="h-8 w-16" />
  </div>
);

export function KpiAttention() {
  const { data } = useOverview();
  if (!data) return <Loading />;
  const n = data.attention.length;
  return (
    <Kpi label="Needs you" value={n} icon={<Hourglass size={16} />} tone={n ? 'var(--warn)' : 'var(--ok)'} sub={n ? data.attention.join(', ') : 'Nothing waiting on you'} />
  );
}

export function KpiActive() {
  const { data } = useOverview();
  if (!data) return <Loading />;
  const { active, maxActive } = data.limits;
  return (
    <Kpi label="Active tickets" value={<>{active}<span className="text-lg text-faint"> / {maxActive ?? '–'}</span></>} icon={<Activity size={16} />} sub={`${data.counts.byStatus.queued} queued`}>
      <ProgressBar value={active} max={maxActive} />
    </Kpi>
  );
}

export function KpiDaily() {
  const { data } = useOverview();
  if (!data) return <Loading />;
  const { startedToday, maxPerDay } = data.limits;
  return (
    <Kpi label="Started today" value={<>{startedToday}<span className="text-lg text-faint"> / {maxPerDay ?? '–'}</span></>} icon={<Gauge size={16} />} sub={maxPerDay === 0 ? 'Intake paused' : 'Daily ticket budget'}>
      <ProgressBar value={startedToday} max={maxPerDay} />
    </Kpi>
  );
}

export function KpiHealth() {
  const { data } = useOverview();
  if (!data) return <Loading />;
  const halted = data.lead.halted;
  return (
    <Kpi
      label="Team"
      value={halted ? 'Halted' : 'Running'}
      icon={<HeartPulse size={16} />}
      tone={halted ? 'var(--bad)' : 'var(--ok)'}
      sub={halted ? `Reason: ${data.lead.halt_reason ?? 'unknown'}. Send RESUME in Slack` : `Heartbeat ${ago(data.lead.last_heartbeat)}`}
    />
  );
}
