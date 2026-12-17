import type { DashboardDoc, DashEvent, Layout, LeadState, MetricRowStored, NewEvent, Task, TaskMap, TaskWithId } from '@mc/contract';

/**
 * Everything the API needs from persistence. The API and the ingestor depend on this interface only.
 * Postgres (./postgres.ts) is the one implementation; a different store means a new class, not a rewrite.
 * Each `apply*` method is atomic: the state change and the events it caused are stored together.
 */
export interface Repository {
  migrate(): Promise<void>;
  ping(): Promise<boolean>;
  close(): Promise<void>;

  tasksSnapshot(): Promise<TaskMap>;
  /** Newest first. */
  listTasks(): Promise<TaskWithId[]>;
  getTask(id: string): Promise<Task | null>;
  applyTasks(next: TaskMap, events: NewEvent[]): Promise<DashEvent[]>;

  getLead(): Promise<LeadState | null>;
  applyLead(next: LeadState, events: NewEvent[]): Promise<DashEvent[]>;

  knownMetricTickets(): Promise<Set<string>>;
  /** Oldest close first, open rows last. */
  listMetrics(): Promise<MetricRowStored[]>;
  getMetric(ticket: string): Promise<MetricRowStored | null>;
  applyMetrics(rows: MetricRowStored[], events: NewEvent[]): Promise<DashEvent[]>;

  appendEvents(events: NewEvent[]): Promise<DashEvent[]>;
  /** Newest first. */
  listEvents(query: { limit: number; kind?: string; ticket?: string }): Promise<DashEvent[]>;

  getDashboard(id: string): Promise<DashboardDoc | null>;
  saveDashboard(id: string, layout: Layout): Promise<void>;
  deleteDashboard(id: string): Promise<void>;
}
