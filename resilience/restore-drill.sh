#!/usr/bin/env bash
# Backup restore drill: prove the nightly backups can actually be restored.
#   1. take a fresh backup (the same CronJob that runs nightly)
#   2. restore the newest dump from MinIO into a SEPARATE database (live data is untouched)
#   3. compare row counts table by table with the live database
# For a real restore (replace the live database), follow docs/RUNBOOK.md.
set -euo pipefail
cd "$(dirname "$0")"; source lib.sh
DRILL_DB=inventory_restore_drill
# Kustomize adds a hash to the Secret's name; take it from the backup CronJob.
SECRET="$(kubectl -n $NS get cronjob postgres-backup \
  -o jsonpath='{.spec.jobTemplate.spec.template.spec.containers[0].env[0].valueFrom.secretKeyRef.name}')"

echo "--- 1. backup now"
kubectl -n $NS delete job backup-drill --ignore-not-found >/dev/null
kubectl -n $NS create job backup-drill --from=cronjob/postgres-backup >/dev/null
kubectl -n $NS wait --for=condition=complete job/backup-drill --timeout=300s >/dev/null

echo "--- 2. restore the newest dump into $DRILL_DB"
kubectl -n $NS delete job restore-drill --ignore-not-found >/dev/null
kubectl apply -f - >/dev/null <<YAML
apiVersion: batch/v1
kind: Job
metadata: { name: restore-drill, namespace: $NS }
spec:
  backoffLimit: 0
  ttlSecondsAfterFinished: 3600
  template:
    metadata:
      labels: { app: restore-drill, postgres-client: "true", minio-client: "true" }
    spec:
      restartPolicy: Never
      enableServiceLinks: false
      automountServiceAccountToken: false
      securityContext: { runAsNonRoot: true, runAsUser: 65532, runAsGroup: 65532, fsGroup: 65532, seccompProfile: { type: RuntimeDefault } }
      initContainers:
        - name: download # copy every backup file from MinIO to a scratch volume
          image: cgr.dev/chainguard/minio-client:latest
          args: [--config-dir, /tmp/mc, cp, --recursive, store/backups/, /backup/]
          env:
            - { name: MINIO_USER, valueFrom: { secretKeyRef: { name: $SECRET, key: MINIO_ROOT_USER } } }
            - { name: MINIO_PASSWORD, valueFrom: { secretKeyRef: { name: $SECRET, key: MINIO_ROOT_PASSWORD } } }
            - { name: MC_HOST_store, value: "http://\$(MINIO_USER):\$(MINIO_PASSWORD)@minio:9000" }
          securityContext: { allowPrivilegeEscalation: false, readOnlyRootFilesystem: true, capabilities: { drop: [ALL] } }
          volumeMounts: [{ name: backup, mountPath: /backup }, { name: tmp, mountPath: /tmp }]
      containers:
        - name: restore
          image: postgres:16-alpine
          env:
            - { name: DATABASE_URL, valueFrom: { secretKeyRef: { name: $SECRET, key: DATABASE_URL } } }
          command:
            - sh
            - -ec
            - |
              LATEST=\$(ls /backup/*.dump | sort | tail -1)
              echo "restoring \$LATEST"
              ADMIN_URL="\${DATABASE_URL%/*}/postgres"
              DRILL_URL="\${DATABASE_URL%/*}/$DRILL_DB"
              psql "\$ADMIN_URL" -qc "DROP DATABASE IF EXISTS $DRILL_DB" -c "CREATE DATABASE $DRILL_DB"
              pg_restore --no-owner --exit-on-error -d "\$DRILL_URL" "\$LATEST"
              echo "restore complete"
          securityContext: { allowPrivilegeEscalation: false, readOnlyRootFilesystem: true, capabilities: { drop: [ALL] } }
          volumeMounts: [{ name: backup, mountPath: /backup }]
      volumes: [{ name: backup, emptyDir: {} }, { name: tmp, emptyDir: {} }]
YAML
kubectl -n $NS wait --for=condition=complete job/restore-drill --timeout=300s >/dev/null || {
  kubectl -n $NS logs job/restore-drill --all-containers | tail -20; fail "restore job failed"; }
kubectl -n $NS logs job/restore-drill -c restore

echo "--- 3. compare live vs restored"
TABLES="users products warehouses suppliers stock_levels stock_movements transfers purchase_orders purchase_order_items audit_log reports schema_migrations"
MISMATCH=0
printf '%-22s %10s %10s\n' table live restored
for t in $TABLES; do
  LIVE="$(psql_exec "SELECT count(*) FROM $t")"
  RESTORED="$(kubectl -n $NS exec postgres-0 -c postgres -- psql -U inventory -d $DRILL_DB -tAc "SELECT count(*) FROM $t")"
  printf '%-22s %10s %10s\n' "$t" "$LIVE" "$RESTORED"
  [ "$LIVE" = "$RESTORED" ] || MISMATCH=1
done
LIVE_SUM="$(psql_exec 'SELECT sum(quantity) FROM stock_levels')"
RESTORED_SUM="$(kubectl -n $NS exec postgres-0 -c postgres -- psql -U inventory -d $DRILL_DB -tAc 'SELECT sum(quantity) FROM stock_levels')"
echo "total units in stock: live=$LIVE_SUM restored=$RESTORED_SUM"
kubectl -n $NS exec postgres-0 -c postgres -- psql -U inventory -d postgres -qc "DROP DATABASE $DRILL_DB"
[ "$MISMATCH" = 0 ] && [ "$LIVE_SUM" = "$RESTORED_SUM" ] || fail "restored data differs (was anything written during the drill?)"
pass "newest backup restores cleanly and matches the live database"
