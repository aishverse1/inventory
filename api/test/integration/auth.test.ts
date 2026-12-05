import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { ADMIN, app, asUser, login, pool, refreshCookie, resetDatabase, VIEWER } from '../helpers';

beforeEach(resetDatabase);

/** Log in and return the access token plus the refresh cookie the browser would keep. */
async function loginWithCookie(user = ADMIN) {
  const res = await request(app).post('/api/auth/login').send(user).expect(200);
  return { accessToken: res.body.accessToken as string, cookie: refreshCookie(res)! };
}
const refreshWith = (cookie: string) => request(app).post('/api/auth/refresh').set('Cookie', cookie);

describe('login and sessions', () => {
  it('returns an access token in JSON and the refresh token only as an httpOnly cookie', async () => {
    const res = await request(app).post('/api/auth/login').send(ADMIN).expect(200);
    expect(res.body.accessToken).toBeTruthy();
    expect(res.body.refreshToken).toBeUndefined(); // never readable by page scripts
    const setCookie = (res.headers['set-cookie'] as unknown as string[]).join(';');
    expect(setCookie).toMatch(/refresh_token=.+HttpOnly/);
    expect(setCookie).toMatch(/SameSite=Strict/);
    expect(setCookie).toMatch(/Path=\/api\/auth/);

    const me = await asUser(res.body.accessToken).get('/api/auth/me').expect(200);
    expect(me.body.user).toMatchObject({ email: ADMIN.email, role: 'admin' });
  });

  it('rejects a wrong password with 401 and malformed input with 422', async () => {
    await request(app).post('/api/auth/login').send({ ...ADMIN, password: 'wrong' }).expect(401);
    await request(app).post('/api/auth/login').send({ email: 'nobody@x.io', password: 'x' }).expect(401);
    const res = await request(app).post('/api/auth/login').send({ email: 'not-an-email' }).expect(422);
    expect(res.body.error.code).toBe('VALIDATION_FAILED');
  });

  it('refresh without a cookie is 401', async () => {
    await request(app).post('/api/auth/refresh').expect(401);
  });

  it('refresh rotates the cookie', async () => {
    const { cookie } = await loginWithCookie();
    const res = await refreshWith(cookie).expect(200);
    expect(res.body.accessToken).toBeTruthy();
    expect(refreshCookie(res)).not.toBe(cookie);
  });

  it('two refreshes racing with the same cookie (two tabs) are not treated as theft', async () => {
    const { cookie } = await loginWithCookie();
    const fresh = refreshCookie(await refreshWith(cookie).expect(200))!;
    await refreshWith(cookie).expect(401); // the slower tab: just 401, it retries with the new cookie
    await refreshWith(fresh).expect(200); // the session survived
  });

  it('re-using an old refresh token after the grace period ends ALL sessions (reuse detection)', async () => {
    const stolen = await loginWithCookie();
    const otherDevice = await loginWithCookie();
    const fresh = refreshCookie(await refreshWith(stolen.cookie).expect(200))!;
    await pool.query(`UPDATE refresh_tokens SET revoked_at = now() - interval '1 minute' WHERE revoked_reason = 'rotated'`);

    const res = await refreshWith(stolen.cookie).expect(401); // the attacker replays the old token
    expect(res.body.error.message).toMatch(/security/);
    await refreshWith(fresh).expect(401); // the real user's new session is gone too
    await refreshWith(otherDevice.cookie).expect(401); // and every other device
    const audit = await pool.query(`SELECT 1 FROM audit_log WHERE action = 'auth.refresh_reuse_detected'`);
    expect(audit.rowCount).toBe(1);
  });

  it('logout revokes the session and clears the cookie', async () => {
    const { cookie } = await loginWithCookie();
    const res = await request(app).post('/api/auth/logout').set('Cookie', cookie).expect(204);
    expect((res.headers['set-cookie'] as unknown as string[]).join(';')).toMatch(/refresh_token=;/);
    await refreshWith(cookie).expect(401);
  });

  it('change password: needs the current password, ends other sessions, keeps this one', async () => {
    const other = await loginWithCookie();
    const me = await loginWithCookie();
    const changePassword = (currentPassword: string) =>
      request(app)
        .post('/api/auth/change-password')
        .set('Authorization', `Bearer ${me.accessToken}`)
        .send({ currentPassword, newPassword: 'a-brand-new-password' });

    await changePassword('wrong-password').expect(401);
    const res = await changePassword(ADMIN.password).expect(200);
    await refreshWith(other.cookie).expect(401);
    await refreshWith(refreshCookie(res)!).expect(200);
    await login({ email: ADMIN.email, password: 'a-brand-new-password' });
  });
});

describe('access control', () => {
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
});
