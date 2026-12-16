#!/usr/bin/env bash
# Starts a throwaway copy of the SR_Comms server (same compose file and config as on the Pi, Postgres + Synapse + ntfy)
# for the tests, on 127.0.0.1:18008 (Matrix) and 127.0.0.1:12586 (ntfy). Only differences: test ports, server name
# "stoicranger", relaxed rate limits (the tests register several users within seconds). No Tailscale needed.
#   comms/tools/test-server.sh up     → prints the export line for the tests (homeserver URL + registration secret)
#   comms/tools/test-server.sh down   → stops it and deletes its data
set -euo pipefail
SRC="$(cd "$(dirname "$0")/../server" && pwd)"
DIR="${SRC_TEST_DIR:-/tmp/sr-comms-test-server}"
if [ "${1:-up}" = down ]; then [ -d "$DIR" ] && (cd "$DIR" && docker compose down -v >/dev/null 2>&1 || true); sudo rm -rf "$DIR"; exit 0; fi
if [ ! -f "$DIR/.env" ]; then
  mkdir -p "$DIR/data/synapse" "$DIR/data/postgres" "$DIR/data/ntfy"
  cp "$SRC/docker-compose.yml" "$SRC/homeserver.sr-comms.yaml" "$SRC/make-config.py" "$DIR/"
  sed -i 's#"127.0.0.1:8008:8008"#"127.0.0.1:18008:8008"#; s#"127.0.0.1:2586:80"#"127.0.0.1:12586:80"#' "$DIR/docker-compose.yml"
  ( umask 077; printf 'POSTGRES_PASSWORD=%s\nNTFY_BASE_URL=http://127.0.0.1:12586\n' "$(openssl rand -hex 16)" > "$DIR/.env" )
  for i in 1 2 3; do   # the first generate sometimes leaves an empty folder
    docker run --rm -v "$DIR/data/synapse:/data" -e SYNAPSE_SERVER_NAME=stoicranger -e SYNAPSE_REPORT_STATS=no matrixdotorg/synapse:v1.167.0 generate >/dev/null
    sudo test -f "$DIR/data/synapse/homeserver.yaml" && break
  done
  printf 'rc_message: {per_second: 50, burst_count: 200}\nrc_registration: {per_second: 50, burst_count: 200}\nrc_login: {address: {per_second: 50, burst_count: 200}, account: {per_second: 50, burst_count: 200}, failed_attempts: {per_second: 50, burst_count: 200}}\nrc_joins: {local: {per_second: 50, burst_count: 200}}\nrc_invites: {per_room: {per_second: 50, burst_count: 200}, per_user: {per_second: 50, burst_count: 200}}\nrc_key_requests: {per_second: 50, burst_count: 200}\n' > "$DIR/test-limits.yaml"
  (cd "$DIR" && sudo python3 make-config.py data/synapse/homeserver.yaml "$(grep POSTGRES_PASSWORD .env | cut -d= -f2)" test-limits.yaml)
fi
(cd "$DIR" && docker compose up -d >/dev/null)
for i in $(seq 1 90); do curl -sf http://127.0.0.1:18008/health >/dev/null && break; sleep 2; done
curl -sf http://127.0.0.1:18008/health >/dev/null || { echo "Synapse did not start: (cd $DIR && docker compose logs synapse)" >&2; exit 1; }
echo "export SRC_TEST_HS=http://127.0.0.1:18008 SRC_TEST_NTFY=http://127.0.0.1:12586 SRC_TEST_SECRET='$(sudo grep '^registration_shared_secret' "$DIR/data/synapse/homeserver.yaml" | cut -d'"' -f2)'"
