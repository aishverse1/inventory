import { Readable } from 'node:stream';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { runStockReport } from '../../src/jobs/nightlyReport';
import { ADMIN, asUser, createFixtures, login, newKey, resetDatabase } from '../helpers';

// Replace MinIO with an in-memory store for this test.
const stored = vi.hoisted(() => new Map<string, string>());
vi.mock('../../src/lib/storage', () => ({
  uploadReport: async (key: string, content: string) => void stored.set(key, content),
  downloadReport: async (key: string) => Readable.from([stored.get(key)!]),
}));

beforeEach(async () => {
  stored.clear();
  await resetDatabase();
});

describe('nightly stock report', () => {
  it('writes a CSV to storage, records it, and serves it for download', async () => {
    const admin = asUser((await login(ADMIN)).accessToken);
    const ids = await createFixtures();
    await admin
      .post('/api/stock/movements', { productId: ids.productId, warehouseId: ids.warehouseA, type: 'add', quantity: 3, reason: 'restock' }, newKey())
      .expect(201);

    const report = await runStockReport(new Date('2026-01-02T03:04:05Z'));
    expect(report).toMatchObject({ kind: 'stock_levels', rowCount: 1 });

    const list = await admin.get('/api/reports').expect(200);
    expect(list.body.items).toHaveLength(1);

    const download = await admin.get(`/api/reports/${report.id}/download`).expect(200);
    expect(download.headers['content-type']).toContain('text/csv');
    expect(download.text).toBe('sku,product,warehouse,quantity,reorder_level,low_stock\nSKU-1,Widget,A,3,5,yes\n');
  });
});
