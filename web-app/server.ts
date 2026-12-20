import http from 'node:http';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { WebSocketServer, WebSocket } from 'ws';
import JSZip from 'jszip';
import type {
  ChatAttachment,
  ChatMessage,
  ExtensionFileEntry,
  ForumPost,
  ForumTopic,
  FriendRequest,
  MiniGroup,
  Peer,
  PeerStatus,
  ReplyReference
} from './src/types/chat.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';
const MAX_MESSAGES = 350;
const MAX_FORUMS = 100;
const MAX_AVATAR_LEN = 160_000;
const MAX_ATTACHMENT_LEN = 600_000;

interface InternalPeer extends Peer {
  ip?: string;
}

function sanitizeAvatar(val: unknown): string | undefined {
  if (typeof val !== 'string') return undefined;
  const trimmed = val.trim();
  if (!trimmed || trimmed.length > MAX_AVATAR_LEN) return undefined;
  if (trimmed.startsWith('data:image/')) return trimmed;
  return undefined;
}

function sanitizeHexColor(val: unknown): string | undefined {
  if (typeof val !== 'string') return undefined;
  const trimmed = val.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) return trimmed.toUpperCase();
  return undefined;
}

function sanitizeAttachments(val: unknown): ChatAttachment[] | undefined {
  if (!Array.isArray(val) || val.length === 0) return undefined;
  const out: ChatAttachment[] = [];
  for (const item of val.slice(0, 3)) {
    if (!item || typeof item !== 'object') continue;
    const raw = item as Record<string, unknown>;
    const dataUrl = typeof raw.dataUrl === 'string' ? raw.dataUrl.trim() : '';
    if (
      !dataUrl ||
      dataUrl.length > MAX_ATTACHMENT_LEN ||
      !/^data:[a-zA-Z0-9/+.-]+;base64,/.test(dataUrl)
    ) {
      continue;
    }
    const kind = raw.kind === 'image' ? 'image' : 'file';
    const name =
      typeof raw.name === 'string' && raw.name.trim()
        ? raw.name.trim().slice(0, 120)
        : kind === 'image'
          ? 'imagen.jpg'
          : 'archivo';
    const mime =
      typeof raw.mime === 'string' && raw.mime.trim()
        ? raw.mime.trim().slice(0, 80)
        : 'application/octet-stream';
    const size =
      typeof raw.size === 'number' && Number.isFinite(raw.size) && raw.size >= 0 ? raw.size : 0;
    const id =
      typeof raw.id === 'string' && raw.id.trim()
        ? raw.id.trim().slice(0, 64)
        : crypto.randomUUID();
    out.push({ id, kind, name, mime, size, dataUrl });
  }
  return out.length > 0 ? out : undefined;
}

function sanitizeReplyTo(val: unknown): ReplyReference | undefined {
  if (!val || typeof val !== 'object') return undefined;
  const raw = val as Record<string, unknown>;
  const id = typeof raw.id === 'string' ? raw.id.trim().slice(0, 80) : '';
  const senderName = typeof raw.senderName === 'string' ? raw.senderName.trim().slice(0, 32) : '';
  const text = typeof raw.text === 'string' ? raw.text.trim().slice(0, 180) : '';
  if (!id || !senderName) return undefined;
  return { id, senderName, text: text || '📎 Adjunto' };
}

function toPublicPeer(peer: InternalPeer): Peer {
  // Never leak ip to other peers!
  const { ip: _omittedIp, ...rest } = peer;
  return rest;
}

const ANON_CHARS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';

function makeAnonName(seed: string): string {
  const digest = crypto.createHash('sha256').update(String(seed || Date.now())).digest();
  let suffix = '';
  for (let i = 0; i < 5; i += 1) {
    suffix += ANON_CHARS[digest[i] % ANON_CHARS.length];
  }
  return `Anonimo_${suffix}`;
}

function sanitizePeerStatus(val: unknown, fallback: PeerStatus = 'online'): PeerStatus {
  if (val === 'online' || val === 'idle' || val === 'dnd' || val === 'offline') {
    return val;
  }
  return fallback;
}

function isPrivateLanIp(ip: string): boolean {
  if (!/^(\d{1,3}\.){3}\d{1,3}$/.test(ip)) return false;
  const parts = ip.split('.').map(Number);
  if (parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) return false;
  if (parts[0] === 10) return true;
  if (parts[0] === 192 && parts[1] === 168) return true;
  if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
  return ip === '127.0.0.1';
}

function isLanIpAlive(ip?: string): Promise<boolean> {
  if (!ip) return Promise.resolve(false);
  const clean = ip.trim();
  if (clean === '127.0.0.1' || getLanIps().includes(clean)) {
    return Promise.resolve(true);
  }
  if (!isPrivateLanIp(clean)) {
    return Promise.resolve(false);
  }
  const isWin = process.platform === 'win32';
  const args = isWin ? ['-n', '1', '-w', '700', clean] : ['-c', '1', '-W', '1', clean];
  return new Promise((resolve) => {
    try {
      execFile('ping', args, { timeout: 1100 }, (err) => {
        resolve(!err);
      });
    } catch {
      resolve(false);
    }
  });
}

function getLanIps(): string[] {
  const nets = os.networkInterfaces();
  const ips: string[] = [];
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      if (net.family === 'IPv4' && !net.internal) {
        ips.push(net.address);
      }
    }
  }
  return ips;
}

function getClientIp(req: http.IncomingMessage): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim()) {
    return fwd.split(',')[0].trim();
  }
  const raw = req.socket.remoteAddress || '127.0.0.1';
  const clean = raw.replace(/^::ffff:/, '');
  if (clean === '::1' || clean === '127.0.0.1') {
    return getLanIps()[0] || '127.0.0.1';
  }
  return clean;
}

