#!/bin/sh
# Build and start the aeo-dev stack, then wait for the API health check.
set -eu
dir=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
sh "$dir/scripts/env.sh"
podman compose --env-file "$dir/.env" -f "$dir/compose.yaml" up -d --build --wait
curl -fsS http://127.0.0.1:18100/api/health && echo
