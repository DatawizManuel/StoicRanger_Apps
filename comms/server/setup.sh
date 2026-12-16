#!/usr/bin/env bash
# One-time setup of the SR_Comms server on the Raspberry Pi (Pi OS 64-bit, Docker + Tailscale installed).
# Run in this folder:  ./setup.sh
# Makes all secrets on the Pi itself (./.env, ./data); nothing secret is printed except what you type.
set -euo pipefail
cd "$(dirname "$0")"
command -v docker >/dev/null || { echo "Docker is missing: curl -fsSL https://get.docker.com | sh"; exit 1; }
command -v tailscale >/dev/null || { echo "Tailscale is missing (it is already on the TAK Pi: tailscale status)"; exit 1; }
[ -f .env ] && { echo ".env exists: setup already done. To start again: ./setup.sh --reset (deletes ALL server data)"; [ "${1:-}" = "--reset" ] || exit 1; docker compose down; sudo rm -rf data .env; }

TS_NAME=$(tailscale status --json | python3 -c 'import sys,json; print(json.load(sys.stdin)["Self"]["DNSName"].rstrip("."))')
[ -n "$TS_NAME" ] || { echo "Could not read the Tailscale name. Turn on MagicDNS and HTTPS in the Tailscale admin console."; exit 1; }
# HTTPS ports on the tailnet. Not 443/8443: OpenTAKServer's nginx already uses them on the same Pi.
MX_PORT=${MX_PORT:-9443}; NTFY_PORT=${NTFY_PORT:-9444}
for p in $MX_PORT $NTFY_PORT 8008 2586; do ss -ltn | awk '{print $4}' | grep -q ":$p\$" && { echo "Port $p is already in use on this Pi. Choose others: MX_PORT=… NTFY_PORT=… ./setup.sh"; exit 1; }; done
read -rp "Server name for user ids (@name:SERVER), cannot be changed later [stoicranger]: " SNAME; SNAME=${SNAME:-stoicranger}

umask 077
cat > .env <<ENV
POSTGRES_PASSWORD=$(openssl rand -hex 24)
NTFY_BASE_URL=https://$TS_NAME:$NTFY_PORT
MX_PORT=$MX_PORT
NTFY_PORT=$NTFY_PORT
ENV
mkdir -p data/synapse data/postgres data/ntfy

docker run --rm -v "$PWD/data/synapse:/data" -e SYNAPSE_SERVER_NAME="$SNAME" -e SYNAPSE_REPORT_STATS=no \
  matrixdotorg/synapse:v1.167.0 generate
# Postgres instead of SQLite, drop the default listener (federation), append the SR_Comms settings
PGPW=$(grep POSTGRES_PASSWORD .env | cut -d= -f2)
sudo python3 make-config.py data/synapse/homeserver.yaml "$PGPW"
docker compose up -d
echo "Waiting for the server…"; for i in $(seq 1 60); do curl -sf http://127.0.0.1:8008/health >/dev/null && break; sleep 2; done
curl -sf http://127.0.0.1:8008/health >/dev/null || { echo "Synapse did not start: docker compose logs synapse"; exit 1; }

# HTTPS inside the tailnet only (valid certificate for $TS_NAME): Matrix on $MX_PORT, ntfy on $NTFY_PORT
sudo tailscale serve --bg --https=$MX_PORT http://127.0.0.1:8008
sudo tailscale serve --bg --https=$NTFY_PORT http://127.0.0.1:2586

echo; echo "Create YOUR admin account now (choose a strong password, it is not stored here):"
ADMIN=""; while [ -z "$ADMIN" ]; do read -rp "Admin user name (lower case, e.g. your first name): " ADMIN; done
docker compose exec synapse register_new_matrix_user -u "$ADMIN" -a -c /data/homeserver.yaml http://localhost:8008
echo
echo "Done. In SR_Comms use the server address:  https://$TS_NAME:$MX_PORT"
echo "Push server for the ntfy app:              https://$TS_NAME:$NTFY_PORT"
echo "Your user id:                              @$ADMIN:$SNAME"
