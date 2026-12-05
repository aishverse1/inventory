import { beforeEach, describe, expect, it } from 'vitest';
import { ADMIN, asUser, login, resetDatabase } from '../helpers';

let admin: ReturnType<typeof asUser>;

beforeEach(async () => {
  await resetDatabase();
  admin = asUser((await login(ADMIN)).accessToken);
});

describe('products', () => {
  it('create, view, edit, search and delete', async () => {
    const created = await admin.post('/api/products', { sku: 'ABC-1', name: 'Bolt', reorderLevel: 10 }).expect(201);
    const id = created.body.id;

    const fetched = await admin.get(`/api/products/${id}`).expect(200);
    expect(fetched.body).toMatchObject({ sku: 'ABC-1', name: 'Bolt', reorderLevel: 10, totalQuantity: 0, stock: [] });

    await admin.patch(`/api/products/${id}`, { name: 'Hex bolt', description: 'M8' }).expect(200);
    const list = await admin.get('/api/products?search=hex').expect(200);
    expect(list.body.items).toHaveLength(1);
    expect(list.body.items[0].name).toBe('Hex bolt');

    await admin.delete(`/api/products/${id}`).expect(204);
    await admin.get(`/api/products/${id}`).expect(404);
  });

  it('rejects duplicate SKUs with 409 and bad input with 422', async () => {
    await admin.post('/api/products', { sku: 'DUP', name: 'One' }).expect(201);
    const dup = await admin.post('/api/products', { sku: 'DUP', name: 'Two' }).expect(409);
    expect(dup.body.error.code).toBe('ALREADY_EXISTS');

    const bad = await admin.post('/api/products', { sku: 'has spaces', name: '', reorderLevel: -1 }).expect(422);
    expect(bad.body.error.details.map((d: { path: string }) => d.path).sort()).toEqual(['name', 'reorderLevel', 'sku']);
  });

  it('allows re-using the SKU of a deleted product', async () => {
    const first = await admin.post('/api/products', { sku: 'REUSE', name: 'Old' }).expect(201);
    await admin.delete(`/api/products/${first.body.id}`).expect(204);
    await admin.post('/api/products', { sku: 'REUSE', name: 'New' }).expect(201);
  });

  it('records an audit entry for each change', async () => {
    const created = await admin.post('/api/products', { sku: 'AUD', name: 'Audited' }).expect(201);
    await admin.patch(`/api/products/${created.body.id}`, { name: 'Changed' }).expect(200);
    const audit = await admin.get(`/api/audit?entityType=product&entityId=${created.body.id}`).expect(200);
    expect(audit.body.items.map((a: { action: string }) => a.action)).toEqual(['product.update', 'product.create']);
    expect(audit.body.items[0]).toMatchObject({ userEmail: ADMIN.email, details: { name: 'Changed' } });
  });
});

describe('warehouses and suppliers', () => {
  it('warehouse CRUD', async () => {
    const created = await admin.post('/api/warehouses', { code: 'NORTH', name: 'North' }).expect(201);
    await admin.patch(`/api/warehouses/${created.body.id}`, { address: '1 Road' }).expect(200);
    const list = await admin.get('/api/warehouses').expect(200);
    expect(list.body.items[0]).toMatchObject({ code: 'NORTH', address: '1 Road', totalUnits: 0 });
    await admin.delete(`/api/warehouses/${created.body.id}`).expect(204);
    await admin.get(`/api/warehouses/${created.body.id}`).expect(404);
  });

  it('cannot delete a warehouse that still holds stock', async () => {
    const warehouse = await admin.post('/api/warehouses', { code: 'FULL', name: 'Full' }).expect(201);
    const product = await admin.post('/api/products', { sku: 'P', name: 'P' }).expect(201);
    await admin
      .post('/api/stock/movements', { productId: product.body.id, warehouseId: warehouse.body.id, type: 'add', quantity: 1, reason: 'restock' }, 'key-full-1')
      .expect(201);
    const res = await admin.delete(`/api/warehouses/${warehouse.body.id}`).expect(409);
    expect(res.body.error.code).toBe('WAREHOUSE_HAS_STOCK');
    await admin.delete(`/api/products/${product.body.id}`).expect(409);
  });

  it('supplier CRUD', async () => {
    const created = await admin.post('/api/suppliers', { name: 'Acme', email: 'sales@acme.io' }).expect(201);
    await admin.patch(`/api/suppliers/${created.body.id}`, { phone: '555-1234' }).expect(200);
    const fetched = await admin.get(`/api/suppliers/${created.body.id}`).expect(200);
    expect(fetched.body).toMatchObject({ name: 'Acme', phone: '555-1234' });
    await admin.delete(`/api/suppliers/${created.body.id}`).expect(204);
    const list = await admin.get('/api/suppliers').expect(200);
    expect(list.body.items).toHaveLength(0);
  });
});
