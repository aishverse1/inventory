// Shared helpers for the k6 scripts.
import http from 'k6/http';
import { check } from 'k6';

// Locally: https://inventory.local:8443 through a port-forward.
// In the cluster (resilience/run-k6.sh): https://inventory.local, INGRESS_IP = ingress controller's IP.
export const BASE = __ENV.BASE_URL || 'https://inventory.local:8443';

export const baseOptions = {
  hosts: { 'inventory.local': __ENV.INGRESS_IP || '127.0.0.1' }, // no DNS entry needed
  insecureSkipTLSVerify: true, // self-signed certificate
};

export function login(email, password) {
  const res = http.post(`${BASE}/api/auth/login`, JSON.stringify({ email, password }), {
    headers: { 'Content-Type': 'application/json' },
  });
  check(res, { 'logged in': (r) => r.status === 200 });
  if (res.status !== 200) throw new Error(`login failed: ${res.status} ${res.body}`);
  return res.json('accessToken');
}

export const ADMIN = ['admin@example.com', 'admin-password-123'];
export const VIEWER = ['viewer@example.com', 'viewer-password-123'];

export const auth = (token, extra = {}) => ({
  headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...extra },
});

/** A key that's unique per logical operation (k6 has no built-in UUID). */
export const newKey = () => `k6-${__VU}-${__ITER}-${Date.now()}-${Math.random().toString(36).slice(2)}`;
