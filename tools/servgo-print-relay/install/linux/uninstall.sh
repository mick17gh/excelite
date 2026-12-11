#!/bin/bash
set -uo pipefail

systemctl --user disable --now servgo-print-relay.service 2>/dev/null || true
rm -f "$HOME/.config/systemd/user/servgo-print-relay.service"
systemctl --user daemon-reload 2>/dev/null || true
rm -rf "$HOME/.local/share/servgo-print-relay"
echo "ServGo print relay removed."
