import { beforeEach, describe, expect, it } from 'vitest';
import { ADMIN, asUser, createFixtures, login, newKey, pool, resetDatabase } from '../helpers';

let admin: ReturnType<typeof asUser>;
let ids: Awaited<ReturnType<typeof createFixtures>>;

beforeEach(async () => {
  await resetDatabase();
  admin = asUser((await login(ADMIN)).accessToken);
  ids = await createFixtures();
  await admin
    .post('/api/stock/movements', { productId: ids.productId, warehouseId: ids.warehouseA, type: 'add', quantity: 10, reason: 'restock' }, newKey())
    .expect(201);
});

const transfer = (quantity: number) => ({
  productId: ids.productId,
  fromWarehouseId: ids.warehouseA,
  toWarehouseId: ids.warehouseB,
  quantity,
});

/** [quantity in A, quantity in B] (0 if the warehouse has no stock row yet) */
async function levels() {
  const { rows } = await pool.query(
    `SELECT w.id, COALESCE(s.quantity, 0) AS quantity
       FROM warehouses w LEFT JOIN stock_levels s ON s.warehouse_id = w.id
      ORDER BY w.id`,
  );
  return rows.map((row) => row.quantity);
}

describe('transfers', () => {
  it('moves stock between warehouses with two linked ledger rows', async () => {
    const res = await admin.post('/api/stock/transfers', transfer(4), newKey()).expect(201);
    expect(res.body.movements).toMatchObject([
      { warehouseId: ids.warehouseA, quantityChange: -4, quantityAfter: 6, reason: 'transfer_out' },
      { warehouseId: ids.warehouseB, quantityChange: 4, quantityAfter: 4, reason: 'transfer_in' },
    ]);
    expect(await levels()).toEqual([6, 4]);

    const list = await admin.get('/api/stock/transfers').expect(200);
    expect(list.body.items[0]).toMatchObject({ fromWarehouseCode: 'A', toWarehouseCode: 'B', quantity: 4 });
  });

  it('a failed transfer changes neither warehouse', async () => {
    await admin.post('/api/stock/transfers', transfer(11), newKey()).expect(409);
    expect(await levels()).toEqual([10, 0]);
    const { rows } = await pool.query('SELECT COUNT(*)::int AS count FROM transfers');
    expect(rows[0].count).toBe(0);
  });

  it('rejects transferring to the same warehouse', async () => {
    const res = await admin
      .post('/api/stock/transfers', { ...transfer(1), toWarehouseId: ids.warehouseA }, newKey())
      .expect(422);
    expect(res.body.error.code).toBe('SAME_WAREHOUSE');
  });

  it('a replayed transfer is not counted twice', async () => {
    const key = newKey();
    await admin.post('/api/stock/transfers', transfer(3), key).expect(201);
    await admin.post('/api/stock/transfers', transfer(3), key).expect(201);
    expect(await levels()).toEqual([7, 3]);
  });
});
