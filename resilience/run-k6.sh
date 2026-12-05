#!/usr/bin/env bash
# Run a k6 script from load/ INSIDE the cluster (a port-forward can't carry 200 req/s).
#   resilience/run-k6.sh load.js RATE=200 DURATION=2m      -> waits, prints the summary, exits with k6's result
#   DETACH=1 resilience/run-k6.sh load.js ...              -> starts it and returns (job name: k6-<script>)
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SCRIPT="$1"; shift
NAME="k6-${SCRIPT%.js}"
NS=loadtest

kubectl create namespace $NS --dry-run=client -o yaml | kubectl apply -f - >/dev/null
kubectl -n $NS create configmap k6-scripts --from-file="$ROOT/load" --dry-run=client -o yaml | kubectl apply -f - >/dev/null
INGRESS_IP="$(kubectl -n ingress-nginx get svc ingress-nginx-controller -o jsonpath='{.spec.clusterIP}')"
kubectl -n $NS delete job "$NAME" --ignore-not-found >/dev/null

ENV_YAML="            - { name: INGRESS_IP, value: \"$INGRESS_IP\" }
            - { name: BASE_URL, value: https://inventory.local }"
for kv in "$@"; do ENV_YAML="$ENV_YAML
            - { name: ${kv%%=*}, value: \"${kv#*=}\" }"; done

kubectl apply -f - >/dev/null <<YAML
apiVersion: batch/v1
kind: Job
metadata: { name: $NAME, namespace: $NS }
spec:
  backoffLimit: 0
  template:
    spec:
      restartPolicy: Never
      securityContext: { runAsNonRoot: true, runAsUser: 12345, seccompProfile: { type: RuntimeDefault } }
      containers:
        - name: k6
          image: grafana/k6:2.4.0
          args: [run, --quiet, /scripts/$SCRIPT]
          env:
$ENV_YAML
          resources: { requests: { cpu: 200m, memory: 128Mi }, limits: { memory: 1Gi } }
          securityContext: { allowPrivilegeEscalation: false, readOnlyRootFilesystem: true, capabilities: { drop: [ALL] } }
          volumeMounts: [{ name: scripts, mountPath: /scripts }]
      volumes: [{ name: scripts, configMap: { name: k6-scripts } }]
YAML
echo "started job $NS/$NAME"
[ "${DETACH:-}" = 1 ] && exit 0

# Wait until the job succeeds or fails, then show k6's output.
until [ "$(kubectl -n $NS get job "$NAME" -o jsonpath='{.status.succeeded}{.status.failed}')" != "" ]; do sleep 5; done
kubectl -n $NS logs "job/$NAME"
[ "$(kubectl -n $NS get job "$NAME" -o jsonpath='{.status.succeeded}')" = 1 ]
