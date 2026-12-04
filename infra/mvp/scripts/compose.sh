#!/bin/sh
# `compose` for the aeo-mvp project with every file and the env file (used by scripts/mvp.ts).
set -eu
. "$(dirname -- "$0")/lib.sh"
compose "$@"
