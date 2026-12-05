#!/usr/bin/env bash
# "Report runs twice": a CronJob starts one run per schedule (concurrencyPolicy: Forbid), so
# there is no dedupe logic. Proof: re-trigger it manually twice; each run adds exactly one
# report row with its own file, and both runs succeed.
set -euo pipefail
cd "$(dirname "$0")"; source lib.sh

POLICY="$(kubectl -n $NS get cronjob nightly-report -o jsonpath='{.spec.concurrencyPolicy}')"
BEFORE="$(psql_exec 'SELECT count(*) FROM reports')"
for run in 1 2; do
  kubectl -n $NS delete job "report-rerun-$run" --ignore-not-found >/dev/null
  kubectl -n $NS create job "report-rerun-$run" --from=cronjob/nightly-report >/dev/null
  kubectl -n $NS wait --for=condition=complete "job/report-rerun-$run" --timeout=180s >/dev/null
done
AFTER="$(psql_exec 'SELECT count(*) FROM reports')"
DISTINCT="$(psql_exec 'SELECT count(DISTINCT object_key) = count(*) FROM reports')"
echo "--- concurrencyPolicy=$POLICY, reports before=$BEFORE after=$AFTER, all files distinct=$DISTINCT"
[ "$POLICY" = Forbid ] || fail "CronJob allows overlapping runs"
[ "$AFTER" = "$((BEFORE + 2))" ] || fail "expected exactly 2 new report rows"
[ "$DISTINCT" = t ] || fail "two runs wrote the same file"
pass "two manual runs -> two reports, no duplicates, no errors"
