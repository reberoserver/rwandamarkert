import { isPostgresConfigured, isProductionMode } from './db/pool.ts';
import { DevPreviewRepository } from './repositories/dev-preview.ts';
import { PostgresRepository } from './repositories/postgres.ts';
import type { MarketHubRepository } from './repositories/types.ts';
export type { MarketHubRepository };

let activeRepo: MarketHubRepository | null = null;

export function getRepository(): MarketHubRepository {
  if (activeRepo) return activeRepo;

  if (isPostgresConfigured()) {
    activeRepo = new PostgresRepository();
    return activeRepo;
  }

  if (isProductionMode()) {
    throw new Error(
      'PostgreSQL is required in production (NODE_ENV=production). Configure DATABASE_URL or PGHOST/PGUSER/PGDATABASE.',
    );
  }

  activeRepo = new DevPreviewRepository();
  return activeRepo;
}

export function setRepositoryForTest(repo: MarketHubRepository | null): void {
  activeRepo = repo;
}
