# Shared helpers for the demo scripts (POSIX sh).
DEMO_DIR=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
REPO_DIR=$(CDPATH= cd -- "$DEMO_DIR/../.." && pwd)
SITE_IMAGE=localhost/aeo-site:dev

if [ -n "${DEMO_CONTAINER_CLI:-}" ]; then
	CLI=$DEMO_CONTAINER_CLI
elif command -v podman >/dev/null 2>&1; then
	CLI=podman
else
	CLI=docker
fi

# Site profiles go to the containers as minified JSON in the environment, the
# way the engine will provision them.
profile_json() {
	node -e 'process.stdout.write(JSON.stringify(JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"))))' "$1"
}

compose() {
	BEME_PROFILE_JSON=$(profile_json "$REPO_DIR/apps/site/profiles/beme.json") \
	SITE_B_PROFILE_JSON=$(profile_json "$REPO_DIR/apps/site/profiles/demo-b.json") \
		"$CLI" compose --project-directory "$DEMO_DIR" -f "$DEMO_DIR/compose.yaml" "$@"
}
