#!/usr/bin/env bash
# Server default for how long the Pi keeps messages: ./set-retention.sh 7d | 30d | 90d | never
# (Rooms can also carry their own setting, which the admin sets in SR_Comms › Einstellungen.)
set -euo pipefail
cd "$(dirname "$0")"
case "${1:-}" in 7d|30d|90d) LINE="    max_lifetime: $1";; never) LINE="";; *) echo "Use: $0 7d|30d|90d|never"; exit 1;; esac
sudo python3 - "$LINE" <<'PY'
import sys, re
p = 'data/synapse/homeserver.yaml'; s = open(p).read()
# replace whatever the policy holds now (a max_lifetime line or {} for "never")
s, n = re.subn(r'  default_policy:\n(    (max_lifetime: .*|\{\})\n)?', '  default_policy:\n' + (sys.argv[1] + '\n' if sys.argv[1] else '    {}\n'), s, count=1)
if n != 1: sys.exit('retention block not found in ' + p)
open(p, 'w').write(s)
PY
docker compose restart synapse
echo "Server default retention: ${1}"
