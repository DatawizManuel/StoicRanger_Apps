#!/usr/bin/env bash
# SR_Comms: all tests before a release (Stoic Ranger standard: every test must pass).
#   comms/tools/test-all.sh          (needs Docker for the throwaway server)
set -euo pipefail
cd "$(dirname "$0")/.."
echo "== shell scripts"; for f in server/*.sh tools/*.sh; do bash -n "$f"; done; python3 -m py_compile server/make-config.py; echo ok
echo "== retention script"; tools/test-retention.sh | tail -1
echo "== passcode lock (JVM)"; tools/test-lock.sh 2>/dev/null | tail -1
echo "== bridge contract"; node tools/test-bridge.mjs | tail -1
echo "== mesh codec + crypto (Meshtastic .proto cross-check)"; tools/test-mesh-proto.sh | tail -1
echo "== test server"; eval "$(tools/test-server.sh up 2>/dev/null)"
echo "== end-to-end"; node tools/test-e2e.mjs | tail -1
