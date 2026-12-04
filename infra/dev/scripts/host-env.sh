#!/bin/sh
# Print exports to run engine commands on the host against the aeo-dev stack:
#   eval "$(sh infra/dev/scripts/host-env.sh)"
#   pnpm --filter engine operator:create you@kdi.example
set -eu
dir=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
# Read values literally (the keys are JSON, so the file is not sourced).
get() { sed -n "s/^$1=//p" "$dir/.env" | tail -1; }
echo "export DATABASE_URL='postgres://postgres:$(get POSTGRES_PASSWORD)@127.0.0.1:18101/aeo'"
echo "export REDIS_URL='redis://127.0.0.1:18102'"
echo "export ENGINE_MASTER_KEYS='$(get ENGINE_MASTER_KEYS)'"
