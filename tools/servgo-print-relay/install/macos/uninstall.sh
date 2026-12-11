#!/bin/bash
set -uo pipefail

LABEL="app.servgo.print-relay"
launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
rm -f "$HOME/Library/LaunchAgents/$LABEL.plist"
rm -rf "$HOME/Library/Application Support/ServGoPrintRelay"
echo "ServGo print relay removed."
