import clsx from 'clsx';
import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { AGENT_LABEL, STATUS_META } from '../lib/status';
import type { Status } from '@mc/contract';

export function Card({ className, children }: { className?: string; children: ReactNode }) {
  return <section className={clsx('rounded-[var(--radius)] border border-line bg-panel', className)}>{children}</section>;
}

export function StatusBadge({ status, compact }: { status: Status; compact?: boolean }) {
  const m = STATUS_META[status];
  const Icon = m.icon;
  return (
    <span
      title={m.hint}
      className="inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs font-medium"
      style={{ color: m.color, borderColor: `color-mix(in srgb, ${m.color} 35%, transparent)`, background: `color-mix(in srgb, ${m.color} 10%, transparent)` }}
    >
      <Icon size={12} aria-hidden className={status === 'in_progress' ? 'animate-spin [animation-duration:3s]' : ''} />
      {compact ? null : m.label}
      {compact ? <span className="sr-only">{m.label}</span> : null}
    </span>
  );
}

export const AgentChip = ({ agent }: { agent: string }) => (
  <span className="rounded-md bg-raised px-1.5 py-0.5 text-xs text-muted">{AGENT_LABEL[agent] ?? agent}</span>
);

export function Btn({ variant = 'ghost', className, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'ghost' | 'solid' | 'danger' }) {
  return (
    <button
      {...p}
      className={clsx(
        'inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50',
        variant === 'solid' && 'bg-accent text-accent-fg hover:opacity-90',
        variant === 'ghost' && 'border border-line bg-panel text-fg hover:bg-raised',
        variant === 'danger' && 'border border-bad/40 text-bad hover:bg-bad/10',
        className,
      )}
    />
  );
}

export function Segmented<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: { value: T; label: ReactNode }[] }) {
  return (
    <div role="tablist" className="inline-flex rounded-lg border border-line bg-panel p-0.5">
      {options.map((o) => (
        <button
          key={o.value}
          role="tab"
          aria-selected={value === o.value}
          onClick={() => onChange(o.value)}
          className={clsx('rounded-md px-2.5 py-1 text-sm transition-colors', value === o.value ? 'bg-raised text-fg' : 'text-muted hover:text-fg')}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Empty({ title, hint }: { title: string; hint?: string }) {
  return (
    <div className="flex flex-col items-center justify-center gap-1 py-8 text-center">
      <p className="text-sm font-medium text-fg">{title}</p>
      {hint ? <p className="max-w-xs text-xs text-muted">{hint}</p> : null}
    </div>
  );
}

export const Skeleton = ({ className }: { className?: string }) => <div className={clsx('animate-pulse rounded-md bg-raised', className)} />;

export function TicketLink({ id, className }: { id: string; className?: string }) {
  return (
    <Link to={`/tickets/${id}`} className={clsx('font-mono text-xs font-semibold text-accent hover:underline', className)}>
      {id}
    </Link>
  );
}

export function ProgressBar({ value, max, tone = 'var(--accent)' }: { value: number; max: number | null; tone?: string }) {
  const ratio = max && max > 0 ? Math.min(1, value / max) : 0;
  const hot = max ? value >= max : false;
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-raised" role="progressbar" aria-valuenow={value} aria-valuemax={max ?? undefined}>
      <div className="h-full rounded-full transition-[width] duration-500" style={{ width: `${ratio * 100}%`, background: hot ? 'var(--warn)' : tone }} />
    </div>
  );
}

export function ErrorNote({ error }: { error: unknown }) {
  return <p className="rounded-lg border border-bad/30 bg-bad/10 p-3 text-sm text-bad">{error instanceof Error ? error.message : 'Something went wrong'}</p>;
}
