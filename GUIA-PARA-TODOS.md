# Loop Chat — Guía para todos (conexión y red, sin palabras raras)

## La idea en 20 segundos
- 🏠 **Red local** = *walkie-talkies en la misma habitación*. Hablas con quien esté en **tu mismo Wi-Fi / oficina / clase**. No hace falta internet ni servidor. Cada ordenador instala un programita (el *agente*).
- 🌐 **Servidor** = *una emisora de radio*. Todos llamáis a la misma "emisora" y podéis hablar **desde cualquier sitio**. No instalas nada: pegas un código que te da el administrador.

Se elige en la extensión: **Ajustes › Conexión y Red**. Puedes cambiar cuando quieras.

## ¿Cuál elijo?
| Situación | Modo |
|---|---|
| Estamos todos en la misma casa/oficina/clase | 🏠 Red local |
| Cada uno está en un sitio distinto | 🌐 Servidor |
| La red de la oficina no deja que los PCs se vean | 🌐 Servidor |
| No quiero depender de nadie ni de internet | 🏠 Red local |

---

## Modo 🏠 Red local — paso a paso
**Paso 1 · Instala Node.js (una sola vez)**
Entra en **nodejs.org**, pulsa el botón **LTS**, ábrelo y dale a *Siguiente* hasta terminar.

**Paso 2 · Arranca el agente**
Abre la carpeta `lan-hub` que viene con la extensión.
- **Windows:** doble clic en `instalar-autoarranque-windows.bat`. Si pregunta el Firewall: **Permitir** (redes privadas).
- **Mac / Linux:** abre la Terminal en esa carpeta y escribe `bash instalar-autoarranque-mac-linux.sh`.

Con "autoarranque" el agente se enciende solo cada vez que inicias sesión: no tienes que volver a tocarlo.
(Si no quieres instalarlo: `iniciar-agente-windows.bat` / `iniciar-agente-mac-linux.sh`, y deja la ventana abierta.)

**Paso 3 · Que lo hagan los demás**
Cada persona hace los pasos 1 y 2 **en su ordenador**, conectada a **la misma red**. En unos segundos os veréis.

**Comprobarlo:** Ajustes › Conexión y Red › **Probar mi conexión**. Te dice en español qué va bien y qué no.

## Modo 🌐 Servidor — paso a paso
1. El administrador te pasa un **código de invitación** (empieza por `LC1-`).
2. En la extensión: **Ajustes › Conexión y Red › Servidor › pega el código › Usar código**.
3. Listo. (Si te lo da en forma de dirección + clave, rellena esos dos campos.)

¿Quieres ser tú el administrador? Mira `server/LEEME-SERVIDOR.md`.

---

## Palabras raras explicadas
- **Red local:** todos los aparatos conectados al mismo router.
- **Router:** la cajita que reparte internet por Wi-Fi o cable.
- **IP:** el "número de teléfono" de un ordenador en una red (ej. `192.168.1.20`). Nadie ve tu IP en Loop Chat.
- **Agente:** programita pequeño en segundo plano que encuentra a los demás ordenadores. Los navegadores no pueden hacerlo solos, por eso existe.
- **P2P:** "de igual a igual": los ordenadores hablan directamente, sin intermediario.
- **Servidor:** ordenador siempre encendido en internet que hace de central.
- **Puerto:** como el número de una puerta. Usamos la 3980 (tu navegador ↔ tu agente), 41235 y 41234 (entre agentes).
- **Firewall:** el portero de Windows/Mac. Si pregunta por Loop Chat/Node.js, di **Permitir**.
- **Código de invitación:** texto `LC1-...` que lleva dentro la dirección y la clave del servidor.
- **Clave de acceso:** la contraseña del servidor.

## Problemas típicos
| Síntoma | Qué hacer |
|---|---|
| "Falta abrir el agente" | Abre el agente (Paso 2). En 3 segundos conecta solo. |
| No veo a nadie (Red local) | ¿Todos tienen el agente abierto? ¿Misma Wi-Fi? ¿Firewall en "Permitir"? Prueba **Añadir un ordenador por IP**. |
| Funciona en casa, no en la oficina | Esa red aísla los equipos. Usa el modo **Servidor**. |
| "Clave de acceso incorrecta" | Pide otra vez el código de invitación y pégalo de nuevo. |
| "No consigo llegar al servidor" | Revisa la dirección, que tengas internet y que el servidor esté encendido. |
| Cambié de ordenador | **Datos y copia › Descargar copia** en el viejo y **Restaurar copia** en el nuevo. |
| Sigo atascado | **Probar mi conexión** y, si hace falta, **Navegador y Sistemas › Copiar informe para soporte**. |

## Personaliza tu perfil
- **Foto:** Ajustes › Mi cuenta. Si no pones foto, te toca un animal con un color de fondo (siempre el mismo).
- **Banner:** color, imagen o **GIF animado** (máx. 0,9 MB; si pesa más, comprímelo en ezgif.com).
- **Estado personalizado:** una frase con emoji, tipo “🎮 Jugando”.
- **Atajo:** `Ctrl + K` abre el buscador de conversaciones.

## Privacidad en una línea
Los demás ven tu nombre, foto, descripción y estado (y tu equipo, si no lo ocultas). **Nunca** tu IP. En modo Red local los mensajes viajan directos entre ordenadores; en modo Servidor pasan por el servidor, así que usa uno de confianza.
