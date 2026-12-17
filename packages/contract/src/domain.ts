import { leadSettingKeys } from './generated/lead.js';
import { taskSchema, type Task } from './generated/task.js';

/** Ticket statuses, taken from task.schema.json. */
export const STATUSES = taskSchema.shape.status.options;
export type Status = Task['status'];
export const ACTIVE: readonly Status[] = ['in_progress', 'waiting_qa', 'waiting_simon', 'blocked'];

export const STATUS_LABEL: Record<Status, string> = {
  queued: 'Queued',
  in_progress: 'In progress',
  waiting_qa: 'In QA',
  waiting_simon: 'Needs you',
  blocked: 'Blocked',
  done: 'Done',
};

export const SETTING_KEYS = leadSettingKeys;
export type SettingKey = (typeof SETTING_KEYS)[number];

export type EventKind =
  | 'ticket_created'
  | 'status_changed'
  | 'pr_linked'
  | 'agent_changed'
  | 'qa_failed'
  | 'checks_changed'
  | 'ticket_finished'
  | 'halted'
  | 'resumed'
  | 'setting_changed';

/** An event before it is stored. */
export interface NewEvent {
  kind: EventKind;
  ticket: string | null;
  summary: string;
  payload: Record<string, unknown>;
  ts?: string;
}
