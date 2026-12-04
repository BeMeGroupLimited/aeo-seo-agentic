#!/bin/sh
# Stop the demo sites. Pass -v to also delete the database volume (fresh start).
set -eu
. "$(dirname -- "$0")/lib.sh"
compose down "$@"
