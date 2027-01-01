#!/usr/bin/env bash
#
# Start the INES Angular frontend (dev server).
# Installs npm dependencies automatically on the first run.
#
# Usage:
#   ./scripts/start_frontend.sh
#
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
APP_DIR="$REPO_ROOT/ines-ng"

if ! command -v npm >/dev/null 2>&1; then
  echo "npm not found. Install Node.js (>= 20) first." >&2
  exit 1
fi

cd "$APP_DIR"

if [ ! -d node_modules ]; then
  echo "Installing npm dependencies (first run)…"
  npm install
fi

echo "Starting INES on http://localhost:4200"
exec npm start
