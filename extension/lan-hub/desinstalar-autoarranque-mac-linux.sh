#!/usr/bin/env bash
if [ "$(uname)" = "Darwin" ]; then
  PLIST="$HOME/Library/LaunchAgents/dev.loopdesk.loopchat.plist"
  launchctl unload "$PLIST" 2>/dev/null || true
  rm -f "$PLIST"
else
  systemctl --user disable --now loop-chat.service 2>/dev/null || true
  rm -f "$HOME/.config/systemd/user/loop-chat.service" "$HOME/.config/autostart/loop-chat.desktop"
  pkill -f "loop-chat/loop-chat-hub.mjs" 2>/dev/null || true
fi
rm -rf "$HOME/.local/share/loop-chat"
echo "Autoarranque de Loop Chat eliminado. Tus datos siguen en ~/.loop-chat"
