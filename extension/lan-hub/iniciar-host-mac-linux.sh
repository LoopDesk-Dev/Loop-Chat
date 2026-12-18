#!/usr/bin/env bash
set -e
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

echo "========================================================"
echo "         LOOP CHAT - INICIAR MODO HOST (RED LOCAL)      "
echo "========================================================"
echo ""

if ! command -v node >/dev/null 2>&1; then
  echo "[!] No tienes Node.js instalado en este equipo."
  echo "    Instala Node.js LTS desde https://nodejs.org y vuelve a ejecutar este archivo."
  exit 1
fi

echo "Iniciando servidor local de Loop Chat..."
echo "No cierres esta ventana mientras quieras hacer de Host."
echo ""
node "$DIR/loop-chat-hub.mjs"
