import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { app } from '../helpers';

describe('infrastructure endpoints', () => {
  it('liveness and readiness', async () => {
    await request(app).get('/health/live').expect(200);
    await request(app).get('/health/ready').expect(200);
  });

  it('exposes Prometheus metrics including the business counter', async () => {
    const res = await request(app).get('/metrics').expect(200);
    expect(res.text).toContain('http_request_duration_seconds');
    expect(res.text).toContain('stock_movements_total');
  });

  it('returns JSON 404 with a request id for unknown routes', async () => {
    const res = await request(app).get('/nope').set('X-Request-Id', 'abc-123').expect(404);
    expect(res.body.error).toMatchObject({ code: 'NOT_FOUND', requestId: 'abc-123' });
    expect(res.headers['x-request-id']).toBe('abc-123');
  });

  it('sets security headers (helmet)', async () => {
    const res = await request(app).get('/health/live');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-powered-by']).toBeUndefined();
  });
});
