import { z } from 'zod';

export const WIDGET_KEYS = [
  'kpi-active',
  'kpi-daily',
  'kpi-attention',
  'kpi-health',
  'needs-you',
  'activity',
  'status-flow',
  'agent-load',
  'throughput',
  'cycle-time',
  'pr-watch',
  'worktrees',
  'board',
] as const;
export type WidgetKey = (typeof WIDGET_KEYS)[number];

export const layoutSchema = z
  .array(
    z.object({
      id: z.string().min(1).max(64),
      widget: z.enum(WIDGET_KEYS),
      span: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]),
    }),
  )
  .max(40);
export type Layout = z.infer<typeof layoutSchema>;
export type LayoutItem = Layout[number];

export interface DashboardDoc {
  id: string;
  name: string;
  layout: Layout;
  updated_at?: string | null;
}
