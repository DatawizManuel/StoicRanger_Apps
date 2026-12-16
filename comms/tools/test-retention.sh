#!/usr/bin/env bash
# Tests the config edit of server/set-retention.sh on a copy of the SR_Comms retention block (every switch, also back
# from "never"), checking that the result is valid YAML with the right value.
set -euo pipefail
cd "$(dirname "$0")/.."
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
printf 'server_name: "x"\n' > "$T/homeserver.yaml"; sed -n '/^retention:/,/^[a-z]/p' server/homeserver.sr-comms.yaml | sed '$d' >> "$T/homeserver.yaml"
sed -n '/^sudo python3/,/^PY/p' server/set-retention.sh | sed '1d;$d' | sed "s#'data/synapse/homeserver.yaml'#'$T/homeserver.yaml'#" > "$T/ret.py"
for v in 7d never 90d never never 30d 7d; do
  python3 "$T/ret.py" "$([ $v = never ] && echo '' || echo "    max_lifetime: $v")"
  got=$(python3 -c "import yaml,sys; p=yaml.safe_load(open(sys.argv[1]))['retention']['default_policy']; print(p.get('max_lifetime','never') if p else 'never')" "$T/homeserver.yaml")
  [ "$got" = "$v" ] && echo "ok   retention $v" || { echo "FAIL retention $v (got $got)"; exit 1; }
done
