#!/bin/sh
set -eu
root=$(CDPATH= cd -P "$(dirname "$0")" && pwd)
runner=node
if [ -x "$root/runtime/node" ]; then runner="$root/runtime/node"; fi
if [ -n "${BLOCKBENCH_MCP_NODE:-}" ]; then runner="$BLOCKBENCH_MCP_NODE"; fi
exec "$runner" "$root/scripts/platform.mjs" "$@"
