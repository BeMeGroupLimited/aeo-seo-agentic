#!/bin/sh
# Stop the MVP stack. Volumes (engine and site data) are kept; pass -v to
# delete them, which also resets the generated site registry and files in
# .runtime/ (the site databases they point to are gone). Client assets stay.
set -eu
. "$(dirname -- "$0")/lib.sh"
compose down "$@"
for arg in "$@"; do
	case "$arg" in
	-v | --volumes)
		rm -f "$MVP_DIR/.runtime/sites.json" "$MVP_DIR/.runtime/sites.compose.yaml" "$MVP_DIR/.runtime/client.Caddyfile"
		echo "volumes deleted; site registry reset (run pnpm mvp:up, then pnpm mvp:seed-beme)"
		;;
	esac
done
