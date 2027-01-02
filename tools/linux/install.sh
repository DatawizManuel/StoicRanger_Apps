#!/bin/bash
# __TITLE__ __VERSION__ for Linux (x64) - install a new copy or update an installed one. No root needed.
#  1. joins and checks the app parts next to this file (SHA-256),
#  2. asks where to install (an update offers the place it is installed now; a folder "__FOLDER__" is made there),
#  3. __DBSTEP__
#  4. installs, keeps your settings (~/.config/__CFG__) and adds a menu entry and a desktop shortcut.
# The app's data, your database.xlsx, maps and routes are never deleted or overwritten by this script.
# Run it in a terminal:  bash install.sh   (or in the file manager: right-click › Run as a program)
# Uses zenity (GNOME) or kdialog (KDE) windows when there is a desktop, otherwise asks in the terminal.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
TITLE='__TITLE__'; VERSION='__VERSION__'; SHA='__SHA256__'; ID='__ID__'; EXE='__EXE__'
PARTS='__PARTS__'; FOLDER='__FOLDER__'; CFGNAME='__CFG__'; DBMODE='__DBMODE__'; COMMENT='__COMMENT__'
CONF="${XDG_CONFIG_HOME:-$HOME/.config}/$CFGNAME"; CFGFILE="$CONF/config.json"
DATAHOME="${XDG_DATA_HOME:-$HOME/.local/share}"; RECORD="$DATAHOME/stoic-ranger/$ID.location"
TMP="$(mktemp -d "${TMPDIR:-/tmp}/$ID-install.XXXXXX")"; trap 'rm -rf "$TMP"' EXIT

# ---------- asking (desktop windows or terminal) ----------
UI=tty
if [ -n "${DISPLAY:-}${WAYLAND_DISPLAY:-}" ]; then
  if command -v zenity >/dev/null 2>&1; then UI=zenity; elif command -v kdialog >/dev/null 2>&1; then UI=kdialog; fi
fi
[ "${SR_INSTALL_UI:-}" = tty ] && UI=tty
if [ "$UI" = tty ] && [ ! -t 0 ] && [ "${SR_INSTALL_UI:-}" != tty ]; then echo "$TITLE: please run this in a terminal: bash \"$0\"" >&2; exit 1; fi
say()  { echo "$1"; }
info() { case $UI in zenity) zenity --info --title="$TITLE" --no-wrap --text="$1" 2>/dev/null || true;; kdialog) kdialog --title "$TITLE" --msgbox "$1" 2>/dev/null || true;; *) printf '\n%s\n' "$1";; esac; }
fail() { case $UI in zenity) zenity --error --title="$TITLE" --no-wrap --text="$1" 2>/dev/null || true;; kdialog) kdialog --title "$TITLE" --error "$1" 2>/dev/null || true;; esac; printf '\n%s\n' "$1" >&2; exit 1; }
# ask3 "question" -> prints yes / no / cancel
ask3() {
  case $UI in
    zenity) local r; r=$(zenity --question --title="$TITLE" --no-wrap --text="$1" --ok-label=Yes --cancel-label=No --extra-button=Cancel 2>/dev/null) && { echo yes; return; }
            [ "$r" = Cancel ] && echo cancel || echo no;;
    kdialog) local c=0; kdialog --title "$TITLE" --yesnocancel "$1" 2>/dev/null || c=$?; case $c in 0) echo yes;; 1) echo no;; *) echo cancel;; esac;;
    *) local a; printf '\n%s\n' "$1" >&2; read -r -p '[y]es / [n]o / [c]ancel: ' a; case "$a" in y*|Y*|j*|J*) echo yes;; n*|N*) echo no;; *) echo cancel;; esac;;
  esac
}
# pick_dir "text" start -> folder or empty
pick_dir() {
  case $UI in
    zenity) zenity --file-selection --directory --title="$1" --filename="$2/" 2>/dev/null || true;;
    kdialog) kdialog --title "$1" --getexistingdirectory "$2" 2>/dev/null || true;;
    *) local a; printf '\n%s\n' "$1" >&2; read -r -e -p "Folder [$2]: " a; a="${a:-$2}"; a="${a/#\~/$HOME}"
       if [ -n "$a" ]; then mkdir -p -- "$a" 2>/dev/null || true; [ -d "$a" ] && (cd "$a" && pwd); fi;;
  esac
}
# pick_xlsx "text" start -> existing .xlsx or empty
pick_xlsx() {
  case $UI in
    zenity) zenity --file-selection --title="$1" --filename="$2/" --file-filter='Excel workbook | *.xlsx' 2>/dev/null || true;;
    kdialog) kdialog --title "$1" --getopenfilename "$2" '*.xlsx' 2>/dev/null || true;;
    *) local a; printf '\n%s\n' "$1" >&2; read -r -e -p 'database.xlsx (empty = later): ' a; a="${a/#\~/$HOME}"; [ -n "$a" ] && [ -f "$a" ] && echo "$a" || true;;
  esac
}
# JSON is read and written with the app's own Electron in Node mode (no python/jq needed)
node_() { ELECTRON_RUN_AS_NODE=1 "$TMP/app/$EXE" "$@"; }
cfg_get() { CF="$1" K="$2" node_ -e 'try{const o=JSON.parse(require("fs").readFileSync(process.env.CF,"utf8").replace(/^﻿/,""));const v=process.env.K.split(".").reduce((a,k)=>a==null?a:a[k],o);if(v!=null&&v!=="")process.stdout.write(String(v))}catch(e){}'; }

