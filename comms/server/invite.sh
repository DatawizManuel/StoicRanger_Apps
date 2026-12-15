#!/usr/bin/env bash
# Makes a one-time invite code (valid 7 days) without the app: ./invite.sh   (asks for the admin password)
set -euo pipefail
HS=${SRC_HS:-http://127.0.0.1:8008}   # tests use another port
read -rp "Admin user: " U; read -rsp "Password: " P; echo
TOK=$(curl -sf $HS/_matrix/client/v3/login -H 'Content-Type: application/json' \
  -d "$(python3 -c 'import json,sys; print(json.dumps({"type":"m.login.password","identifier":{"type":"m.id.user","user":sys.argv[1]},"password":sys.argv[2]}))' "$U" "$P")" \
  | python3 -c 'import sys,json; print(json.load(sys.stdin)["access_token"])')
EXP=$(( ($(date +%s) + 7*86400) * 1000 ))
curl -sf -X POST $HS/_synapse/admin/v1/registration_tokens/new -H "Authorization: Bearer $TOK" \
  -d "{\"uses_allowed\":1,\"expiry_time\":$EXP}" | python3 -c 'import sys,json; print("Invite code:", json.load(sys.stdin)["token"])'
curl -sf -X POST $HS/_matrix/client/v3/logout -H "Authorization: Bearer $TOK" >/dev/null
