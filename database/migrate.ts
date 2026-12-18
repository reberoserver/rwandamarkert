import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { closePool, getPool, isPostgresConfigured, withTransaction } from '../server/db/pool.ts';

export interface MigrationRunOptions {
  migrationsDir?: string;
  log?: (message: string) => void;
}

export interface MigrationRunResult {
  applied: string[];
  skipped: string[];
}

/**
 * Strips comments, string literals, quoted identifiers, and dollar-quoted blocks
 * (such as `DO $$ ... BEGIN ... END $$;`) so we only inspect top-level SQL statements.
 */
function stripNonTopLevelSql(sql: string): string {
  let out = '';
  let i = 0;
  const len = sql.length;

  while (i < len) {
    const ch = sql[i];
    const next = sql[i + 1];

    // Single-line comment: -- ...
    if (ch === '-' && next === '-') {
      i += 2;
      while (i < len && sql[i] !== '\n') i += 1;
      out += ' ';
      continue;
    }

    // Block comment (supports PostgreSQL nested /* ... */ comments)
    if (ch === '/' && next === '*') {
      i += 2;
      let depth = 1;
      while (i < len && depth > 0) {
        if (sql[i] === '/' && sql[i + 1] === '*') {
          depth += 1;
          i += 2;
        } else if (sql[i] === '*' && sql[i + 1] === '/') {
          depth -= 1;
          i += 2;
        } else {
          i += 1;
        }
      }
      out += ' ';
      continue;
    }

    // Single-quoted string literal '...'
    if (ch === "'") {
      i += 1;
      while (i < len) {
        if (sql[i] === "'" && sql[i + 1] === "'") {
          i += 2;
        } else if (sql[i] === "'") {
          i += 1;
          break;
        } else {
          i += 1;
        }
      }
      out += ' ';
      continue;
    }

    // Double-quoted identifier "..."
    if (ch === '"') {
      i += 1;
      while (i < len) {
        if (sql[i] === '"' && sql[i + 1] === '"') {
          i += 2;
        } else if (sql[i] === '"') {
          i += 1;
          break;
        } else {
          i += 1;
        }
      }
      out += ' ';
      continue;
    }

    // Dollar-quoted string / DO block: $tag$...$tag$ or $$...$$
    if (ch === '$') {
      const match = sql.slice(i).match(/^\$([A-Za-z_][A-Za-z0-9_]*)?\$/);
      if (match) {
        const tag = match[0];
        const endIdx = sql.indexOf(tag, i + tag.length);
        if (endIdx === -1) {
          i = len;
        } else {
          i = endIdx + tag.length;
        }
        out += ' ';
        continue;
      }
    }

    out += ch;
    i += 1;
  }

  return out;
}

/**
 * Returns any conflicting top-level SQL transaction control keywords
 * (`BEGIN`, `START TRANSACTION`, `COMMIT`, `ROLLBACK`) while ignoring `DO $$ ... $$` blocks.
 */
export function findTopLevelTransactionStatements(sql: string): string[] {
  const topLevel = stripNonTopLevelSql(sql);
  const pattern =
    /\b(?:BEGIN(?:\s+(?:WORK|TRANSACTION))?|START\s+TRANSACTION|COMMIT(?:\s+(?:WORK|TRANSACTION))?|ROLLBACK(?:\s+(?:WORK|TRANSACTION))?)\b/gi;
  const matches: string[] = [];
  for (const m of topLevel.matchAll(pattern)) {
    matches.push(m[0].replace(/\s+/g, ' ').toUpperCase());
  }
  return matches;
}

export function resolveDefaultMigrationsDir(): string {
  const cwdPath = path.resolve(process.cwd(), 'database/migrations');
  if (fs.existsSync(cwdPath)) {
    return cwdPath;
  }
  return path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../database/migrations');
}

export function loadMigrationFiles(migrationsDir = resolveDefaultMigrationsDir()): string[] {
  return fs
    .readdirSync(migrationsDir)
    .filter((f) => f.endsWith('.sql'))
    .sort();
}

export async function runMigrations(options: MigrationRunOptions = {}): Promise<MigrationRunResult> {
  if (!isPostgresConfigured()) {
    throw new Error(
      'PostgreSQL is not configured. Set DATABASE_URL or PGHOST, PGPORT, PGUSER, PGPASSWORD, PGDATABASE.',
    );
  }

  const migrationsDir = options.migrationsDir ?? resolveDefaultMigrationsDir();
  const log = options.log ?? ((msg: string) => console.log(msg));
  const files = loadMigrationFiles(migrationsDir);

  const pool = getPool();
  await pool.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version VARCHAR(120) PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  const applied: string[] = [];
  const skipped: string[] = [];

  for (const file of files) {
    const existing = await pool.query('SELECT 1 FROM schema_migrations WHERE version = $1', [file]);
    if (existing.rowCount && existing.rowCount > 0) {
      log(`[Migrate] Already applied: ${file}`);
      skipped.push(file);
      continue;
    }

    const sql = fs.readFileSync(path.resolve(migrationsDir, file), 'utf8');
    const forbiddenTx = findTopLevelTransactionStatements(sql);
    if (forbiddenTx.length > 0) {
      throw new Error(
        `Migration ${file} contains top-level transaction statement(s) (${forbiddenTx.join(', ')}). database/migrate.ts owns transaction boundaries exclusively.`,
      );
    }

    log(`[Migrate] Applying ${file}...`);
    const didApply = await withTransaction(async (client) => {
      const txExisting = await client.query('SELECT 1 FROM schema_migrations WHERE version = $1', [file]);
      if (txExisting.rowCount && txExisting.rowCount > 0) {
        return false;
      }
      await client.query(sql);
      await client.query('INSERT INTO schema_migrations (version) VALUES ($1)', [file]);
      return true;
    });

    if (didApply) {
      log(`[Migrate] Applied ${file} successfully.`);
      applied.push(file);
    } else {
      log(`[Migrate] Already applied: ${file}`);
      skipped.push(file);
    }
  }

  return { applied, skipped };
}

function isDirectCliRun(): boolean {
  if (process.env.RMH_BUNDLE_ENTRY && process.env.RMH_BUNDLE_ENTRY !== 'migrate') {
    return false;
  }
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    return fs.realpathSync(path.resolve(entry)) === fs.realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return path.resolve(entry) === fileURLToPath(import.meta.url);
  }
}

if (isDirectCliRun()) {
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
}
