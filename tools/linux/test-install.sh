#!/bin/bash
# Tests a built Linux package's install.sh / uninstall.sh in a throw-away home (terminal mode, answers piped in):
# fresh install, update in place, an existing database.xlsx is never overwritten, settings kept, uninstall keeps data.
# Usage: bash tools/linux/test-install.sh <release folder> <rw|ro|none> <exe>
set -uo pipefail
P="$1"; MODE="$2"; EXE="$3"; FAILS=0
ok() { if eval "$1"; then echo "PASS $2"; else echo "FAIL $2"; FAILS=$((FAILS+1)); fi; }
T="$(mktemp -d)"; H="$T/home"; mkdir -p "$H/Desktop" "$H/data" "$H/apps"
run() { env -i PATH="$PATH" HOME="$H" SR_INSTALL_UI=tty SR_INSTALL_SANDBOX=no bash "$P/install.sh" >"$T/out.txt" 2>&1; }
ID=$(grep -m1 "^TITLE=" "$P/install.sh" | sed "s/.*ID='\([^']*\)'.*/\1/"); CFGN=$(grep -m1 "CFGNAME=" "$P/install.sh" | sed "s/.*CFGNAME='\([^']*\)'.*/\1/")
FOLDER=$(grep -m1 "FOLDER=" "$P/install.sh" | sed "s/.*FOLDER='\([^']*\)'.*/\1/"); CF="$H/.config/$CFGN/config.json"; D="$H/apps/$FOLDER"
# 1. fresh install
case $MODE in rw) A="$H/apps
$H/data";; ro) cp "$P/../../../windows/dist/linux-v1.5.0/database.xlsx" "$H/data/database.xlsx" 2>/dev/null || echo x > "$H/data/database.xlsx"; A="$H/apps
$H/data/database.xlsx";; *) A="$H/apps";; esac
printf '%s\n' "$A" | run; ok '[ -x "$D/$EXE" ] && [ -x "$D/start.sh" ] && [ -x "$D/uninstall.sh" ]' "fresh install puts the app in $FOLDER"
ok '[ "$(stat -c %a "$D")" = 755 ]' 'the app folder is readable (755)'
ok '[ -f "$H/.local/share/applications/$ID.desktop" ] && [ -f "$H/Desktop/$ID.desktop" ] && grep -q "Exec=\"$D/start.sh\"" "$H/.local/share/applications/$ID.desktop"' 'menu entry and desktop shortcut'
case $MODE in
  rw) ok '[ -s "$H/data/database.xlsx" ] && grep -q "\"pending\": \"$H/data/database.xlsx\"" "$CF"' 'an empty database.xlsx is put in the chosen folder and set up for the app';;
  ro) ok 'grep -q "\"xlsx\": \"$H/data/database.xlsx\"" "$CF"' 'the chosen database.xlsx is set for the dashboard';;
esac
# 2. update: the settings are kept, an existing database.xlsx is not touched
[ -f "$CF" ] || { mkdir -p "$(dirname "$CF")"; echo '{}' > "$CF"; }
ELECTRON_RUN_AS_NODE=1 "$D/$EXE" -e 'const f=process.argv[1],fs=require("fs");const o=JSON.parse(fs.readFileSync(f,"utf8"));o.theme="dark";o.keepme=42;if(o.pending){o.xlsx=o.pending;o.pending="";}fs.writeFileSync(f,JSON.stringify(o))' "$CF"
[ -f "$H/data/database.xlsx" ] && echo "my data" >> "$H/data/database.xlsx"; SUM=$(sha256sum "$H/data/database.xlsx" 2>/dev/null | cut -c1-64)
echo "user file" > "$H/data/notes.txt"
case $MODE in rw|ro) A="y
y";; *) A="y";; esac
printf '%s\n' "$A" | run; ok '[ -x "$D/$EXE" ] && grep -q "^$ID" "$D/.sr-app"' 'update in place'
ok 'grep -q "\"keepme\": *42" "$CF" && grep -q "\"theme\": *\"dark\"" "$CF"' 'update keeps the settings'
[ "$MODE" = none ] || ok '[ "$(sha256sum "$H/data/database.xlsx" | cut -c1-64)" = "$SUM" ]' 'update never changes an existing database.xlsx'
if [ "$MODE" = rw ]; then   # choose the folder again: the existing file is used, not overwritten
  printf '%s\n' y n "$H/data" | run
  ok '[ "$(sha256sum "$H/data/database.xlsx" | cut -c1-64)" = "$SUM" ] && grep -q "Using the existing" "$T/out.txt"' 'picking a folder with a database.xlsx uses it (not overwritten)'
fi
# 3. a folder with other files is refused
mkdir -p "$H/other/$FOLDER"; echo x > "$H/other/$FOLDER/keep.txt"; rm -f "$H/.local/share/stoic-ranger/$ID.location"
case $MODE in rw) A="$H/other
y";; ro) A="$H/other
y";; *) A="$H/other";; esac
printf '%s\n' "$A" | run; ok '[ -f "$H/other/$FOLDER/keep.txt" ] && [ ! -e "$H/other/$FOLDER/$EXE" ] && grep -q "already holds other files" "$T/out.txt"' 'a folder holding other files is refused, nothing changed'
# 4. a damaged part is refused before anything changes
cp -r "$P" "$T/bad"; printf 'X' | dd of="$(ls "$T/bad"/*.001)" bs=1 seek=1000 conv=notrunc 2>/dev/null; P0="$P"; P="$T/bad"
printf 'y\ny\n' | run; ok 'grep -q "checksum differs" "$T/out.txt"' 'damaged parts are refused'; P="$P0"
# 5. uninstall keeps the data
env -i PATH="$PATH" HOME="$H" bash "$D/uninstall.sh" >"$T/out.txt" 2>&1
ok '[ ! -e "$D" ] && [ ! -f "$H/.local/share/applications/$ID.desktop" ] && [ ! -f "$H/Desktop/$ID.desktop" ]' 'uninstall removes the app and its shortcuts'
ok '[ -f "$CF" ] && [ -f "$H/data/notes.txt" ] && { [ "$MODE" = none ] || [ -f "$H/data/database.xlsx" ]; }' 'uninstall keeps settings and data'
rm -rf "$T"; [ $FAILS = 0 ] && echo "ALL PASSED" || echo "$FAILS FAILED"; exit $FAILS
