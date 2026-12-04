#!/bin/sh
# Create infra/dev/.env with fresh local secrets if it does not exist yet.
# The file is git-ignored; never commit it.
set -eu
dir=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
env_file="$dir/.env"
if [ ! -f "$env_file" ]; then
	umask 077
	pg=$(head -c 24 /dev/urandom | base64 | tr -dc 'A-Za-z0-9' | head -c 32)
	key=$(head -c 32 /dev/urandom | base64)
	cat > "$env_file" <<EOT
# Local aeo-dev secrets (generated $(date -u +%Y-%m-%dT%H:%M:%SZ)). Git-ignored.
POSTGRES_PASSWORD=$pg
ENGINE_MASTER_KEYS={"1":"$key"}
# Add your key to let the worker call Claude:
# ANTHROPIC_API_KEY=
EOT
	echo "created $env_file"
fi
