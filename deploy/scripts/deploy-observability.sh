#!/usr/bin/env bash
# Deploy the observability stack (OTel Collector, Prometheus, Loki, Tempo, Grafana).
# Then open Grafana:  kubectl -n observability port-forward svc/grafana 3001:3000
#                     http://localhost:3001  (admin / admin)
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"

# Image pulls from inside minikube can hang on this Mac (Colima), so download the images
# with the host's Docker and copy them into minikube.
IMAGES=(prom/prometheus:v3.16.0 grafana/loki:3.7.11 grafana/tempo:2.10.10 grafana/grafana:12.4.16
        otel/opentelemetry-collector-contrib:0.166.0 prom/alertmanager:v0.35.1 mendhak/http-https-echo:43)
for image in "${IMAGES[@]}"; do
  docker pull -q "$image" >/dev/null
  minikube image load "$image"
done

kubectl apply -k "$ROOT/deploy/observability"
for d in prometheus loki tempo grafana alertmanager alert-receiver; do
  kubectl -n observability rollout status deployment/$d --timeout=300s
done
kubectl -n observability rollout status daemonset/otel-collector --timeout=300s
