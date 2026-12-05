import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { ADMIN, app, asUser, login, resetDatabase, VIEWER } from '../helpers';

beforeEach(resetDatabase);

describe('auth', () => {
  it('logs in and returns both tokens', async () => {
    const tokens = await login(ADMIN);
    expect(tokens.accessToken).toBeTruthy();
    expect(tokens.refreshToken).toBeTruthy();

    const me = await asUser(tokens.accessToken).get('/api/auth/me').expect(200);
    expect(me.body.user).toMatchObject({ email: ADMIN.email, role: 'admin' });
  });

  it('rejects a wrong password with 401', async () => {
    await request(app).post('/api/auth/login').send({ ...ADMIN, password: 'wrong' }).expect(401);
    await request(app).post('/api/auth/login').send({ email: 'nobody@x.io', password: 'x' }).expect(401);
  });

  it('rejects malformed login input with 422', async () => {
    const res = await request(app).post('/api/auth/login').send({ email: 'not-an-email' }).expect(422);
    expect(res.body.error.code).toBe('VALIDATION_FAILED');
  });

  it('refresh rotates the token: the old one stops working', async () => {
    const first = await login(ADMIN);
    const second = await request(app).post('/api/auth/refresh').send({ refreshToken: first.refreshToken }).expect(200);
    expect(second.body.refreshToken).not.toBe(first.refreshToken);
    await request(app).post('/api/auth/refresh').send({ refreshToken: first.refreshToken }).expect(401);
  });

  it('logout revokes the refresh token', async () => {
    const tokens = await login(ADMIN);
    await request(app).post('/api/auth/logout').send({ refreshToken: tokens.refreshToken }).expect(204);
    await request(app).post('/api/auth/refresh').send({ refreshToken: tokens.refreshToken }).expect(401);
  });

  it('protects every API route with 401 when no token is sent', async () => {
    for (const url of ['/api/products', '/api/warehouses', '/api/stock/levels', '/api/audit', '/api/reports']) {
      await request(app).get(url).expect(401);
    }
  });

  it('viewers can read but get 403 on writes', async () => {
    const viewer = asUser((await login(VIEWER)).accessToken);
    await viewer.get('/api/products').expect(200);
    await viewer.post('/api/products', { sku: 'X', name: 'X' }).expect(403);
    await viewer.get('/api/audit').expect(403);
    await viewer.get('/api/users').expect(403);
  });

  it('admins can create users', async () => {
    const admin = asUser((await login(ADMIN)).accessToken);
    await admin.post('/api/users', { email: 'new@test.local', password: 'long-enough-pass', role: 'viewer' }).expect(201);
    await login({ email: 'new@test.local', password: 'long-enough-pass' });
  });
});
