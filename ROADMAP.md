# Roadmap

Built from `inventory.pdf`, with **Express instead of NestJS**.
Each phase ends with a "done when" check. We finish one phase before starting the next.

Status: ✅ done · 🟡 in progress · ⬜ not started

---

## Phase 0 — Project setup ✅
- [x] `git init`, root `.gitignore`, first commit; private repo github.com/aishverse1/inventory
- [ ] Monorepo layout: `api/`, `web/`, `deploy/`, `observability/`, `tests/`, `.github/`
- [x] Container runtime working on this Mac (Colima: 4 CPU, 8 GB RAM, 60 GB disk)
- [x] All tools installed (see table at the bottom)

**Done when:** `docker run hello-world` works and the repo has its first commit.

## Phase 1 — API (Express) ✅
- [x] Postgres schema + versioned migrations + migration runner
- [x] JWT login / refresh / logout, admin vs viewer roles, Zod validation
- [x] Products, warehouses, suppliers (add, edit, delete, view)
- [x] Stock movements ledger (never below 0), transfers, stock levels + low-stock filter
- [x] Purchase orders (receiving adds stock)
- [x] Idempotency keys, audit trail, rate limit, helmet
- [x] Nightly report job → MinIO, list + download
- [x] Health checks, Prometheus metrics, OpenTelemetry tracing
- [x] Unit + integration + concurrency tests (65 passing, 98% line coverage on services)

**Done when:** ✅ all tests pass, and the server works end to end (checked with curl).

## Phase 2 — Web app (React + TanStack Query) ✅
- [x] Vite + React + TypeScript project in `web/`
- [x] Login page, token refresh, logout; hide admin-only actions from viewers
- [x] Products, warehouses and suppliers pages
- [x] Stock page: live levels, low-stock filter, add/remove with reason (sends Idempotency-Key)
- [x] Transfers, purchase orders (create / receive / cancel)
- [x] Reports list + download, audit trail (admin)
- [x] Error handling: 401 → refresh, 409/422 messages, 429/503 → back off and retry with the same key
- [x] Browser tracing: send `traceparent` header

- [x] Users page (admin)
- [x] Unit tests for the HTTP client (retry, refresh, idempotency): 7 passing

**Done when:** ✅ an admin can log in and do the user flow from the PDF (remove stock → UI refreshes). Checked with 6 Playwright tests in a real browser.

Browser spans are exported since Phase 5.

## Phase 3 — Containers and local full stack ✅
- [x] Web Dockerfile (nginx, non-root)
- [x] `docker compose` runs everything: Postgres, MinIO, migrate, seed, API, web (+ report job)
- [x] MinIO image: `cgr.dev/chainguard/minio` (the official `minio/minio` image is no longer published)
- [x] Run API tests with Testcontainers (real Docker)

**Done when:** ✅ `docker compose up --build` gives a working app at http://localhost:8080. 6/6 browser tests pass against it.

## Phase 4 — Kubernetes (minikube + Calico) ✅
- [x] Kustomize `base/` + overlays `dev/` (minikube) and `ci/` (kind)
- [x] Postgres StatefulSet + volume, MinIO
- [x] API Deployment (stateless, probes, non-root, read-only disk), Web Deployment
- [x] Migration Job runs before the API starts
- [x] Report CronJob (nightly), Backup CronJob (`pg_dump` → MinIO)
- [x] Ingress with TLS + rate limit
- [x] NetworkPolicy: only the API and the jobs can reach Postgres
- [x] Secrets and ConfigMaps

**Done when:** ✅ `deploy/scripts/deploy.sh dev` gives a working app at https://inventory.local (6/6 browser tests through the ingress), and `deploy/scripts/check-network-policy.sh` shows an unlabelled pod is blocked from Postgres.

Notes: the `ci` overlay renders but is first run on kind in Phase 6. Dev secrets live in the overlay (fine for local only; real environments need a secret manager). The minikube ingress addon is ingress-nginx, which upstream retired in March 2026; revisit (e.g. Gateway API) before any real production use.

## Phase 5 — Observability ✅
- [x] OTel Collector (one pipeline for metrics, logs and traces)
- [x] Prometheus (metrics), Loki (logs), Tempo (traces), Grafana
- [x] Postgres + CronJob telemetry into the collector
- [x] Grafana dashboards: request rate, errors, p95 latency, stock movements, lock wait
- [x] SLO alerts: error rate, p95 latency (+ lock contention, API down, Postgres down)
- [x] One trace_id links a metric spike → trace → log lines
- [x] Browser spans exported (web → `/otlp` on the ingress → collector)

**Done when:** ✅ clicking "Remove stock" shows one trace in Grafana: browser span → API span → 13 Postgres spans (35 spans). Loki returns that request's log line by trace_id. Scaling the API to 0 made `ApiDown` fire after ~3 min.

Notes: alerts show in Prometheus/Grafana but aren't sent anywhere yet (no Alertmanager/notification channel). Backends keep data on emptyDir (lost on pod restart), fine for dev. The `observability` namespace has no NetworkPolicies yet. Browser and API clocks differ slightly, so the browser span can look offset in the trace timeline.

## Phase 6 — CI/CD (GitHub Actions) ✅
- [x] On every PR: lint, typecheck, unit + integration (real Postgres), gitleaks, Semgrep, npm audit
- [x] On merge to main: build one image per service, Trivy scan (fail on high/critical), push to GHCR tagged by commit
- [x] Deploy check: spin up kind in Actions, apply `ci` overlay, Playwright smoke test, short k6 run

