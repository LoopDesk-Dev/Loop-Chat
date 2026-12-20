# Loop Chat v2.0.2

Extensión de mensajería estilo Discord para Firefox y navegadores Chromium. Funciona de **dos formas** a elegir:

| Modo | Para qué | Qué hace falta |
|---|---|---|
| 🏠 **Red local (P2P)** | Hablar con gente de tu mismo Wi-Fi / oficina / clase, sin internet | Node.js + el agente de `lan-hub/` en cada PC |
| 🌐 **Servidor** | Hablar desde cualquier sitio por internet | Un servidor (`server/`); los usuarios solo pegan un código `LC1-...` |

📘 **Guía sin tecnicismos:** [GUIA-PARA-TODOS.md](GUIA-PARA-TODOS.md) · 🖥️ **Crear tu servidor:** [server/LEEME-SERVIDOR.md](server/LEEME-SERVIDOR.md)

## Estructura
```
Loop-Chat/
├── extension/   <- extensión MV3 (cargar en el navegador)
├── lan-hub/     <- agente/servidor (loop-chat-hub.mjs) + scripts de inicio y autoarranque
├── server/      <- Docker, Caddy (HTTPS), systemd y scripts para montar un servidor
├── web-app/     <- app web de demostración (sin cambios funcionales)
├── GUIA-PARA-TODOS.md
├── updates.xml / updates.json
└── README.md
```

## Arquitectura
```
Red local:  Navegador ─ws://127.0.0.1:3980─▶ Agente (tu PC) ◀═ TCP directo ═▶ Agente (otro PC) ◀─ Navegador
                                                  ▲ descubrimiento UDP (broadcast + multicast)
Servidor:   Navegador ─wss://chat.tudominio.com─▶ Servidor (loop-chat-hub.mjs --server) ◀─ Navegador
```

## Novedades 2.0.2
- **Avatares por defecto con animales** (pitón, armadillo, iguana, quagga, mofeta, mapache) sobre un color de fondo, solo para perfiles sin foto. No se pueden elegir como "icono rápido".
- **Banner con imagen o GIF animado** (se pide bajo demanda, no pesa en las listas de usuarios).
- Estado personalizado, indicador "escribiendo…", separadores de día, borradores por chat, `Ctrl+K`, color de acento, modo compacto y horas de silencio.
- Rediseño visual: animaciones, desenfoque, compositor, pantalla de bienvenida y tarjetas de ajustes.
- **Corrección importante:** el agente/servidor ahora recompone los mensajes WebSocket fragmentados (antes los mensajes grandes se perdían).

## Novedades 2.0.1
- Modo **Servidor** (internet) con clave, código de invitación, HTTPS y límites; guía paso a paso y "Probar mi conexión"; ajustes de privacidad, datos y copias.

## Publicar una versión
Sube `"version"` en `extension/manifest.json`, `updates.json` y `updates.xml`, crea el Release con la misma etiqueta y adjunta el ZIP de la extensión. **Importante:** la extensión compara su versión con el último Release de GitHub; si ahí hay una versión mayor avisará de "actualización disponible".

## Servidor rápido
```bash
node lan-hub/loop-chat-hub.mjs --server --key TU_CLAVE --public-url https://chat.midominio.com
```
Variables: `PORT`, `P2P_PORT`, `UDP_PORT`, `LOOP_PEERS`, `LOOP_NET_KEY`, `LOOP_DATA_DIR`, `LOOP_SERVER_KEY`, `LOOP_PUBLIC_URL`, `LOOP_TRUST_PROXY`, `LOOP_TLS_CERT`, `LOOP_TLS_KEY`.
