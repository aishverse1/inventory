#!/usr/bin/env bash
# Local stand-in for off-site backup storage: a MinIO container running on the host's Docker
# (outside Kubernetes), reachable from minikube at host.minikube.internal:9100.
# Creates the "offsite-backup" Secret and a 30-day retention rule on the bucket.
set -euo pipefail
USER_=offsite PASS="$(openssl rand -hex 16)"
if docker ps -a --format '{{.Names}}' | grep -qx inventory-offsite; then
  echo "offsite MinIO already exists; reusing it (delete with: docker rm -f inventory-offsite)"
  PASS="$(docker inspect inventory-offsite --format '{{range .Config.Env}}{{println .}}{{end}}' | sed -n 's/^MINIO_ROOT_PASSWORD=//p')"
  docker start inventory-offsite >/dev/null
else
  docker run -d --name inventory-offsite --restart unless-stopped -p 9100:9000 \
    -e MINIO_ROOT_USER=$USER_ -e MINIO_ROOT_PASSWORD="$PASS" -v inventory-offsite-data:/data \
    cgr.dev/chainguard/minio:latest server /data >/dev/null
  sleep 3
fi
# Bucket + lifecycle rule: off-site copies are kept for 30 days.
docker run --rm --network host -e MC_HOST_offsite="http://$USER_:$PASS@127.0.0.1:9100" \
  cgr.dev/chainguard/minio-client:latest --config-dir /tmp/mc mb --ignore-existing offsite/inventory-backups >/dev/null
docker run --rm --network host -e MC_HOST_offsite="http://$USER_:$PASS@127.0.0.1:9100" \
  cgr.dev/chainguard/minio-client:latest --config-dir /tmp/mc ilm rule add --expire-days 30 offsite/inventory-backups >/dev/null || true

kubectl -n inventory create secret generic offsite-backup \
  --from-literal=MC_HOST_offsite="http://$USER_:$PASS@host.minikube.internal:9100" \
  --from-literal=BUCKET=inventory-backups --dry-run=client -o yaml | kubectl apply -f - >/dev/null
echo "off-site MinIO ready on the host (port 9100); secret offsite-backup created"
