// Short k6 smoke test run by CI after deploying to kind: a few users browsing for 30s.
// The full load test (200 requests/s, p95 < 300ms) is Phase 7.
//   k6 run load/smoke.js        (expects the ingress on https://inventory.local:8443)
import http from 'k6/http';
import { check, sleep } from 'k6';

const BASE = __ENV.BASE_URL || 'https://inventory.local:8443';

export const options = {
  hosts: { 'inventory.local': '127.0.0.1' }, // no /etc/hosts edit needed
  insecureSkipTLSVerify: true, // self-signed certificate
  vus: 10,
  duration: '30s',
  thresholds: {
    http_req_failed: ['rate<0.01'], // under 1% errors
    http_req_duration: ['p(95)<300'], // p95 under 300ms
  },
};

export function setup() {
  const res = http.post(
    `${BASE}/api/auth/login`,
    JSON.stringify({ email: 'viewer@example.com', password: 'viewer-password-123' }),
    { headers: { 'Content-Type': 'application/json' } },
  );
  check(res, { 'logged in': (r) => r.status === 200 });
  return { token: res.json('accessToken') };
}

export default function ({ token }) {
  const params = { headers: { Authorization: `Bearer ${token}` } };
  check(http.get(`${BASE}/api/stock/levels`, params), { 'stock levels 200': (r) => r.status === 200 });
  check(http.get(`${BASE}/api/products`, params), { 'products 200': (r) => r.status === 200 });
  sleep(1);
}
