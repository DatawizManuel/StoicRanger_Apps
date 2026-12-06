#!/bin/bash
# Shared Linux packaging for the Stoic Ranger desktop apps (called by <app>/tools/build-linux.sh).
# Packs the staged app with Electron 33.2.1 for linux-x64 (zip SHA-256 checked), adds start.sh + icon, and writes the
# release folder: install.sh, uninstall.sh, <PARTS>.001… (tar.gz in 20 MB parts, like the Windows packages),
# optional database.xlsx (empty, copied only where none exists) and README.md.
# Needs: STAGE OUT NAME EXE ID TITLE FOLDER CFG PARTS DBMODE(rw|ro|none) COMMENT ICON README VER; optional TEMPLATE_DB.
set -euo pipefail
L="$(cd "$(dirname "$0")" && pwd)"
TOOLS="${TOOLS:-/home/user/tools/winapp}"; LZIPDIR="${LZIPDIR:-$HOME/.cache/electron/linux}"
echo "3b66a507ece29684a105b0f9609db50c88235333ddad696d01eefebefd4b1aab  $LZIPDIR/electron-v33.2.1-linux-x64.zip" | sha256sum -c -
PACK="$(mktemp -d)"; trap 'rm -rf "$PACK"' EXIT
NODE_PATH="$TOOLS/node_modules" node "$L/pack-linux.js" "$STAGE" "$PACK" "$LZIPDIR" "$EXE" "$NAME"
APP="$PACK/$NAME-linux-x64"
ls "$APP/locales" | grep -v -E '^(en-US|en-GB|de)\.pak$' | sed "s#^#$APP/locales/#" | tr '\n' '\0' | xargs -0 rm -f
cp "$ICON" "$APP/icon.png"
sed "s|__EXE__|$EXE|g; s|__TITLE__|$TITLE|g" "$L/start.sh" > "$APP/start.sh"; chmod 755 "$APP/start.sh" "$APP/$EXE"
chmod 755 "$APP/chrome-sandbox" 2>/dev/null || true          # never SUID inside the package; install.sh offers that
mkdir -p "$OUT"
(cd "$APP" && tar --owner=0 --group=0 --numeric-owner --sort=name -czf "$OUT/app.tar.gz" .)
SHA=$(sha256sum "$OUT/app.tar.gz" | cut -d' ' -f1)
(cd "$OUT" && split -b 20m -d -a 3 --numeric-suffixes=1 app.tar.gz "$PARTS." && rm app.tar.gz)
sub() { sed "s|__TITLE__|$TITLE|g; s|__VERSION__|$VER|g; s|__SHA256__|$SHA|g; s|__ID__|$ID|g; s|__EXE__|$EXE|g; s|__PARTS__|$PARTS|g; s|__FOLDER__|$FOLDER|g; s|__CFG__|$CFG|g; s|__DBMODE__|$DBMODE|g; s|__COMMENT__|$COMMENT|g; s|__DBSTEP__|$DBSTEP|g" "$1"; }
case "$DBMODE" in
  rw) DBSTEP='asks where database.xlsx is (an update offers the file the app uses now). If the folder you pick has none, the empty one from this package is copied there; an existing database.xlsx is never overwritten.';;
  ro) DBSTEP='asks which database.xlsx to show (offers the one the dashboard or SR Shooting already uses). The dashboard only READS it.';;
  *)  DBSTEP='(no database.xlsx: this app works with its maps folder, chosen in the app).';;
esac
sub "$L/install.sh" > "$OUT/install.sh"; sub "$L/uninstall.sh" > "$OUT/uninstall.sh"; chmod 755 "$OUT/install.sh" "$OUT/uninstall.sh"
[ -n "${TEMPLATE_DB:-}" ] && cp "$TEMPLATE_DB" "$OUT/database.xlsx"
cp "$README" "$OUT/README.md"
echo "$OUT  app.tar.gz sha256 $SHA"; ls -la "$OUT"
