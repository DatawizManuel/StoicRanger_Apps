#!/bin/bash
# Cross-checks www/js/mesh.js against Meshtastic's official .proto files (github.com/meshtastic/protobufs, GPL-3.0,
# fetched into a temp folder, never copied into this repo) using protobufjs.
set -e
here="$(cd "$(dirname "$0")" && pwd)"
tmp="${MESH_TMP:-/tmp/sr-mesh-proto}"
mkdir -p "$tmp"
[ -d "$tmp/protobufs/meshtastic" ] || git clone -q --depth 1 https://github.com/meshtastic/protobufs.git "$tmp/protobufs"
[ -d "$tmp/node_modules/protobufjs" ] || (cd "$tmp" && npm i -s protobufjs@7 >/dev/null)
MESH_PROTO="$tmp/protobufs" NODE_PATH="$tmp/node_modules" node "$here/test-mesh.mjs"
