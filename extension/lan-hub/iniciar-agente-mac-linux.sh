#!/usr/bin/env bash
set -e
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

echo "========================================================"
echo "     LOOP CHAT v2.0.2 - AGENTE P2P DE ESTE ORDENADOR"
echo "========================================================"
echo ""

if ! command -v node >/dev/null 2>&1; then
  echo "[!] No tienes Node.js instalado en este equipo."
  echo "    Instala Node.js LTS (18 o superior) desde https://nodejs.org y vuelve a ejecutar este archivo."
  exit 1
fi

echo "Cada PC de la red ejecuta su propio agente y todos se conectan entre si"
echo "directamente (P2P). Deja esta ventana abierta o instala el autoarranque."
echo ""
exec node "$DIR/loop-chat-hub.mjs" "$@"
