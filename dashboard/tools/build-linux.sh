#!/bin/bash
# Builds Stoic Ranger Dashboard for Linux (x64): same code as the Windows app, packed with Linux Electron 33.2.1.
# Needs in $TOOLS (default /home/user/tools/winapp): npm i electron@33.2.1 @electron/packager@18
#   (+ electron-v33.2.1-linux-x64.zip in $LZIPDIR, SHA-256 checked). Runs the tests first.
# Output: $OUT (default dashboard/dist/linux-vX.Y.Z): install.sh, uninstall.sh, SRDashboard-linux-x64.tar.gz.001…, README.md.
set -euo pipefail
HERE="$(cd "$(dirname "$0")/.." && pwd)"; ROOT="$(dirname "$HERE")"
export TOOLS="${TOOLS:-/home/user/tools/winapp}"
VER=$(node -p "require('$HERE/package.json').version")
OUT="${OUT:-$HERE/dist/linux-v$VER}"
if [ "${SKIP_TESTS:-}" != 1 ]; then node "$HERE/tools/test-data.mjs"; xvfb-run -a node "$HERE/tools/test-desktop.mjs"; node "$HERE/tools/test-lock.mjs"; xvfb-run -a node "$HERE/tools/test-lock-ui.mjs"; fi
STAGE="$(mktemp -d)"; trap 'rm -rf "$STAGE"' EXIT
cp "$HERE/main.js" "$HERE/preload.js" "$HERE/applock.js" "$HERE/lockcore.js" "$HERE/package.json" "$STAGE/"
cp -r "$HERE/res" "$HERE/www" "$STAGE/"
rm -rf "$OUT"; mkdir -p "$OUT"
STAGE="$STAGE" OUT="$OUT" VER="$VER" NAME='Stoic Ranger Dashboard' EXE=SRDashboard ID=stoic-ranger-dashboard TITLE='Stoic Ranger Dashboard' \
  FOLDER='Stoic Ranger Dashboard' CFG='Stoic Ranger Dashboard' PARTS=SRDashboard-linux-x64.tar.gz DBMODE=ro ICON="$HERE/res/icon.png" \
  COMMENT='Read-only overview of all Stoic Ranger apps from database.xlsx' README="$HERE/README-linux.md" \
  bash "$ROOT/tools/linux/make-linux-pkg.sh"
