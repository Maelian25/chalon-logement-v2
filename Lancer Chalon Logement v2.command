#!/bin/bash
set -euo pipefail

APP_DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$APP_DIR"

HOST="127.0.0.1"
TARGET_PORT="${PORT:-8780}"

for p in "$TARGET_PORT" 8781 8782 8783 8784 8785 8786 8787 8788 8789; do
  if curl -fsS "http://${HOST}:${p}/api/health" 2>/dev/null | grep -q "chalon-logement-v2"; then
    echo "Chalon Logement v2 tourne déjà sur http://${HOST}:${p}/"
    open "http://${HOST}:${p}/"
    exit 0
  fi
done

echo "Démarrage de Chalon Logement v2..."
(
  for _ in $(seq 1 30); do
    for p in "$TARGET_PORT" 8781 8782 8783 8784 8785 8786 8787 8788 8789; do
      if curl -fsS "http://${HOST}:${p}/api/health" 2>/dev/null | grep -q "chalon-logement-v2"; then
        open "http://${HOST}:${p}/"
        exit 0
      fi
    done
    sleep 0.2
  done
) &

exec python3 server.py
