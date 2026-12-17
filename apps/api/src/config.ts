import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

export const config = {
  port: Number(process.env.PORT ?? 4100),
  host: process.env.HOST ?? '127.0.0.1',
  databaseUrl: process.env.DATABASE_URL ?? 'postgres://mc:mc@127.0.0.1:5433/mc',
  // apps/api/src (and apps/api/dist) -> repo root
  repoRoot: process.env.REPO_ROOT ?? path.resolve(here, '../../..'),
  webOrigins: (process.env.WEB_ORIGINS ?? 'http://localhost:5173,http://127.0.0.1:5173').split(','),
};

export type Config = typeof config;
