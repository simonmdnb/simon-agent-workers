import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { DashEvent } from '@mc/contract';

export type ThemePref = 'system' | 'dark' | 'light';
export type Accent = 'indigo' | 'cyan' | 'emerald' | 'amber' | 'rose';

interface Prefs {
  theme: ThemePref;
  accent: Accent;
  density: 'comfortable' | 'compact';
  motion: 'on' | 'off';
  set: (p: Partial<Omit<Prefs, 'set'>>) => void;
}

export const usePrefs = create<Prefs>()(
  persist(
    (set) => ({
      theme: 'dark',
      accent: 'indigo',
      density: 'comfortable',
      motion: 'on',
      set: (p) => set(p),
    }),
    { name: 'mc-prefs' },
  ),
);

interface Live {
  connected: boolean;
  lastSync: number | null;
  fresh: DashEvent[];
  setConnected: (c: boolean) => void;
  touch: () => void;
  push: (e: DashEvent[]) => void;
}

export const useLive = create<Live>((set) => ({
  connected: false,
  lastSync: null,
  fresh: [],
  setConnected: (connected) => set({ connected }),
  touch: () => set({ lastSync: Date.now() }),
  push: (e) => set((s) => ({ fresh: [...e, ...s.fresh].slice(0, 100), lastSync: Date.now() })),
}));

interface Ui {
  paletteOpen: boolean;
  editing: boolean;
  setPalette: (o: boolean) => void;
  setEditing: (e: boolean) => void;
}
export const useUi = create<Ui>((set) => ({
  paletteOpen: false,
  editing: false,
  setPalette: (paletteOpen) => set({ paletteOpen }),
  setEditing: (editing) => set({ editing }),
}));
