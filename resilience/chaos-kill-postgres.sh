#!/usr/bin/env bash
# Chaos: delete the Postgres pod while writes are in flight.
# Expected (PDF): requests fail cleanly (503), nothing is half-written, clients retry with the
# same Idempotency-Key, and the StatefulSet volume keeps the data.
# Proof: every operation k6 reports as succeeded is in the ledger EXACTLY once, the stock level
# equals the ledger total, and no operation gave up.
set -euo pipefail
cd "$(dirname "$0")"; source lib.sh

echo "--- writing 10 ops/s for 90s; Postgres will be killed after 20s"
DETACH=1 ./run-k6.sh chaos-writes.js RATE=10 DURATION=90s
sleep 20
echo "--- $(date +%T) deleting pod postgres-0"
OLD_UID="$(kubectl -n $NS get pod postgres-0 -o jsonpath='{.metadata.uid}')"
kubectl -n $NS delete pod postgres-0 --wait=false
# Wait for the REPLACEMENT pod (new uid) to be ready, not the old one that is shutting down.
until [ "$(kubectl -n $NS get pod postgres-0 -o jsonpath='{.metadata.uid}' 2>/dev/null)" != "$OLD_UID" ]; do sleep 1; done
kubectl -n $NS wait --for=condition=ready pod/postgres-0 --timeout=180s >/dev/null
echo "--- $(date +%T) postgres-0 is back"

until [ "$(kubectl -n loadtest get job k6-chaos-writes -o jsonpath='{.status.succeeded}{.status.failed}')" != "" ]; do sleep 5; done
LOG="$(kubectl -n loadtest logs job/k6-chaos-writes)"
echo "$LOG" | grep -E "ops_|op_retries|http_req_failed|http_reqs" || true

PRODUCT_ID="$(echo "$LOG" | grep -o 'CHAOS_PRODUCT_ID=[0-9]*' | cut -d= -f2)"
SUCCEEDED="$(echo "$LOG" | grep -E '^\s*ops_succeeded' | grep -oE '[0-9]+' | head -1)"
GAVE_UP="$(echo "$LOG" | grep -E '^\s*ops_gave_up' | grep -oE '[0-9]+' | head -1 || true)"
ROWS="$(psql_exec "SELECT count(*) FROM stock_movements WHERE product_id = $PRODUCT_ID")"
LEDGER="$(psql_exec "SELECT COALESCE(sum(quantity_change),0) FROM stock_movements WHERE product_id = $PRODUCT_ID")"
LEVEL="$(psql_exec "SELECT COALESCE(sum(quantity),0) FROM stock_levels WHERE product_id = $PRODUCT_ID")"
echo "--- k6 succeeded=$SUCCEEDED gave_up=${GAVE_UP:-0} | DB ledger rows=$ROWS ledger total=$LEDGER stock level=$LEVEL"

[ "${GAVE_UP:-0}" = 0 ] || fail "$GAVE_UP operations gave up"
[ "$ROWS" = "$SUCCEEDED" ] || fail "ledger has $ROWS rows but k6 saw $SUCCEEDED successes (lost or duplicated writes)"
[ "$LEDGER" = "$LEVEL" ] || fail "stock level $LEVEL disagrees with ledger total $LEDGER"
pass "Postgres restart: $SUCCEEDED writes, each recorded exactly once, level matches ledger"
