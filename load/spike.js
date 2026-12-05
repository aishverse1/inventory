// Abuse / traffic spike with the NORMAL rate limits: the system should answer 429
// (client backs off) instead of falling over, i.e. no 5xx errors.
import http from 'k6/http';
import { check } from 'k6';
import { Counter } from 'k6/metrics';
import { auth, BASE, baseOptions, login, VIEWER } from './lib.js';

const rateLimited = new Counter('rate_limited_429');

export const options = {
  ...baseOptions,
  scenarios: {
    spike: { executor: 'constant-arrival-rate', rate: 300, timeUnit: '1s', duration: '20s', preAllocatedVUs: 50, maxVUs: 200 },
  },
  thresholds: {
    http_req_failed: ['rate<0.01'], // "failed" = anything but 200/429, i.e. no 5xx
    rate_limited_429: ['count>0'], // the limiter must actually kick in
  },
};

http.setResponseCallback(http.expectedStatuses(200, 429));

export function setup() {
  return { token: login(...VIEWER) };
}

export default function ({ token }) {
  const res = http.get(`${BASE}/api/stock/levels`, auth(token));
  if (res.status === 429) rateLimited.add(1);
  check(res, { 'no server error': (r) => r.status < 500 });
}
