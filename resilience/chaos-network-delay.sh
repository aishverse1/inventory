#!/usr/bin/env bash
# Chaos: add network delay to Postgres while many requests update the same stock row.
# Expected (PDF): the database span shows lock wait, and the p95 latency alert fires.
#   DELAY=100ms (default)
set -euo pipefail
cd "$(dirname "$0")"; source lib.sh
DELAY="${DELAY:-100ms}"
ensure_prometheus_forward

# tc needs NET_ADMIN; our pods drop all capabilities, so use a temporary debug container that
# shares postgres-0's network and runs only the tc command.
netem() {
  kubectl -n $NS debug postgres-0 -q --image=nicolaka/netshoot:v0.17 --profile=netadmin \
    --custom=<(echo '{"securityContext":{"runAsNonRoot":false,"runAsUser":0}}') -- tc qdisc "$@" dev eth0 root netem delay "$DELAY" >/dev/null
}
cleanup() { netem del 2>/dev/null || true; kubectl -n loadtest delete job k6-load --ignore-not-found >/dev/null; }
trap cleanup EXIT

echo "--- traffic: 30 req/s, half of them writes to ONE stock row"
DETACH=1 ./run-k6.sh load.js RATE=30 DURATION=15m WRITE_RATIO=0.5 HOT_ROW=true NO_THRESHOLDS=true
sleep 60
echo "--- $(date +%T) adding $DELAY delay to every packet Postgres sends"
netem add
sleep 5
kubectl -n $NS exec postgres-0 -c postgres -- sh -c 'true' # pod still healthy

echo "--- waiting for ApiHighLatencyP95 to fire (needs 5 minutes above 300ms)"
for i in $(seq 1 60); do
  sleep 15
  P95="$(prom 'histogram_quantile(0.95, sum by (le) (rate(http_request_duration_seconds_bucket{route!~"/health.*|/metrics|unmatched"}[5m])))')"
  LOCK="$(prom 'histogram_quantile(0.95, sum by (le) (rate(stock_lock_wait_seconds_bucket[1m])))')"
  FIRING="$(prom 'ALERTS{alertname="ApiHighLatencyP95",alertstate="firing"}')"
  printf '%s p95=%ss lock_wait_p95=%ss firing=%s\n' "$(date +%T)" "${P95:0:5}" "${LOCK:0:5}" "${FIRING:-no}"
  [ -n "$FIRING" ] && break
done
[ -n "$FIRING" ] || fail "ApiHighLatencyP95 did not fire"
awk "BEGIN{exit !(${LOCK:-0} > 0.05)}" || fail "lock wait p95 did not rise (got ${LOCK:-0}s)"
pass "with $DELAY delay: p95 ${P95:0:5}s, lock wait p95 ${LOCK:0:5}s, ApiHighLatencyP95 fired"

# Show a slow trace: its SELECT ... FOR UPDATE span is the lock wait.
kubectl -n observability port-forward svc/tempo 3200:3200 >/dev/null 2>&1 & sleep 2
curl -s -G localhost:3200/api/search \
  --data-urlencode 'q={ resource.service.name = "api" && name = "POST /api/stock/movements" && duration > 1s }' \
  --data-urlencode limit=1 | python3 -c "import sys,json; t=json.load(sys.stdin).get('traces',[]); print('slow trace to open in Grafana:', t[0]['traceID'] if t else 'none found')"
