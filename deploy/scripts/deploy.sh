#!/usr/bin/env bash
# Build the images, then deploy an overlay to the current kubectl context.
#   deploy/scripts/deploy.sh dev    (minikube)
#   deploy/scripts/deploy.sh ci     (kind, used by GitHub Actions)
set -euo pipefail
ENV="${1:-dev}"
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
NS=inventory

echo "==> building images"
if [ "$ENV" = dev ]; then
  # Build with the host's Docker, then copy into minikube (pulls from inside minikube can hang).
  docker build -q -t inventory-api:dev "$ROOT/api"
  docker build -q -t inventory-web:dev "$ROOT/web"
  minikube image load inventory-api:dev inventory-web:dev postgres:16-alpine
else
  # CI passes the images it already built and scanned (API_IMAGE / WEB_IMAGE); otherwise build.
  for svc in api web; do
    var="$(echo "$svc" | tr a-z A-Z)_IMAGE"; image="${!var:-}"
    if [ -n "$image" ]; then docker pull -q "$image" && docker tag "$image" "inventory-$svc:ci"
    else docker build -t "inventory-$svc:ci" "$ROOT/$svc"; fi
  done
  kind load docker-image inventory-api:ci inventory-web:ci --name "${KIND_CLUSTER:-inventory}"
fi

echo "==> namespace and TLS certificate (self-signed, for inventory.local)"
kubectl apply -f "$ROOT/deploy/overlays/$ENV/namespace.yaml"
if ! kubectl -n $NS get secret inventory-tls >/dev/null 2>&1; then
  TMP="$(mktemp -d)"
  openssl req -x509 -nodes -newkey rsa:2048 -days 365 -subj "/CN=inventory.local" \
    -addext "subjectAltName=DNS:inventory.local" -keyout "$TMP/tls.key" -out "$TMP/tls.crt" 2>/dev/null
  kubectl -n $NS create secret tls inventory-tls --cert="$TMP/tls.crt" --key="$TMP/tls.key"
  rm -rf "$TMP"
fi

if [ "$ENV" = dev ]; then
  echo "==> off-site backup target (a MinIO outside the cluster)"
  "$ROOT/deploy/scripts/dev-offsite-minio.sh"
fi

echo "==> applying manifests"
# Jobs can't be changed once created; remove the old ones so they run again with the new image.
kubectl -n $NS delete job migrate seed --ignore-not-found
kubectl apply -k "$ROOT/deploy/overlays/$ENV"

if [ "$ENV" = dev ]; then
  # The image tag is always "dev", so a rebuilt image doesn't change the Deployment spec and
  # Kubernetes wouldn't replace the running pods. Restart them so they pick up the new image.
  kubectl -n $NS rollout restart deployment/api deployment/web >/dev/null
fi

echo "==> waiting for the rollout"
kubectl -n $NS rollout status statefulset/postgres --timeout=300s
kubectl -n $NS wait --for=condition=complete job/migrate --timeout=300s
kubectl -n $NS rollout status deployment/api --timeout=300s
kubectl -n $NS rollout status deployment/web --timeout=300s
kubectl -n $NS wait --for=condition=complete job/seed --timeout=300s
echo "==> done"
