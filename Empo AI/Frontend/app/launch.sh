#!/usr/bin/env bash
set -euo pipefail

APP_DIR="$(cd "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")" && pwd)"
cd "$APP_DIR"

for candidate in electron44 electron43 electron41 electron; do
  if command -v "$candidate" >/dev/null 2>&1; then
    exec "$candidate" --class=Empo "$APP_DIR" "$@"
  fi
done

printf 'Empo: Electron was not found. Install electron44 or run the HTML with a browser.\n' >&2
exit 1
