import { Bus } from './bus.js';
import { config } from './config.js';
import { Ingestor } from './ingest.js';
import { buildServer } from './routes.js';
import { FileStateSource } from './state-source.js';
import { PostgresRepository } from './store/postgres.js';

async function main() {
  const repo = new PostgresRepository(config.databaseUrl);
  try {
    await repo.migrate();
  } catch (e) {
    console.error(
      `\n[api] cannot reach Postgres at ${config.databaseUrl.replace(/:[^:@]*@/, ':***@')}\n` +
        '      start it with: npm run db:up  (from the repo root)\n',
    );
    throw e;
  }

  const bus = new Bus();
  const state = new FileStateSource(config);
  const ingestor = new Ingestor(repo, state, bus);
  await ingestor.syncAll();
  await ingestor.start();

  const app = buildServer({ repo, state, cfg: config, bus, ingestor });
  await app.listen({ port: config.port, host: config.host });

  const shutdown = async () => {
    await ingestor.stop();
    await app.close();
    await repo.close();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
