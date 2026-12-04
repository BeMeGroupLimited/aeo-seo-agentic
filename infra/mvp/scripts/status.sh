#!/bin/sh
# Containers, sites and URLs of the MVP stack.
set -eu
. "$(dirname -- "$0")/lib.sh"
compose ps --format 'table {{.Service}}\t{{.Status}}\t{{.Ports}}'
echo
mvp_cli status
