#!/bin/bash
# Builds Stoic Ranger Shooting for Linux (x64): the same shell (main.js, preload.js) and page code as the Windows
# app, packed with Linux Electron 33.2.1. Needs in $TOOLS (default /home/user/tools/winapp):
#   npm i electron@33.2.1 @electron/packager@18   (+ electron-v33.2.1-linux-x64.zip in $LZIPDIR, SHA-256 checked)
# Runs the desktop test first (a failing test stops the build).
# Output: $OUT (default windows/dist/linux-vX.Y.Z): install.sh, uninstall.sh, StoicRanger-linux-x64.tar.gz.001…
# (20 MB parts), database.xlsx (empty, copied only where none exists) and README.md.
set -euo pipefail
HERE="$(cd "$(dirname "$0")/.." && pwd)"; ROOT="$(dirname "$HERE")"
export TOOLS="${TOOLS:-/home/user/tools/winapp}"
VER=$(node -p "require('$HERE/package.json').version")
OUT="${OUT:-$HERE/dist/linux-v$VER}"
[ "${SKIP_TESTS:-}" = 1 ] || xvfb-run -a node "$HERE/tools/test-desktop.mjs"
STAGE="$(mktemp -d)"; TPL="$(mktemp -d)"; trap 'rm -rf "$STAGE" "$TPL"' EXIT
cp "$HERE/main.js" "$HERE/preload.js" "$HERE/package.json" "$STAGE/"
cp -r "$HERE/res" "$STAGE/res"
cp -r "$ROOT/stoic-ranger/app/src/main/assets/www" "$STAGE/www"
rm -rf "$OUT"; mkdir -p "$OUT"
node "$HERE/tools/make-template.mjs" "$TPL/database.xlsx"
STAGE="$STAGE" OUT="$OUT" VER="$VER" NAME='Stoic Ranger' EXE=StoicRanger ID=stoic-ranger-shooting TITLE='Stoic Ranger Shooting' \
  FOLDER='Stoic Ranger' CFG='Stoic Ranger' PARTS=StoicRanger-linux-x64.tar.gz DBMODE=rw ICON="$HERE/res/icon.png" \
  COMMENT='Gun Database, Training Log and Shooting Drills with the shared database.xlsx' README="$HERE/README-linux.md" \
  TEMPLATE_DB="$TPL/database.xlsx" bash "$ROOT/tools/linux/make-linux-pkg.sh"
