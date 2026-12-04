#!/bin/sh
# Stop the M0 spike. Pass -v to also delete the database volume (fresh start).
set -eu
. "$(dirname -- "$0")/lib.sh"
compose down "$@"
