#!/usr/bin/env bash
set -e
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
NODE_BIN="$(command -v node || true)"
if [ -z "$NODE_BIN" ]; then
  echo "[!] Instala primero Node.js LTS (18+) desde https://nodejs.org y repite este paso."
  exit 1
fi

DEST="$HOME/.local/share/loop-chat"
mkdir -p "$DEST"
cp "$DIR/loop-chat-hub.mjs" "$DEST/loop-chat-hub.mjs"

if [ "$(uname)" = "Darwin" ]; then
  PLIST="$HOME/Library/LaunchAgents/dev.loopdesk.loopchat.plist"
  mkdir -p "$HOME/Library/LaunchAgents"
  cat > "$PLIST" <<PLISTEOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>dev.loopdesk.loopchat</string>
  <key>ProgramArguments</key><array><string>$NODE_BIN</string><string>$DEST/loop-chat-hub.mjs</string></array>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
</dict></plist>
PLISTEOF
  launchctl unload "$PLIST" 2>/dev/null || true
  launchctl load "$PLIST"
  echo "Listo. El agente de Loop Chat arrancara solo al iniciar sesion (launchd)."
  echo "Si macOS pregunta por conexiones entrantes, pulsa Permitir."
else
  if command -v systemctl >/dev/null 2>&1 && systemctl --user status >/dev/null 2>&1; then
    UNIT_DIR="$HOME/.config/systemd/user"
    mkdir -p "$UNIT_DIR"
    cat > "$UNIT_DIR/loop-chat.service" <<UNITEOF
[Unit]
Description=Loop Chat - Agente P2P
After=network-online.target

[Service]
ExecStart=$NODE_BIN $DEST/loop-chat-hub.mjs
Restart=always
RestartSec=3

[Install]
WantedBy=default.target
UNITEOF
    systemctl --user daemon-reload
    systemctl --user enable --now loop-chat.service
    echo "Listo. El agente de Loop Chat arrancara solo al iniciar sesion (systemd --user)."
    echo "Estado:  systemctl --user status loop-chat"
  else
    mkdir -p "$HOME/.config/autostart"
    cat > "$HOME/.config/autostart/loop-chat.desktop" <<DESKEOF
[Desktop Entry]
Type=Application
Name=Loop Chat (agente P2P)
Exec=$NODE_BIN $DEST/loop-chat-hub.mjs
X-GNOME-Autostart-enabled=true
DESKEOF
    nohup "$NODE_BIN" "$DEST/loop-chat-hub.mjs" >/dev/null 2>&1 &
    echo "Listo. Autoarranque instalado (XDG autostart) y agente iniciado."
  fi
  echo "Si usas firewall (ufw): sudo ufw allow 41235/tcp && sudo ufw allow 41234/udp"
fi
