#!/bin/sh
# Stop the aeo-dev stack. Data volumes are kept; add -v to remove them.
set -eu
dir=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
podman compose --env-file "$dir/.env" -f "$dir/compose.yaml" down "$@"
