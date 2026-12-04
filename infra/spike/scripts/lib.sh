# Shared helpers for the spike scripts (POSIX sh).
SPIKE_DIR=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
SPIKE_IMAGE=localhost/aeo-spike-site:m0

if [ -n "${SPIKE_CONTAINER_CLI:-}" ]; then
	CLI=$SPIKE_CONTAINER_CLI
elif command -v podman >/dev/null 2>&1; then
	CLI=podman
else
	CLI=docker
fi

compose() {
	"$CLI" compose --project-directory "$SPIKE_DIR" -f "$SPIKE_DIR/compose.yaml" "$@"
}
