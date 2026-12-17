import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { closePool, getPool, isPostgresConfigured, withTransaction } from '../server/db/pool.ts';

async function runMigrations() {
  if (!isPostgresConfigured()) {
    throw new Error(
      'PostgreSQL is not configured. Set DATABASE_URL or PGHOST, PGPORT, PGUSER, PGPASSWORD, PGDATABASE.',
    );
  }

  const migrationsDir = path.resolve(process.cwd(), 'database/migrations');
  const files = fs
    .readdirSync(migrationsDir)
    .filter((f) => f.endsWith('.sql'))
    .sort();

  const pool = getPool();
  await pool.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version VARCHAR(120) PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  for (const file of files) {
    const existing = await pool.query('SELECT 1 FROM schema_migrations WHERE version = $1', [file]);
    if (existing.rowCount && existing.rowCount > 0) {
      console.log(`[Migrate] Already applied: ${file}`);
      continue;
    }

    const sql = fs.readFileSync(path.resolve(migrationsDir, file), 'utf8');
    console.log(`[Migrate] Applying ${file}...`);
    await withTransaction(async (client) => {
      await client.query(sql);
      await client.query('INSERT INTO schema_migrations (version) VALUES ($1) ON CONFLICT DO NOTHING', [file]);
    });
    console.log(`[Migrate] Applied ${file} successfully.`);
  }
}

runMigrations()
  .then(async () => {
    await closePool();
    console.log('[Migrate] All migrations complete.');
  })
  .catch(async (err) => {
    console.error('[Migrate] Migration failed:', err);
    await closePool();
    process.exit(1);
  });
