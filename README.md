# Inventory management

Express + Postgres API for products, warehouses, stock movements, transfers, purchasing,
nightly reports and an audit trail. Built to the architecture in `inventory.pdf`
(the PDF's NestJS API is replaced by **Express**).

| Part | Status |
|---|---|
| `api/` Express API, migrations, report job, tests | done |
| `web/` React + TanStack Query + Tailwind/shadcn | done |
| `e2e/` Playwright browser tests | started (6 tests) |
| Docker images + `docker compose` full stack | done |
| `deploy/` Kubernetes (minikube + Calico), Kustomize, NetworkPolicy, CronJobs | done |
| `deploy/observability` OTel Collector, Prometheus, Loki, Tempo, Grafana | done |
| `.github/workflows` CI/CD + security gates, kind deploy check, k6 smoke | done |

## Run everything with Docker

```bash
colima start                         # Docker engine (after a reboot)
docker compose up --build            # http://localhost:8080
docker compose run --rm report       # run the nightly report once
docker compose down -v               # stop and delete data
```

## Run on Kubernetes (minikube + Calico)

```bash
deploy/scripts/minikube-up.sh        # cluster + Calico + ingress (once)
deploy/scripts/deploy.sh dev         # build images, migrate, deploy, seed
kubectl -n ingress-nginx port-forward svc/ingress-nginx-controller 8443:443
# add "127.0.0.1 inventory.local" to /etc/hosts, then open https://inventory.local:8443
deploy/scripts/check-network-policy.sh   # proves only allowed pods reach Postgres
kubectl -n inventory create job backup-now --from=cronjob/postgres-backup
```

`deploy/base` = everything (Postgres, MinIO, API, web, migration Job, report + backup
CronJobs, ingress, NetworkPolicies). `deploy/overlays/dev|ci` add namespace, secrets, tags.

## CI/CD (GitHub Actions)

| Workflow | When | What |
|---|---|---|
| `pr-checks.yml` | every PR and push to main | API lint/typecheck/tests (Testcontainers Postgres, 80% coverage), web lint/typecheck/tests/build, gitleaks, Semgrep, npm audit (high+) |
| `main.yml` | push to main | build api + web images → Trivy (fail on high/critical) → push `ghcr.io/<owner>/inventory-{api,web}:<sha>` → kind cluster, `ci` overlay, NetworkPolicy check, Playwright, k6 smoke |

Run the same gates locally: `gitleaks git .`, `semgrep scan --config p/default --error .`,
`npm audit --audit-level=high`, `trivy image --severity HIGH,CRITICAL --ignore-unfixed <image>`,
`actionlint`.

## Observability

```bash
deploy/scripts/deploy-observability.sh
kubectl -n observability port-forward svc/grafana 3001:3000   # http://localhost:3001  admin / admin
```

- **Inventory** dashboard (home page): requests, 5xx rate vs 1% SLO, p95 vs 300ms, stock
  movements, client errors, lock wait, Postgres, memory, firing alerts, slow traces, error logs.
- From a trace, **Logs for this span** opens the matching Loki lines; from a log line,
  **View trace** opens Tempo.
- Alert rules: `deploy/observability/config/alerts.yaml`. Collector pipeline:
  `deploy/observability/config/otel-collector.yaml`.

## Run locally (API development)

```bash
docker compose up -d postgres minio  # just the dependencies
cd api
cp .env.example .env
npm install
npm run migrate                      # apply migrations/*.sql
npm run seed -- --demo               # admin/viewer accounts + sample data
npm run dev                          # http://localhost:3000
```

Log in:

```bash
curl -s localhost:3000/api/auth/login -H 'content-type: application/json' \
  -d '{"email":"admin@example.com","password":"admin-password-123"}'
```

## Web app

```bash
cd web
npm install
npm run dev                 # http://localhost:5173 (proxies /api to :3000)
npm test                    # HTTP client unit tests
```

Start reading at `web/src/App.tsx` (all pages and URLs). Layout:

```
web/src/
  lib/http.ts       the only code that calls the API: token, refresh, retries, traceparent
  lib/auth.tsx      who is logged in (useAuth)
  api/*.ts          TanStack Query hooks per resource (useProducts, useRecordMovement…)
  pages/*.tsx       one file per screen
  components/       layout, form helpers; components/ui = shadcn (Base UI) components
  hooks/useIdempotencyKey.ts   one key per user action
```

## Browser tests

```bash
cd e2e && npm install && npx playwright install chromium
npx playwright test         # needs the API (started with LOGIN_RATE_LIMIT_PER_MINUTE=1000)
                            # and the web dev server running, with seed data
```

## Tests

```bash
npm test                    # starts Postgres with Testcontainers (needs Docker)
TEST_DATABASE_URL=postgres://... npm test   # or use an existing THROWAWAY database
npm run test:coverage       # fails under 80% on services
npm run lint && npm run typecheck
```

## How the API is organised

```
api/src/
  app.ts            middleware pipeline + route table (start reading here)
  server.ts         starts HTTP server, graceful shutdown
  telemetry.ts      OpenTelemetry tracing (loaded with --require)
  config.ts         env vars, validated with Zod
  db/               pool + withTransaction, migration runner, seed
  lib/              errors, idempotency, audit, metrics, small helpers
  middleware/       authenticate + role checks, rate limits, error handler
  modules/<name>/   <name>.routes.ts (HTTP + validation) and <name>.service.ts (SQL)
  jobs/             nightly report (run by a CronJob)
api/migrations/     versioned SQL, applied in order
```

Each request: helmet → request log → metrics → rate limit → JWT → role check → Zod
validation → service (SQL in a transaction) → JSON response, or a JSON error
`{ error: { code, message, details, requestId } }`.

## Endpoints

All under `/api`. Reads: admin or viewer. Writes: admin only.
Endpoints marked 🔑 need an `Idempotency-Key` header (e.g. a UUID per click).

| | |
|---|---|
| `POST /auth/login`, `/auth/refresh`, `/auth/logout`, `GET /auth/me` | 15 min access JWT; refresh token rotated on use |
| `GET/POST /users` | admin user management |
| `GET/POST /products`, `GET/PATCH/DELETE /products/:id` | SKU, reorder level, stock per warehouse |
| `GET/POST /warehouses`, `GET/PATCH/DELETE /warehouses/:id` | |
| `GET/POST /suppliers`, `GET/PATCH/DELETE /suppliers/:id` | |
| `GET /stock/levels?lowStock=true&warehouseId=&search=` | live quantities, low-stock filter |
| `GET /stock/movements`, `POST /stock/movements` 🔑 | add/remove + reason; the ledger |
| `GET /stock/transfers`, `POST /stock/transfers` 🔑 | move between warehouses |
| `GET/POST /purchase-orders`, `GET /purchase-orders/:id` | |
| `POST /purchase-orders/:id/receive` 🔑, `POST /purchase-orders/:id/cancel` | receiving adds stock |
| `GET /reports`, `GET /reports/:id/download` | nightly CSVs from MinIO |
| `GET /audit?entityType=&entityId=&userId=` | admin: who did what, when |

Outside `/api` (cluster-internal): `GET /health/live`, `GET /health/ready`, `GET /metrics`.

## Edge cases from the PDF and where they're handled

| Edge case | Handled in | Test |
|---|---|---|
| Two people remove the last item | `SELECT … FOR UPDATE` in `stock.service.ts` + `CHECK (quantity >= 0)` | `concurrency.test.ts` (100 racing removals) |
| Double-click / retry | `lib/idempotency.ts` (key saved in the same transaction) | `stock.test.ts` → idempotency |
| Code bug tries to go negative | DB constraint → 409 (`lib/errors.ts`) | `stock.test.ts` |
| Postgres dies mid-request | transaction rolls back → 503 + `Retry-After`; retry with same key | `errors.test.ts` (chaos test comes with k8s) |
| Opposite transfers deadlock | rows always locked in warehouse-id order | `concurrency.test.ts` |
| Schema change | numbered migrations, advisory-locked runner, run as a Job | `migrations.test.ts` |
| Abuse | `express-rate-limit` → 429 (plus ingress limit later) | |
| Stolen/expired token | 15 min JWT, refresh rotation, role check on every route | `auth.test.ts`, `unit/auth.test.ts` |
