#!/usr/bin/env bash
# Removes a member for good: ./remove-user.sh anna   (asks for the admin login)
# The account is deactivated (all its devices logged out, it cannot log in again, the name stays blocked) and its
# messages are marked for erasure. Afterwards also stop sharing the Pi in Tailscale with that person.
set -euo pipefail
cd "$(dirname "$0")"
HS=${SRC_HS:-http://127.0.0.1:8008}   # tests use another port
[ -n "${1:-}" ] || { echo "Use: $0 <user name>"; exit 1; }
SNAME=$(sudo grep '^server_name:' data/synapse/homeserver.yaml | cut -d'"' -f2)
WHO="@$1:$SNAME"
read -rp "Remove $WHO for good? Type yes: " OK; [ "$OK" = yes ] || exit 1
read -rp "Admin user: " U; read -rsp "Password: " P; echo
TOK=$(curl -sf $HS/_matrix/client/v3/login -H 'Content-Type: application/json' \
  -d "$(python3 -c 'import json,sys; print(json.dumps({"type":"m.login.password","identifier":{"type":"m.id.user","user":sys.argv[1]},"password":sys.argv[2]}))' "$U" "$P")" \
  | python3 -c 'import sys,json; print(json.load(sys.stdin)["access_token"])')
curl -sf -X POST "$HS/_synapse/admin/v1/deactivate/$(python3 -c 'import urllib.parse,sys; print(urllib.parse.quote(sys.argv[1]))' "$WHO")" \
  -H "Authorization: Bearer $TOK" -d '{"erase": true}' >/dev/null && echo "$WHO removed."
curl -sf -X POST $HS/_matrix/client/v3/logout -H "Authorization: Bearer $TOK" >/dev/null
