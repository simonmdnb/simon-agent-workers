import { Command } from 'cmdk';
import { Activity, Columns3, LayoutDashboard, LineChart, Moon, Pencil, Settings, Sun } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useTasks } from '../lib/queries';
import { usePrefs, useUi } from '../lib/store';

export function CommandPalette() {
  const { paletteOpen, setPalette, setEditing } = useUi();
  const { theme, set } = usePrefs();
  const nav = useNavigate();
  const { data: tasks } = useTasks();

  const go = (to: string) => () => {
    setPalette(false);
    nav(to);
  };
  const Item = ({ icon: I, label, onSelect, value }: { icon: typeof Activity; label: string; onSelect: () => void; value?: string }) => (
    <Command.Item value={value ?? label} onSelect={onSelect}><I size={15} aria-hidden className="text-muted" />{label}</Command.Item>
  );

  return (
    <Command.Dialog open={paletteOpen} onOpenChange={setPalette} label="Command palette">
      <Command.Input placeholder="Type a command or ticket id…" />
      <Command.List>
        <Command.Empty>No results</Command.Empty>
        <Command.Group heading="Go to">
          <Item icon={LayoutDashboard} label="Overview" onSelect={go('/')} />
          <Item icon={Columns3} label="Tickets" onSelect={go('/tickets')} />
          <Item icon={Activity} label="Activity" onSelect={go('/activity')} />
          <Item icon={LineChart} label="Metrics" onSelect={go('/metrics')} />
          <Item icon={Settings} label="Settings" onSelect={go('/settings')} />
        </Command.Group>
        <Command.Group heading="Actions">
          <Item icon={Pencil} label="Customize overview layout" onSelect={() => { setPalette(false); nav('/'); setEditing(true); }} />
          <Item
            icon={theme === 'light' ? Moon : Sun}
            label={theme === 'light' ? 'Switch to dark theme' : 'Switch to light theme'}
            onSelect={() => { set({ theme: theme === 'light' ? 'dark' : 'light' }); setPalette(false); }}
          />
        </Command.Group>
        {tasks?.length ? (
          <Command.Group heading="Tickets">
            {tasks.map((t) => (
              <Item key={t.id} icon={Columns3} value={`${t.id} ${t.summary ?? ''}`} label={`${t.id}  ${t.summary ?? ''}`.slice(0, 80)} onSelect={go(`/tickets/${t.id}`)} />
            ))}
          </Command.Group>
        ) : null}
      </Command.List>
    </Command.Dialog>
  );
}
