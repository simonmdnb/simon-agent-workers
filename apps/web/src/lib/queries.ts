import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from './api';
import type { DashboardDoc, DashEvent, Health, LayoutItem, MetricsPayload, Overview, TaskDetail, TaskWithId, Worktree } from '@mc/contract';

export const useOverview = () =>
  useQuery({ queryKey: ['overview'], queryFn: () => api<Overview>('/api/overview'), refetchInterval: 30_000 });

export const useTasks = () =>
  useQuery({ queryKey: ['tasks'], queryFn: () => api<TaskWithId[]>('/api/tasks'), refetchInterval: 30_000 });

export const useTask = (id: string | undefined) =>
  useQuery({ queryKey: ['task', id], queryFn: () => api<TaskDetail>(`/api/tasks/${id}`), enabled: !!id });

export const useEvents = (limit = 50) =>
  useQuery({ queryKey: ['events', limit], queryFn: () => api<DashEvent[]>(`/api/events?limit=${limit}`) });

export const useMetrics = (days = 14) =>
  useQuery({ queryKey: ['metrics', days], queryFn: () => api<MetricsPayload>(`/api/metrics?days=${days}`) });

export const useWorktrees = () =>
  useQuery({ queryKey: ['worktrees'], queryFn: () => api<Worktree[]>('/api/worktrees'), staleTime: 15_000 });

export const useHealth = () =>
  useQuery({
    queryKey: ['health'],
    queryFn: () => api<Health>('/api/health'),
    refetchInterval: 15_000,
    retry: false,
  });

export const useDashboard = (id = 'default') =>
  useQuery({ queryKey: ['dashboard', id], queryFn: () => api<DashboardDoc>(`/api/dashboards/${id}`) });

export function useSaveLayout(id = 'default') {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (layout: LayoutItem[]) => api(`/api/dashboards/${id}`, { method: 'PUT', body: JSON.stringify({ layout }) }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['dashboard', id] }),
  });
}

export function useResetLayout(id = 'default') {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api(`/api/dashboards/${id}`, { method: 'DELETE' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['dashboard', id] }),
  });
}

export const useSettings = () =>
  useQuery({ queryKey: ['settings'], queryFn: () => api<Record<string, number | boolean | string | null>>('/api/settings') });

export function useSetSetting() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { name: string; value: string }) =>
      api<{ ok: boolean; message: string }>('/api/settings', { method: 'PUT', body: JSON.stringify(v) }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['settings'] });
      void qc.invalidateQueries({ queryKey: ['overview'] });
    },
  });
}