**Done when:** ✅ both workflows green on main: PR checks (API 65 tests, web, gitleaks/Semgrep/npm audit) and build → Trivy → GHCR → kind deploy (NetworkPolicy check, 6/6 Playwright, k6: 601 requests, 0% errors, p95 15ms). The gates caught real problems on the way: a high-severity CVE via the `minio` npm client (replaced with the AWS S3 client), npm and outdated Alpine packages in the images (removed/upgraded), nginx headers dropped on /assets (Semgrep), and a report job that failed (and would retry, duplicating reports) when the collector was unreachable.

Note: a failing PR shows red, but GitHub only *enforces* "checks must pass before merge" on private repos with GitHub Pro (or on public repos). All third-party actions are pinned to commit SHAs.

## Phase 7 — Testing layer 2: resilience ✅
- [x] Playwright end-to-end: login, add product, move stock (`e2e/`, 6 tests; written early in Phase 2)
- [x] k6 load test: p95 under 300 ms at 200 requests/s
- [x] Chaos: delete the Postgres pod mid-test (expect 503 → retry succeeds, no data lost)
- [x] Chaos: add network delay (expect lock wait in spans + p95 alert fires)

- [x] Spike test with normal limits (429, no 5xx) and "report runs twice" check

**Done when:** ✅ every edge case on page 5 has a passing test (table in README), except the seeded vulnerability, which is Phase 8. Results: 200 req/s → p95 3.5 ms, 0% errors; Postgres killed mid-writes → 900/900 writes recorded exactly once; +100 ms DB delay → lock wait rose, p95 alert fired, no errors or data damage.

Notes: k6 runs inside the cluster (`resilience/run-k6.sh`) because a port-forward can't carry 200 req/s. Load and chaos tests use the `loadtest` overlay (rate limits raised, since all traffic comes from one IP); the limiter is tested separately. With the 100 ms delay, one hot stock row handles only ~1 write/s (each write holds the lock for ~10 DB round trips), so latency reaches seconds: correct but slow, and exactly what the alert is for.

## Phase 8 — Hardening and handover ✅
- [x] Seeded vulnerability: add a known-bad dependency/secret and confirm the pipeline fails
- [x] Backup restore drill (restore a `pg_dump` from MinIO)
- [x] Runbook: how to deploy, roll back, restore, read the dashboards
- [x] Final README pass

**Done when:** ✅ the seeded PR (#1: lodash 4.17.20 + a fake AWS key) failed on gitleaks, Semgrep and npm audit and was closed unmerged; the restore drill restored the newest backup into a separate database with all 12 tables matching live; [docs/RUNBOOK.md](docs/RUNBOOK.md) covers start-up, deploy, rollback, real restore, every alert and the problems hit during the build.

The seeded check also exposed two gaps in the security job, both fixed: it stopped at the first failing scanner (now every scanner runs), and gitleaks scanned *every* branch, so the seeded branch turned `main` red (now it scans only the commit under test).

Left open (not in the PDF's scope): alert notifications (Alertmanager), backup retention, persistent volumes for the observability backends, NetworkPolicies for the `observability` namespace, a real secret manager, enforced branch protection (needs GitHub Pro or a public repo), and replacing the retired ingress-nginx before production.

## Phase 9 — Improvements after review ✅
- [x] Backups: 14-day retention in the cluster + every dump copied off-site (outside Kubernetes), 30-day expiry there
- [x] Alert notifications: Alertmanager -> receiver (Slack/email ready to plug in)
- [x] Nightly cleanup job: idempotency keys (24 h), finished sessions (7 days), audit log (365 days, configurable)
- [x] Refresh token moved to an httpOnly, SameSite=Strict cookie; reuse of an old token revokes all the user's sessions (with a 10 s grace for two tabs)
- [x] User management: role change, deactivate/reactivate, admin password reset, change own password; can't lock out the last admin; every request checks the user so changes apply immediately
- [x] Browser tests check the app is running first, with a clear message

**Done when:** ✅ API 75 tests (98.9% line coverage), web 8, browser 8 (through the cluster ingress); on minikube a backup landed in the off-site MinIO, the cleanup job ran, and scaling the API to 0 delivered a *firing* then a *resolved* notification to the receiver.

Found and fixed on the way: `deploy.sh dev` didn't restart pods when only the image changed (the browser tests caught the stale UI); Tempo was OOM-killed packing the load-test traces into a block; a deactivated user saw "Only admins can do this" instead of the real reason.

---

## Tools

All installed with Homebrew on 2026-12-05.

| Tool | Version | Used for |
|---|---|---|
| git, gh, node, npm, psql, brew | (already there) | everything |
| colima + docker CLI | 0.10.3 | Docker engine on macOS. Start after a reboot: `colima start` |
| kubectl (includes kustomize) | 1.37 | Phase 4+ |
| minikube | 1.39 | local cluster with Calico, Phase 4+ (images are pulled via Colima and loaded in; pulls inside minikube hang on this Mac) |
| helm | 4.3 | Prometheus/Loki/Tempo/Grafana, Phase 5 |
| kind | 0.33 | same cluster type as CI, Phase 6 |
| k6 | 2.4 | load tests, Phase 7 |
| trivy, gitleaks, semgrep | 0.77 / 8.30 / 1.188 | security scans, Phase 6 + 8 |
