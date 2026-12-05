#!/usr/bin/env bash
# Proves the NetworkPolicy works: a pod WITHOUT the postgres-client label cannot reach
# Postgres, and the same pod WITH the label can.
set -uo pipefail
NS=inventory
probe() { # $1 = extra kubectl run flags
  kubectl -n $NS run "np-probe-$RANDOM" --rm -i --restart=Never --quiet --image=postgres:16-alpine $1 \
    --overrides='{"spec":{"securityContext":{"runAsNonRoot":true,"runAsUser":70}}}' \
    -- pg_isready -h postgres -p 5432 -t 5
}
echo "--- unlabelled pod (should be blocked):"
probe "" && { echo "FAIL: unlabelled pod reached Postgres"; exit 1; } || echo "blocked ✔"
echo "--- pod with postgres-client=true (should connect):"
probe "--labels=postgres-client=true" && echo "allowed ✔" || { echo "FAIL: labelled pod was blocked"; exit 1; }