async function createServer() {
  const app = express();
  app.use(express.json());

  app.use('/api', (req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  app.get('/api/system-info', (_req, res) => {
    res.json({
      hostname: os.hostname(),
      platform: os.platform(),
      lanIps: getLanIps(),
      wsPort: PORT
    });
  });

  const hostSessions = new Map<
    string,
    {
      code: string;
      lanCode?: string;
      hubUrl: string;
      hostName: string;
      hostname: string;
      lanIp?: string;
      wsPort: number;
      createdAt: number;
    }
  >();

  const makeShortHostCode = () => {
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let suffix = '';
    for (let i = 0; i < 6; i++) {
      suffix += alphabet[crypto.randomInt(0, alphabet.length)];
    }
    return `HOST-${suffix}`;
  };

  const encodeLanCode = (ip: string, port: number) => {
    const m = ip.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
    if (!m) return undefined;
    const octets = m.slice(1).map(Number);
    const num =
      (((octets[0] << 24) >>> 0) |
        ((octets[1] << 16) >>> 0) |
        ((octets[2] << 8) >>> 0) |
        (octets[3] >>> 0)) >>>
      0;
    const base = num.toString(36).toUpperCase();
    return port !== 3980 ? `LC-${base}-${port.toString(36).toUpperCase()}` : `LC-${base}`;
  };

  app.post('/api/host-codes', (req, res) => {
    const lanIp = getLanIps()[0];
    const reqHost = req.get('host') || '';
    const isLocalHost = /^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(reqHost);
    const proto = isLocalHost
      ? 'http'
      : req.headers['x-forwarded-proto'] === 'https'
        ? 'https'
        : req.protocol;
    const fallbackHubUrl = reqHost
      ? `${proto}://${reqHost}`
      : `http://${lanIp || 'localhost'}:${PORT}`;
    let rawHubUrl =
      typeof req.body?.hubUrl === 'string' && req.body.hubUrl.trim()
        ? req.body.hubUrl.trim().replace(/\/+$/, '')
        : fallbackHubUrl;
    rawHubUrl = rawHubUrl.replace(/^https:\/\/(localhost|127\.0\.0\.1)/i, 'http://$1');
    const hostName =
      typeof req.body?.hostName === 'string' && req.body.hostName.trim()
        ? req.body.hostName.trim().slice(0, 32)
        : os.hostname();
    const hostname =
      typeof req.body?.hostname === 'string' && req.body.hostname.trim()
        ? req.body.hostname.trim().slice(0, 48)
        : os.hostname();

    let code = makeShortHostCode();
    while (hostSessions.has(code)) {
      code = makeShortHostCode();
    }

    const lanCode = lanIp ? encodeLanCode(lanIp, PORT) : undefined;
    const entry = {
      code,
      lanCode,
      hubUrl: rawHubUrl,
      hostName,
      hostname,
      lanIp,
      wsPort: PORT,
      createdAt: Date.now()
    };
    hostSessions.set(code, entry);
    if (lanCode) {
      hostSessions.set(lanCode, entry);
    }
    res.json(entry);
  });

  app.get('/api/host-codes/:code', (req, res) => {
    const raw = String(req.params.code || '').trim().toUpperCase();
    const match = hostSessions.get(raw);
    if (match) {
      res.json({ found: true, ...match });
      return;
    }
    const lcMatch = raw.match(/^LC-([0-9A-Z]{1,8})(?:-([0-9A-Z]{1,5}))?$/);
    if (lcMatch) {
      const num = parseInt(lcMatch[1], 36);
      const port = lcMatch[2] ? parseInt(lcMatch[2], 36) : 3980;
      if (Number.isFinite(num) && port >= 1 && port <= 65535) {
        const ip = `${(num >>> 24) & 255}.${(num >>> 16) & 255}.${(num >>> 8) & 255}.${num & 255}`;
        res.json({
          found: true,
          code: raw,
          hubUrl: `http://${ip}:${port}`,
          hostName: 'DangerHoster',
          hostname: 'Red-Local',
          lanIp: ip,
          wsPort: port,
          createdAt: Date.now()
        });
        return;
      }
    }
    res.status(404).json({ found: false, error: 'Código de host no encontrado o expirado' });
  });

  app.get('/api/github/check-update', async (_req, res) => {
    const manifestPath = path.resolve(__dirname, 'extension', 'manifest.json');
    let currentVersion = '1.3.0';
    try {
      const m = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as { version?: string };
      if (m.version) currentVersion = m.version;
    } catch {
      // ignore
    }

    const compareSemver = (a: string, b: string) => {
      const pa = a.replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
      const pb = b.replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
      for (let i = 0; i < 3; i++) {
        const diff = (pa[i] || 0) - (pb[i] || 0);
        if (diff !== 0) return diff;
      }
      return 0;
    };

    const repoUrl = 'https://github.com/LoopDesk-Dev/Loop-Chat';
    let latestVersion = currentVersion;
    let releaseUrl = `${repoUrl}/releases`;
    let downloadUrl = `${repoUrl}/archive/refs/heads/main.zip`;
    let source: 'release' | 'manifest' | 'local' = 'local';

    try {
      const relRes = await fetch(
        'https://api.github.com/repos/LoopDesk-Dev/Loop-Chat/releases/latest',
        { headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'Loop-Chat' } }
      );
      if (relRes.ok) {
        const rel = (await relRes.json()) as {
          tag_name?: string;
          html_url?: string;
          assets?: Array<{ name?: string; browser_download_url?: string }>;
        };
        if (rel.tag_name) {
          latestVersion = rel.tag_name.replace(/^v/i, '');
          releaseUrl = rel.html_url || releaseUrl;
          source = 'release';
          const zipAsset = rel.assets?.find((a) => String(a.name || '').endsWith('.zip'));
          if (zipAsset?.browser_download_url) {
            downloadUrl = zipAsset.browser_download_url;
          }
        }
      } else {
        const rawRes = await fetch(
          'https://raw.githubusercontent.com/LoopDesk-Dev/Loop-Chat/main/extension/manifest.json'
        );
        if (rawRes.ok) {
          const remoteManifest = (await rawRes.json()) as { version?: string };
          if (remoteManifest.version) {
            latestVersion = remoteManifest.version;
            source = 'manifest';
          }
        }
      }
    } catch {
      // GitHub unreachable or repo empty yet
    }

    res.json({
      hasUpdate: compareSemver(latestVersion, currentVersion) > 0,
      currentVersion,
      latestVersion,
      releaseUrl,
      downloadUrl,
      repoUrl,
      source,
      checkedAt: Date.now()
    });
  });

  app.get('/api/extension/files', (_req, res) => {
    const extDir = path.resolve(__dirname, 'extension');
    const descriptors: Array<{ rel: string; language: string; description: string }> = [
      {
        rel: 'manifest.json',
        language: 'json',
        description: 'Manifiesto MV3 v1.3.0 compatible con Chrome, Edge, Opera, Firefox y Safari.'
      },
      {
        rel: 'content-overlay.js',
        language: 'javascript',
        description: 'Panel flotante arrastrable con botón cerrar (✕), 8 bordes estirables, cierre al pinchar fuera y protección de colores.'
      },
      {
        rel: 'popup.html',
        language: 'html',
        description: 'Interfaz v1.3.0 estilo Discord: identidad Anonimo_XXXXX, 4 estados de perfil + No molestar, Amigos, Equipos y Foros.'
      },
      {
        rel: 'popup.css',
        language: 'css',
        description: 'Temas Oscuro (Negro + Azul #1374F6) y Claro (Blanco + Naranja #EA7D00) con protección real contra inversión de colores e imágenes.'
      },
      {
        rel: 'popup.js',
        language: 'javascript',
        description: 'Identidad persistente entre actualizaciones, WebSocket + WebRTC P2P, estados (verde/naranja/rojo/gris), amigos y privacidad.'
      },
      {
        rel: 'background.js',
        language: 'javascript',
        description: 'Service worker multi-navegador con auto-comprobación de GitHub y descarga directa de actualizaciones.'
      },
      {
        rel: 'updates.xml',
        language: 'xml',
        description: 'Manifiesto de actualización automática para navegadores Chromium (Chrome, Edge, Brave, Opera).'
      },
      {
        rel: 'updates.json',
        language: 'json',
        description: 'Manifiesto de actualización automática para Mozilla Firefox (Gecko).'
      },
      {
        rel: 'lan-hub/loop-chat-hub.mjs',
        language: 'javascript',
        description: 'Hub local LAN v1.3.0 (Windows/Linux/Mac) con detección de PCs sin extensión (Ausente) y privacidad sin IPs.'
      },
      {
        rel: 'lan-hub/iniciar-host-windows.bat',
        language: 'text',
        description: 'Lanzador de doble clic en Windows para activar el nodo DangerHoster LAN.'
      },
      {
        rel: 'lan-hub/iniciar-host-mac-linux.sh',
        language: 'text',
        description: 'Lanzador rápido para activar el nodo DangerHoster LAN en Linux y Mac.'
      },
      {
        rel: 'INSTRUCCIONES.txt',
        language: 'text',
        description: 'Guía rápida v1.3.0 de instalación multi-navegador y uso en Linux/Windows.'
      }
    ];

    const files: ExtensionFileEntry[] = [];
    for (const item of descriptors) {
      const fullPath = path.join(extDir, item.rel);
      if (fs.existsSync(fullPath)) {
        files.push({
          path: item.rel,
          language: item.language,
          description: item.description,
          content: fs.readFileSync(fullPath, 'utf8')
        });
      }
    }
    res.json({ files });
  });

  const collectExtensionEntries = (req: express.Request) => {
    const extDir = path.resolve(__dirname, 'extension');
    const entries: Array<{ path: string; data: Buffer }> = [];

    const walk = (dir: string, prefix: string) => {
      const dirEntries = fs.readdirSync(dir, { withFileTypes: true });
      for (const entry of dirEntries) {
        const full = path.join(dir, entry.name);
        const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
        if (entry.isDirectory()) {
          walk(full, rel);
        } else {
          entries.push({ path: rel, data: fs.readFileSync(full) });
        }
      }
    };

    walk(extDir, '');

    const forwardedHost =
      typeof req.headers['x-forwarded-host'] === 'string'
        ? req.headers['x-forwarded-host'].split(',')[0].trim()
        : '';
    const reqHost = forwardedHost || req.get('host') || `localhost:${PORT}`;
    const isLocalHost = /^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(reqHost);
    const appUrlEnv =
      process.env.APP_URL && !process.env.APP_URL.includes('MY_APP_URL')
        ? process.env.APP_URL.trim().replace(/\/+$/, '')
        : '';
    const cloudHubUrl = !isLocalHost
      ? `https://${reqHost.replace(/^https?:\/\//i, '')}`
      : appUrlEnv && !/localhost|127\.0\.0\.1/i.test(appUrlEnv)
        ? appUrlEnv
        : '';

    entries.push({
      path: 'extension-config.json',
      data: Buffer.from(
        JSON.stringify(
          {
            version: '1.3.0',
            defaultHubUrl: 'http://localhost:3980',
            localLanFallback: 'http://localhost:3980',
            localDevUrl: `http://localhost:${PORT}`,
            cloudHubUrl
          },
          null,
          2
        ),
        'utf8'
      )
    });

    return entries;
  };

  app.get('/api/extension/bundle', (req, res) => {
    try {
      const entries = collectExtensionEntries(req);
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      res.json({
        files: entries.map((item) => ({
          path: item.path,
          base64: item.data.toString('base64')
        }))
      });
    } catch (err) {
      console.error('Error al leer archivos de la extensión:', err);
      res.status(500).json({ error: 'No se pudieron preparar los archivos de la extensión' });
    }
  });

  app.get('/api/extension/download', async (req, res) => {
    try {
      const entries = collectExtensionEntries(req);
      const zip = new JSZip();

      for (const item of entries) {
        zip.file(item.path, item.data, { binary: true });
      }

      const buffer = await zip.generateAsync({
        type: 'nodebuffer',
        compression: 'DEFLATE',
        compressionOptions: { level: 6 },
        platform: 'DOS'
      });

      res.writeHead(200, {
        'Content-Type': 'application/zip',
        'Content-Disposition': 'attachment; filename="Loop-Chat-Extension-v1.3.0.zip"',
        'Content-Length': String(buffer.length),
        'Cache-Control': 'no-store, no-cache, must-revalidate',
        'X-Content-Type-Options': 'nosniff'
      });
      res.end(buffer);
    } catch (err) {
      console.error('Error al empaquetar la extensión:', err);
      res.status(500).json({ error: 'No se pudo generar el paquete de la extensión' });
    }
  });

  app.get('/api/github/download-repo', async (req, res) => {
    try {
      const zip = new JSZip();

      const readme = `# Loop Chat v1.3.0

Extensión flotante estilo Discord para chat grupal en red local, amigos, equipos, mini-grupos, foros y P2P sin exponer IPs entre usuarios.

Repositorio oficial: https://github.com/LoopDesk-Dev/Loop-Chat

## Estructura exacta del repositorio en GitHub

\`\`\`
Loop-Chat/
├── extension/                   <- Carpeta lista para cargar en cualquier navegador
│   ├── manifest.json            <- Versión 1.3.0 (MV3 multi-navegador)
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
\`\`\`

## Cómo publicar y actualizar (Paso a paso)

1. Sube todo el contenido de este ZIP directamente a la rama \`main\` de \`LoopDesk-Dev/Loop-Chat\`.
2. Para lanzar una nueva versión (por ejemplo \`1.2.3\`):
   - Sube el campo \`"version"\` en \`extension/manifest.json\`, \`updates.json\` y \`updates.xml\`.
   - Crea un **Release** en GitHub con tag \`v1.2.3\` y adjunta \`Loop-Chat-Extension-v1.2.3.zip\`.
3. Todas las extensiones instaladas detectarán la versión al abrirse y mostrarán el botón **Actualizar**.

## Ejecutar el nodo servidor en Linux o Windows

\`\`\`bash
cd lan-hub
node loop-chat-hub.mjs
\`\`\`
`;

      zip.file('README.md', readme);

      // 1. extension/ folder (without nesting lan-hub duplicate if already separate, keep extension self-contained too so raw GitHub download works out of the box)
      const extEntries = collectExtensionEntries(req);
      for (const item of extEntries) {
        zip.file(`extension/${item.path}`, item.data, { binary: true });
      }

      // 2. Top-level updates.xml & updates.json (matching raw.githubusercontent.com/.../main/updates.json)
      const updatesXml = path.resolve(__dirname, 'extension', 'updates.xml');
      const updatesJson = path.resolve(__dirname, 'extension', 'updates.json');
      if (fs.existsSync(updatesXml)) zip.file('updates.xml', fs.readFileSync(updatesXml));
      if (fs.existsSync(updatesJson)) zip.file('updates.json', fs.readFileSync(updatesJson));

      // 3. Top-level lan-hub/
      const hubDir = path.resolve(__dirname, 'extension', 'lan-hub');
      if (fs.existsSync(hubDir)) {
        for (const name of fs.readdirSync(hubDir)) {
          const full = path.join(hubDir, name);
          if (fs.statSync(full).isFile()) {
            zip.file(`lan-hub/${name}`, fs.readFileSync(full), { binary: true });
          }
        }
      }

      // 4. web-app/ source files
      const webFiles = [
        'server.ts',
        'package.json',
        'index.html',
        'tsconfig.json',
        'vite.config.ts',
        '.gitignore',
        '.env.example',
        'metadata.json'
      ];
      for (const wf of webFiles) {
        const full = path.resolve(__dirname, wf);
        if (fs.existsSync(full)) {
          zip.file(`web-app/${wf}`, fs.readFileSync(full), { binary: true });
        }
      }

      const walkDirIntoZip = (dirPath: string, zipPrefix: string) => {
        if (!fs.existsSync(dirPath)) return;
        for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
          const full = path.join(dirPath, entry.name);
          const rel = `${zipPrefix}/${entry.name}`;
          if (entry.isDirectory()) {
            walkDirIntoZip(full, rel);
          } else {
            zip.file(rel, fs.readFileSync(full), { binary: true });
          }
        }
      };

      walkDirIntoZip(path.resolve(__dirname, 'src'), 'web-app/src');
      walkDirIntoZip(path.resolve(__dirname, 'public'), 'web-app/public');

      const buffer = await zip.generateAsync({
        type: 'nodebuffer',
        compression: 'DEFLATE',
        compressionOptions: { level: 6 },
        platform: 'DOS'
      });

      res.writeHead(200, {
        'Content-Type': 'application/zip',
        'Content-Disposition': 'attachment; filename="Loop-Chat-GitHub-Repo-v1.3.0.zip"',
        'Content-Length': String(buffer.length),
        'Cache-Control': 'no-store, no-cache, must-revalidate',
        'X-Content-Type-Options': 'nosniff'
      });
      res.end(buffer);
    } catch (err) {
      console.error('Error al empaquetar repo de GitHub:', err);
      res.status(500).json({ error: 'No se pudo generar el ZIP del repositorio GitHub' });
    }
  });

  if (IS_PROD) {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa'
    });
    app.use(vite.middlewares);
  }

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 2 * 1024 * 1024 });

  // Known LAN peers (keeps both online and offline devices so Equipos & Member List show connected first, then offline)
  const knownPeers = new Map<string, InternalPeer>();
  // Pre-seed LAN Access Point (DangerHoster) in offline state until joined/renamed
  knownPeers.set('lan-node-dangerhoster', {
    id: 'lan-node-dangerhoster',
    username: 'DangerHoster',
    hostname: 'Punto-Acceso-LAN',
    bio: 'Nodo de punto de acceso en la red local. Entra si este equipo inicia sesión.',
    connectedAt: 0,
    lastSeen: Date.now(),
    status: 'offline',
    browser: 'Punto de Red',
    isUnnamed: false,
    isAccessPoint: true
  });

  const socketToPeer = new Map<WebSocket, string>();
  const peerToSockets = new Map<string, Set<WebSocket>>();
  const groupMessages: ChatMessage[] = [];
  const directMessages: ChatMessage[] = [];
  const miniGroups: MiniGroup[] = [];
  const friendRequests: FriendRequest[] = [];
  const forums: ForumTopic[] = [
    {
      id: 'forum-bienvenida-red',
      title: 'Anuncios de la red',
      description:
        'Canal principal tipo servidor para avisos técnicos, recursos compartidos y debates entre los equipos de la red local.',
      category: 'General',
      creatorId: 'system',
      creatorName: 'Red Local',
      creatorHostname: os.hostname(),
      createdAt: Date.now(),
      posts: []
    }
  ];

  const sendJson = (ws: WebSocket, payload: unknown) => {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
    }
  };

  const broadcastAll = (payload: unknown, exclude?: WebSocket) => {
    for (const client of wss.clients) {
      if (client !== exclude && client.readyState === WebSocket.OPEN) {
        sendJson(client, payload);
      }
    }
  };

  const sendToPeer = (peerId: string, payload: unknown) => {
    const sockets = peerToSockets.get(peerId);
    if (!sockets) return;
    for (const sock of sockets) {
      sendJson(sock, payload);
    }
  };

  const appendUnique = (list: ChatMessage[], msg: ChatMessage): boolean => {
    if (list.some((m) => m.id === msg.id)) return false;
    list.push(msg);
    if (list.length > MAX_MESSAGES) list.shift();
    return true;
  };

  const getStatusRank = (peer: Peer): number => {
    const eff = peer.dndEnabled || peer.status === 'dnd' ? 'dnd' : peer.status || 'offline';
    if (eff === 'online') return 0;
    if (eff === 'dnd') return 1;
    if (eff === 'idle') return 2;
    return 3;
  };

  const getPublicPeerList = (): Peer[] => {
    const arr = Array.from(knownPeers.values()).map(toPublicPeer);
    arr.sort((a, b) => {
      const rankDiff = getStatusRank(a) - getStatusRank(b);
      if (rankDiff !== 0) return rankDiff;
      if (a.isAccessPoint !== b.isAccessPoint) return a.isAccessPoint ? 1 : -1;
      return a.username.localeCompare(b.username, 'es');
    });
    return arr;
  };

  const isUsernameTaken = (candidate: string, excludePeerId: string): boolean => {
    const lower = candidate.trim().toLowerCase();
    for (const [id, p] of knownPeers.entries()) {
      if (id !== excludePeerId && p.username.trim().toLowerCase() === lower) {
        return true;
      }
    }
    return false;
  };

  const getFriendsForPeer = (peerId: string): FriendRequest[] => {
    return friendRequests.filter((fr) => fr.fromId === peerId || fr.toId === peerId);
  };

  const getMiniGroupsForPeer = (peerId: string): MiniGroup[] => {
    return miniGroups.filter((mg) => mg.memberIds.includes(peerId));
  };

  wss.on('connection', (ws, req) => {
    const remoteIp = getClientIp(req);

    ws.on('message', (raw) => {
      let data: Record<string, unknown>;
      try {
        data = JSON.parse(raw.toString('utf8')) as Record<string, unknown>;
      } catch {
        return;
      }

      const type = data.type;

      if (type === 'peer:hello') {
        const rawClientId =
          typeof data.clientId === 'string' && data.clientId.trim()
            ? data.clientId.trim()
            : crypto.randomUUID();
        const serverHost = os.hostname();
        const rawHostname =
          typeof data.hostname === 'string' && data.hostname.trim()
            ? data.hostname.trim().slice(0, 48)
            : serverHost;

        const providedName = typeof data.username === 'string' ? data.username.trim().slice(0, 32) : '';
        const isAnonFormat = /^Anonimo_[A-Z0-9]{5}$/i.test(providedName);
        let desiredUsername = providedName || makeAnonName(rawClientId);

        if (isUsernameTaken(desiredUsername, rawClientId)) {
          let suffix = 2;
          while (isUsernameTaken(`${desiredUsername.slice(0, 28)}-${suffix}`, rawClientId)) {
            suffix += 1;
          }
          desiredUsername = `${desiredUsername.slice(0, 28)}-${suffix}`;
        }

        const prevPeer = knownPeers.get(rawClientId);
        const browser = typeof data.browser === 'string' ? data.browser.slice(0, 32) : 'Navegador';
        const avatarUrl = sanitizeAvatar(data.avatarUrl);
        const bio = typeof data.bio === 'string' ? data.bio.trim().slice(0, 160) : '';
        const bannerColor = sanitizeHexColor(data.bannerColor) || prevPeer?.bannerColor;
        const nameColor = sanitizeHexColor(data.nameColor) || prevPeer?.nameColor;
        const desiredStatus = sanitizePeerStatus(data.status, 'online');
        const desiredDnd = Boolean(data.dndEnabled || desiredStatus === 'dnd');

        const prevPeerId = socketToPeer.get(ws);
        if (prevPeerId && prevPeerId !== rawClientId) {
          peerToSockets.get(prevPeerId)?.delete(ws);
        }

        const wasOffline = !prevPeer || prevPeer.status === 'offline' || prevPeer.status === 'idle';

        const peer: InternalPeer = {
          id: rawClientId,
          username: desiredUsername,
          hostname: rawHostname,
          ip: remoteIp,
          avatarUrl: avatarUrl || prevPeer?.avatarUrl,
          bio: bio || prevPeer?.bio || '',
          bannerColor,
          nameColor,
          connectedAt:
            prevPeer && prevPeer.status !== 'offline' && prevPeer.status !== 'idle'
              ? prevPeer.connectedAt
              : Date.now(),
          lastSeen: Date.now(),
          status: desiredStatus,
          dndEnabled: desiredDnd,
          browser,
          isUnnamed: Boolean(data.isUnnamed) || isAnonFormat
        };

        knownPeers.set(rawClientId, peer);
        socketToPeer.set(ws, rawClientId);
        if (!peerToSockets.has(rawClientId)) {
          peerToSockets.set(rawClientId, new Set());
        }
        peerToSockets.get(rawClientId)!.add(ws);

        const peerDms = directMessages.filter(
          (m) => m.senderId === rawClientId || m.recipientId === rawClientId
        );

        sendJson(ws, {
          type: 'session:init',
          self: toPublicPeer(peer),
          selfIp: remoteIp,
          peers: getPublicPeerList(),
          groupMessages,
          directMessages: peerDms,
          forums,
          miniGroups: getMiniGroupsForPeer(rawClientId),
          friendRequests: getFriendsForPeer(rawClientId)
        });

        const publicPeer = toPublicPeer(peer);
        if (wasOffline) {
          const joinNotice: ChatMessage = {
            id: `sys-join-${rawClientId}-${Date.now()}`,
            channel: 'group',
            senderId: 'system',
            senderName: 'Sistema',
            senderHostname: rawHostname,
            text: `${peer.username} se conectó a la red`,
            timestamp: Date.now(),
            kind: 'system'
          };
          appendUnique(groupMessages, joinNotice);
          broadcastAll({ type: 'peer:joined', peer: publicPeer }, ws);
          broadcastAll({ type: 'chat:group', message: joinNotice });
        } else {
          broadcastAll({ type: 'peer:updated', peer: publicPeer }, ws);
        }
        return;
      }

      const peerId = socketToPeer.get(ws);
      if (!peerId) return;
      const peer = knownPeers.get(peerId);
      if (!peer) return;

      if (type === 'peer:status') {
        const nextStatus = sanitizePeerStatus(data.status, peer.status || 'online');
        const nextDnd =
          typeof data.dndEnabled === 'boolean'
            ? data.dndEnabled
            : nextStatus === 'dnd'
              ? true
              : nextStatus === 'online'
                ? false
                : Boolean(peer.dndEnabled);
        peer.status = nextStatus;
        peer.dndEnabled = nextDnd;
        peer.lastSeen = Date.now();
        knownPeers.set(peer.id, peer);
        broadcastAll({ type: 'peer:updated', peer: toPublicPeer(peer) });
        return;
      }

      if (type === 'peer:rename' || type === 'peer:update_profile') {
        const nextName =
          typeof data.username === 'string' && data.username.trim()
            ? data.username.trim().slice(0, 32)
            : peer.username;

        if (nextName !== peer.username && isUsernameTaken(nextName, peer.id)) {
          sendJson(ws, {
            type: 'peer:profile_error',
            error: `El nombre "${nextName}" ya está ocupado en la red.`
          });
          return;
        }

        const hasAvatarField = Object.prototype.hasOwnProperty.call(data, 'avatarUrl');
        const nextAvatar = hasAvatarField ? sanitizeAvatar(data.avatarUrl) : peer.avatarUrl;
        const hasBioField = Object.prototype.hasOwnProperty.call(data, 'bio');
        const nextBio = hasBioField
          ? typeof data.bio === 'string'
            ? data.bio.trim().slice(0, 160)
            : ''
          : peer.bio;
        const hasBannerColor = Object.prototype.hasOwnProperty.call(data, 'bannerColor');
        const nextBannerColor = hasBannerColor
          ? sanitizeHexColor(data.bannerColor)
          : peer.bannerColor;
        const hasNameColor = Object.prototype.hasOwnProperty.call(data, 'nameColor');
        const nextNameColor = hasNameColor ? sanitizeHexColor(data.nameColor) : peer.nameColor;

        const nameChanged = nextName !== peer.username;
        const oldName = peer.username;
        peer.username = nextName;
        peer.avatarUrl = nextAvatar;
        peer.bio = nextBio;
        peer.bannerColor = nextBannerColor;
        peer.nameColor = nextNameColor;
        peer.isUnnamed = /^Anonimo_[A-Z0-9]{5}$/i.test(nextName);
        peer.lastSeen = Date.now();
        knownPeers.set(peer.id, peer);

        // Keep friend request labels updated
        for (const fr of friendRequests) {
          if (fr.fromId === peer.id) {
            fr.fromUsername = peer.username;
            fr.fromAvatar = peer.avatarUrl;
          }
          if (fr.toId === peer.id) {
            fr.toUsername = peer.username;
          }
        }

        broadcastAll({ type: 'peer:updated', peer: toPublicPeer(peer) });

        if (nameChanged) {
          const renameNotice: ChatMessage = {
            id: `sys-rename-${peer.id}-${Date.now()}`,
            channel: 'group',
            senderId: 'system',
            senderName: 'Sistema',
            senderHostname: peer.hostname,
            text: `${oldName} cambió su nombre a ${nextName}`,
            timestamp: Date.now(),
            kind: 'system'
          };
          appendUnique(groupMessages, renameNotice);
          broadcastAll({ type: 'chat:group', message: renameNotice });
        }
        return;
      }

      if (type === 'chat:group') {
        const text = typeof data.text === 'string' ? data.text.trim().slice(0, 2000) : '';
        const attachments = sanitizeAttachments(data.attachments);
        const replyTo = sanitizeReplyTo(data.replyTo);
        if (!text && !attachments) return;
        const msgId = typeof data.id === 'string' && data.id ? data.id : crypto.randomUUID();
        const message: ChatMessage = {
          id: msgId,
          channel: 'group',
          senderId: peer.id,
          senderName: peer.username,
          senderHostname: peer.hostname,
          senderAvatar: peer.avatarUrl,
          senderNameColor: peer.nameColor,
          text,
          attachments,
          replyTo,
          timestamp: Date.now(),
          kind: 'message',
          transport: 'relay'
        };
        if (appendUnique(groupMessages, message)) {
          broadcastAll({ type: 'chat:group', message });
        }
        return;
      }

      if (type === 'chat:dm') {
        const toPeerId = typeof data.toPeerId === 'string' ? data.toPeerId : '';
        const text = typeof data.text === 'string' ? data.text.trim().slice(0, 2000) : '';
        const attachments = sanitizeAttachments(data.attachments);
        const replyTo = sanitizeReplyTo(data.replyTo);
        const target = knownPeers.get(toPeerId);
        if (!target || (!text && !attachments)) return;

        const msgId = typeof data.id === 'string' && data.id ? data.id : crypto.randomUUID();
        const message: ChatMessage = {
          id: msgId,
          channel: 'dm',
          senderId: peer.id,
          senderName: peer.username,
          senderHostname: peer.hostname,
          senderAvatar: peer.avatarUrl,
          senderNameColor: peer.nameColor,
          recipientId: target.id,
          recipientName: target.username,
          text,
          attachments,
          replyTo,
          timestamp: Date.now(),
          kind: 'message',
          transport: 'relay'
        };
        if (appendUnique(directMessages, message)) {
          sendToPeer(peer.id, { type: 'chat:dm', message });
          if (target.id !== peer.id) {
            sendToPeer(target.id, { type: 'chat:dm', message });
          }
        }
        return;
      }

      if (type === 'group:create') {
        const name = typeof data.name === 'string' ? data.name.trim().slice(0, 48) : '';
        const rawMembers = Array.isArray(data.memberIds) ? data.memberIds : [];
        const memberSet = new Set<string>([peer.id]);
        for (const m of rawMembers) {
          if (typeof m === 'string' && knownPeers.has(m)) memberSet.add(m);
        }
        if (!name || memberSet.size < 2) return;

        const groupId =
          typeof data.id === 'string' && data.id ? data.id : `mg-${crypto.randomUUID()}`;
        if (miniGroups.some((g) => g.id === groupId)) return;

        const group: MiniGroup = {
          id: groupId,
          name,
          avatarUrl: sanitizeAvatar(data.avatarUrl),
          memberIds: Array.from(memberSet),
          creatorId: peer.id,
          createdAt: Date.now(),
          messages: [
            {
              id: `sys-mg-${Date.now()}`,
              channel: 'minigroup',
              groupId,
              senderId: 'system',
              senderName: 'Sistema',
              senderHostname: peer.hostname,
              text: `${peer.username} creó el grupo "${name}"`,
              timestamp: Date.now(),
              kind: 'system'
            }
          ]
        };
        miniGroups.unshift(group);
        for (const memberId of group.memberIds) {
          sendToPeer(memberId, { type: 'group:created', group });
        }
        return;
      }

      if (type === 'group:update') {
        const groupId = typeof data.groupId === 'string' ? data.groupId : '';
        const target = miniGroups.find((g) => g.id === groupId);
        if (!target || !target.memberIds.includes(peer.id)) return;
        if (typeof data.name === 'string' && data.name.trim()) {
          target.name = data.name.trim().slice(0, 48);
        }
        if (Object.prototype.hasOwnProperty.call(data, 'avatarUrl')) {
          target.avatarUrl = sanitizeAvatar(data.avatarUrl);
        }
        for (const memberId of target.memberIds) {
          sendToPeer(memberId, { type: 'group:updated', group: target });
        }
        return;
      }

      if (type === 'chat:minigroup') {
        const groupId = typeof data.groupId === 'string' ? data.groupId : '';
        const target = miniGroups.find((g) => g.id === groupId);
        const text = typeof data.text === 'string' ? data.text.trim().slice(0, 2000) : '';
        const attachments = sanitizeAttachments(data.attachments);
        const replyTo = sanitizeReplyTo(data.replyTo);
        if (!target || !target.memberIds.includes(peer.id) || (!text && !attachments)) return;

        const msgId = typeof data.id === 'string' && data.id ? data.id : crypto.randomUUID();
        if (target.messages.some((m) => m.id === msgId)) return;

        const message: ChatMessage = {
          id: msgId,
          channel: 'minigroup',
          groupId,
          senderId: peer.id,
          senderName: peer.username,
          senderHostname: peer.hostname,
          senderAvatar: peer.avatarUrl,
          senderNameColor: peer.nameColor,
          text,
          attachments,
          replyTo,
          timestamp: Date.now(),
          kind: 'message',
          transport: 'relay'
        };
        target.messages.push(message);
        if (target.messages.length > MAX_MESSAGES) target.messages.shift();
        for (const memberId of target.memberIds) {
          sendToPeer(memberId, { type: 'chat:minigroup', groupId, message });
        }
        return;
      }

      if (type === 'friend:request') {
        const toUsername = typeof data.toUsername === 'string' ? data.toUsername.trim() : '';
        const note = typeof data.note === 'string' ? data.note.trim().slice(0, 120) : undefined;
        if (!toUsername) return;

        const target = Array.from(knownPeers.values()).find(
          (p) => p.username.toLowerCase() === toUsername.toLowerCase() && !p.isAccessPoint
        );
        if (!target) {
          sendJson(ws, {
            type: 'friend:error',
            error: `No existe "${toUsername}" en la red local.`
          });
          return;
        }
        if (target.id === peer.id) {
          sendJson(ws, {
            type: 'friend:error',
            error: 'No puedes enviarte una solicitud a ti mismo.'
          });
          return;
        }

        const existing = friendRequests.find(
          (fr) =>
            (fr.fromId === peer.id && fr.toId === target.id) ||
            (fr.fromId === target.id && fr.toId === peer.id)
        );
        if (existing) {
          if (existing.status === 'accepted') {
            sendJson(ws, {
              type: 'friend:error',
              error: `${target.username} ya está en tu lista de amigos.`
            });
            return;
          }
          if (existing.status === 'pending') {
            if (existing.fromId === target.id) {
              existing.status = 'accepted';
              sendToPeer(peer.id, { type: 'friend:sync', friendRequests: getFriendsForPeer(peer.id) });
              sendToPeer(target.id, {
                type: 'friend:sync',
                friendRequests: getFriendsForPeer(target.id)
              });
            } else {
              sendJson(ws, {
                type: 'friend:error',
                error: `Ya enviaste una solicitud a ${target.username}.`
              });
            }
            return;
          }
          // Rejected previously -> reopen request
          existing.fromId = peer.id;
          existing.fromUsername = peer.username;
          existing.fromAvatar = peer.avatarUrl;
          existing.toId = target.id;
          existing.toUsername = target.username;
          existing.note = note;
          existing.status = 'pending';
          existing.createdAt = Date.now();
        } else {
          friendRequests.unshift({
            id: `fr-${crypto.randomUUID()}`,
            fromId: peer.id,
            fromUsername: peer.username,
            fromAvatar: peer.avatarUrl,
            toId: target.id,
            toUsername: target.username,
            note,
            status: 'pending',
            createdAt: Date.now()
          });
        }

        sendToPeer(peer.id, { type: 'friend:sync', friendRequests: getFriendsForPeer(peer.id) });
        sendToPeer(target.id, {
          type: 'friend:sync',
          friendRequests: getFriendsForPeer(target.id)
        });
        return;
      }

      if (type === 'friend:respond') {
        const requestId = typeof data.requestId === 'string' ? data.requestId : '';
        const action = data.action === 'accept' ? 'accepted' : 'rejected';
        const fr = friendRequests.find((item) => item.id === requestId && item.toId === peer.id);
        if (!fr) return;
        fr.status = action;
        sendToPeer(fr.fromId, { type: 'friend:sync', friendRequests: getFriendsForPeer(fr.fromId) });
        sendToPeer(fr.toId, { type: 'friend:sync', friendRequests: getFriendsForPeer(fr.toId) });
        return;
      }

      if (type === 'friend:remove') {
        const friendId = typeof data.friendId === 'string' ? data.friendId : '';
        const idx = friendRequests.findIndex(
          (fr) =>
            (fr.fromId === peer.id && fr.toId === friendId) ||
            (fr.fromId === friendId && fr.toId === peer.id)
        );
        if (idx === -1) return;
        friendRequests.splice(idx, 1);
        sendToPeer(peer.id, { type: 'friend:sync', friendRequests: getFriendsForPeer(peer.id) });
        sendToPeer(friendId, { type: 'friend:sync', friendRequests: getFriendsForPeer(friendId) });
        return;
      }

      if (type === 'chat:ping') {
        const toPeerId = typeof data.toPeerId === 'string' ? data.toPeerId : '';
        if (!toPeerId || !knownPeers.has(toPeerId)) return;
        sendToPeer(toPeerId, {
          type: 'chat:pinged',
          fromId: peer.id,
          fromUsername: peer.username,
          fromAvatar: peer.avatarUrl,
          timestamp: Date.now()
        });
        return;
      }

      if (type === 'forum:create') {
        const title = typeof data.title === 'string' ? data.title.trim().slice(0, 90) : '';
        const description =
          typeof data.description === 'string' ? data.description.trim().slice(0, 500) : '';
        const category =
          typeof data.category === 'string' && data.category.trim()
            ? data.category.trim().slice(0, 32)
            : 'General';
        const iconUrl = sanitizeAvatar(data.iconUrl);
        if (!title) return;

        const forumId =
          typeof data.id === 'string' && data.id ? data.id : `forum-${crypto.randomUUID()}`;
        if (forums.some((f) => f.id === forumId)) return;

        const initialText =
          typeof data.initialPost === 'string' ? data.initialPost.trim().slice(0, 2000) : '';
        const initialAttachments = sanitizeAttachments(data.attachments);
        const posts: ForumPost[] = [];
        if (initialText || initialAttachments) {
          posts.push({
            id: `post-${crypto.randomUUID()}`,
            forumId,
            authorId: peer.id,
            authorName: peer.username,
            authorHostname: peer.hostname,
            authorAvatar: peer.avatarUrl,
            authorNameColor: peer.nameColor,
            text: initialText,
            attachments: initialAttachments,
            timestamp: Date.now()
          });
        }

        const forum: ForumTopic = {
          id: forumId,
          title,
          description: description || 'Servidor de foro en la red local.',
          category,
          iconUrl,
          creatorId: peer.id,
          creatorName: peer.username,
          creatorHostname: peer.hostname,
          creatorAvatar: peer.avatarUrl,
          createdAt: Date.now(),
          posts
        };
        forums.unshift(forum);
        if (forums.length > MAX_FORUMS) forums.pop();
        broadcastAll({ type: 'forum:created', forum });
        return;
      }

      if (type === 'forum:update') {
        const forumId = typeof data.forumId === 'string' ? data.forumId : '';
        const targetForum = forums.find((f) => f.id === forumId);
        if (!targetForum) return;
        if (typeof data.title === 'string' && data.title.trim()) {
          targetForum.title = data.title.trim().slice(0, 90);
        }
        if (typeof data.description === 'string') {
          targetForum.description = data.description.trim().slice(0, 500);
        }
        if (Object.prototype.hasOwnProperty.call(data, 'iconUrl')) {
          targetForum.iconUrl = sanitizeAvatar(data.iconUrl);
        }
        broadcastAll({ type: 'forum:updated', forum: targetForum });
        return;
      }

      if (type === 'forum:post') {
        const forumId = typeof data.forumId === 'string' ? data.forumId : '';
        const text = typeof data.text === 'string' ? data.text.trim().slice(0, 2000) : '';
        const attachments = sanitizeAttachments(data.attachments);
        const replyTo = sanitizeReplyTo(data.replyTo);
        const targetForum = forums.find((f) => f.id === forumId);
        if (!targetForum || (!text && !attachments)) return;

        const postId =
          typeof data.id === 'string' && data.id ? data.id : `post-${crypto.randomUUID()}`;
        if (targetForum.posts.some((p) => p.id === postId)) return;

        const post: ForumPost = {
          id: postId,
          forumId,
          authorId: peer.id,
          authorName: peer.username,
          authorHostname: peer.hostname,
          authorAvatar: peer.avatarUrl,
          authorNameColor: peer.nameColor,
          text,
          attachments,
          replyTo,
          timestamp: Date.now()
        };
        targetForum.posts.push(post);
        broadcastAll({ type: 'forum:posted', forumId, post });
        return;
      }

      if (type === 'chat:react') {
        const channel =
          data.channel === 'dm'
            ? 'dm'
            : data.channel === 'forum'
              ? 'forum'
              : data.channel === 'minigroup'
                ? 'minigroup'
                : 'group';
        const messageId = typeof data.messageId === 'string' ? data.messageId : '';
        const forumId = typeof data.forumId === 'string' ? data.forumId : '';
        const groupId = typeof data.groupId === 'string' ? data.groupId : '';
        const emoji = typeof data.emoji === 'string' ? data.emoji.trim().slice(0, 16) : '';
        if (!messageId || !emoji) return;

        let targetItem:
          | { reactions?: Record<string, string[]>; senderId?: string; recipientId?: string }
          | undefined;
        let mgMembers: string[] | undefined;

        if (channel === 'group') {
          targetItem = groupMessages.find((m) => m.id === messageId && m.kind === 'message');
        } else if (channel === 'dm') {
          targetItem = directMessages.find(
            (m) => m.id === messageId && (m.senderId === peer.id || m.recipientId === peer.id)
          );
        } else if (channel === 'minigroup') {
          const mg = miniGroups.find((g) => g.id === groupId && g.memberIds.includes(peer.id));
          targetItem = mg?.messages.find((m) => m.id === messageId && m.kind === 'message');
          mgMembers = mg?.memberIds;
        } else if (channel === 'forum') {
          const f = forums.find((item) => item.id === forumId);
          targetItem = f?.posts.find((p) => p.id === messageId);
        }
        if (!targetItem) return;

        const currentMap: Record<string, string[]> = { ...(targetItem.reactions || {}) };
        const existingList = Array.isArray(currentMap[emoji]) ? [...currentMap[emoji]] : [];
        const idx = existingList.indexOf(peer.id);
        if (idx >= 0) {
          existingList.splice(idx, 1);
        } else {
          existingList.push(peer.id);
        }
        if (existingList.length === 0) {
          delete currentMap[emoji];
        } else {
          currentMap[emoji] = existingList;
        }
        targetItem.reactions = currentMap;

        const reactedPayload = {
          type: 'chat:reacted',
          channel,
          messageId,
          forumId: forumId || undefined,
          groupId: groupId || undefined,
          reactions: currentMap
        };
        if (channel === 'dm' && targetItem.senderId && targetItem.recipientId) {
          sendToPeer(targetItem.senderId, reactedPayload);
          if (targetItem.recipientId !== targetItem.senderId) {
            sendToPeer(targetItem.recipientId, reactedPayload);
          }
        } else if (channel === 'minigroup' && mgMembers) {
          for (const memberId of mgMembers) {
            sendToPeer(memberId, reactedPayload);
          }
        } else {
          broadcastAll(reactedPayload);
        }
        return;
      }

      if (type === 'webrtc:offer' || type === 'webrtc:answer' || type === 'webrtc:ice') {
        const toPeerId = typeof data.toPeerId === 'string' ? data.toPeerId : '';
        const target = knownPeers.get(toPeerId);
        if (!toPeerId || !target || !peerToSockets.has(toPeerId)) return;
        sendToPeer(toPeerId, {
          ...data,
          fromPeerId: peer.id
        });
        return;
      }

      if (type === 'chat:typing') {
        const target = typeof data.target === 'string' ? data.target : 'group';
        const isTyping = Boolean(data.isTyping);
        const payload = {
          type: 'chat:typing',
          fromPeerId: peer.id,
          username: peer.username,
          target,
          isTyping
        };
        if (target === 'group') {
          broadcastAll(payload, ws);
        } else {
          sendToPeer(target, payload);
        }
      }
    });

    ws.on('close', () => {
      const peerId = socketToPeer.get(ws);
      socketToPeer.delete(ws);
      if (!peerId) return;

      const set = peerToSockets.get(peerId);
      if (set) {
        set.delete(ws);
        if (set.size === 0) {
          peerToSockets.delete(peerId);
          const departing = knownPeers.get(peerId);
          if (departing) {
            const wasInvisible = departing.status === 'offline';
            departing.status = wasInvisible ? 'offline' : 'idle';
            departing.dndEnabled = false;
            departing.lastSeen = Date.now();
            knownPeers.set(peerId, departing);
            broadcastAll({ type: 'peer:updated', peer: toPublicPeer(departing) });

            const leftNotice: ChatMessage = {
              id: `sys-left-${peerId}-${Date.now()}`,
              channel: 'group',
              senderId: 'system',
              senderName: 'Sistema',
              senderHostname: departing.hostname,
              text: `${departing.username} cerró la extensión`,
              timestamp: Date.now(),
              kind: 'system'
            };
            appendUnique(groupMessages, leftNotice);
            broadcastAll({ type: 'chat:group', message: leftNotice });

            if (!wasInvisible) {
              void isLanIpAlive(departing.ip).then((alive) => {
                if (peerToSockets.has(peerId)) return;
                const current = knownPeers.get(peerId);
                if (!current) return;
                const verifiedStatus: PeerStatus = alive ? 'idle' : 'offline';
                if (current.status !== verifiedStatus) {
                  current.status = verifiedStatus;
                  knownPeers.set(peerId, current);
                  broadcastAll({ type: 'peer:updated', peer: toPublicPeer(current) });
                }
              });
            }
          }
        }
      }
    });
  });

  setInterval(() => {
    for (const [peerId, p] of knownPeers.entries()) {
      if (p.isAccessPoint || peerToSockets.has(peerId)) continue;
      if (!p.ip) continue;
      void isLanIpAlive(p.ip).then((alive) => {
        if (peerToSockets.has(peerId)) return;
        const current = knownPeers.get(peerId);
        if (!current) return;
        const nextStatus: PeerStatus = alive ? 'idle' : 'offline';
        if (current.status !== nextStatus) {
          current.status = nextStatus;
          knownPeers.set(peerId, current);
          broadcastAll({ type: 'peer:updated', peer: toPublicPeer(current) });
        }
      });
    }
  }, 25000);

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Loop Chat v1.3.0 escuchando en http://0.0.0.0:${PORT} (equipo: ${os.hostname()})`);
  });
}

createServer().catch((err) => {
  console.error('Error iniciando Loop Chat:', err);
  process.exit(1);
});
