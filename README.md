# Loop Chat v1.2.1

Extensión flotante estilo Discord para chat grupal en red local, amigos, equipos, mini-grupos, foros y P2P sin exponer IPs entre usuarios.

Repositorio oficial: https://github.com/LoopDesk-Dev/Loop-Chat

## Estructura exacta del repositorio en GitHub

```
Loop-Chat/
├── extension/                   <- Carpeta lista para cargar en cualquier navegador
│   ├── manifest.json            <- Versión 1.2.1 (MV3 multi-navegador)
│   ├── background.js            <- Auto-update GitHub + descarga directa
│   ├── content-overlay.js       <- Panel flotante movible, redimensionable y botón cerrar
│   ├── popup.html / .css / .js  <- Interfaz completa estilo Discord (Claro/Oscuro protegidos)
│   └── icons/                   <- Iconos y logos Oscuro/Claro
├── lan-hub/                     <- Servidor LAN sin dependencias (Linux, Windows, Mac)
│   ├── loop-chat-hub.mjs        <- Hub principal WebSocket + UDP Auto-Discovery
│   ├── iniciar-host-windows.bat <- Doble clic en Windows
│   └── iniciar-host-mac-linux.sh<- Ejecutable en Linux / Mac
├── web-app/                     <- Código fuente completo de la app web + servidor
│   ├── server.ts
│   ├── package.json
│   ├── index.html
│   ├── tsconfig.json
│   ├── vite.config.ts
│   ├── public/
│   └── src/
├── updates.xml                  <- Manifiesto auto-update Chrome / Edge / Brave / Opera
├── updates.json                 <- Manifiesto auto-update Firefox
└── README.md
```

## Cómo publicar y actualizar (Paso a paso)

1. Sube todo el contenido de este ZIP directamente a la rama `main` de `LoopDesk-Dev/Loop-Chat`.
2. Para lanzar una nueva versión (por ejemplo `1.2.2`):
   - Sube el campo `"version"` en `extension/manifest.json`, `updates.json` y `updates.xml`.
   - Crea un **Release** en GitHub con tag `v1.2.2` y adjunta `Loop-Chat-Extension-v1.2.2.zip`.
3. Todas las extensiones instaladas detectarán la versión al abrirse y mostrarán el botón **Actualizar**.

## Ejecutar el nodo servidor en Linux o Windows

```bash
cd lan-hub
node loop-chat-hub.mjs
```
