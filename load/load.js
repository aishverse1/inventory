// Load test (Phase 7): a steady request rate mixing reads and stock movements.
// Target from the PDF: p95 under 300ms at 200 requests/s, under 1% errors.
//   RATE=200 DURATION=2m WRITE_RATIO=0.1     (defaults)
//   HOT_ROW=true      -> every write hits the same product/warehouse (lock contention)
//   NO_THRESHOLDS=true -> just generate traffic (used by the network-delay chaos test)
import http from 'k6/http';
import { check } from 'k6';
import { ADMIN, auth, BASE, baseOptions, login, newKey } from './lib.js';

const RATE = Number(__ENV.RATE || 200);
const WRITE_RATIO = Number(__ENV.WRITE_RATIO || 0.1);

export const options = {
  ...baseOptions,
  scenarios: {
    steady: {
      executor: 'constant-arrival-rate', // new requests start at RATE/s no matter how slow the server is
      rate: RATE,
      timeUnit: '1s',
      duration: __ENV.DURATION || '2m',
      preAllocatedVUs: 100,
      maxVUs: 400,
    },
  },
  thresholds: __ENV.NO_THRESHOLDS
    ? {}
    : {
        http_req_failed: ['rate<0.01'],
        http_req_duration: ['p(95)<300'],
        'http_req_duration{kind:write}': ['p(95)<300'],
      },
};

// 409 "not enough stock" is a correct answer to a removal, not a failure.
http.setResponseCallback(http.expectedStatuses(200, 201, 409));

export function setup() {
  const token = login(...ADMIN);
  const products = http.get(`${BASE}/api/products?limit=50`, auth(token)).json('items');
  const warehouses = http.get(`${BASE}/api/warehouses`, auth(token)).json('items');
  return { token, productIds: products.map((p) => p.id), warehouseIds: warehouses.map((w) => w.id) };
}

const pick = (list) => list[Math.floor(Math.random() * list.length)];

export default function ({ token, productIds, warehouseIds }) {
  const r = Math.random();
  if (r < WRITE_RATIO) {
    const hot = __ENV.HOT_ROW === 'true';
    const body = {
      productId: hot ? productIds[0] : pick(productIds),
      warehouseId: hot ? warehouseIds[0] : pick(warehouseIds),
      type: Math.random() < 0.5 ? 'add' : 'remove',
      quantity: 1,
      reason: 'count_correction',
    };
    body.reason = body.type === 'add' ? 'restock' : 'sale';
    const res = http.post(`${BASE}/api/stock/movements`, JSON.stringify(body), {
      ...auth(token, { 'Idempotency-Key': newKey() }),
      tags: { kind: 'write', name: 'POST /stock/movements' },
    });
    check(res, { 'movement 201/409': (x) => x.status === 201 || x.status === 409 });
  } else if (r < WRITE_RATIO + (1 - WRITE_RATIO) * 0.6) {
    const res = http.get(`${BASE}/api/stock/levels`, { ...auth(token), tags: { kind: 'read', name: 'GET /stock/levels' } });
    check(res, { 'levels 200': (x) => x.status === 200 });
  } else {
    const res = http.get(`${BASE}/api/products`, { ...auth(token), tags: { kind: 'read', name: 'GET /products' } });
    check(res, { 'products 200': (x) => x.status === 200 });
  }
}
