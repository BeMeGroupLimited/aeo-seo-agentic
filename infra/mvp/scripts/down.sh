#!/bin/sh
# Stop the MVP stack. Volumes (engine and site data) are kept; pass -v to delete them.
set -eu
. "$(dirname -- "$0")/lib.sh"
compose down "$@"
