#!/bin/sh
# End-to-end test of the running MVP stack on the fixture model:
# recreate the worker with MODEL_PORT=fixture, run tests/e2e/mvp.e2e.test.ts,
# then recreate the worker as it was (MODEL_PORT from the caller's env, default anthropic).
set -eu
. "$(dirname -- "$0")/lib.sh"
restore() {
	MODEL_PORT=${MVP_RESTORE_MODEL_PORT:-anthropic} compose up -d --no-deps --force-recreate --wait engine-worker >/dev/null
	echo "worker restored (MODEL_PORT=${MVP_RESTORE_MODEL_PORT:-anthropic})"
}
trap restore EXIT
MODEL_PORT=fixture compose up -d --no-deps --force-recreate --wait engine-worker
cd "$REPO_DIR"
pnpm exec vitest run --config vitest.mvp.config.ts "$@"
