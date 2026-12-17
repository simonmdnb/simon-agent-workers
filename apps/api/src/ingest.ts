import type { DashEvent, NewEvent } from '@mc/contract';
import type { Bus } from './bus.js';
import { diffLead, diffTasks } from './domain.js';
import type { EventSource } from './event-source.js';
import type { StateSource } from './state-source.js';
import type { Repository } from './store/repository.js';

/**
 * Turns state changes into stored events and live updates. It reads through `StateSource`, writes through
 * `Repository`, and can also consume `EventSource`s (none yet), so it knows nothing about files or SQL.
 */
export class Ingestor {
  private chain: Promise<void> = Promise.resolve();
  private stopWatch: (() => Promise<void>) | null = null;

  constructor(
    private repo: Repository,
    private state: StateSource,
    private bus: Bus,
    private eventSources: EventSource[] = [],
  ) {}

  /** Serialise syncs so overlapping file events cannot interleave their diffs. */
  syncAll(): Promise<void> {
    this.chain = this.chain.then(async () => {
      try {
        await this.syncTasks();
        await this.syncLead();
        await this.syncMetrics();
      } catch (e) {
        console.error('[ingest] sync failed', e);
      }
    });
    return this.chain;
  }

  async start() {
    this.stopWatch = this.state.watch(({ notes }) => {
      void this.syncAll();
      if (notes) this.bus.publish({ type: 'sync', scope: 'notes' });
    });
    for (const source of this.eventSources) {
      await source.start((event) => void this.ingestEvent(event));
    }
  }

  async stop() {
    await this.stopWatch?.();
    for (const source of this.eventSources) await source.stop();
  }

  private async ingestEvent(event: NewEvent) {
    try {
      this.publishEvents(await this.repo.appendEvents([event]));
    } catch (e) {
      console.error('[ingest] could not store an event', e);
    }
  }

  private publishEvents(events: DashEvent[]) {
    if (events.length) this.bus.publish({ type: 'events', events });
  }

  private async syncTasks() {
    const next = await this.state.readTasks();
    if (!next) return;
    const prev = await this.repo.tasksSnapshot();
    const events = diffTasks(prev, next);
    const changed = events.length > 0 || Object.keys(prev).length !== Object.keys(next).length;
    const stored = await this.repo.applyTasks(next, events);
    this.publishEvents(stored);
    if (changed || stored.length === 0) this.bus.publish({ type: 'sync', scope: 'tasks' });
  }

  private async syncLead() {
    const next = await this.state.readLead();
    if (!next) return;
    const prev = await this.repo.getLead();
    const stored = await this.repo.applyLead(next, diffLead(prev, next));
    this.publishEvents(stored);
    this.bus.publish({ type: 'sync', scope: 'lead' });
  }

  private async syncMetrics() {
    const rows = await this.state.readMetrics();
    if (!rows) return;
    const known = await this.repo.knownMetricTickets();
    const fresh = rows.filter((r) => !known.has(r.ticket));
    const stored = await this.repo.applyMetrics(
      rows,
      fresh.map((m) => ({
        kind: 'ticket_finished' as const,
        ticket: m.ticket,
        summary: `${m.ticket} finished: ${m.outcome}`,
        payload: { outcome: m.outcome },
        ts: m.closed_at ?? undefined,
      })),
    );
    this.publishEvents(stored);
    if (fresh.length) this.bus.publish({ type: 'sync', scope: 'metrics' });
  }
}