say "$TITLE $VERSION - install or update"
# ---------- 1. the app parts ----------
ls "$HERE/$PARTS".* >/dev/null 2>&1 || fail "The app parts ($PARTS.001 ...) are missing next to install.sh."
cat "$HERE/$PARTS".* > "$TMP/app.tar.gz"
[ "$(sha256sum "$TMP/app.tar.gz" | cut -d' ' -f1)" = "$SHA" ] || fail "The app parts are incomplete or damaged (checksum differs). Copy the folder again. Nothing was changed."
mkdir "$TMP/app"; tar -xzf "$TMP/app.tar.gz" -C "$TMP/app"; rm -f "$TMP/app.tar.gz"
[ -x "$TMP/app/$EXE" ] || fail "The package is damaged ($EXE missing). Nothing was changed."

# ---------- 2. where to install ----------
ours() { [ -f "$1/.sr-app" ] && [ "$(head -n1 "$1/.sr-app")" = "$ID" ]; }
OLD=""; [ -f "$RECORD" ] && OLD="$(head -n1 "$RECORD")"
DEST=""
if [ -n "$OLD" ] && ours "$OLD"; then
  case $(ask3 "$TITLE is installed in
$OLD

Update it there?
(No = choose another folder)") in yes) DEST="$OLD";; cancel) fail "Cancelled. Nothing was changed.";; esac
fi
if [ -z "$DEST" ]; then
  mkdir -p "$HOME/.local/opt"
  PARENT="$(pick_dir "Where should $TITLE be installed? A folder \"$FOLDER\" is made inside the folder you choose." "$HOME/.local/opt")"
  [ -n "$PARENT" ] || fail "Cancelled. Nothing was changed."
  DEST="$PARENT/$FOLDER"
fi
if [ -e "$DEST" ] && ! ours "$DEST" && [ -n "$(ls -A "$DEST" 2>/dev/null)" ]; then
  fail "The folder $DEST already holds other files. Choose another place (nothing was changed)."
fi

