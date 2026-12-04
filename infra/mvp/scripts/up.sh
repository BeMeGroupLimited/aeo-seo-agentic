#!/bin/sh
# Start the MVP stack from clean or from where it stopped:
#   1. create a git-ignored .env with fresh local secrets if missing
#   2. build the engine and site images when missing or stale
#   3. start everything and wait for health
#   4. apply migrations, create the local operator, print sign-in help
# MVP_REBUILD=1 forces image rebuilds. MODEL_PORT=fixture (env) starts the
# worker with the fixture model (end-to-end tests only).
set -eu
. "$(dirname -- "$0")/lib.sh"

env_file="$MVP_DIR/.env"
if [ ! -f "$env_file" ]; then
	secret() { head -c 32 /dev/urandom | base64 | tr -dc 'A-Za-z0-9' | head -c 40; }
	umask 077
	{
		echo "# Local MVP secrets, generated $(date -u +%Y-%m-%dT%H:%M:%SZ) by scripts/up.sh. Git-ignored; never commit."
		echo "POSTGRES_PASSWORD=$(secret)"
		echo "ENGINE_MASTER_KEYS={\"1\":\"$(head -c 32 /dev/urandom | base64)\"}"
		echo "ENGINE_INTERNAL_KEY=$(secret)$(secret)"
		echo "MVP_OPERATOR_EMAIL=operator@kdi.local"
		echo "# A client's code checkout for code-read (mounted read-only into the worker at /repos/site)."
		echo "# pnpm mvp:seed-beme connects it as BeMe's repository. Empty: infra/dev/local-repo."
		echo "LOCAL_REPO_DIR=${LOCAL_REPO_DIR:-}"
		echo "# The worker reads ANTHROPIC_API_KEY from the environment of the command that starts it."
	} >"$env_file"
	umask 022
	echo "created $env_file"
fi

# Model settings: take ANTHROPIC_API_KEY and MODEL_AGENTS from the repo's git-ignored .env
# when the calling shell does not set them, so the worker can call Claude.
root_env="$(dirname -- "$0")/../../../.env"
if [ -f "$root_env" ]; then
	for k in ANTHROPIC_API_KEY MODEL_AGENTS; do
		if eval "[ -z \"\${$k:-}\" ]"; then
			v=$(grep -E "^$k=" "$root_env" | tail -1 | cut -d= -f2-)
			[ -n "$v" ] && export "$k=$v"
		fi
	done
fi
[ -n "${ANTHROPIC_API_KEY:-}" ] || echo "note: ANTHROPIC_API_KEY is not set; jobs that call Claude will fail"

build_if_stale "$ENGINE_IMAGE" apps/engine/Dockerfile . \
	apps/engine/src apps/engine/drizzle apps/engine/package.json apps/engine/Dockerfile packages/contracts pnpm-lock.yaml package.json \
	apps/admin/src apps/admin/public apps/admin/index.html apps/admin/package.json apps/admin/vite.config.ts apps/admin/tsconfig.json
build_if_stale "$SITE_IMAGE" apps/site/Dockerfile apps/site \
	apps/site/src apps/site/seed apps/site/scripts apps/site/package.json apps/site/pnpm-lock.yaml apps/site/astro.config.mjs apps/site/Dockerfile

compose up -d --wait --wait-timeout 300
compose exec -T engine-api node src/cli/migrate.ts

echo
mvp_cli operator
echo
mvp_cli status
