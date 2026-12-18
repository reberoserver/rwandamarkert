// Built cleanly by scripts/build-server.mjs for tsx-free Node.js production execution.

// database/migrate.ts
import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// server/db/pool.ts
import { Pool } from "pg";
var poolInstance = null;
function isPostgresConfigured() {
  if (process.env.DATABASE_URL?.trim()) return true;
  if (process.env.PGHOST?.trim() && process.env.PGDATABASE?.trim() && process.env.PGUSER?.trim()) {
    return true;
  }
  return false;
}
function buildPoolConfig() {
  const max = Math.max(2, Math.min(50, Number(process.env.PGPOOL_MAX) || 15));
  const sslMode = (process.env.PGSSLMODE || "disable").toLowerCase();
  const ssl = sslMode === "require" || sslMode === "verify-full" ? { rejectUnauthorized: sslMode === "verify-full" } : false;
  if (process.env.DATABASE_URL?.trim()) {
    return {
      connectionString: process.env.DATABASE_URL.trim(),
      max,
      idleTimeoutMillis: 3e4,
      connectionTimeoutMillis: 5e3,
      ssl
    };
  }
  return {
    host: process.env.PGHOST?.trim() || "127.0.0.1",
    port: Number(process.env.PGPORT) || 5432,
    user: process.env.PGUSER?.trim() || "markethub",
    password: process.env.PGPASSWORD ?? "",
    database: process.env.PGDATABASE?.trim() || "rwandamarkethub",
    max,
    idleTimeoutMillis: 3e4,
    connectionTimeoutMillis: 5e3,
    ssl
  };
}
function getPool() {
  if (!poolInstance) {
    try {
      poolInstance = new Pool(buildPoolConfig());
      poolInstance.on("error", (err) => {
        console.error("[PostgresPool] Unexpected idle client error:", err.message);
      });
    } catch (err) {
      console.warn("[AI Studio] PostgreSQL not connected \u2014 mock pool active:", err instanceof Error ? err.message : err);
      poolInstance = {
        query: async () => ({ rows: [], rowCount: 0 }),
        connect: async () => ({
          query: async () => ({ rows: [], rowCount: 0 }),
          release: () => void 0
        }),
        end: async () => void 0,
        on: () => void 0
      };
    }
  }
  return poolInstance;
}
async function withTransaction(fn) {
  const client = await getPool().connect();
  try {
    await client.query("BEGIN");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    try {
      await client.query("ROLLBACK");
    } catch (rollbackErr) {
      console.error("[PostgresPool] Rollback failed:", rollbackErr);
    }
    throw err;
  } finally {
    client.release();
  }
}
async function closePool() {
  if (poolInstance) {
    await poolInstance.end();
    poolInstance = null;
  }
}

// database/migrate.ts
function stripNonTopLevelSql(sql) {
  let out = "";
  let i = 0;
  const len = sql.length;
  while (i < len) {
    const ch = sql[i];
    const next = sql[i + 1];
    if (ch === "-" && next === "-") {
      i += 2;
      while (i < len && sql[i] !== "\n") i += 1;
      out += " ";
      continue;
    }
    if (ch === "/" && next === "*") {
      i += 2;
      let depth = 1;
      while (i < len && depth > 0) {
        if (sql[i] === "/" && sql[i + 1] === "*") {
          depth += 1;
          i += 2;
        } else if (sql[i] === "*" && sql[i + 1] === "/") {
          depth -= 1;
          i += 2;
        } else {
          i += 1;
        }
      }
      out += " ";
      continue;
    }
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
      out += " ";
      continue;
    }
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
      out += " ";
      continue;
    }
    if (ch === "$") {
      const match = sql.slice(i).match(/^\$([A-Za-z_][A-Za-z0-9_]*)?\$/);
      if (match) {
        const tag = match[0];
        const endIdx = sql.indexOf(tag, i + tag.length);
        if (endIdx === -1) {
          i = len;
        } else {
          i = endIdx + tag.length;
        }
        out += " ";
        continue;
      }
    }
    out += ch;
    i += 1;
  }
  return out;
}
function findTopLevelTransactionStatements(sql) {
  const topLevel = stripNonTopLevelSql(sql);
  const pattern = /\b(?:BEGIN(?:\s+(?:WORK|TRANSACTION))?|START\s+TRANSACTION|COMMIT(?:\s+(?:WORK|TRANSACTION))?|ROLLBACK(?:\s+(?:WORK|TRANSACTION))?)\b/gi;
  const matches = [];
  for (const m of topLevel.matchAll(pattern)) {
    matches.push(m[0].replace(/\s+/g, " ").toUpperCase());
  }
  return matches;
}
function resolveDefaultMigrationsDir() {
  const cwdPath = path.resolve(process.cwd(), "database/migrations");
  if (fs.existsSync(cwdPath)) {
    return cwdPath;
  }
  return path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../database/migrations");
}
function loadMigrationFiles(migrationsDir = resolveDefaultMigrationsDir()) {
  return fs.readdirSync(migrationsDir).filter((f) => f.endsWith(".sql")).sort();
}
async function runMigrations(options = {}) {
  if (!isPostgresConfigured()) {
    throw new Error(
      "PostgreSQL is not configured. Set DATABASE_URL or PGHOST, PGPORT, PGUSER, PGPASSWORD, PGDATABASE."
    );
  }
  const migrationsDir = options.migrationsDir ?? resolveDefaultMigrationsDir();
  const log = options.log ?? ((msg) => console.log(msg));
  const files = loadMigrationFiles(migrationsDir);
  const pool = getPool();
  await pool.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version VARCHAR(120) PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);
  const applied = [];
  const skipped = [];
  for (const file of files) {
    const existing = await pool.query("SELECT 1 FROM schema_migrations WHERE version = $1", [file]);
    if (existing.rowCount && existing.rowCount > 0) {
      log(`[Migrate] Already applied: ${file}`);
      skipped.push(file);
      continue;
    }
    const sql = fs.readFileSync(path.resolve(migrationsDir, file), "utf8");
    const forbiddenTx = findTopLevelTransactionStatements(sql);
    if (forbiddenTx.length > 0) {
      throw new Error(
        `Migration ${file} contains top-level transaction statement(s) (${forbiddenTx.join(", ")}). database/migrate.ts owns transaction boundaries exclusively.`
      );
    }
    log(`[Migrate] Applying ${file}...`);
    const didApply = await withTransaction(async (client) => {
      const txExisting = await client.query("SELECT 1 FROM schema_migrations WHERE version = $1", [file]);
      if (txExisting.rowCount && txExisting.rowCount > 0) {
        return false;
      }
      await client.query(sql);
      await client.query("INSERT INTO schema_migrations (version) VALUES ($1)", [file]);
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
function isDirectCliRun() {
  if (false) {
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
  runMigrations().then(async () => {
    await closePool();
    console.log("[Migrate] All migrations complete.");
  }).catch(async (err) => {
    console.error("[Migrate] Migration failed:", err);
    await closePool();
    process.exit(1);
  });
}
export {
  findTopLevelTransactionStatements,
  loadMigrationFiles,
  resolveDefaultMigrationsDir,
  runMigrations
};
