#!/bin/bash
# Builds the Stoic Ranger Map Manager for Linux (x64): same code as the Windows tool, packed with Linux Electron 33.2.1.
# Needs in $TOOLS (default /home/user/tools/winapp): npm i electron@33.2.1 @electron/packager@18 pmtiles
#   (+ electron-v33.2.1-linux-x64.zip in $LZIPDIR, SHA-256 checked) and ../field-kit (the shared offline map code).
# Runs the tests first. Output: $OUT (default map-manager/dist/linux-vX.Y.Z): install.sh, uninstall.sh,
# StoicRangerMaps-linux-x64.tar.gz.001…, README.md.
set -euo pipefail
HERE="$(cd "$(dirname "$0")/.." && pwd)"; ROOT="$(dirname "$HERE")"; WWW="$ROOT/field-kit/app/src/main/assets/www"
export TOOLS="${TOOLS:-/home/user/tools/winapp}"
VER=$(node -p "require('$HERE/package.json').version")
OUT="${OUT:-$HERE/dist/linux-v$VER}"
if [ "${SKIP_TESTS:-}" != 1 ]; then
  for t in test-core test-ui; do node "$HERE/tools/$t.mjs"; done
  NODE_PATH="$TOOLS/node_modules" node "$HERE/tools/test-pmx.mjs"
  [ -e "$HERE/www/map" ] || ln -s "$WWW/map" "$HERE/www/map"; [ -e "$HERE/www/fonts" ] || ln -s "$WWW/css/fonts" "$HERE/www/fonts"
  xvfb-run -a node "$HERE/tools/test-desktop.mjs"
fi
STAGE="$(mktemp -d)"; trap 'rm -rf "$STAGE"' EXIT
mkdir -p "$STAGE/www"
cp "$HERE/main.js" "$HERE/preload.js" "$HERE/package.json" "$STAGE/"
cp -r "$HERE/lib" "$HERE/res" "$STAGE/"
cp "$HERE/www/index.html" "$HERE/www/mm.css" "$HERE/www/mm.js" "$STAGE/www/"
cp -rL "$WWW/map" "$STAGE/www/map"; cp -rL "$WWW/css/fonts" "$STAGE/www/fonts"
rm -rf "$OUT"; mkdir -p "$OUT"
STAGE="$STAGE" OUT="$OUT" VER="$VER" NAME='Stoic Ranger Map Manager' EXE=StoicRangerMaps ID=stoic-ranger-map-manager TITLE='Stoic Ranger Map Manager' \
  FOLDER='Stoic Ranger Map Manager' CFG='Stoic Ranger Map Manager' PARTS=StoicRangerMaps-linux-x64.tar.gz DBMODE=none ICON="$HERE/res/icon.png" \
  COMMENT='Offline maps and routes for SR Field Kit, into your Nextcloud folder' README="$HERE/README-linux.md" \
  bash "$ROOT/tools/linux/make-linux-pkg.sh"
