#!/bin/bash
# Starts __TITLE__ (Linux). Chromium's sandbox needs either user namespaces or a root-owned chrome-sandbox helper;
# where the system allows neither (e.g. Ubuntu 24.04 without the helper set up) the app starts without that extra
# sandbox instead of not starting at all. It only shows its own pages; web links open in your browser.
HERE="$(cd "$(dirname "$(readlink -f "$0")")" && pwd)"
SB="$HERE/chrome-sandbox"; ARGS=()
if ! { [ -u "$SB" ] && [ "$(stat -c %u "$SB")" = 0 ]; }; then
  if [ "$(cat /proc/sys/kernel/apparmor_restrict_unprivileged_userns 2>/dev/null || echo 0)" = 1 ] || [ "$(cat /proc/sys/kernel/unprivileged_userns_clone 2>/dev/null || echo 1)" = 0 ]; then ARGS+=(--no-sandbox); fi
fi
exec "$HERE/__EXE__" "${ARGS[@]}" "$@"
