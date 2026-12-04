#!/bin/sh
# pnpm site:provision <site-id|slug|domain> [--port 183xx]
# pnpm site:deprovision <site-id|slug|domain> [--purge]
set -eu
. "$(dirname -- "$0")/lib.sh"
mvp_cli "$@"
