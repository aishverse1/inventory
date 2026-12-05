/** Shared helpers for integration tests. */
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { createApp } from '../src/app';
import { pool } from '../src/db/pool';
import { createUser } from '../src/modules/users/users.service';

export const app = createApp();
export { pool };

export const ADMIN = { email: 'admin@test.local', password: 'admin-password-123' };
export const VIEWER = { email: 'viewer@test.local', password: 'viewer-password-123' };

/** Empty every table and create one admin and one viewer. */
export async function resetDatabase() {
  await pool.query(`
    TRUNCATE users, refresh_tokens, products, warehouses, suppliers, stock_levels, transfers,
             purchase_orders, purchase_order_items, stock_movements, idempotency_keys, audit_log, reports
    RESTART IDENTITY CASCADE`);
  await createUser(pool, ADMIN.email, ADMIN.password, 'admin');
  await createUser(pool, VIEWER.email, VIEWER.password, 'viewer');
}

export async function login(user: { email: string; password: string }) {
  const res = await request(app).post('/api/auth/login').send(user).expect(200);
  return res.body as { accessToken: string };
}

/** The refresh-token cookie from a response (what the browser would store). */
export function refreshCookie(res: { headers: Record<string, unknown> }) {
  const cookies = (res.headers['set-cookie'] as string[] | undefined) ?? [];
  const cookie = cookies.find((c) => c.startsWith('refresh_token='));
  return cookie?.split(';')[0]; // "refresh_token=<value>"
}

/** Returns a supertest agent-like helper that sends the bearer token on every request. */
export function asUser(token: string) {
  const auth = { Authorization: `Bearer ${token}` };
  return {
    get: (url: string) => request(app).get(url).set(auth),
    post: (url: string, body?: object, idempotencyKey?: string) => {
      const req = request(app).post(url).set(auth);
      if (idempotencyKey) req.set('Idempotency-Key', idempotencyKey);
      return req.send(body);
    },
    patch: (url: string, body: object) => request(app).patch(url).set(auth).send(body),
    delete: (url: string) => request(app).delete(url).set(auth),
  };
}

export const newKey = () => randomUUID();

/** Create a product and warehouses directly in SQL (faster than going through the API). */
export async function createFixtures() {
  const product = await pool.query(
    `INSERT INTO products (sku, name, reorder_level) VALUES ('SKU-1', 'Widget', 5) RETURNING id`,
  );
  const warehouses = await pool.query(
    `INSERT INTO warehouses (code, name) VALUES ('A', 'Warehouse A'), ('B', 'Warehouse B') RETURNING id`,
  );
  return {
    productId: product.rows[0].id as number,
    warehouseA: warehouses.rows[0].id as number,
    warehouseB: warehouses.rows[1].id as number,
  };
}