# ---------- 3. database.xlsx ----------
DB=""; NEWDB=""
GUESS=()
for b in /datadisk/Claude/01_StoicRangerApps "$HOME/Claude/01_StoicRangerApps"; do GUESS+=("$b/01_SR Shooting/02_Data/pc-dashboard/03_registry"); done
GUESS+=("$HOME/Nextcloud/Stoic Ranger" "$HOME/Nextcloud" "$(xdg-user-dir DOCUMENTS 2>/dev/null || echo "$HOME/Documents")" "$HOME")
START=""; for g in "${GUESS[@]}"; do [ -d "$g" ] && { START="$g"; break; }; done
if [ "$DBMODE" = rw ]; then
  NCMODE="$(cfg_get "$CFGFILE" nc.mode)"; CUR="$(cfg_get "$CFGFILE" xlsx)"
  if [ "$NCMODE" = nextcloud ]; then say "The app syncs database.xlsx with your Nextcloud ($(cfg_get "$CFGFILE" nc.url)). That setting is kept."
  else
    if [ -n "$CUR" ] && [ -f "$CUR" ]; then
      case $(ask3 "The app works with
$CUR

Keep using this database.xlsx?
(No = choose another folder)") in yes) DB="$CUR";; cancel) fail "Cancelled. Nothing was changed.";; esac
    fi
    if [ -z "$DB" ]; then
      DIR="$(pick_dir "Where is your database.xlsx? Choose its folder (for the PC dashboard: pc-dashboard/03_registry). If there is none, an empty one is put there; an existing database.xlsx is never overwritten." "$START")"
      [ -n "$DIR" ] || fail "Cancelled. Nothing was changed."
      DB="$DIR/database.xlsx"
      if [ -e "$DB" ]; then say "Using the existing $DB (not changed)."; NEWDB=""; else NEWDB="$DB"; fi
    fi
  fi
elif [ "$DBMODE" = ro ]; then
  CUR="$(cfg_get "$CFGFILE" xlsx)"
  if [ -n "$CUR" ] && [ -f "$CUR" ]; then
    case $(ask3 "The dashboard shows
$CUR

Keep this database.xlsx?
(No = choose another one)") in yes) DB="$CUR";; cancel) fail "Cancelled. Nothing was changed.";; esac
  fi
  if [ -z "$DB" ]; then
    SR="$(cfg_get "${XDG_CONFIG_HOME:-$HOME/.config}/Stoic Ranger/config.json" xlsx)"
    if [ -n "$SR" ] && [ -f "$SR" ]; then
      case $(ask3 "Stoic Ranger Shooting uses
$SR

Show this database.xlsx in the dashboard?
(No = choose another one)") in yes) DB="$SR";; cancel) fail "Cancelled. Nothing was changed.";; esac
    fi
  fi
  if [ -z "$DB" ]; then
    DB="$(pick_xlsx "Which database.xlsx should the dashboard show? (It is only read, never changed. Cancel = choose later in the app.)" "$START")"
    [ -n "$DB" ] && say "database.xlsx: $DB" || say "No database.xlsx chosen: the dashboard asks for it at the first start."
  fi
fi

# ---------- 4. install ----------
if [ -d "$DEST" ] && pgrep -f -- "$DEST/$EXE" >/dev/null 2>&1; then
  info "$TITLE is open. Please close it now (it saves its data when it closes), then press OK."
  for i in $(seq 1 30); do pgrep -f -- "$DEST/$EXE" >/dev/null 2>&1 || break; sleep 1; done
  pgrep -f -- "$DEST/$EXE" >/dev/null 2>&1 && fail "$TITLE is still open. Close it and run install.sh again (nothing was changed)."
fi
if [ "$DBMODE" = rw ] && [ -n "${NEWDB:-}" ]; then
  [ -e "$NEWDB" ] || cp "$HERE/database.xlsx" "$NEWDB"; say "New empty database.xlsx: $NEWDB"
fi
mkdir -p "$(dirname "$DEST")"
NEW="$DEST.sr-new"; rm -rf "$NEW"; mv "$TMP/app" "$NEW"
cp "$HERE/uninstall.sh" "$NEW/uninstall.sh"; chmod +x "$NEW/uninstall.sh" "$NEW/start.sh"
printf '%s\n%s\n' "$ID" "$VERSION" > "$NEW/.sr-app"
if ours "$DEST"; then rm -rf "$DEST"; elif [ -d "$DEST" ]; then rmdir "$DEST"; fi      # only an app folder of ours (or an empty one)
mv "$NEW" "$DEST"; chmod 755 "$DEST"

# settings: only the keys this installer owns are set, everything else in config.json is kept
if [ -n "$DB" ]; then
  mkdir -p "$CONF"
  CF="$CFGFILE" DB="$DB" MODE="$DBMODE" ELECTRON_RUN_AS_NODE=1 "$DEST/$EXE" -e '
    const fs=require("fs"),f=process.env.CF;let o={};try{o=JSON.parse(fs.readFileSync(f,"utf8").replace(/^﻿/,""))||{}}catch(e){}
    if(process.env.MODE==="rw"){ if(o.xlsx!==process.env.DB) o.pending=process.env.DB; }   // the app links it at its next start (and merges, nothing lost)
    else o.xlsx=process.env.DB;
    fs.writeFileSync(f+".tmp",JSON.stringify(o,null,1));fs.renameSync(f+".tmp",f);'
fi
mkdir -p "$(dirname "$RECORD")"; echo "$DEST" > "$RECORD"

# menu entry + desktop shortcut
APPS="$DATAHOME/applications"; mkdir -p "$APPS"
ENTRY="[Desktop Entry]
Type=Application
Version=1.0
Name=$TITLE
Comment=$COMMENT
Exec=\"$DEST/start.sh\"
Path=$DEST
Icon=$DEST/icon.png
Terminal=false
Categories=Utility;
StartupWMClass=$FOLDER
X-StoicRanger-Version=$VERSION"
printf '%s\n' "$ENTRY" > "$APPS/$ID.desktop"; chmod +x "$APPS/$ID.desktop"
DESK="$(xdg-user-dir DESKTOP 2>/dev/null || echo "$HOME/Desktop")"
if [ -d "$DESK" ] && [ "$DESK" != "$HOME" ]; then
  printf '%s\n' "$ENTRY" > "$DESK/$ID.desktop"; chmod +x "$DESK/$ID.desktop"
  gio set "$DESK/$ID.desktop" metadata::trusted true 2>/dev/null || true
fi
command -v update-desktop-database >/dev/null 2>&1 && update-desktop-database -q "$APPS" 2>/dev/null || true

# Chromium's sandbox: works by itself where the system allows user namespaces; otherwise (e.g. Ubuntu 24.04) the
# small helper chrome-sandbox has to belong to root. Offered, never required: without it the app starts without that
# extra sandbox (it only shows its own pages and opens web links in your browser).
SB="$DEST/chrome-sandbox"
if [ "$(cat /proc/sys/kernel/apparmor_restrict_unprivileged_userns 2>/dev/null || echo 0)" = 1 ] || [ "$(cat /proc/sys/kernel/unprivileged_userns_clone 2>/dev/null || echo 1)" = 0 ]; then
  if [ "${SR_INSTALL_SANDBOX:-ask}" != no ] && { command -v pkexec >/dev/null 2>&1 || command -v sudo >/dev/null 2>&1; }; then
    if [ "$(ask3 "Optional: set up Chromium's sandbox helper for extra protection? This needs your admin password once (it makes chrome-sandbox in the app folder belong to root). Without it the app works as well.")" = yes ]; then
      if [ "$UI" != tty ] && command -v pkexec >/dev/null 2>&1; then pkexec /bin/sh -c "chown root:root '$SB' && chmod 4755 '$SB'" || say "Sandbox helper not set up (the app works without it)."
      else sudo /bin/sh -c "chown root:root '$SB' && chmod 4755 '$SB'" || say "Sandbox helper not set up (the app works without it)."; fi
    fi
  fi
fi

info "$TITLE $VERSION is installed in
$DEST

Start it from the applications menu or the desktop shortcut \"$TITLE\".${DB:+

database.xlsx:
$DB}

Uninstall: $DEST/uninstall.sh (your data stays)."
