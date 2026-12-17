import clsx from 'clsx';
import { ArrowLeft, ArrowRight, GripVertical, Minus, Plus, X } from 'lucide-react';
import { useState } from 'react';
import type { LayoutItem } from '@mc/contract';
import { WIDGETS } from './widgets/registry';
import { Card } from './ui';

const SPAN: Record<number, string> = {
  1: 'md:col-span-1',
  2: 'md:col-span-2',
  3: 'md:col-span-2 xl:col-span-3',
  4: 'md:col-span-2 xl:col-span-4',
};

interface Props {
  layout: LayoutItem[];
  editing: boolean;
  onChange: (next: LayoutItem[]) => void;
}

const IconBtn = ({ label, onClick, disabled, children }: { label: string; onClick: () => void; disabled?: boolean; children: React.ReactNode }) => (
  <button type="button" aria-label={label} title={label} onClick={onClick} disabled={disabled} className="rounded-md p-1 text-muted hover:bg-raised hover:text-fg disabled:opacity-30">
    {children}
  </button>
);

export function WidgetGrid({ layout, editing, onChange }: Props) {
  const [dragId, setDragId] = useState<string | null>(null);
  const [overId, setOverId] = useState<string | null>(null);

  const move = (from: number, to: number) => {
    if (from === to || to < 0 || to >= layout.length) return;
    const next = [...layout];
    const [item] = next.splice(from, 1);
    if (item) next.splice(to, 0, item);
    onChange(next);
  };
  const resize = (i: number, d: number) =>
    onChange(layout.map((it, idx) => (idx === i ? { ...it, span: Math.min(4, Math.max(1, it.span + d)) as LayoutItem['span'] } : it)));

  return (
    <div className="grid grid-cols-1 gap-[var(--gap)] md:grid-cols-2 xl:grid-cols-4">
      {layout.map((item, i) => {
        const def = WIDGETS[item.widget];
        if (!def) return null;
        const { Component, icon: Icon } = def;
        return (
          <div
            key={item.id}
            className={clsx(SPAN[item.span], 'min-w-0', dragId === item.id && 'opacity-40')}
            draggable={editing}
            onDragStart={(e) => {
              setDragId(item.id);
              e.dataTransfer.effectAllowed = 'move';
            }}
            onDragOver={(e) => {
              if (!editing || !dragId) return;
              e.preventDefault();
              setOverId(item.id);
            }}
            onDrop={(e) => {
              e.preventDefault();
              const from = layout.findIndex((x) => x.id === dragId);
              move(from, i);
              setDragId(null);
              setOverId(null);
            }}
            onDragEnd={() => {
              setDragId(null);
              setOverId(null);
            }}
          >
            <Card className={clsx('flex h-full flex-col overflow-hidden', editing && 'ring-1 ring-accent/40', overId === item.id && dragId !== item.id && 'ring-2 ring-accent')}>
              {editing || !def.bare ? (
                <header className="flex items-center gap-2 border-b border-line px-3 py-2">
                  {editing ? <GripVertical size={15} className="cursor-grab text-faint" aria-hidden /> : <Icon size={15} className="text-muted" aria-hidden />}
                  <h2 className="flex-1 truncate text-sm font-medium">{def.title}</h2>
                  {editing ? (
                    <div className="flex items-center">
                      <IconBtn label="Move earlier" onClick={() => move(i, i - 1)} disabled={i === 0}><ArrowLeft size={14} /></IconBtn>
                      <IconBtn label="Move later" onClick={() => move(i, i + 1)} disabled={i === layout.length - 1}><ArrowRight size={14} /></IconBtn>
                      <IconBtn label="Narrower" onClick={() => resize(i, -1)} disabled={item.span === 1}><Minus size={14} /></IconBtn>
                      <IconBtn label="Wider" onClick={() => resize(i, 1)} disabled={item.span === 4}><Plus size={14} /></IconBtn>
                      <IconBtn label="Remove widget" onClick={() => onChange(layout.filter((x) => x.id !== item.id))}><X size={14} /></IconBtn>
                    </div>
                  ) : null}
                </header>
              ) : null}
              <div className={clsx('min-h-0 flex-1', editing && 'pointer-events-none select-none')}>
                <Component />
              </div>
            </Card>
          </div>
        );
      })}
    </div>
  );
}
