#!/bin/bash
# Installs the ServGo print relay as a per-user launchd agent (starts at login, restarts on crash).
# Usage: ./install.sh [port] [allowed-origins]
# Hub mode: SERVGO_URL=https://your-app SERVGO_HUB_TOKEN=sgph_... ./install.sh
set -euo pipefail

PORT="${1:-9312}"
ALLOWED_ORIGINS="${2:-}"
HUB_URL="${SERVGO_URL:-}"
HUB_TOKEN="${SERVGO_HUB_TOKEN:-}"
LABEL="app.servgo.print-relay"
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
INSTALL_DIR="$HOME/Library/Application Support/ServGoPrintRelay"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
LOG="$HOME/Library/Logs/servgo-print-relay.log"

NODE="$(command -v node || true)"
if [ -z "$NODE" ]; then
  echo "Node.js 18+ is required. Install it from https://nodejs.org and run this again." >&2
  exit 1
fi
MAJOR="$("$NODE" -p 'process.versions.node.split(".")[0]')"
if [ "$MAJOR" -lt 18 ]; then
  echo "Node.js 18+ is required (found $("$NODE" --version))." >&2
  exit 1
fi

mkdir -p "$INSTALL_DIR" "$HOME/Library/LaunchAgents" "$HOME/Library/Logs"
cp "$SCRIPT_DIR/../../server.mjs" "$INSTALL_DIR/server.mjs"

sed \
  -e "s|__LABEL__|$LABEL|g" \
  -e "s|__NODE__|$NODE|g" \
  -e "s|__SERVER__|$INSTALL_DIR/server.mjs|g" \
  -e "s|__PORT__|$PORT|g" \
  -e "s|__ORIGINS__|$ALLOWED_ORIGINS|g" \
  -e "s|__HUB_URL__|$HUB_URL|g" \
  -e "s|__HUB_TOKEN__|$HUB_TOKEN|g" \
  -e "s|__LOG__|$LOG|g" \
  "$SCRIPT_DIR/app.servgo.print-relay.plist" > "$PLIST"
chmod 600 "$PLIST"

launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
launchctl bootstrap "gui/$(id -u)" "$PLIST"
sleep 1

if curl -fsS "http://127.0.0.1:$PORT/health" >/dev/null 2>&1; then
  echo "ServGo print relay is running on http://127.0.0.1:$PORT"
  if [ -n "$HUB_TOKEN" ]; then echo "Hub mode is on. The hub should show as Online in ServGo shortly."; fi
else
  echo "Installed, but the relay did not answer yet. Check $LOG"
fi
