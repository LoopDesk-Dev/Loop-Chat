#!/usr/bin/env bash
# Arranque rápido del servidor para probar (en una Raspberry, un PC de casa o un VPS).
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
if ! command -v node >/dev/null 2>&1; then
  echo "[!] Instala Node.js 18+ (https://nodejs.org) y vuelve a ejecutar esto."
  exit 1
fi
read -r -p "Clave de acceso para tus usuarios (Enter = sin clave, NO recomendado): " KEY
read -r -p "Dirección pública (ej. https://chat.midominio.com o http://MI_IP:3980) [Enter = la pongo luego]: " URL
ARGS=(--server)
[ -n "$KEY" ] && ARGS+=(--key "$KEY")
[ -n "$URL" ] && ARGS+=(--public-url "$URL")
exec node "$DIR/../lan-hub/loop-chat-hub.mjs" "${ARGS[@]}"
