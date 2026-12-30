#!/usr/bin/env bash
# Run from world-worker; only remote preview, never a deployment.
set -euo pipefail
log="$(mktemp)"
CI=1 npx wrangler dev --remote --config wrangler.utility-smoke.toml --ip 127.0.0.1 --port 8799 >"$log" 2>&1 &
pid=$!
cleanup() {
  kill "$pid" 2>/dev/null || true
  wait "$pid" 2>/dev/null || true
  rm -f "$log"
}
trap cleanup EXIT
for attempt in $(seq 1 60); do
  if curl --silent --fail --max-time 2 http://127.0.0.1:8799/health >/dev/null; then
    # Exactly one batch of fixed probes per invocation.
    response="$(curl --silent --show-error --max-time 30 -X POST http://127.0.0.1:8799/smoke)"
    printf '%s\n' "$response" | jq .
    printf '%s\n' "$response" | jq -e '.ok == true' >/dev/null
    exit 0
  fi
  if ! kill -0 "$pid" 2>/dev/null; then break; fi
  sleep 2
done
echo "Remote utility preview did not start; verify Worker Loader support and deployment token scope." >&2
exit 1
