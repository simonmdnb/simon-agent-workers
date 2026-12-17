import { CircleCheck, CircleDashed, FlaskConical, Hourglass, LoaderCircle, OctagonAlert, type LucideIcon } from 'lucide-react';
import type { Status } from '@mc/contract';

export const STATUS_META: Record<Status, { label: string; color: string; icon: LucideIcon; hint: string }> = {
  queued: { label: 'Queued', color: 'var(--s-queued)', icon: CircleDashed, hint: 'Waiting for a free slot' },
  in_progress: { label: 'In progress', color: 'var(--s-in_progress)', icon: LoaderCircle, hint: 'An agent is working' },
  waiting_qa: { label: 'In QA', color: 'var(--s-waiting_qa)', icon: FlaskConical, hint: 'Being verified' },
  waiting_simon: { label: 'Needs you', color: 'var(--s-waiting_simon)', icon: Hourglass, hint: 'Waiting for your decision or merge' },
  blocked: { label: 'Blocked', color: 'var(--s-blocked)', icon: OctagonAlert, hint: 'Stuck, needs input' },
  done: { label: 'Done', color: 'var(--s-done)', icon: CircleCheck, hint: 'Finished' },
};

export const AGENT_LABEL: Record<string, string> = {
  'frontend-dev': 'Frontend',
  'backend-dev': 'Backend',
  qa: 'QA',
  product: 'Product',
  designer: 'Designer',
  reviewer: 'Reviewer',
  architect: 'Architect',
  maintainer: 'Maintainer',
  'ops-mail': 'Mail',
};

export const EVENT_LABEL: Record<string, string> = {
  ticket_created: 'Started',
  status_changed: 'Status',
  pr_linked: 'PR',
  agent_changed: 'Handoff',
  qa_failed: 'Review failed',
  checks_changed: 'CI',
  ticket_finished: 'Finished',
  halted: 'Halted',
  resumed: 'Resumed',
  setting_changed: 'Setting',
};
