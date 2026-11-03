#!/usr/bin/env bash
set -euo pipefail

BIN_LINK="${HOME}/.local/bin/empo-app"
DESKTOP_FILE="${HOME}/.local/share/applications/empo.desktop"
ICON_FILE="${HOME}/.local/share/icons/hicolor/512x512/apps/empo.png"

rm -f "$BIN_LINK" "$DESKTOP_FILE" "$ICON_FILE"
update-desktop-database "${HOME}/.local/share/applications" >/dev/null 2>&1 || true
printf 'Empo launcher entry removed. The app folder was not deleted.\n'
