import { useState } from 'react';
import { Card, ErrorNote, Segmented, Skeleton } from '../components/ui';
import { ActivityFeed } from '../components/widgets/Lists';
import { useEvents } from '../lib/queries';

export function Activity() {
  const { data, error } = useEvents(200);
  const [n, setN] = useState<20 | 50 | 200>(50);
  if (error) return <ErrorNote error={error} />;
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Activity</h1>
          <p className="text-sm text-muted">Every state change the team makes, newest first.</p>
        </div>
        <Segmented value={String(n) as '20' | '50' | '200'} onChange={(v) => setN(Number(v) as 20 | 50 | 200)} options={[{ value: '20', label: '20' }, { value: '50', label: '50' }, { value: '200', label: '200' }]} />
      </div>
      <Card>{data ? <ActivityFeed limit={n} /> : <Skeleton className="m-4 h-64" />}</Card>
    </div>
  );
}
