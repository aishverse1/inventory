# Inventory management

Inventory management system: products, warehouses, stock movements (a ledger that never goes
below zero), transfers, purchasing, nightly reports, audit trail, with admin and viewer roles.
Built to the architecture in `inventory.pdf`, with **Express** in place of the PDF's NestJS.

- **[ROADMAP.md](ROADMAP.md)**: what was built, phase by phase, and how each phase was verified
- **[docs/RUNBOOK.md](docs/RUNBOOK.md)**: deploy, roll back, restore a backup, respond to alerts

```
api/            Express + Postgres API, migrations, nightly report job, unit/integration tests
web/            React app (TanStack Query, Tailwind + shadcn/ui), browser tracing
e2e/            Playwright browser tests
load/           k6 scripts: smoke, load (200 req/s), spike, chaos writes
resilience/     chaos tests, restore drill, report-twice check, in-cluster k6 runner
deploy/         Kustomize: base, overlays (dev = minikube, ci = kind, loadtest), observability
.github/        CI: PR checks + security gates; build, Trivy, GHCR, kind deploy check
docker-compose.yml   the whole app on one machine
```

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

`deploy/base` = everything (Postgres, MinIO, API, web, migration Job, report, backup and
cleanup CronJobs, ingress, NetworkPolicies). `deploy/overlays/dev|ci` add namespace, secrets, tags.
Backups are kept 14 days in the cluster and copied off-site (`components/offsite-backup`; locally a
MinIO outside Kubernetes, created by `deploy.sh dev`).

## CI/CD (GitHub Actions)

| Workflow | When | What |
|---|---|---|
| `pr-checks.yml` | every PR and push to main | API lint/typecheck/tests (Testcontainers Postgres, 80% coverage), web lint/typecheck/tests/build, gitleaks, Semgrep, npm audit (high+) |
| `main.yml` | push to main | build api + web images → Trivy (fail on high/critical) → push `ghcr.io/<owner>/inventory-{api,web}:<sha>` → kind cluster, `ci` overlay, NetworkPolicy check, Playwright, k6 smoke |

Every scanner runs even if an earlier one fails, so one run lists every finding. gitleaks scans
only the history of the commit under test. Run the same gates locally: `gitleaks git . --log-opts=HEAD`, `semgrep scan --config p/default --error .`,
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
- Firing alerts go through **Alertmanager** to a receiver (dev: `kubectl -n observability logs deploy/alert-receiver`;
  Slack/email: see `deploy/observability/config/alertmanager.yaml`).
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

## API tests

```bash
cd api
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
| `POST /auth/login`, `/auth/refresh`, `/auth/logout`, `GET /auth/me` | 15 min access JWT in JSON; refresh token only in an httpOnly cookie, rotated on use; re-using an old one logs that user out everywhere |
| `POST /auth/change-password` | any user; other devices are logged out |
| `GET/POST /users`, `PATCH /users/:id` (role, active), `POST /users/:id/reset-password` | admin; can't change yourself or remove the last admin; takes effect on the next request |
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

## Edge cases from the PDF and how each is proven

| Edge case | How it's handled | Proven by | Result |
|---|---|---|---|
| Two people remove the last item at once | `SELECT … FOR UPDATE` + `CHECK (quantity >= 0)` | `api/test/integration/concurrency.test.ts` | 100 racing removals: exactly 50 succeed, floor 0 |
| Double-click or network retry | Idempotency key saved in the same transaction | `stock.test.ts` (idempotency), `web/src/lib/http.test.ts` | repeat returns saved result, one write |
| Code bug tries to go negative | DB constraint → rollback → 409 | `stock.test.ts` | Postgres refuses (`23514`) |
| Postgres pod dies mid-request | 503 + retry with same key; StatefulSet volume | `resilience/chaos-kill-postgres.sh` | 900/900 writes, each in the ledger exactly once, 0 gave up |
| Report runs twice | CronJob `concurrencyPolicy: Forbid`, one run per schedule | `resilience/report-twice.sh` | 2 manual runs → 2 distinct report rows |
| Schema change breaks the API | Migration Job + API init container waits for it | `migrations.test.ts`, every deploy | all migrations applied, re-run is a no-op |
| Abuse or traffic spike | Rate limit at ingress and API → 429 | `load/spike.js` (normal limits) | 300 req/s: 5,402 × 429, 0 × 5xx |
| Load target | p95 < 300 ms at 200 req/s | `load/load.js` (raised limits) | 24,003 requests, 0% errors, p95 3.5 ms (writes 6.3 ms) |
| Backups actually restore | nightly `pg_dump` → MinIO | `resilience/restore-drill.sh` | newest dump restored into a separate DB; all 12 tables match live |
| Stolen or expired token | 15 min JWT, refresh rotation, role check per route | `unit/auth.test.ts`, `auth.test.ts` | 401/403 as expected |
| Slow database / lock contention | lock wait metric + spans, p95 alert | `resilience/chaos-network-delay.sh` | +100 ms on Postgres: lock wait up, `ApiHighLatencyP95` fired, no errors, data consistent |
| Vulnerable dependency or leaked secret | gitleaks, Semgrep, npm audit, Trivy in CI | seeded PR #1 (closed, not merged) | fake AWS key caught by gitleaks **and** Semgrep, lodash 4.17.20 caught by npm audit; the gates also caught 4 real issues in Phase 6 |

Run the resilience tests (minikube, app + observability deployed):

```bash
resilience/report-twice.sh
resilience/restore-drill.sh                       # restores into a separate database
resilience/run-k6.sh spike.js                     # normal limits
resilience/use-overlay.sh loadtest                # raise limits: k6 runs from one IP
resilience/run-k6.sh load.js RATE=200 DURATION=2m
resilience/chaos-kill-postgres.sh
resilience/chaos-network-delay.sh                 # ~8 min: waits for the alert
resilience/use-overlay.sh dev                     # back to normal
```
