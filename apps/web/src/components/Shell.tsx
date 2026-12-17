import clsx from 'clsx';
import { Activity, Columns3, LayoutDashboard, LineChart, Search, Settings, TriangleAlert } from 'lucide-react';
import { useEffect } from 'react';
import { NavLink, Outlet } from 'react-router-dom';
import { ago } from '../lib/format';
import { useLiveStream } from '../lib/live';
import { useOverview } from '../lib/queries';
import { useLive, usePrefs, useUi } from '../lib/store';
import { CommandPalette } from './CommandPalette';

const NAV = [
  { to: '/', label: 'Overview', icon: LayoutDashboard, end: true },
  { to: '/tickets', label: 'Tickets', icon: Columns3 },
  { to: '/activity', label: 'Activity', icon: Activity },
  { to: '/metrics', label: 'Metrics', icon: LineChart },
  { to: '/settings', label: 'Settings', icon: Settings },
];

function useApplyPrefs() {
  const { theme, accent, density, motion } = usePrefs();
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      const dark = theme === 'dark' || (theme === 'system' && mq.matches);
      const el = document.documentElement;
      el.classList.toggle('dark', dark);
      el.dataset.accent = accent;
      el.dataset.density = density;
      el.dataset.motion = motion;
    };
    apply();
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [theme, accent, density, motion]);
}

function LiveIndicator() {
  const connected = useLive((s) => s.connected);
  const lastSync = useLive((s) => s.lastSync);
  return (
    <span className="inline-flex items-center gap-2 text-xs text-muted" role="status" aria-live="polite">
      <span className={clsx('size-2 rounded-full', connected ? 'live-dot bg-ok' : 'bg-bad')} aria-hidden />
      {connected ? 'Live' : 'Reconnecting'}
      {lastSync ? <span className="hidden text-faint sm:inline">· synced {ago(new Date(lastSync).toISOString())}</span> : null}
    </span>
  );
}

export function Shell() {
  useLiveStream();
  useApplyPrefs();
  const setPalette = useUi((s) => s.setPalette);
  const { data } = useOverview();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPalette(!useUi.getState().paletteOpen);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [setPalette]);

  return (
    <div className="flex h-full">
      <nav aria-label="Main" className="flex w-14 shrink-0 flex-col items-center gap-1 border-r border-line bg-panel py-3 lg:w-56 lg:items-stretch lg:px-3">
        <div className="mb-3 flex items-center gap-2.5 px-1.5 lg:px-2">
          <div className="grid size-8 shrink-0 place-items-center rounded-lg bg-accent text-accent-fg"><Activity size={17} aria-hidden /></div>
          <span className="hidden text-sm font-semibold tracking-tight lg:block">Mission Control</span>
        </div>
        {NAV.map(({ to, label, icon: Icon, end }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            title={label}
            className={({ isActive }) => clsx('flex items-center gap-3 rounded-lg px-2.5 py-2 text-sm transition-colors', isActive ? 'bg-raised font-medium text-fg' : 'text-muted hover:bg-raised hover:text-fg')}
          >
            <Icon size={17} aria-hidden />
            <span className="hidden lg:block">{label}</span>
            {label === 'Overview' && data && data.attention.length > 0 ? (
              <span className="num ml-auto hidden rounded-full bg-warn/15 px-1.5 text-xs font-medium text-warn lg:block">{data.attention.length}</span>
            ) : null}
          </NavLink>
        ))}
      </nav>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-12 shrink-0 items-center gap-4 border-b border-line bg-panel/70 px-4 backdrop-blur">
          <button
            onClick={() => setPalette(true)}
            className="flex w-full max-w-sm items-center gap-2 rounded-lg border border-line bg-bg px-3 py-1.5 text-sm text-faint hover:text-muted"
          >
            <Search size={14} aria-hidden /> Search or jump to…
            <kbd className="ml-auto rounded border border-line px-1.5 text-xs">⌘K</kbd>
          </button>
          <div className="ml-auto"><LiveIndicator /></div>
        </header>
        {data?.lead.halted ? (
          <div role="alert" className="flex items-center gap-2 border-b border-bad/30 bg-bad/10 px-4 py-2 text-sm text-bad">
            <TriangleAlert size={15} aria-hidden /> The team is halted ({data.lead.halt_reason ?? 'unknown'}). Send RESUME in #agents-team to continue.
          </div>
        ) : null}
        <main className="min-h-0 flex-1 overflow-auto p-4 lg:p-6">
          <div className="mx-auto max-w-[1500px]"><Outlet /></div>
        </main>
      </div>
      <CommandPalette />
    </div>
  );
}
