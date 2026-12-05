import { beforeEach, describe, expect, it } from 'vitest';
import { ADMIN, asUser, createFixtures, login, newKey, pool, resetDatabase } from '../helpers';

let admin: ReturnType<typeof asUser>;
let ids: Awaited<ReturnType<typeof createFixtures>>;

beforeEach(async () => {
  await resetDatabase();
  admin = asUser((await login(ADMIN)).accessToken);
  ids = await createFixtures();
});

const movement = (overrides: object = {}) => ({
  productId: ids.productId,
  warehouseId: ids.warehouseA,
  type: 'add',
  quantity: 10,
  reason: 'restock',
  ...overrides,
});

async function quantityIn(warehouseId: number) {
  const { rows } = await pool.query(
    'SELECT quantity FROM stock_levels WHERE product_id = $1 AND warehouse_id = $2',
    [ids.productId, warehouseId],
  );
  return rows[0]?.quantity ?? 0;
}

describe('stock movements', () => {
  it('adds and removes stock and writes the ledger', async () => {
    const added = await admin.post('/api/stock/movements', movement(), newKey()).expect(201);
    expect(added.body).toMatchObject({ quantityChange: 10, quantityAfter: 10, reason: 'restock' });

    const removed = await admin
      .post('/api/stock/movements', movement({ type: 'remove', quantity: 3, reason: 'sale' }), newKey())
      .expect(201);
    expect(removed.body).toMatchObject({ quantityChange: -3, quantityAfter: 7 });

    const ledger = await admin.get(`/api/stock/movements?productId=${ids.productId}`).expect(200);
    expect(ledger.body.items.map((m: { quantityChange: number }) => m.quantityChange)).toEqual([-3, 10]);
    expect(await quantityIn(ids.warehouseA)).toBe(7);
  });

  it('refuses to go below zero with 409 and changes nothing', async () => {
    await admin.post('/api/stock/movements', movement({ quantity: 2 }), newKey()).expect(201);
    const res = await admin
      .post('/api/stock/movements', movement({ type: 'remove', quantity: 5, reason: 'sale' }), newKey())
      .expect(409);
    expect(res.body.error).toMatchObject({ code: 'INSUFFICIENT_STOCK', details: { available: 2, requested: 5 } });
    expect(await quantityIn(ids.warehouseA)).toBe(2);
  });

  it('the database CHECK constraint blocks negative stock even if code is bypassed', async () => {
    await admin.post('/api/stock/movements', movement({ quantity: 1 }), newKey()).expect(201);
    await expect(
      pool.query('UPDATE stock_levels SET quantity = quantity - 5 WHERE product_id = $1', [ids.productId]),
    ).rejects.toMatchObject({ code: '23514', constraint: 'stock_never_negative' });
  });

  it('requires an Idempotency-Key', async () => {
    const res = await admin.post('/api/stock/movements', movement()).expect(422);
    expect(res.body.error.code).toBe('IDEMPOTENCY_KEY_REQUIRED');
  });

  it('returns 404 for an unknown product and 422 for bad input', async () => {
    await admin.post('/api/stock/movements', movement({ productId: 9999 }), newKey()).expect(404);
    await admin.post('/api/stock/movements', movement({ quantity: 0, reason: 'transfer_in' }), newKey()).expect(422);
  });

  it('viewers cannot change stock', async () => {
    const viewer = asUser((await login({ email: 'viewer@test.local', password: 'viewer-password-123' })).accessToken);
    await viewer.post('/api/stock/movements', movement(), newKey()).expect(403);
  });
});

describe('idempotency', () => {
  it('replaying the same key returns the saved result without writing again', async () => {
    const key = newKey();
    const first = await admin.post('/api/stock/movements', movement(), key).expect(201);
    const replay = await admin.post('/api/stock/movements', movement(), key).expect(201);

    expect(first.headers['idempotent-replayed']).toBe('false');
    expect(replay.headers['idempotent-replayed']).toBe('true');
    expect(replay.body).toEqual(first.body);
    expect(await quantityIn(ids.warehouseA)).toBe(10); // added once, not twice

    const { rows } = await pool.query('SELECT COUNT(*)::int AS count FROM stock_movements');
    expect(rows[0].count).toBe(1);
  });

  it('concurrent duplicates (double-click) still write only once', async () => {
    const key = newKey();
    const responses = await Promise.all(
      Array.from({ length: 5 }, () => admin.post('/api/stock/movements', movement(), key)),
    );
    expect(responses.map((r) => r.status)).toEqual([201, 201, 201, 201, 201]);
    expect(await quantityIn(ids.warehouseA)).toBe(10);
  });

  it('rejects re-using a key for a different request', async () => {
    const key = newKey();
    await admin.post('/api/stock/movements', movement(), key).expect(201);
    const res = await admin.post('/api/stock/movements', movement({ quantity: 99 }), key).expect(422);
    expect(res.body.error.code).toBe('IDEMPOTENCY_KEY_REUSED');
  });

  it('a failed request does not save the key, so a retry can succeed', async () => {
    const key = newKey();
    await admin.post('/api/stock/movements', movement({ type: 'remove', quantity: 5, reason: 'sale' }), key).expect(409);
    await admin.post('/api/stock/movements', movement({ quantity: 5 }), newKey()).expect(201);
    await admin.post('/api/stock/movements', movement({ type: 'remove', quantity: 5, reason: 'sale' }), key).expect(201);
    expect(await quantityIn(ids.warehouseA)).toBe(0);
  });
});

describe('stock levels', () => {
  it('shows totals per product and filters low stock', async () => {
    await admin.post('/api/stock/movements', movement({ quantity: 3 }), newKey()).expect(201);
    await admin.post('/api/stock/movements', movement({ warehouseId: ids.warehouseB, quantity: 4 }), newKey()).expect(201);

    const levels = await admin.get('/api/stock/levels').expect(200);
    expect(levels.body.items[0]).toMatchObject({ sku: 'SKU-1', totalQuantity: 7, reorderLevel: 5, isLowStock: false });
    expect(levels.body.items[0].warehouses).toHaveLength(2);

    await admin.get('/api/stock/levels?lowStock=true').expect(200).then((r) => expect(r.body.items).toHaveLength(0));

    await admin.post('/api/stock/movements', movement({ type: 'remove', quantity: 3, reason: 'sale' }), newKey());
    const low = await admin.get('/api/stock/levels?lowStock=true').expect(200);
    expect(low.body.items).toHaveLength(1);
    expect(low.body.items[0]).toMatchObject({ totalQuantity: 4, isLowStock: true });
  });
});
