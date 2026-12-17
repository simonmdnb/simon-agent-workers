import type { DashEvent } from '@mc/contract';

export type BusMessage =
  | { type: 'hello'; at: string }
  | { type: 'events'; events: DashEvent[] }
  | { type: 'sync'; scope: 'tasks' | 'lead' | 'metrics' | 'notes' };

type Listener = (m: BusMessage) => void;

export class Bus {
  private listeners = new Set<Listener>();

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  publish(m: BusMessage) {
    for (const l of this.listeners) {
      try {
        l(m);
      } catch (e) {
        console.error('[bus] listener failed', e);
      }
    }
  }

  get size() {
    return this.listeners.size;
  }
}
