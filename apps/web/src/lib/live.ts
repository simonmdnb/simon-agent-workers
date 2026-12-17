import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { useLive } from './store';
import type { DashEvent } from '@mc/contract';

type Msg =
  | { type: 'hello' }
  | { type: 'events'; events: DashEvent[] }
  | { type: 'sync'; scope: string };

/** One SSE connection for the whole app. Server pushes -> targeted cache invalidation. */
export function useLiveStream() {
  const qc = useQueryClient();
  useEffect(() => {
    let es: EventSource | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const pending = new Set<string>();

    const flush = () => {
      for (const key of pending) void qc.invalidateQueries({ queryKey: [key] });
      pending.clear();
    };
    const queue = (...keys: string[]) => {
      keys.forEach((k) => pending.add(k));
      clearTimeout(timer);
      timer = setTimeout(flush, 150);
    };

    const connect = () => {
      es = new EventSource('/api/stream');
      es.onopen = () => {
        useLive.getState().setConnected(true);
        queue('overview', 'tasks', 'events', 'metrics', 'task');
      };
      es.onerror = () => useLive.getState().setConnected(false); // EventSource retries by itself
      es.addEventListener('mc', (ev) => {
        const m = JSON.parse((ev as MessageEvent<string>).data) as Msg;
        if (m.type === 'events') {
          useLive.getState().push(m.events);
          queue('overview', 'tasks', 'events', 'task', 'metrics');
        } else if (m.type === 'sync') {
          useLive.getState().touch();
          queue(m.scope === 'lead' ? 'overview' : m.scope === 'metrics' ? 'metrics' : m.scope, 'overview');
        }
      });
    };
    connect();
    return () => {
      clearTimeout(timer);
      es?.close();
    };
  }, [qc]);
}
