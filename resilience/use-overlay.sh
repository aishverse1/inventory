#!/usr/bin/env bash
# Switch the running app between the normal dev limits and the raised loadtest limits.
#   resilience/use-overlay.sh loadtest | dev
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
kubectl -n inventory delete job migrate seed --ignore-not-found >/dev/null
kubectl apply -k "$ROOT/deploy/overlays/$1" >/dev/null
kubectl -n inventory rollout restart deployment/api >/dev/null
kubectl -n inventory rollout status deployment/api --timeout=300s >/dev/null
kubectl -n inventory wait --for=condition=complete job/seed --timeout=300s >/dev/null
echo "now running the $1 overlay"
