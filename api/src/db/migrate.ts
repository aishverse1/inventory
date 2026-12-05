/**
 * Versioned migration runner.
 *
 * Applies every `migrations/NNN_name.sql` file that is not yet recorded in the
 * `schema_migrations` table, in filename order, each inside its own transaction.
 * In Kubernetes this runs as a Job before the API starts.
 *
 * Usage: DATABASE_URL=... node dist/db/migrate.js          apply pending migrations
 *        DATABASE_URL=... node dist/db/migrate.js --wait   wait until another runner (the
 *        migration Job) has applied them all; used by the API pod's init container so the
 *        API never starts against an old schema.
 */
import fs from 'node:fs';
import path from 'node:path';
import pg from 'pg';

const MIGRATIONS_DIR = path.resolve(__dirname, '../../migrations');
const LOCK_ID = 727_274; // any constant number; makes concurrent runners wait for each other

export async function migrate(databaseUrl: string, log: (message: string) => void = console.log) {
  const client = new pg.Client({ connectionString: databaseUrl });
  await client.connect();
  try {
    await client.query('SELECT pg_advisory_lock($1)', [LOCK_ID]);
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version    TEXT PRIMARY KEY,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
      )`);

    const { rows } = await client.query<{ version: string }>('SELECT version FROM schema_migrations');
    const alreadyApplied = new Set(rows.map((row) => row.version));

    const files = migrationFiles();

    for (const file of files) {
      if (alreadyApplied.has(file)) continue;
      const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8');
      try {
        await client.query('BEGIN');
        await client.query(sql);
        await client.query('INSERT INTO schema_migrations (version) VALUES ($1)', [file]);
        await client.query('COMMIT');
        log(`applied ${file}`);
      } catch (err) {
        await client.query('ROLLBACK');
        throw new Error(`Migration ${file} failed: ${(err as Error).message}`, { cause: err });
      }
    }
    log('migrations up to date');
  } finally {
    await client.query('SELECT pg_advisory_unlock($1)', [LOCK_ID]).catch(() => {});
    await client.end();
  }
}

function migrationFiles() {
  return fs
    .readdirSync(MIGRATIONS_DIR)
    .filter((file) => /^\d+_.+\.sql$/.test(file))
    .sort();
}

/** Resolve once every migration file is recorded as applied (polls every 2s). */
export async function waitForMigrations(databaseUrl: string, timeoutMs = 300_000) {
  const expected = migrationFiles();
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const client = new pg.Client({ connectionString: databaseUrl });
    try {
      await client.connect();
      const { rows } = await client.query<{ version: string }>('SELECT version FROM schema_migrations');
      const applied = new Set(rows.map((row) => row.version));
      const missing = expected.filter((file) => !applied.has(file));
      if (missing.length === 0) return;
      console.log(`waiting for migrations: ${missing.join(', ')}`);
    } catch (err) {
      console.log(`waiting for database: ${(err as Error).message}`);
    } finally {
      await client.end().catch(() => {});
    }
    await new Promise((resolve) => setTimeout(resolve, 2_000));
  }
  throw new Error('Timed out waiting for migrations');
}

// Run directly from the command line
if (require.main === module) {
  if (process.env.NODE_ENV !== 'test') {
    try {
      process.loadEnvFile();
    } catch {
      // no .env file
    }
  }
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    console.error('DATABASE_URL is required');
    process.exit(1);
  }
  const run = process.argv.includes('--wait') ? waitForMigrations(databaseUrl) : migrate(databaseUrl);
  run.catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
}
