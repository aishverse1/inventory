# Runbook

How to run, deploy, roll back, restore and debug the inventory system.
Everything here was exercised on the local minikube cluster (namespace `inventory`,
observability in `observability`).

## 0. Start the machine

```bash
colima start --cpu 4 --memory 8 --disk 60 --dns 1.1.1.1 --dns 8.8.8.8   # Docker engine
minikube start                                                           # existing cluster
kubectl -n inventory get pods                                            # all Running/Completed?
```

Why the DNS flags: Colima's built-in DNS dropped lookups and made image builds hang.

## 1. Deploy

```bash
deploy/scripts/minikube-up.sh            # first time only: cluster + Calico + ingress
deploy/scripts/deploy.sh dev             # build images, migrate, roll out API + web, seed
deploy/scripts/deploy-observability.sh   # collector, Prometheus, Loki, Tempo, Grafana
```

`deploy.sh` deletes and re-runs the migration Job; API pods wait in an init container until
it has finished, so the API never runs against an old schema. Rollouts keep full capacity
(`maxUnavailable: 0`).

Reach the app: `kubectl -n ingress-nginx port-forward svc/ingress-nginx-controller 8443:443`,
add `127.0.0.1 inventory.local` to `/etc/hosts`, open https://inventory.local:8443.

On GitHub, every merge to `main` builds, scans and pushes `ghcr.io/aishverse1/inventory-{api,web}:<commit>`
and runs the same deployment on kind.

## 2. Roll back

A bad API or web release:

```bash
kubectl -n inventory rollout undo deployment/api     # or deployment/web
kubectl -n inventory rollout status deployment/api
```

A bad migration: migrations only move forward. Write a new numbered migration that undoes the
change, then deploy. If data was damaged, restore from backup (section 3).

## 3. Backups and restore

- `postgres-backup` CronJob, 02:30 daily: `pg_dump` -> MinIO bucket `backups`
  (`inventory-YYYYMMDD-HHMMSS.dump`).
- Back up now: `kubectl -n inventory create job backup-now --from=cronjob/postgres-backup`
- **Test that backups restore** (safe, uses a separate database): `resilience/restore-drill.sh`

**Real restore (replaces live data; you will lose changes made after the backup):**

```bash
# 1. stop writers
kubectl -n inventory scale deployment/api --replicas=0
kubectl -n inventory patch cronjob nightly-report -p '{"spec":{"suspend":true}}'

# 2. copy the dump out of MinIO and restore it (use resilience/restore-drill.sh as the template:
#    same download step; replace the restore command with)
#      pg_restore --clean --if-exists --no-owner -d "$DATABASE_URL" /backup/<file>.dump

# 3. start again and check
kubectl -n inventory scale deployment/api --replicas=2
kubectl -n inventory patch cronjob nightly-report -p '{"spec":{"suspend":false}}'
```

Retention: backups are never deleted yet. Add a MinIO lifecycle rule before disk fills up.

## 4. Dashboards and alerts

```bash
kubectl -n observability port-forward svc/grafana 3001:3000   # http://localhost:3001, admin/admin
```

The **Inventory** dashboard is the home page. To find the cause of a problem:
metric spike -> **Slow & failed traces** panel -> open a trace -> **Logs for this span**.
Server errors (5xx) shown in the web app include a trace id you can paste into Grafana Explore (Tempo).

| Alert | Means | First steps |
|---|---|---|
| `ApiDown` | no API pod is being scraped | `kubectl -n inventory get pods`; describe/logs of `api-*`; usually a failed rollout (roll back) or Postgres down (pods go unready) |
| `PostgresDown` | collector can't read Postgres stats | `kubectl -n inventory get pod postgres-0`; check its logs and the PVC |
| `ApiHighErrorRate` | > 1% of requests are 5xx | dashboard -> failed traces -> logs. 503s = database busy/unreachable (clients retry safely) |
| `ApiHighLatencyP95` | p95 > 300 ms for 5 min | check **Lock wait** and **Postgres** panels; slow DB or many writes to one stock row |
| `StockLockContention` | p95 lock wait > 500 ms | many writes to the same product+warehouse; check for a runaway client or script |

Alerts appear in Prometheus and Grafana only; nothing pages anyone yet (no Alertmanager or
notification channel configured).

## 5. Common problems

| Symptom | Cause | Fix |
|---|---|---|
| Pods stuck `ContainerCreating` pulling images | image pulls from inside minikube hang on this Mac | pull with Docker on the host, then `minikube image load <image>` (the deploy scripts already do this) |
| `docker build` / `npm ci` hangs in Docker | Colima DNS | restart Colima with `--dns 1.1.1.1 --dns 8.8.8.8` |
| 429 Too Many Requests | rate limit (ingress 50 req/s per IP, API 300/min, login 10/min) | expected under abuse. For load tests use `resilience/use-overlay.sh loadtest`, then `dev` |
| Browser tests fail at login | login limit (10/min) | run the API with `LOGIN_RATE_LIMIT_PER_MINUTE=1000` for test runs |
| Job pod `CreateContainerConfigError: secret not found` | Kustomize adds a hash to `inventory-secrets` | reference the hashed name (see `resilience/restore-drill.sh`) |
| A pod can't reach Postgres | NetworkPolicy: only pods labelled `postgres-client: "true"` may connect | add the label (only for things that really need the database) |

## 6. Secrets

Dev and CI secrets are in `deploy/overlays/*/kustomization.yaml` (fine for local clusters only).
For any real environment: keep them in a secret manager, generate a new `JWT_SECRET`
(32+ random characters; rotating it logs everyone out) and new Postgres/MinIO passwords.

## 7. Resilience tests

See the README section "Edge cases from the PDF". The scripts live in `resilience/`.
Chaos scripts clean up after themselves (`trap`); afterwards run `resilience/use-overlay.sh dev`
if you switched to the load-test overlay.
