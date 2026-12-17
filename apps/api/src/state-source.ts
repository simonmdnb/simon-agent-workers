import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import {
  leadStateSchema,
  metricRowSchema,
  taskMapSchema,
  type LeadState,
  type MetricRowStored,
  type SettingKey,
  type Task,
  type TaskMap,
  type Worktree,
} from '@mc/contract';
import chokidar from 'chokidar';
import type { Config } from './config.js';

const run = promisify(execFile);

/**
 * How the API reads the agent team's state. This is the ONLY module that knows where state lives on disk
 * (file names, folders, the notes path rule). When the layout changes (META-5: tasks/<TICKET>/), only
 * `FileStateSource` changes. Readers return null when the data is missing or invalid, never partial data.
 */
export interface StateSource {
  readTasks(): Promise<TaskMap | null>;
  readLead(): Promise<LeadState | null>;
  readMetrics(): Promise<MetricRowStored[] | null>;
  readNotes(task: Task): Promise<string | null>;
  /** Calls `onChange` after state files settle. `notes` is true when a ticket notes file changed. */
  watch(onChange: (change: { notes: boolean }) => void): () => Promise<void>;
  /** Changes a setting through the Lead's own script, so range checks stay in one place. */
  setSetting(name: SettingKey, value: string): Promise<{ ok: boolean; message: string }>;
  listWorktrees(): Promise<Worktree[]>;
  readonly root: string;
}

async function readJson(file: string): Promise<unknown | null> {
  try {
    return JSON.parse(await fs.readFile(file, 'utf8'));
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT') console.warn(`[state] cannot parse ${path.basename(file)} (mid-write?)`);
    return null;
  }
}

function checked<T>(name: string, parsed: { success: true; data: T } | { success: false; error: { issues: { path: PropertyKey[]; message: string }[] } }): T | null {
  if (parsed.success) return parsed.data;
  const issue = parsed.error.issues[0];
  console.warn(`[state] ${name} does not match its schema: ${issue?.path.join('.') ?? ''} ${issue?.message ?? ''}`);
  return null;
}

export class FileStateSource implements StateSource {
  private readonly stateDir: string;

  constructor(cfg: Pick<Config, 'repoRoot'>) {
    this.root = cfg.repoRoot;
    this.stateDir = path.join(cfg.repoRoot, 'state');
  }

  readonly root: string;

  async readTasks() {
    const raw = await readJson(path.join(this.stateDir, 'tasks.json'));
    return raw === null ? null : checked('tasks.json', taskMapSchema.safeParse(raw));
  }

  async readLead() {
    const raw = await readJson(path.join(this.stateDir, 'lead.json'));
    return raw === null ? null : checked('lead.json', leadStateSchema.safeParse(raw));
  }

  async readMetrics() {
    let raw: string;
    try {
      raw = await fs.readFile(path.join(this.stateDir, 'metrics.jsonl'), 'utf8');
    } catch {
      return null;
    }
    const rows: MetricRowStored[] = [];
    for (const line of raw.split('\n')) {
      if (!line.trim()) continue;
      let json: unknown;
      try {
        json = JSON.parse(line);
      } catch {
        console.warn('[state] skipped an unparseable metrics line');
        continue;
      }
      const m = checked('metrics.jsonl line', metricRowSchema.safeParse(json));
      if (m) {
        rows.push({
          ticket: m.ticket,
          outcome: m.outcome,
          started_at: m.started_at ?? null,
          ready_at: m.ready_at ?? null,
          closed_at: m.closed_at ?? null,
          fail_loops: m.fail_loops ?? null,
          hop_count: m.hop_count ?? null,
          pr: m.pr ?? null,
        });
      }
    }
    return rows;
  }

  async readNotes(task: Task) {
    // The path comes from a data file: serve it only if it stays under state/.
    const notesPath = path.resolve(this.root, task.notes_file);
    if (!notesPath.startsWith(this.stateDir + path.sep)) return null;
    return fs.readFile(notesPath, 'utf8').catch(() => null);
  }

  watch(onChange: (change: { notes: boolean }) => void) {
    let timer: NodeJS.Timeout | undefined;
    const watcher = chokidar.watch(this.stateDir, {
      ignoreInitial: true,
      depth: 2,
      awaitWriteFinish: { stabilityThreshold: 100, pollInterval: 30 },
      ignored: (p) => p.endsWith('.broken') || p.includes('/designs/'),
    });
    watcher.on('all', (_ev, file) => {
      clearTimeout(timer);
      timer = setTimeout(() => onChange({ notes: file.endsWith('.md') }), 120);
    });
    watcher.on('error', (e) => console.error('[state] watcher error', e));
    return () => watcher.close();
  }

  async setSetting(name: SettingKey, value: string) {
    try {
      const { stdout } = await run('python3', ['scripts/lead.py', 'set', name, value], { cwd: this.root, timeout: 10000 });
      const message = stdout.split('\n')[0] ?? '';
      return { ok: !/rejected/i.test(message), message };
    } catch (e) {
      const err = e as { stdout?: string; message: string };
      return { ok: false, message: (err.stdout?.split('\n')[0] || err.message).slice(0, 300) };
    }
  }

  async listWorktrees(): Promise<Worktree[]> {
    try {
      const { stdout } = await run('git', ['worktree', 'list', '--porcelain'], { cwd: this.root, timeout: 5000 });
      return stdout
        .split('\n\n')
        .map((block) => {
          const get = (k: string) => block.split('\n').find((l) => l.startsWith(`${k} `))?.slice(k.length + 1);
          return { path: get('worktree') ?? '', branch: get('branch')?.replace('refs/heads/', '') ?? null, head: get('HEAD')?.slice(0, 7) ?? null };
        })
        .filter((w) => w.path);
    } catch {
      return [];
    }
  }
}
