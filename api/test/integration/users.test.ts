import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { ADMIN, app, asUser, login, refreshCookie, resetDatabase, VIEWER } from '../helpers';

let admin: ReturnType<typeof asUser>;
let viewerId: number;

beforeEach(async () => {
  await resetDatabase();
  admin = asUser((await login(ADMIN)).accessToken);
  const list = await admin.get('/api/users').expect(200);
  viewerId = list.body.items.find((u: { email: string }) => u.email === VIEWER.email).id;
});

describe('user management (admin)', () => {
  it('creates users and lists them with their status', async () => {
    await admin.post('/api/users', { email: 'new@test.local', password: 'long-enough-pass', role: 'viewer' }).expect(201);
    await admin.post('/api/users', { email: 'short@test.local', password: 'short', role: 'viewer' }).expect(422);
    const list = await admin.get('/api/users').expect(200);
    expect(list.body.items.find((u: { email: string }) => u.email === 'new@test.local')).toMatchObject({ active: true });
  });

  it('deactivating a user locks them out immediately, even with a valid access token', async () => {
    const viewerLogin = await request(app).post('/api/auth/login').send(VIEWER).expect(200);
    const viewer = asUser(viewerLogin.body.accessToken);
    await viewer.get('/api/products').expect(200);

    await admin.patch(`/api/users/${viewerId}`, { active: false }).expect(200);
    await viewer.get('/api/products').expect(401); // access token stops working at once
    await request(app).post('/api/auth/refresh').set('Cookie', refreshCookie(viewerLogin)!).expect(401);
    const denied = await request(app).post('/api/auth/login').send(VIEWER).expect(403);
    expect(denied.body.error.code).toBe('ACCOUNT_DEACTIVATED');

    await admin.patch(`/api/users/${viewerId}`, { active: true }).expect(200);
    await login(VIEWER);
  });

  it('a role change applies to the next request', async () => {
    const viewer = asUser((await login(VIEWER)).accessToken);
    await viewer.post('/api/products', { sku: 'P1', name: 'P' }).expect(403);
    await admin.patch(`/api/users/${viewerId}`, { role: 'admin' }).expect(200);
    await viewer.post('/api/products', { sku: 'P1', name: 'P' }).expect(201);
  });

  it('admins cannot change themselves, and the last admin cannot be removed', async () => {
    const me = (await admin.get('/api/auth/me')).body.user;
    const self = await admin.patch(`/api/users/${me.id}`, { active: false }).expect(409);
    expect(self.body.error.code).toBe('CANNOT_CHANGE_SELF');

    // Make the viewer an admin, then let them try to demote the original (now: two admins -> ok).
    await admin.patch(`/api/users/${viewerId}`, { role: 'admin' }).expect(200);
    const second = asUser((await login(VIEWER)).accessToken);
    await second.patch(`/api/users/${me.id}`, { role: 'viewer' }).expect(200);
    // Now `second` is the only admin left; the original admin (a viewer now) can't do anything.
    const last = await admin.patch(`/api/users/${viewerId}`, { role: 'viewer' }).expect(403);
    expect(last.body.error.code).toBe('FORBIDDEN');
  });

  it('the last active admin cannot be deactivated by another admin either', async () => {
    await admin.post('/api/users', { email: 'admin2@test.local', password: 'long-enough-pass', role: 'admin' }).expect(201);
    const admin2 = asUser((await login({ email: 'admin2@test.local', password: 'long-enough-pass' })).accessToken);
    const me = (await admin.get('/api/auth/me')).body.user;
    await admin2.patch(`/api/users/${me.id}`, { active: false }).expect(200); // admin2 remains
    const list = await admin2.get('/api/users').expect(200);
    const admin2Id = list.body.items.find((u: { email: string }) => u.email === 'admin2@test.local').id;
    // admin2 is the last active admin and can't deactivate themselves
    await admin2.patch(`/api/users/${admin2Id}`, { active: false }).expect(409);
  });

  it("password reset sets a new password and ends that user's sessions", async () => {
    const viewerLogin = await request(app).post('/api/auth/login').send(VIEWER).expect(200);
    await admin.post(`/api/users/${viewerId}/reset-password`, { password: 'reset-by-the-admin' }).expect(204);
    await request(app).post('/api/auth/refresh').set('Cookie', refreshCookie(viewerLogin)!).expect(401);
    await request(app).post('/api/auth/login').send(VIEWER).expect(401);
    await login({ email: VIEWER.email, password: 'reset-by-the-admin' });
  });

  it('viewers cannot manage users', async () => {
    const viewer = asUser((await login(VIEWER)).accessToken);
    await viewer.patch(`/api/users/${viewerId}`, { role: 'admin' }).expect(403);
    await viewer.post(`/api/users/${viewerId}/reset-password`, { password: 'whatever-long-pass' }).expect(403);
  });
});
