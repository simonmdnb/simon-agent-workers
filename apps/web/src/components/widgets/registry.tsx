import { Activity, BarChart3, Columns3, Gauge, GitBranch, GitPullRequest, HeartPulse, Hourglass, Layers, Timer, Users, type LucideIcon } from 'lucide-react';
import type { ComponentType } from 'react';
import type { WidgetKey } from '@mc/contract';
import { AgentLoad, CycleTime, MiniBoard, StatusFlow, Throughput } from './Charts';
import { KpiActive, KpiAttention, KpiDaily, KpiHealth } from './Kpis';
import { ActivityFeed, NeedsYou, PrWatch, Worktrees } from './Lists';

export interface WidgetDef {
  title: string;
  description: string;
  icon: LucideIcon;
  Component: ComponentType;
  /** KPI tiles render without a title bar */
  bare?: boolean;
  defaultSpan: 1 | 2 | 3 | 4;
}

export const WIDGETS: Record<WidgetKey, WidgetDef> = {
  'kpi-attention': { title: 'Needs you', description: 'Tickets waiting on your decision or merge', icon: Hourglass, Component: KpiAttention, bare: true, defaultSpan: 1 },
  'kpi-active': { title: 'Active tickets', description: 'In flight versus your active cap', icon: Activity, Component: KpiActive, bare: true, defaultSpan: 1 },
  'kpi-daily': { title: 'Started today', description: 'Daily ticket budget', icon: Gauge, Component: KpiDaily, bare: true, defaultSpan: 1 },
  'kpi-health': { title: 'Team health', description: 'Running or halted, last heartbeat', icon: HeartPulse, Component: KpiHealth, bare: true, defaultSpan: 1 },
  'needs-you': { title: 'Waiting on you', description: 'Cards for tickets that need you', icon: Hourglass, Component: NeedsYou, defaultSpan: 2 },
  activity: { title: 'Live activity', description: 'Real-time event feed', icon: Activity, Component: ActivityFeed, defaultSpan: 2 },
  'status-flow': { title: 'Status mix', description: 'All tickets by status', icon: Layers, Component: StatusFlow, defaultSpan: 2 },
  'agent-load': { title: 'Agent load', description: 'Active tickets per agent', icon: Users, Component: AgentLoad, defaultSpan: 2 },
  throughput: { title: 'Throughput', description: 'Finished and merged per day, 14 days', icon: BarChart3, Component: Throughput, defaultSpan: 2 },
  'cycle-time': { title: 'Cycle time', description: 'Start to close for recent tickets', icon: Timer, Component: CycleTime, defaultSpan: 2 },
  'pr-watch': { title: 'Open PRs', description: 'CI state and review comments', icon: GitPullRequest, Component: PrWatch, defaultSpan: 2 },
  worktrees: { title: 'Worktrees', description: 'Branches the team is working in', icon: GitBranch, Component: Worktrees, defaultSpan: 2 },
  board: { title: 'Board', description: 'Active tickets as columns', icon: Columns3, Component: MiniBoard, defaultSpan: 4 },
};

