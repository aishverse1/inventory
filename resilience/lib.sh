# Helpers shared by the resilience scripts.
NS=inventory
psql_exec() { kubectl -n $NS exec postgres-0 -c postgres -- psql -U inventory -d inventory -tAc "$1"; }
pass() { echo "✅ PASS: $*"; }
fail() { echo "❌ FAIL: $*"; exit 1; }
# Query Prometheus through a short-lived port-forward.
prom() {
  curl -s "http://localhost:9090/api/v1/query" --data-urlencode "query=$1" \
    | python3 -c "import sys,json; r=json.load(sys.stdin)['data']['result']; print(r[0]['value'][1] if r else '')"
}
ensure_prometheus_forward() {
  curl -s -o /dev/null localhost:9090/-/ready 2>/dev/null && return
  kubectl -n observability port-forward svc/prometheus 9090:9090 >/dev/null 2>&1 &
  sleep 3
}
