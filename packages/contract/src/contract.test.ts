import { describe, expect, it } from 'vitest';
import { leadStateSchema, metricRowSchema, SETTING_KEYS, STATUSES, taskMapSchema } from './index.js';

const task = {
  slack_channel_id: 'C1',
  slack_thread_ts: '1.1',
  linear_issue: 'X-1',
  branch: 'b',
  worktree: '/w',
  status: 'in_progress',
  assigned_agent: 'maintainer',
  hop_count: 0,
  fail_loops: 0,
  notes_file: 'state/tickets/X-1.md',
};

describe('generated schemas', () => {
  it('accept a valid task map and reject a bad status', () => {
    expect(taskMapSchema.safeParse({ 'X-1': task }).success).toBe(true);
    expect(taskMapSchema.safeParse({ 'X-1': { ...task, status: 'nope' } }).success).toBe(false);
  });
  it('reject a bad ticket key', () => {
    expect(taskMapSchema.safeParse({ 'not a key': task }).success).toBe(false);
  });
  it('accept lead state with a null halt_reason and reject an out-of-range setting', () => {
    expect(leadStateSchema.safeParse({ channel_id: 'C1', halted: false, halt_reason: null }).success).toBe(true);
    expect(leadStateSchema.safeParse({ channel_id: 'C1', halted: false, max_active: 9 }).success).toBe(false);
  });
  it('validate metrics rows', () => {
    expect(metricRowSchema.safeParse({ ticket: 'X-1', outcome: 'merged', pr: 4 }).success).toBe(true);
    expect(metricRowSchema.safeParse({ ticket: 'X-1', outcome: 'lost' }).success).toBe(false);
  });
  it('derive statuses and settings from the schemas', () => {
    expect(STATUSES).toContain('waiting_simon');
    expect([...SETTING_KEYS]).toEqual(['max_tickets_per_day', 'max_active', 'review_min_lines', 'digest_enabled', 'digest_time']);
  });
});
