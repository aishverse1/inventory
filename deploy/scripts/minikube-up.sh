#!/usr/bin/env bash
# Create the local cluster: minikube with Calico (so NetworkPolicies are enforced) and
# the nginx ingress controller. Safe to run again.
set -euo pipefail

minikube start --driver=docker --cni=calico --cpus=4 --memory=6g
minikube addons enable ingress
minikube addons enable metrics-server

# Rate-limited requests get 429 Too Many Requests (nginx's default is 503).
kubectl -n ingress-nginx patch configmap ingress-nginx-controller --type merge \
  -p '{"data":{"limit-req-status-code":"429","limit-conn-status-code":"429"}}'
kubectl -n ingress-nginx rollout status deployment/ingress-nginx-controller --timeout=180s
