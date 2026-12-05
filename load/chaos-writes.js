// Writes that survive a database outage. Each operation adds 1 unit to a dedicated CHAOS
// product and retries on 5xx / network errors with the SAME Idempotency-Key, like the web app.
// The test script compares what k6 reports with what is in Postgres afterwards.
import http from 'k6/http';
import { sleep } from 'k6';
import { Counter } from 'k6/metrics';
import { ADMIN, auth, BASE, baseOptions, login, newKey } from './lib.js';

const succeeded = new Counter('ops_succeeded');
const gaveUp = new Counter('ops_gave_up');
const retries = new Counter('op_retries');

export const options = {
  ...baseOptions,
  scenarios: {
    writes: {
      executor: 'constant-arrival-rate',
      rate: Number(__ENV.RATE || 10),
      timeUnit: '1s',
      duration: __ENV.DURATION || '90s',
      preAllocatedVUs: 50,
      maxVUs: 600, // during the outage, operations wait and retry instead of finishing
    },
  },
  thresholds: { ops_gave_up: ['count==0'] },
};

export function setup() {
  const token = login(...ADMIN);
  const sku = `CHAOS-${Date.now()}`;
  const product = http.post(`${BASE}/api/products`, JSON.stringify({ sku, name: 'Chaos test item' }), auth(token)).json();
  const warehouseId = http.get(`${BASE}/api/warehouses`, auth(token)).json('items')[0].id;
  console.log(`CHAOS_PRODUCT_ID=${product.id}`);
  return { token, productId: product.id, warehouseId };
}

export default function ({ token, productId, warehouseId }) {
  const key = newKey(); // one key per logical operation, reused on every retry
  const body = JSON.stringify({ productId, warehouseId, type: 'add', quantity: 1, reason: 'restock' });
  for (let attempt = 1; attempt <= 60; attempt++) {
    const res = http.post(`${BASE}/api/stock/movements`, body, {
      ...auth(token, { 'Idempotency-Key': key }),
      timeout: '10s',
      tags: { name: 'POST /stock/movements' },
    });
    if (res.status === 201) {
      succeeded.add(1);
      return;
    }
    if (res.status === 0 || res.status === 429 || res.status >= 500) {
      retries.add(1);
      sleep(1);
      continue;
    }
    console.error(`unexpected ${res.status}: ${res.body}`);
    break;
  }
  gaveUp.add(1);
}
