import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { migrate } from '../../src/db/migrate';
import { pool } from '../helpers';

describe('migrations', () => {
  it('every migration file has been applied, and re-running is a no-op', async () => {
    const files = fs.readdirSync(path.join(__dirname, '../../migrations')).filter((f) => f.endsWith('.sql'));
    const { rows } = await pool.query('SELECT version FROM schema_migrations ORDER BY version');
    expect(rows.map((row) => row.version)).toEqual(files.sort());

    const messages: string[] = [];
    await migrate(process.env.DATABASE_URL!, (message) => messages.push(message));
    expect(messages).toEqual(['migrations up to date']);
  });
});
