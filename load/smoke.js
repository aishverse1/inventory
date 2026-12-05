// Short k6 smoke test run by CI after deploying to kind: a few users browsing for 30s.
// The full load test (200 requests/s, p95 < 300ms) is Phase 7.
//   k6 run load/smoke.js        (expects the ingress on https://inventory.local:8443)
import http from 'k6/http';
import { check, sleep } from 'k6';
import { auth, BASE, baseOptions, login, VIEWER } from './lib.js';

export const options = {
  ...baseOptions,
  vus: 10,
  duration: '30s',
  thresholds: {
    http_req_failed: ['rate<0.01'], // under 1% errors
    http_req_duration: ['p(95)<300'], // p95 under 300ms
  },
};

export function setup() {
  return { token: login(...VIEWER) };
}

export default function ({ token }) {
  const params = auth(token);
  check(http.get(`${BASE}/api/stock/levels`, params), { 'stock levels 200': (r) => r.status === 200 });
  check(http.get(`${BASE}/api/products`, params), { 'products 200': (r) => r.status === 200 });
  sleep(1);
}
