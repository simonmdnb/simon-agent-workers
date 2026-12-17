import clsx from 'clsx';
import { useState } from 'react';
import { Btn, Card, ErrorNote, Segmented, Skeleton } from '../components/ui';
import { useHealth, useSetSetting, useSettings } from '../lib/queries';
import { usePrefs, type Accent } from '../lib/store';

const ACCENTS: { id: Accent; color: string }[] = [
  { id: 'indigo', color: '#818cf8' }, { id: 'cyan', color: '#22d3ee' }, { id: 'emerald', color: '#34d399' }, { id: 'amber', color: '#fbbf24' }, { id: 'rose', color: '#fb7185' },
];

function Row({ title, hint, children }: { title: string; hint: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-4">
      <div className="max-w-md"><p className="text-sm font-medium">{title}</p><p className="text-xs text-muted">{hint}</p></div>
      {children}
    </div>
  );
}

function NumberSetting({ name, title, hint, value, min, max }: { name: string; title: string; hint: string; value: number | null | undefined; min: number; max: number }) {
  const set = useSetSetting();
  const [draft, setDraft] = useState<string | null>(null);
  const shown = draft ?? String(value ?? '');
  const dirty = draft !== null && draft !== String(value ?? '');
  return (
    <Row title={title} hint={hint}>
      <div className="flex flex-col items-end gap-1">
        <div className="flex items-center gap-2">
          <input type="number" min={min} max={max} value={shown} onChange={(e) => setDraft(e.target.value)} aria-label={title} className="num w-20 rounded-lg border border-line bg-bg px-2.5 py-1.5 text-right text-sm outline-none focus:border-accent" />
          <Btn variant="solid" disabled={!dirty || set.isPending} onClick={() => set.mutate({ name, value: shown }, { onSuccess: () => setDraft(null) })}>Apply</Btn>
        </div>
        {set.error ? <span className="max-w-xs text-right text-xs text-bad">{set.error.message}</span> : null}
        <span className="text-xs text-faint">Allowed {min} to {max}</span>
      </div>
    </Row>
  );
}

export function Settings() {
  const { data, error } = useSettings();
  const set = useSetSetting();
  const prefs = usePrefs();
  const health = useHealth();
  if (error) return <ErrorNote error={error} />;
  if (!data) return <Skeleton className="h-96" />;

  return (
    <div className="max-w-3xl space-y-6">
      <h1 className="text-xl font-semibold tracking-tight">Settings</h1>

      <section className="space-y-2">
        <h2 className="px-1 text-xs font-medium uppercase tracking-wide text-muted">Team limits</h2>
        <Card className="divide-y divide-line">
          <NumberSetting name="max_tickets_per_day" title="Tickets per day" hint="New tickets the Lead may start each day. 0 pauses intake." value={data.max_tickets_per_day as number} min={0} max={50} />
          <NumberSetting name="max_active" title="Active at once" hint="Tickets allowed in progress at the same time." value={data.max_active as number} min={1} max={5} />
          <NumberSetting name="review_min_lines" title="Review threshold" hint="Spawn the reviewer for PRs with at least this many changed lines. 0 reviews every PR." value={data.review_min_lines as number} min={0} max={5000} />
          <Row title="Weekday digest" hint="Morning summary posted to Slack.">
            <Segmented value={data.digest_enabled ? 'on' : 'off'} onChange={(v) => set.mutate({ name: 'digest_enabled', value: v === 'on' ? 'true' : 'false' })} options={[{ value: 'on', label: 'On' }, { value: 'off', label: 'Off' }]} />
          </Row>
        </Card>
        <p className="px-1 text-xs text-faint">Changes go through scripts/lead.py, the same validated path as Slack commands.</p>
      </section>

      <section className="space-y-2">
        <h2 className="px-1 text-xs font-medium uppercase tracking-wide text-muted">Appearance</h2>
        <Card className="divide-y divide-line">
          <Row title="Theme" hint="System follows your macOS setting.">
            <Segmented value={prefs.theme} onChange={(theme) => prefs.set({ theme })} options={[{ value: 'system', label: 'System' }, { value: 'dark', label: 'Dark' }, { value: 'light', label: 'Light' }]} />
          </Row>
          <Row title="Accent" hint="Used for links, focus rings and primary actions.">
            <div className="flex gap-2" role="radiogroup" aria-label="Accent colour">
              {ACCENTS.map((a) => (
                <button key={a.id} role="radio" aria-checked={prefs.accent === a.id} aria-label={a.id} onClick={() => prefs.set({ accent: a.id })} className={clsx('size-7 rounded-full border-2', prefs.accent === a.id ? 'border-fg' : 'border-transparent')} style={{ background: a.color }} />
              ))}
            </div>
          </Row>
          <Row title="Density" hint="Compact fits more on one screen.">
            <Segmented value={prefs.density} onChange={(density) => prefs.set({ density })} options={[{ value: 'comfortable', label: 'Comfortable' }, { value: 'compact', label: 'Compact' }]} />
          </Row>
          <Row title="Motion" hint="Turn off animations and transitions.">
            <Segmented value={prefs.motion} onChange={(motion) => prefs.set({ motion })} options={[{ value: 'on', label: 'On' }, { value: 'off', label: 'Off' }]} />
          </Row>
        </Card>
      </section>

      <section className="space-y-2">
        <h2 className="px-1 text-xs font-medium uppercase tracking-wide text-muted">Data source</h2>
        <Card className="space-y-1 p-5 text-sm">
          <p>Database: <span className={health.data?.db ? 'text-ok' : 'text-bad'}>{health.data?.db ? 'connected' : 'unreachable'}</span></p>
          <p className="truncate text-muted">Reading state from <span className="font-mono text-xs">{health.data?.repoRoot ?? '…'}/state</span></p>
        </Card>
      </section>
    </div>
  );
}
