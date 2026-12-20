# Crear tu propio servidor de Loop Chat (guía para todos)

> Esto solo lo hace **una persona** (el administrador). El resto de usuarios únicamente pegan un código en la extensión y ya está.

## ¿Qué es un servidor y para qué lo quiero?
Es un ordenador que está **siempre encendido** y conectado a internet. Todos los usuarios se conectan a él, como cuando llamas a una centralita. Así podéis hablar aunque cada uno esté en una ciudad distinta.

Si todos estáis en el mismo Wi-Fi no necesitas esto: usa el modo **Red local**.

## Qué necesitas
1. Un ordenador siempre encendido. Lo más cómodo es **alquilar un VPS** (un mini-ordenador en internet). El más barato sirve (unos 3-5 € al mes). Vale cualquiera con Linux (Ubuntu o Debian).
2. (Recomendado) Un **dominio** (ej. `chat.midominio.com`) apuntando a la IP del VPS. Con dominio tendrás conexión cifrada (HTTPS).

## Camino A — Docker + HTTPS automático (el más fácil y seguro)
En el VPS, con Docker instalado:
```bash
# 1) Sube esta carpeta (la extensión entera o el repositorio) al servidor
cd loop-chat/server
cp .env.example .env
nano .env            # pon tu dominio y una clave larga
docker compose up -d
```
Listo. Mira el código de invitación:
```bash
docker compose logs loopchat | grep LC1-
```
Pásale ese código a tus amigos (WhatsApp, correo...). En la extensión: **Ajustes › Conexión y Red › Servidor › Usar código**.

## Camino B — Sin Docker (Node.js directo)
```bash
# Instala Node.js 18 o superior (https://nodejs.org)
node lan-hub/loop-chat-hub.mjs --server --key TU_CLAVE_LARGA --public-url https://chat.midominio.com
```
Para que arranque solo y se reinicie si falla, usa `loop-chat-server.service` (systemd; instrucciones dentro del archivo).
Para HTTPS delante, instala Caddy y usa el `Caddyfile` de esta carpeta (cambiando `loopchat:3980` por `localhost:3980`).

## Camino C — Probar rápido en un PC de casa / Raspberry
Ejecuta `iniciar-servidor-linux-mac.sh` o `iniciar-servidor-windows.bat`. Para que te lleguen amigos desde fuera de casa tendrás que **abrir el puerto 3980** en el router (reenvío de puertos) hacia ese ordenador. Si no sabes hacerlo, mejor un VPS.

## Seguridad: lo importante
- **Pon siempre una clave** (`--key`). Sin clave, cualquiera que sepa la dirección entra.
- **Usa HTTPS** (Caddy/dominio). Sin HTTPS la clave y los mensajes viajan sin cifrar por internet.
- Las IPs de los usuarios **no** se envían a los demás usuarios.
- El servidor guarda mensajes, perfiles y foros en su carpeta de datos (`~/.loop-chat` o el volumen `/data`). Haz copia de esa carpeta de vez en cuando.
- Protecciones incluidas: límite de conexiones por IP, límite de mensajes por segundo, mensajes de tamaño limitado y solo acepta conexiones de la extensión (no de páginas web cualquiera).

## Variables útiles
| Variable | Para qué sirve |
|---|---|
| `LOOP_SERVER_KEY` / `--key` | Clave de acceso |
| `LOOP_PUBLIC_URL` / `--public-url` | Dirección que se mete en el código de invitación |
| `PORT` | Puerto (por defecto 3980) |
| `LOOP_TRUST_PROXY=1` | Úsalo si hay Caddy/Nginx delante (para ver la IP real de cada usuario) |
| `LOOP_TLS_CERT` + `LOOP_TLS_KEY` | HTTPS directo sin Caddy (rutas de tus certificados) |
| `LOOP_DATA_DIR` | Dónde se guardan los datos |
| `LOOP_MAX_CONN_PER_IP` | Conexiones simultáneas por IP (25 por defecto) |

## Comprobar que funciona
Abre en el navegador `https://chat.midominio.com/api/system-info`. Debe mostrar algo como `{"mode":"server",...}`.
