import { Card, ErrorNote, Skeleton } from '../components/ui';
import { CycleTime, Throughput } from '../components/widgets/Charts';
import { dur, pct } from '../lib/format';
import { useMetrics } from '../lib/queries';

const Stat = ({ label, value }: { label: string; value: string }) => (
  <Card className="p-4"><p className="text-xs font-medium uppercase tracking-wide text-muted">{label}</p><p className="num mt-2 text-3xl font-semibold">{value}</p></Card>
);

export function Metrics() {
  const { data, error } = useMetrics(30);
  if (error) return <ErrorNote error={error} />;
  if (!data) return <Skeleton className="h-96" />;
  const s = data.summary;
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-semibold tracking-tight">Metrics</h1>
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat label="Finished" value={String(s.finished)} />
        <Stat label="Merge rate" value={pct(s.mergeRate)} />
        <Stat label="Median cycle" value={dur(s.medianCycleMin)} />
        <Stat label="Avg failed rounds" value={s.avgFailLoops == null ? '–' : s.avgFailLoops.toFixed(1)} />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card><h2 className="border-b border-line px-4 py-3 text-sm font-medium">Throughput (14 days)</h2><Throughput /></Card>
        <Card><h2 className="border-b border-line px-4 py-3 text-sm font-medium">Cycle time</h2><CycleTime /></Card>
      </div>
      <Card className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="border-b border-line text-left text-xs uppercase tracking-wide text-muted"><tr><th className="p-3">Ticket</th><th>Outcome</th><th>Cycle</th><th>Failed rounds</th><th>Hops</th></tr></thead>
          <tbody className="divide-y divide-line">
            {[...data.tickets].reverse().map((t) => (
              <tr key={t.ticket}><td className="p-3 font-mono text-xs font-semibold">{t.ticket}</td><td>{t.outcome}</td><td className="num">{dur(t.cycleMin)}</td><td className="num">{t.fail_loops ?? '–'}</td><td className="num">{t.hop_count ?? '–'}</td></tr>
            ))}
          </tbody>
        </table>
      </Card>
    </div>
  );
}

