import { Check, LayoutGrid, Pencil, Plus, RotateCcw, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Btn, Card, ErrorNote, Skeleton } from '../components/ui';
import { WidgetGrid } from '../components/WidgetGrid';
import { WIDGETS } from '../components/widgets/registry';
import { useDashboard, useResetLayout, useSaveLayout } from '../lib/queries';
import { useUi } from '../lib/store';
import { WIDGET_KEYS, type LayoutItem, type WidgetKey } from '@mc/contract';

const uid = (k: string) => `${k}-${Math.random().toString(36).slice(2, 7)}`;

export function Overview() {
  const { data, isLoading, error } = useDashboard();
  const save = useSaveLayout();
  const reset = useResetLayout();
  const { editing, setEditing } = useUi();
  const [draft, setDraft] = useState<LayoutItem[] | null>(null);
  const [picker, setPicker] = useState(false);

  // Enter edit mode (also from the command palette) -> take a draft copy.
  useEffect(() => {
    if (editing && data && !draft) setDraft(data.layout);
    if (!editing) {
      setDraft(null);
      setPicker(false);
    }
  }, [editing, data, draft]);
  useEffect(() => () => setEditing(false), [setEditing]);

  if (error) return <ErrorNote error={error} />;
  if (isLoading || !data) return <Skeleton className="h-96" />;

  const layout = editing && draft ? draft : data.layout;
  const dirty = editing && draft ? JSON.stringify(draft) !== JSON.stringify(data.layout) : false;
  const add = (w: WidgetKey) => setDraft([...(draft ?? data.layout), { id: uid(w), widget: w, span: WIDGETS[w].defaultSpan }]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Overview</h1>
          <p className="text-sm text-muted">{editing ? 'Drag cards or use the arrows. Changes apply when you save.' : 'Everything the team is doing, live.'}</p>
        </div>
        <div className="flex items-center gap-2">
          {editing ? (
            <>
              <div className="relative">
                <Btn onClick={() => setPicker((p) => !p)} aria-expanded={picker}><Plus size={15} /> Add widget</Btn>
                {picker ? (
                  <Card className="absolute right-0 z-20 mt-2 max-h-96 w-80 overflow-auto p-1.5 shadow-2xl">
                    {WIDGET_KEYS.map((k) => {
                      const w = WIDGETS[k];
                      return (
                        <button key={k} onClick={() => { add(k); setPicker(false); }} className="flex w-full items-start gap-3 rounded-lg p-2.5 text-left hover:bg-raised">
                          <w.icon size={16} className="mt-0.5 text-muted" aria-hidden />
                          <span><span className="block text-sm font-medium">{w.title}</span><span className="text-xs text-muted">{w.description}</span></span>
                        </button>
                      );
                    })}
                  </Card>
                ) : null}
              </div>
              <Btn variant="danger" onClick={() => reset.mutate(undefined, { onSuccess: () => setDraft(null) })} disabled={reset.isPending}><RotateCcw size={15} /> Reset</Btn>
              <Btn onClick={() => setEditing(false)}><X size={15} /> Cancel</Btn>
              <Btn variant="solid" disabled={!dirty || save.isPending} onClick={() => draft && save.mutate(draft, { onSuccess: () => setEditing(false) })}><Check size={15} /> Save layout</Btn>
            </>
          ) : (
            <Btn onClick={() => setEditing(true)}><Pencil size={15} /> Customize</Btn>
          )}
        </div>
      </div>
      {save.error ? <ErrorNote error={save.error} /> : null}
      {layout.length === 0 ? (
        <Card className="grid place-items-center gap-3 p-12 text-center">
          <LayoutGrid className="text-faint" aria-hidden />
          <p className="text-sm text-muted">Your overview is empty. Add a widget to get started.</p>
          {!editing ? <Btn variant="solid" onClick={() => setEditing(true)}>Customize</Btn> : null}
        </Card>
      ) : (
        <WidgetGrid layout={layout} editing={editing} onChange={setDraft} />
      )}
    </div>
  );
}
