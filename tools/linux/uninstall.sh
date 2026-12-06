#!/bin/bash
# __TITLE__ for Linux - uninstall. Removes the app folder, its menu entry and desktop shortcut.
# Your database.xlsx, maps, routes and the app's settings and data (~/.config/__CFG__) are not touched.
set -euo pipefail
DEST="$(cd "$(dirname "$0")" && pwd)"; ID='__ID__'; EXE='__EXE__'; TITLE='__TITLE__'; CFGNAME='__CFG__'
DATAHOME="${XDG_DATA_HOME:-$HOME/.local/share}"
if [ ! -f "$DEST/.sr-app" ] || [ "$(head -n1 "$DEST/.sr-app")" != "$ID" ]; then echo "This is not a $TITLE app folder." >&2; exit 1; fi
if pgrep -f -- "$DEST/$EXE" >/dev/null 2>&1; then
  echo "$TITLE is open. Close it (it saves its data when it closes); waiting up to 30 s ..."
  for i in $(seq 1 30); do pgrep -f -- "$DEST/$EXE" >/dev/null 2>&1 || break; sleep 1; done
  pgrep -f -- "$DEST/$EXE" >/dev/null 2>&1 && { echo "$TITLE is still open. Nothing was removed." >&2; exit 1; }
fi
DESK="$(xdg-user-dir DESKTOP 2>/dev/null || echo "$HOME/Desktop")"
rm -f "$DATAHOME/applications/$ID.desktop" "$DESK/$ID.desktop"
R="$DATAHOME/stoic-ranger/$ID.location"; [ -f "$R" ] && [ "$(head -n1 "$R")" = "$DEST" ] && rm -f "$R"
cd /; rm -rf -- "$DEST"
echo "$TITLE was removed. Your database.xlsx and the app data (${XDG_CONFIG_HOME:-$HOME/.config}/$CFGNAME) are unchanged."
