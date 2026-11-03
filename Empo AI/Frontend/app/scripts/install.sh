#!/usr/bin/env bash
set -euo pipefail

APP_DIR="$(cd "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")/.." && pwd)"
BIN_DIR="${HOME}/.local/bin"
DESKTOP_DIR="${HOME}/.local/share/applications"
ICON_DIR="${HOME}/.local/share/icons/hicolor/512x512/apps"

mkdir -p "$BIN_DIR" "$DESKTOP_DIR" "$ICON_DIR"
chmod +x "$APP_DIR/launch.sh"

ln -sfn "$APP_DIR/launch.sh" "$BIN_DIR/empo-app"
install -m 0644 "$APP_DIR/assets/icon.png" "$ICON_DIR/empo.png"

cat > "$DESKTOP_DIR/empo.desktop" <<EOF
[Desktop Entry]
Type=Application
Version=1.0
Name=Empo
GenericName=Study companion
Comment=Teacher-grounded study chat by Empirica
Exec=${BIN_DIR}/empo-app
Icon=empo
Terminal=false
Categories=Education;
StartupNotify=true
StartupWMClass=empo
Actions=Desktop;

[Desktop Action Desktop]
Name=Open desktop layout
Exec=${BIN_DIR}/empo-app --desktop
EOF

chmod 0644 "$DESKTOP_DIR/empo.desktop"
update-desktop-database "$DESKTOP_DIR" >/dev/null 2>&1 || true
gtk-update-icon-cache -f -t "${HOME}/.local/share/icons/hicolor" >/dev/null 2>&1 || true

printf 'Installed Empo.\n'
printf '  launcher entry: %s\n' "$DESKTOP_DIR/empo.desktop"
printf '  command:        empo-app\n'
printf 'Open Empo from your application launcher, or run: empo-app\n'
