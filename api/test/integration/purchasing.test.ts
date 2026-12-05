import { beforeEach, describe, expect, it } from 'vitest';
import { ADMIN, asUser, createFixtures, login, newKey, pool, resetDatabase } from '../helpers';

let admin: ReturnType<typeof asUser>;
let ids: Awaited<ReturnType<typeof createFixtures>>;
let supplierId: number;

beforeEach(async () => {
  await resetDatabase();
  admin = asUser((await login(ADMIN)).accessToken);
  ids = await createFixtures();
  supplierId = (await admin.post('/api/suppliers', { name: 'Acme' }).expect(201)).body.id;
});

const order = () => ({
  supplierId,
  warehouseId: ids.warehouseA,
  items: [{ productId: ids.productId, quantity: 25, unitCost: 1.5 }],
});

describe('purchase orders', () => {
  it('receiving an order adds its stock exactly once', async () => {
    const created = await admin.post('/api/purchase-orders', order()).expect(201);
    expect(created.body).toMatchObject({ status: 'ordered', supplierName: 'Acme', items: [{ quantity: 25, unitCost: 1.5 }] });
    const id = created.body.id;

    const key = newKey();
    const received = await admin.post(`/api/purchase-orders/${id}/receive`, {}, key).expect(200);
    expect(received.body.status).toBe('received');

    // Same key again: replayed. New key: refused because the order is already received.
    await admin.post(`/api/purchase-orders/${id}/receive`, {}, key).expect(200);
    const again = await admin.post(`/api/purchase-orders/${id}/receive`, {}, newKey()).expect(409);
    expect(again.body.error.code).toBe('ORDER_NOT_OPEN');

    const { rows } = await pool.query('SELECT quantity FROM stock_levels WHERE product_id = $1', [ids.productId]);
    expect(rows[0].quantity).toBe(25);

    const list = await admin.get('/api/purchase-orders?status=received').expect(200);
    expect(list.body.items[0]).toMatchObject({ id, totalCost: 37.5 });
  });

  it('a cancelled order cannot be received', async () => {
    const { body } = await admin.post('/api/purchase-orders', order()).expect(201);
    await admin.post(`/api/purchase-orders/${body.id}/cancel`).expect(200);
    await admin.post(`/api/purchase-orders/${body.id}/receive`, {}, newKey()).expect(409);
  });

  it('validates items', async () => {
    await admin.post('/api/purchase-orders', { ...order(), items: [] }).expect(422);
    const duplicate = [order().items[0], order().items[0]];
    await admin.post('/api/purchase-orders', { ...order(), items: duplicate }).expect(422);
    await admin.post('/api/purchase-orders', { ...order(), supplierId: 999 }).expect(404);
  });
});
