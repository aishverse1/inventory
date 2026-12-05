/**
 * The key safety guarantee: many people removing stock at the same moment can never
 * push it below zero, and every successful removal is recorded exactly once.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { ADMIN, asUser, createFixtures, login, newKey, pool, resetDatabase } from '../helpers';

let admin: ReturnType<typeof asUser>;
let ids: Awaited<ReturnType<typeof createFixtures>>;

beforeEach(async () => {
  await resetDatabase();
  admin = asUser((await login(ADMIN)).accessToken);
  ids = await createFixtures();
});

describe('concurrency', () => {
  it('100 racing removals of 1 unit against 50 in stock: exactly 50 succeed, floor is 0', async () => {
    await admin
      .post('/api/stock/movements', { productId: ids.productId, warehouseId: ids.warehouseA, type: 'add', quantity: 50, reason: 'restock' }, newKey())
      .expect(201);

    const responses = await Promise.all(
      Array.from({ length: 100 }, () =>
        admin.post(
          '/api/stock/movements',
          { productId: ids.productId, warehouseId: ids.warehouseA, type: 'remove', quantity: 1, reason: 'sale' },
          newKey(),
        ),
      ),
    );

    const succeeded = responses.filter((r) => r.status === 201).length;
    const rejected = responses.filter((r) => r.status === 409).length;
    expect(succeeded).toBe(50);
    expect(rejected).toBe(50);

    const level = await pool.query('SELECT quantity FROM stock_levels WHERE product_id = $1', [ids.productId]);
    expect(level.rows[0].quantity).toBe(0);

    // The ledger must agree with the live quantity.
    const ledger = await pool.query('SELECT SUM(quantity_change)::int AS total FROM stock_movements');
    expect(ledger.rows[0].total).toBe(0);
  });

  it('transfers in opposite directions at the same time do not deadlock or lose stock', async () => {
    for (const warehouseId of [ids.warehouseA, ids.warehouseB]) {
      await admin
        .post('/api/stock/movements', { productId: ids.productId, warehouseId, type: 'add', quantity: 100, reason: 'restock' }, newKey())
        .expect(201);
    }

    const responses = await Promise.all(
      Array.from({ length: 40 }, (_, i) =>
        admin.post(
          '/api/stock/transfers',
          {
            productId: ids.productId,
            fromWarehouseId: i % 2 ? ids.warehouseA : ids.warehouseB,
            toWarehouseId: i % 2 ? ids.warehouseB : ids.warehouseA,
            quantity: 1,
          },
          newKey(),
        ),
      ),
    );
    expect(responses.every((r) => r.status === 201)).toBe(true);

    const total = await pool.query('SELECT SUM(quantity)::int AS total FROM stock_levels');
    expect(total.rows[0].total).toBe(200); // nothing created or lost
  });
});
