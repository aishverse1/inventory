/**
 * The shared Postgres connection pool and a helper for running work in a transaction.
 */
import pg from 'pg';
import { config } from '../config';
import { logger } from '../lib/logger';

// Postgres returns BIGINT (ids, counts) and NUMERIC (money) as strings by default,
// because they can exceed JavaScript's number range. Ours never will, so use numbers.
pg.types.setTypeParser(pg.types.builtins.INT8, (value) => Number(value));
pg.types.setTypeParser(pg.types.builtins.NUMERIC, (value) => Number(value));

export const pool = new pg.Pool({
  connectionString: config.DATABASE_URL,
  max: config.DB_POOL_SIZE,
  connectionTimeoutMillis: 5_000, // fail fast (-> 503) if the database is unreachable
});

// An idle client can error if Postgres restarts. Log it instead of crashing the process.
pool.on('error', (err) => logger.error({ err }, 'Idle Postgres client error'));

/** Anything we can run a query on: the pool itself, or a client inside a transaction. */
export type Db = pg.Pool | pg.PoolClient;

/**
 * Run `work` inside BEGIN ... COMMIT. If it throws, everything is rolled back,
 * so a request either fully happens or doesn't happen at all.
 */
export async function withTransaction<T>(work: (client: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  let brokenConnection: Error | undefined;
  try {
    await client.query('BEGIN');
    // Don't let a request wait forever behind someone else's row lock.
    await client.query(`SET LOCAL lock_timeout = '5s'`);
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch((rollbackError: Error) => {
      brokenConnection = rollbackError; // connection is dead; don't return it to the pool
    });
    throw err;
  } finally {
    client.release(brokenConnection);
  }
}
