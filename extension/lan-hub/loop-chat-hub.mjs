#!/usr/bin/env node
/**
 * Loop Chat v2.0.2 — Agente de red (cero dependencias externas)
 * Compatible con Linux, Windows y macOS. Requiere Node.js 18+.
 *
 * DOS MODOS DE USO:
 *
 *  1) MODO LOCAL (P2P) — por defecto. Para hablar con gente de TU MISMA red (casa, oficina, clase).
 *     - Cada ordenador ejecuta este agente; la extensión habla con el agente de su propio PC
 *       (ws://127.0.0.1:3980) y los agentes se conectan DIRECTAMENTE entre sí por TCP.
 *     - Descubrimiento automático por UDP. Si tu red lo bloquea:  node loop-chat-hub.mjs --peer 192.168.1.20
 *
 *  2) MODO SERVIDOR — para hablar por INTERNET desde cualquier sitio.
 *     - Se ejecuta UNA vez en un servidor (VPS, Raspberry, PC siempre encendido):
 *           node loop-chat-hub.mjs --server --key MI_CLAVE --public-url https://chat.midominio.com
 *     - Los usuarios solo ponen la dirección del servidor (o un "código de invitación") en la extensión.
 *       No tienen que instalar nada.
 *
 * Datos guardados en ~/.loop-chat/state.json (sobreviven a reinicios).
 * Privacidad: las IPs de los usuarios NUNCA se envían a los demás usuarios.
 *
 * Variables opcionales: PORT (3980), P2P_PORT (41235), UDP_PORT (41234), LOOP_PEERS (ip1,ip2),
 *   LOOP_NET_KEY (clave de la red local), LOOP_DATA_DIR, LOOP_BIND, LOOP_MODE=server, LOOP_SERVER_KEY,
 *   LOOP_PUBLIC_URL, LOOP_TLS_CERT + LOOP_TLS_KEY (https/wss directo), LOOP_TRUST_PROXY=1 (detrás de Caddy/Nginx).
 */

import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import dgram from 'node:dgram';
import { execFile } from 'node:child_process';

const argv = process.argv.slice(2);
function argValues(flag) {
  const out = [];
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === flag && argv[i + 1]) out.push(argv[i + 1]);
  }
  return out;
}

const PORT = Number(process.env.PORT || 3980);
const P2P_PORT = Number(process.env.P2P_PORT || 41235);
const UDP_PORT = Number(process.env.UDP_PORT || 41234);
const MCAST_ADDR = '239.255.42.99';
const SERVER_MODE = argv.includes('--server') || process.env.LOOP_MODE === 'server';
const SERVER_KEY = process.env.LOOP_SERVER_KEY || argValues('--key')[0] || '';
const PUBLIC_URL = (process.env.LOOP_PUBLIC_URL || argValues('--public-url')[0] || '').replace(/\/+$/, '');
const TRUST_PROXY = process.env.LOOP_TRUST_PROXY === '1' || argv.includes('--trust-proxy');
// Modo local: solo tu navegador puede hablar con tu agente. Modo servidor: escucha a internet.
const BIND_HOST = process.env.LOOP_BIND || (SERVER_MODE ? '0.0.0.0' : '127.0.0.1');
const P2P_ENABLED = !SERVER_MODE || process.env.LOOP_P2P === 'on';
let TLS_OPTS = null;
if (process.env.LOOP_TLS_CERT && process.env.LOOP_TLS_KEY) {
  try {
    TLS_OPTS = { cert: fs.readFileSync(process.env.LOOP_TLS_CERT), key: fs.readFileSync(process.env.LOOP_TLS_KEY) };
  } catch (err) {
    console.log(`[!] No se pudo leer el certificado TLS: ${err.message}`);
  }
}
const MAX_CONN_PER_IP = Number(process.env.LOOP_MAX_CONN_PER_IP || 25);
const ipConnections = new Map();

function safeEqual(a, b) {
  const ha = crypto.createHash('sha256').update(String(a)).digest();
  const hb = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
}
const NET_KEY = process.env.LOOP_NET_KEY || '';
const DATA_DIR = process.env.LOOP_DATA_DIR || path.join(os.homedir(), '.loop-chat');
const STATE_FILE = path.join(DATA_DIR, 'state.json');

let persisted = {};
try {
  persisted = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')) || {};
} catch {
  persisted = {};
}
if (argValues('--peer').length) {
  persisted.manualPeers = Array.from(new Set([...(persisted.manualPeers || []), ...argValues('--peer')]));
}

const HUB_INSTANCE_ID = typeof persisted.hubId === 'string' && persisted.hubId ? persisted.hubId : crypto.randomUUID();
const HOSTNAME = os.hostname();
const MAX_HISTORY = 600;

const localSockets = new Map(); // socket -> { peerId, ip }
const peerToSockets = new Map(); // peerId -> Set<socket>
const knownPeers = new Map(); // peerId -> internalPeer (keeps ip internally only)
const groupMessages = [];
const directMessages = [];
const miniGroups = [];
const friendRequests = [];
const forums = [
  {
    id: 'forum-bienvenida-red',
    title: 'Anuncios de la red',
    description:
      'Canal principal tipo servidor para avisos técnicos, recursos compartidos y debates entre los equipos de la red local.',
    category: 'General',
    creatorId: 'system',
    creatorName: 'Red Local',
    creatorHostname: HOSTNAME,
    createdAt: Date.now(),
    posts: []
  }
];

function friendlyOsName(platform) {
  if (platform === 'linux') return 'Linux';
  if (platform === 'win32') return 'Windows';
  if (platform === 'darwin') return 'macOS';
  return platform || 'PC';
}

function restoreState() {
  for (const p of persisted.peers || []) {
    if (!p || !p.id) continue;
    knownPeers.set(p.id, { ...p, ip: undefined, status: 'offline', dndEnabled: false });
  }
  for (const m of persisted.groupMessages || []) groupMessages.push(m);
  for (const m of persisted.directMessages || []) directMessages.push(m);
  for (const g of persisted.miniGroups || []) miniGroups.push(g);
  for (const fr of persisted.friendRequests || []) friendRequests.push(fr);
  if (Array.isArray(persisted.forums) && persisted.forums.length) {
    forums.length = 0;
    for (const f of persisted.forums) forums.push(f);
  }
}
restoreState();

function sanitizeAvatar(val) {
  if (typeof val !== 'string') return undefined;
  const trimmed = val.trim();
  if (!trimmed || trimmed.length > 160000) return undefined;
  return trimmed.startsWith('data:image/') ? trimmed : undefined;
}

// Banner de perfil: imagen o GIF (data URL). Máx. ~900 KB de archivo (~1,25 M caracteres en base64)
function sanitizeBanner(val) {
  if (typeof val !== 'string') return undefined;
  const trimmed = val.trim();
  if (!trimmed) return '';
  if (trimmed.length > 1250000) return undefined;
  return /^data:image\/(gif|png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(trimmed) ? trimmed : undefined;
}

function bannerRevOf(val) {
  return val ? crypto.createHash('sha1').update(val).digest('hex').slice(0, 10) : '';
}

function sanitizeCustomStatus(val) {
  if (typeof val !== 'string') return undefined;
  return val.replace(/[\r\n]+/g, ' ').trim().slice(0, 80);
}

// El banner pesado NUNCA se manda en las listas de usuarios: solo un aviso (hasBannerImage + bannerRev).
// Quien quiera verlo lo pide con profile:get_banner.
function stripBannerReplacer(_key, value) {
  if (value && typeof value === 'object' && !Array.isArray(value) && typeof value.bannerImage === 'string') {
    const { bannerImage, ...rest } = value;
    return { ...rest, hasBannerImage: bannerImage.length > 0 };
  }
  return value;
}

function sanitizeHexColor(val) {
  if (typeof val !== 'string') return undefined;
  const trimmed = val.trim();
  return /^#[0-9a-fA-F]{6}$/.test(trimmed) ? trimmed.toUpperCase() : undefined;
}

function sanitizeAttachments(val) {
  if (!Array.isArray(val) || val.length === 0) return undefined;
  const out = [];
  for (const item of val.slice(0, 3)) {
    if (!item || typeof item !== 'object') continue;
    const dataUrl = typeof item.dataUrl === 'string' ? item.dataUrl.trim() : '';
    if (
      !dataUrl ||
      dataUrl.length > 600000 ||
      !/^data:[a-zA-Z0-9/+.-]+;base64,/.test(dataUrl)
    ) {
      continue;
    }
    const kind = item.kind === 'image' ? 'image' : 'file';
    out.push({
      id: typeof item.id === 'string' && item.id.trim() ? item.id.trim().slice(0, 64) : crypto.randomUUID(),
      kind,
      name:
        typeof item.name === 'string' && item.name.trim()
          ? item.name.trim().slice(0, 120)
          : kind === 'image'
            ? 'imagen.jpg'
            : 'archivo',
      mime:
        typeof item.mime === 'string' && item.mime.trim()
          ? item.mime.trim().slice(0, 80)
          : 'application/octet-stream',
      size: typeof item.size === 'number' && Number.isFinite(item.size) && item.size >= 0 ? item.size : 0,
      dataUrl
    });
  }
  return out.length > 0 ? out : undefined;
}

function sanitizeReplyTo(val) {
  if (!val || typeof val !== 'object') return undefined;
  const id = typeof val.id === 'string' ? val.id.trim().slice(0, 80) : '';
  const senderName = typeof val.senderName === 'string' ? val.senderName.trim().slice(0, 32) : '';
  const text = typeof val.text === 'string' ? val.text.trim().slice(0, 180) : '';
  if (!id || !senderName) return undefined;
  return { id, senderName, text: text || '📎 Adjunto' };
}

function toPublicPeer(peer) {
  if (!peer) return null;
  const { ip: _omittedIp, ...rest } = peer;
  if (rest.hideHostname) rest.hostname = 'Equipo oculto';
  return rest;
}

const ANON_CHARS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';

function makeAnonName(seed) {
  const digest = crypto.createHash('sha256').update(String(seed || Date.now())).digest();
  let suffix = '';
  for (let i = 0; i < 5; i += 1) {
    suffix += ANON_CHARS[digest[i] % ANON_CHARS.length];
  }
  return `Anonimo_${suffix}`;
}

function sanitizePeerStatus(val, fallback = 'online') {
  if (val === 'online' || val === 'idle' || val === 'dnd' || val === 'offline') {
    return val;
  }
  return fallback;
}

function isPrivateLanIp(ip) {
  if (!/^(\d{1,3}\.){3}\d{1,3}$/.test(String(ip || ''))) return false;
  const parts = ip.split('.').map(Number);
  if (parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) return false;
  if (parts[0] === 10) return true;
  if (parts[0] === 192 && parts[1] === 168) return true;
  if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
  return ip === '127.0.0.1';
}

function isLanIpAlive(ip) {
  if (!ip) return Promise.resolve(false);
  const clean = String(ip).trim();
  if (clean === '127.0.0.1' || getLanIps().includes(clean)) {
    return Promise.resolve(true);
  }
  if (!isPrivateLanIp(clean)) return Promise.resolve(false);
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

function isUsernameTaken(candidate, excludePeerId) {
  const lower = String(candidate || '').trim().toLowerCase();
  for (const [id, p] of knownPeers.entries()) {
    if (id !== excludePeerId && String(p.username || '').trim().toLowerCase() === lower) {
      return true;
    }
  }
  return false;
}

function getStatusRank(peer) {
  const eff = peer.dndEnabled || peer.status === 'dnd' ? 'dnd' : peer.status || 'offline';
  if (eff === 'online') return 0;
  if (eff === 'dnd') return 1;
  if (eff === 'idle') return 2;
  return 3;
}

function getPublicPeerList() {
  const arr = Array.from(knownPeers.values()).map(toPublicPeer);
  arr.sort((a, b) => {
    const rankDiff = getStatusRank(a) - getStatusRank(b);
    if (rankDiff !== 0) return rankDiff;
    if (Boolean(a.isAccessPoint) !== Boolean(b.isAccessPoint)) return a.isAccessPoint ? 1 : -1;
    return String(a.username || '').localeCompare(String(b.username || ''), 'es');
  });
  return arr;
}

function getFriendsForPeer(peerId) {
  return friendRequests.filter(
    (fr) => (fr.fromId === peerId || fr.toId === peerId) && fr.status !== 'removed'
  );
}

function getMiniGroupsForPeer(peerId) {
  return miniGroups.filter((mg) => mg.memberIds.includes(peerId));
}

function getLanIps() {
  const nets = os.networkInterfaces();
  const ips = [];
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      if (net.family === 'IPv4' && !net.internal) {
        ips.push(net.address);
      }
    }
  }
  return ips;
}

function getBroadcastAddresses() {
  const nets = os.networkInterfaces();
  const targets = new Set(['255.255.255.255']);
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      if (net.family === 'IPv4' && !net.internal && net.netmask) {
        const ipParts = net.address.split('.').map(Number);
        const maskParts = net.netmask.split('.').map(Number);
        const bcast = ipParts.map((part, idx) => (part | (~maskParts[idx] & 255))).join('.');
        targets.add(bcast);
      }
    }
  }
  return Array.from(targets);
}

function encodeWsFrame(text) {
  const payload = Buffer.from(text, 'utf8');
  const len = payload.length;
  let header;
  if (len < 126) {
    header = Buffer.alloc(2);
    header[0] = 0x81;
    header[1] = len;
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x81;
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x81;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([header, payload]);
}

function sendWs(socket, data) {
  if (socket.destroyed || !socket.writable) return;
  socket.write(encodeWsFrame(JSON.stringify(data, stripBannerReplacer)));
}

function broadcastLocal(data, excludeSocket = null) {
  for (const socket of localSockets.keys()) {
    if (socket !== excludeSocket) {
      sendWs(socket, data);
    }
  }
}

function sendToLocalPeer(peerId, data) {
  const set = peerToSockets.get(peerId);
  if (!set) return;
  for (const sock of set) {
    sendWs(sock, data);
  }
}

function pushUnique(list, msg) {
  if (list.some((m) => m.id === msg.id)) return false;
  list.push(msg);
  if (list.length > MAX_HISTORY) list.shift();
  return true;
}

function handleRemotePacket(pkt, link) {
  if (!pkt || pkt.hubId === HUB_INSTANCE_ID) return;
  if (pkt.type === 'lan:peers' && Array.isArray(pkt.peers)) {
    for (const remotePeer of pkt.peers) {
      if (!remotePeer?.id || remotePeer.hubId === HUB_INSTANCE_ID) continue;
      const existing = knownPeers.get(remotePeer.id);
      const updated = {
        ...existing,
        ...remotePeer,
        ip: undefined,
        hubId: remotePeer.hubId || pkt.hubId
      };
      knownPeers.set(updated.id, updated);
      const pub = toPublicPeer(updated);
      broadcastLocal({ type: existing ? 'peer:updated' : 'peer:joined', peer: pub });
    }
    if (pkt.full && link) syncToLink(link);
    scheduleNetInfo();
    scheduleSave();
  } else if (pkt.type === 'lan:sync') {
    mergeSync(pkt);
  } else if (pkt.type === 'lan:peer_left' && pkt.peerId) {
    const existing = knownPeers.get(pkt.peerId);
    if (existing) {
      existing.status = sanitizePeerStatus(pkt.status, 'offline');
      existing.dndEnabled = false;
      existing.lastSeen = Date.now();
      knownPeers.set(pkt.peerId, existing);
      broadcastLocal({ type: 'peer:updated', peer: toPublicPeer(existing) });
    }
  } else if (pkt.type === 'lan:group' && pkt.message) {
    if (pushUnique(groupMessages, pkt.message)) {
      broadcastLocal({ type: 'chat:group', message: pkt.message });
    }
  } else if (pkt.type === 'lan:dm' && pkt.message) {
    if (pushUnique(directMessages, pkt.message)) {
      sendToLocalPeer(pkt.message.recipientId, { type: 'chat:dm', message: pkt.message });
      if (pkt.message.senderId !== pkt.message.recipientId) {
        sendToLocalPeer(pkt.message.senderId, { type: 'chat:dm', message: pkt.message });
      }
    }
  } else if (pkt.type === 'lan:group_create' && pkt.group) {
    if (!miniGroups.some((g) => g.id === pkt.group.id)) {
      miniGroups.unshift(pkt.group);
      for (const mId of pkt.group.memberIds || []) {
        sendToLocalPeer(mId, { type: 'group:created', group: pkt.group });
      }
    }
  } else if (pkt.type === 'lan:group_update' && pkt.group) {
    const g = miniGroups.find((item) => item.id === pkt.group.id);
    if (g) {
      g.name = pkt.group.name;
      g.avatarUrl = pkt.group.avatarUrl;
      for (const mId of g.memberIds) {
        sendToLocalPeer(mId, { type: 'group:updated', group: g });
      }
    }
  } else if (pkt.type === 'lan:minigroup' && pkt.groupId && pkt.message) {
    const g = miniGroups.find((item) => item.id === pkt.groupId);
    if (g && pushUnique(g.messages, pkt.message)) {
      for (const mId of g.memberIds) {
        sendToLocalPeer(mId, { type: 'chat:minigroup', groupId: g.id, message: pkt.message });
      }
    }
  } else if (pkt.type === 'lan:friend_sync' && pkt.friendRequest) {
    applyFriendRequest(pkt.friendRequest);
  } else if (pkt.type === 'lan:typing' && pkt.payload) {
    if (pkt.targetPeerId) sendToLocalPeer(pkt.targetPeerId, pkt.payload);
    else broadcastLocal(pkt.payload);
  } else if (pkt.type === 'lan:ping' && pkt.payload?.toPeerId) {
    sendToLocalPeer(pkt.payload.toPeerId, pkt.payload);
  } else if (pkt.type === 'lan:forum_create' && pkt.forum) {
    if (!forums.some((f) => f.id === pkt.forum.id)) {
      forums.unshift(pkt.forum);
      broadcastLocal({ type: 'forum:created', forum: pkt.forum });
    }
  } else if (pkt.type === 'lan:forum_update' && pkt.forum) {
    const f = forums.find((item) => item.id === pkt.forum.id);
    if (f) {
      f.title = pkt.forum.title;
      f.description = pkt.forum.description;
      f.iconUrl = pkt.forum.iconUrl;
      broadcastLocal({ type: 'forum:updated', forum: f });
    }
  } else if (pkt.type === 'lan:forum_post' && pkt.forumId && pkt.post) {
    const f = forums.find((item) => item.id === pkt.forumId);
    if (f && !f.posts.some((p) => p.id === pkt.post.id)) {
      f.posts.push(pkt.post);
      broadcastLocal({ type: 'forum:posted', forumId: pkt.forumId, post: pkt.post });
    }
  } else if (pkt.type === 'lan:react' && pkt.messageId && pkt.reactions) {
    let targetItem;
    let mgMembers;
    if (pkt.channel === 'group') {
      targetItem = groupMessages.find((m) => m.id === pkt.messageId);
    } else if (pkt.channel === 'dm') {
      targetItem = directMessages.find((m) => m.id === pkt.messageId);
    } else if (pkt.channel === 'minigroup' && pkt.groupId) {
      const mg = miniGroups.find((g) => g.id === pkt.groupId);
      targetItem = mg?.messages.find((m) => m.id === pkt.messageId);
      mgMembers = mg?.memberIds;
    } else if (pkt.channel === 'forum' && pkt.forumId) {
      const f = forums.find((item) => item.id === pkt.forumId);
      targetItem = f?.posts.find((p) => p.id === pkt.messageId);
    }
    if (targetItem) {
      targetItem.reactions = pkt.reactions;
      const out = {
        type: 'chat:reacted',
        channel: pkt.channel,
        messageId: pkt.messageId,
        forumId: pkt.forumId,
        groupId: pkt.groupId,
        reactions: pkt.reactions
      };
      if (pkt.channel === 'dm' && targetItem.senderId && targetItem.recipientId) {
        sendToLocalPeer(targetItem.senderId, out);
        if (targetItem.recipientId !== targetItem.senderId) {
          sendToLocalPeer(targetItem.recipientId, out);
        }
      } else if (pkt.channel === 'minigroup' && mgMembers) {
        for (const mId of mgMembers) sendToLocalPeer(mId, out);
      } else {
        broadcastLocal(out);
      }
    }
  } else if (pkt.type === 'lan:webrtc' && pkt.payload?.toPeerId) {
    sendToLocalPeer(pkt.payload.toPeerId, pkt.payload);
  }
  scheduleSave();
}

// ======================================================================
//  CAPA P2P (v2.0.2): descubrimiento UDP + enlaces TCP directos entre PCs
//  - No hay servidor central: cada PC ejecuta este agente y se conecta
//    directamente (TCP) con el resto de agentes de la misma red.
//  - UDP solo se usa para "anunciarse" (beacons). Los mensajes viajan por TCP
//    (fiable, sin límite de 64 KB, con confirmación de enlace y heartbeat).
// ======================================================================

const links = new Map(); // hubId -> link
const discovered = new Map(); // hubId -> { ip, port, hostname, osName, firstSeen, lastSeen }
const dialing = new Set(); // hubId en proceso de conexión
const manualPeers = new Set(); // "ip" o "ip:puerto" añadidos a mano / por entorno
const MAX_FRAME = 14 * 1024 * 1024;

for (const addr of String(process.env.LOOP_PEERS || '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean)) {
  manualPeers.add(addr);
}
for (const addr of persisted.manualPeers || []) manualPeers.add(String(addr));

function isAllowedRemoteIp(ip) {
  const clean = String(ip || '').replace(/^::ffff:/, '');
  if (clean === '::1') return true;
  if (/^169\.254\./.test(clean)) return true; // link-local
  if (/^fe80:/i.test(clean) || /^f[cd][0-9a-f]{2}:/i.test(clean)) return true;
  return isPrivateLanIp(clean);
}

function networkSnapshot() {
  const computers = [
    {
      hubId: HUB_INSTANCE_ID,
      hostname: HOSTNAME,
      osName: friendlyOsName(os.platform()),
      self: true,
      online: true,
      users: countHubUsers(HUB_INSTANCE_ID)
    }
  ];
  for (const link of links.values()) {
    if (!link.ready) continue;
    computers.push({
      hubId: link.hubId,
      hostname: link.hostname,
      osName: link.osName,
      self: false,
      online: true,
      users: countHubUsers(link.hubId)
    });
  }
  let usersOnline = 0;
  for (const p of knownPeers.values()) {
    if (p.status === 'online' || p.status === 'dnd') usersOnline += 1;
  }
  return {
    mode: SERVER_MODE ? 'server' : 'local',
    total: computers.length,
    computers,
    usersOnline,
    manualPeers: Array.from(manualPeers),
    p2pPort: P2P_PORT,
    scanning: P2P_ENABLED
  };
}

function countHubUsers(hubId) {
  let n = 0;
  for (const p of knownPeers.values()) {
    if (p.hubId === hubId && (p.status === 'online' || p.status === 'dnd')) n += 1;
  }
  return n;
}

let netInfoTimer = null;
function scheduleNetInfo() {
  if (netInfoTimer) return;
  netInfoTimer = setTimeout(() => {
    netInfoTimer = null;
    broadcastLocal({ type: 'net:info', network: networkSnapshot() });
  }, 200);
}

// ---- Envío por los enlaces ----
function hubOf(peerId) {
  return knownPeers.get(peerId)?.hubId;
}

function targetHubIdsFor(packet) {
  const hubsOfPeers = (ids) => {
    const set = new Set();
    for (const id of ids || []) {
      const h = hubOf(id);
      if (h) set.add(h);
    }
    return set;
  };
  switch (packet.type) {
    case 'lan:dm':
      return hubsOfPeers([packet.message?.recipientId, packet.message?.senderId]);
    case 'lan:minigroup': {
      const g = miniGroups.find((x) => x.id === packet.groupId);
      return hubsOfPeers(g?.memberIds);
    }
    case 'lan:group_create':
      return hubsOfPeers(packet.group?.memberIds);
    case 'lan:group_update': {
      const g = miniGroups.find((x) => x.id === packet.group?.id);
      return hubsOfPeers(g?.memberIds);
    }
    case 'lan:friend_sync':
      return hubsOfPeers([packet.friendRequest?.fromId, packet.friendRequest?.toId]);
    case 'lan:typing':
      return packet.targetPeerId ? hubsOfPeers([packet.targetPeerId]) : null;
    case 'lan:ping':
    case 'lan:webrtc':
      return hubsOfPeers([packet.payload?.toPeerId]);
    case 'lan:react': {
      if (packet.channel === 'dm') {
        const m = directMessages.find((x) => x.id === packet.messageId);
        return hubsOfPeers([m?.senderId, m?.recipientId]);
      }
      if (packet.channel === 'minigroup') {
        const g = miniGroups.find((x) => x.id === packet.groupId);
        return hubsOfPeers(g?.memberIds);
      }
      return null;
    }
    default:
      return null; // todos
  }
}

function sendLink(link, obj) {
  if (!link || link.socket.destroyed) return;
  try {
    link.socket.write(`${JSON.stringify(obj)}\n`);
  } catch {
    // ignore
  }
}

function broadcastUdp(packet) {
  // (nombre histórico) Ahora reparte por TCP a los PCs que corresponda.
  const targets = targetHubIdsFor(packet);
  const frame = { t: 'p', p: { ...packet, hubId: HUB_INSTANCE_ID } };
  for (const link of links.values()) {
    if (!link.ready) continue;
    if (targets && !targets.has(link.hubId)) continue;
    sendLink(link, frame);
  }
  scheduleSave();
}

// ---- Registro y ciclo de vida de enlaces ----
function ownPublicPeers() {
  return Array.from(knownPeers.values())
    .filter((p) => p.hubId === HUB_INSTANCE_ID)
    .map((p) => toPublicPeer(p));
}

function attachLink(socket, remoteIp, initiator) {
  const link = {
    socket,
    remoteIp,
    initiator, // 'me' | 'them'
    hubId: null,
    hostname: '',
    osName: '',
    ready: false,
    lastRx: Date.now(),
    gotPeers: false
  };
  let buffer = '';
  socket.setNoDelay(true);
  socket.setKeepAlive(true, 5000);

  sendLink(link, {
    t: 'hello',
    v: 2,
    hubId: HUB_INSTANCE_ID,
    hostname: HOSTNAME,
    osName: friendlyOsName(os.platform()),
    key: NET_KEY ? crypto.createHash('sha256').update(NET_KEY).digest('hex') : ''
  });

  socket.on('data', (chunk) => {
    link.lastRx = Date.now();
    buffer += chunk.toString('utf8');
    if (buffer.length > MAX_FRAME) {
      socket.destroy();
      return;
    }
    let nl;
    while ((nl = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, nl);
      buffer = buffer.slice(nl + 1);
      if (!line) continue;
      let frame;
      try {
        frame = JSON.parse(line);
      } catch {
        continue;
      }
      onLinkFrame(link, frame);
    }
  });

  const finish = () => {
    if (link.closed) return;
    link.closed = true;
    if (link.hubId && links.get(link.hubId) === link) {
      links.delete(link.hubId);
      markHubPeersOffline(link.hubId);
      scheduleNetInfo();
      console.log(`  [P2P] Se desconectó ${link.hostname || link.remoteIp}`);
    }
  };
  socket.on('close', finish);
  socket.on('error', () => {
    try {
      socket.destroy();
    } catch {
      // ignore
    }
  });

  // Si en 6 s no hay hello válido, se descarta
  setTimeout(() => {
    if (!link.hubId && !socket.destroyed) socket.destroy();
  }, 6000);
  return link;
}

function onLinkFrame(link, frame) {
  if (!frame || typeof frame !== 'object') return;

  if (frame.t === 'hello') {
    const theirId = typeof frame.hubId === 'string' ? frame.hubId : '';
    if (!theirId || theirId === HUB_INSTANCE_ID) {
      link.socket.destroy();
      return;
    }
    const theirKey = typeof frame.key === 'string' ? frame.key : '';
    const myKey = NET_KEY ? crypto.createHash('sha256').update(NET_KEY).digest('hex') : '';
    if (theirKey !== myKey) {
      console.log(`  [P2P] Rechazado ${link.remoteIp}: clave de red distinta`);
      link.socket.destroy();
      return;
    }
    link.hubId = theirId;
    link.hostname = String(frame.hostname || link.remoteIp).slice(0, 48);
    link.osName = String(frame.osName || 'PC').slice(0, 24);

    const existing = links.get(theirId);
    if (existing && existing !== link && !existing.closed) {
      // Conexión duplicada (los dos se marcaron a la vez): se queda la iniciada por el ID mayor
      const keepInitiator = HUB_INSTANCE_ID > theirId ? 'me' : 'them';
      if (existing.initiator === keepInitiator) {
        link.socket.destroy();
        return;
      }
      existing.socket.destroy();
    }
    links.set(theirId, link);
    link.ready = true;
    if (!discovered.has(theirId)) {
      discovered.set(theirId, {
        ip: link.remoteIp,
        port: P2P_PORT,
        hostname: link.hostname,
        osName: link.osName,
        firstSeen: Date.now(),
        lastSeen: Date.now()
      });
    }
    console.log(`  [P2P] Conectado con ${link.hostname} (${link.osName})`);
    // 1) Mis usuarios (con foto) 2) cuando me envíe los suyos, sincronizo historial
    sendLink(link, {
      t: 'p',
      p: { type: 'lan:peers', peers: ownPublicPeers(), hubId: HUB_INSTANCE_ID, full: true }
    });
    scheduleNetInfo();
    return;
  }

  if (!link.ready) return;

  if (frame.t === 'ping') {
    sendLink(link, { t: 'pong' });
    return;
  }
  if (frame.t === 'pong') return;

  if (frame.t === 'p' && frame.p && typeof frame.p === 'object') {
    handleRemotePacket(frame.p, link);
  }
}

function markHubPeersOffline(hubId) {
  let changed = false;
  for (const [id, p] of knownPeers.entries()) {
    if (p.hubId === hubId && p.status !== 'offline') {
      p.status = 'offline';
      p.dndEnabled = false;
      p.lastSeen = Date.now();
      knownPeers.set(id, p);
      broadcastLocal({ type: 'peer:updated', peer: toPublicPeer(p) });
      changed = true;
    }
  }
  if (changed) scheduleSave();
}

// ---- Sincronización inicial al conectar dos PCs ----
function peerIdsOfHub(hubId) {
  const ids = new Set();
  for (const [id, p] of knownPeers.entries()) {
    if (p.hubId === hubId) ids.add(id);
  }
  return ids;
}

function syncToLink(link) {
  const remoteIds = peerIdsOfHub(link.hubId);
  const involvesRemote = (...ids) => ids.some((id) => remoteIds.has(id));
  sendLink(link, {
    t: 'p',
    p: {
      type: 'lan:sync',
      hubId: HUB_INSTANCE_ID,
      groupMessages,
      forums,
      directMessages: directMessages.filter((m) => involvesRemote(m.senderId, m.recipientId)),
      miniGroups: miniGroups.filter((g) => (g.memberIds || []).some((id) => remoteIds.has(id))),
      friendRequests: friendRequests.filter((fr) => involvesRemote(fr.fromId, fr.toId))
    }
  });
}

function mergeSync(pkt) {
  let touchedGroup = false;
  for (const m of pkt.groupMessages || []) {
    if (m && m.id && pushUnique(groupMessages, m)) {
      touchedGroup = true;
      broadcastLocal({ type: 'chat:group', message: m });
    }
  }
  if (touchedGroup) groupMessages.sort((a, b) => (a.timestamp || 0) - (b.timestamp || 0));

  for (const m of pkt.directMessages || []) {
    if (!m || !m.id) continue;
    if (pushUnique(directMessages, m)) {
      sendToLocalPeer(m.recipientId, { type: 'chat:dm', message: m });
      if (m.senderId !== m.recipientId) sendToLocalPeer(m.senderId, { type: 'chat:dm', message: m });
    }
  }

  for (const f of pkt.forums || []) {
    if (!f || !f.id) continue;
    const local = forums.find((x) => x.id === f.id);
    if (!local) {
      forums.push(f);
      broadcastLocal({ type: 'forum:created', forum: f });
      continue;
    }
    for (const post of f.posts || []) {
      if (!local.posts.some((p) => p.id === post.id)) {
        local.posts.push(post);
        broadcastLocal({ type: 'forum:posted', forumId: local.id, post });
      }
    }
    local.posts.sort((a, b) => (a.timestamp || 0) - (b.timestamp || 0));
  }

  for (const g of pkt.miniGroups || []) {
    if (!g || !g.id) continue;
    const local = miniGroups.find((x) => x.id === g.id);
    if (!local) {
      miniGroups.unshift(g);
      for (const mId of g.memberIds || []) sendToLocalPeer(mId, { type: 'group:created', group: g });
      continue;
    }
    for (const m of g.messages || []) {
      if (pushUnique(local.messages, m)) {
        for (const mId of local.memberIds) {
          sendToLocalPeer(mId, { type: 'chat:minigroup', groupId: local.id, message: m });
        }
      }
    }
    local.messages.sort((a, b) => (a.timestamp || 0) - (b.timestamp || 0));
  }

  for (const incoming of pkt.friendRequests || []) {
    applyFriendRequest(incoming);
  }
  scheduleSave();
}

function frStamp(fr) {
  return Number(fr?.updatedAt || fr?.createdAt || 0);
}

function applyFriendRequest(incoming) {
  if (!incoming || !incoming.id) return;
  const idx = friendRequests.findIndex((fr) => fr.id === incoming.id);
  if (idx >= 0) {
    if (frStamp(incoming) < frStamp(friendRequests[idx])) return;
    if (frStamp(incoming) === frStamp(friendRequests[idx]) && incoming.status === friendRequests[idx].status) return;
    friendRequests[idx] = { ...friendRequests[idx], ...incoming };
  } else {
    friendRequests.unshift(incoming);
  }
  sendToLocalPeer(incoming.fromId, { type: 'friend:sync', friendRequests: getFriendsForPeer(incoming.fromId) });
  sendToLocalPeer(incoming.toId, { type: 'friend:sync', friendRequests: getFriendsForPeer(incoming.toId) });
}

// ---- Descubrimiento UDP (solo "beacons") ----
const udp = dgram.createSocket({ type: 'udp4', reuseAddr: true });

function beaconBuffer() {
  return Buffer.from(
    JSON.stringify({
      t: 'loop-beacon',
      v: 2,
      hubId: HUB_INSTANCE_ID,
      port: P2P_PORT,
      hostname: HOSTNAME,
      osName: friendlyOsName(os.platform())
    }),
    'utf8'
  );
}

function sendBeacons() {
  const msg = beaconBuffer();
  for (const addr of getBroadcastAddresses()) {
    try {
      udp.send(msg, 0, msg.length, UDP_PORT, addr, () => {});
    } catch {
      // ignore
    }
  }
  try {
    udp.send(msg, 0, msg.length, UDP_PORT, MCAST_ADDR, () => {});
  } catch {
    // ignore
  }
}

udp.on('error', (err) => {
  console.log(`  [UDP] Aviso: ${err.message}`);
});

udp.on('message', (raw, rinfo) => {
  let b;
  try {
    b = JSON.parse(raw.toString('utf8'));
  } catch {
    return;
  }
  if (!b || b.t !== 'loop-beacon' || !b.hubId || b.hubId === HUB_INSTANCE_ID) return;
  if (!isAllowedRemoteIp(rinfo.address)) return;
  const prev = discovered.get(b.hubId);
  discovered.set(b.hubId, {
    ip: rinfo.address,
    port: Number(b.port) || P2P_PORT,
    hostname: String(b.hostname || rinfo.address).slice(0, 48),
    osName: String(b.osName || 'PC').slice(0, 24),
    firstSeen: prev?.firstSeen || Date.now(),
    lastSeen: Date.now()
  });
  maybeDial(b.hubId);
});

function maybeDial(hubId) {
  if (links.has(hubId) || dialing.has(hubId)) return;
  const d = discovered.get(hubId);
  if (!d) return;
  // Normalmente marca el ID mayor; si tras 5 s el otro no nos ha marcado, marcamos igualmente
  const myTurn = HUB_INSTANCE_ID > hubId || Date.now() - d.firstSeen > 5000;
  if (!myTurn) return;
  dialTo(d.ip, d.port, hubId);
}

function dialTo(ip, port, expectedHubId) {
  const key = expectedHubId || `${ip}:${port}`;
  if (dialing.has(key)) return;
  dialing.add(key);
  const socket = net.connect({ host: ip, port, timeout: 4000 });
  socket.once('connect', () => {
    socket.setTimeout(0);
    dialing.delete(key);
    attachLink(socket, ip, 'me');
  });
  const fail = () => {
    dialing.delete(key);
    try {
      socket.destroy();
    } catch {
      // ignore
    }
  };
  socket.once('timeout', fail);
  socket.once('error', fail);
}

function parseAddress(raw) {
  const m = String(raw || '')
    .trim()
    .replace(/^https?:\/\//, '')
    .match(/^([^\s:/]+)(?::(\d{2,5}))?$/);
  if (!m) return null;
  return { ip: m[1], port: m[2] ? Number(m[2]) : P2P_PORT };
}

function dialManualPeers() {
  for (const raw of manualPeers) {
    const a = parseAddress(raw);
    if (!a) continue;
    const already = Array.from(links.values()).some((l) => l.remoteIp === a.ip);
    if (!already) dialTo(a.ip, a.port, null);
  }
}

// TCP servidor P2P (acepta enlaces entrantes de la LAN)
const p2pServer = net.createServer((socket) => {
  const remote = String(socket.remoteAddress || '').replace(/^::ffff:/, '');
  if (!isAllowedRemoteIp(remote)) {
    socket.destroy();
    return;
  }
  attachLink(socket, remote, 'them');
});
p2pServer.on('error', (err) => {
  console.log(`  [P2P] No se pudo abrir el puerto ${P2P_PORT}: ${err.message}`);
});

function startDiscovery() {
  udp.bind(UDP_PORT, () => {
    try {
      udp.setBroadcast(true);
      udp.setMulticastTTL(2);
    } catch {
      // ignore
    }
    for (const ip of getLanIps()) {
      try {
        udp.addMembership(MCAST_ADDR, ip);
      } catch {
        // ignore
      }
    }
    sendBeacons();
  });
  setInterval(sendBeacons, 2500);
  setInterval(dialManualPeers, 7000);
  setInterval(() => {
    for (const hubId of discovered.keys()) maybeDial(hubId);
    // Heartbeat + detección de enlaces muertos
    const now = Date.now();
    for (const link of links.values()) {
      if (now - link.lastRx > 15000) {
        link.socket.destroy();
        continue;
      }
      sendLink(link, { t: 'ping' });
    }
  }, 4000);
}

// ---- Persistencia en disco (~/.loop-chat/state.json) ----
let saveTimer = null;
function slim(list, keepFull = 40) {
  return list.map((m, i) =>
    m && m.attachments && i < list.length - keepFull ? { ...m, attachments: undefined } : m
  );
}

function saveStateNow() {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const data = {
      version: 2,
      hubId: HUB_INSTANCE_ID,
      savedAt: Date.now(),
      manualPeers: Array.from(manualPeers),
      peers: Array.from(knownPeers.values()),
      groupMessages: slim(groupMessages),
      directMessages: slim(directMessages),
      miniGroups: miniGroups.map((g) => ({ ...g, messages: slim(g.messages || []) })),
      friendRequests,
      forums: forums.map((f) => ({ ...f, posts: slim(f.posts || []) }))
    };
    const tmp = `${STATE_FILE}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(data));
    fs.renameSync(tmp, STATE_FILE);
  } catch (err) {
    console.log(`  [Disco] No se pudo guardar el estado: ${err.message}`);
  }
}

function scheduleSave() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    saveStateNow();
  }, 1500);
}

process.on('SIGINT', () => {
  saveStateNow();
  process.exit(0);
});
process.on('SIGTERM', () => {
  saveStateNow();
  process.exit(0);
});


const EXT_ORIGIN = /^(chrome-extension|moz-extension|safari-web-extension|extension):\/\//i;
const EXTRA_ORIGINS = String(process.env.LOOP_ALLOWED_ORIGINS || '').split(',').map((x) => x.trim()).filter(Boolean); // solo para pruebas
const originAllowed = (o) => !o || EXT_ORIGIN.test(o) || EXTRA_ORIGINS.includes(o);

const requestHandler = (req, res) => {
  const origin = String(req.headers.origin || '');
  if (origin && originAllowed(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  }
  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }
  if (origin && !originAllowed(origin)) {
    res.writeHead(403);
    res.end('forbidden');
    return;
  }
  if (req.url === '/api/network') {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(networkSnapshot()));
    return;
  }
  if (req.url === '/health') {
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    res.end('ok');
    return;
  }
  if (req.url === '/api/system-info') {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(
      JSON.stringify({
        hostname: SERVER_MODE ? 'Servidor' : HOSTNAME,
        platform: SERVER_MODE ? 'server' : os.platform(),
        mode: SERVER_MODE ? 'server' : 'local',
        authRequired: Boolean(SERVER_KEY),
        usersOnline: peerToSockets.size,
        wsPort: PORT,
        p2pPort: P2P_PORT,
        version: '2.0.2'
      })
    );
    return;
  }
  res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end(
    SERVER_MODE
      ? `Loop Chat v2.0.2 · SERVIDOR activo · ${peerToSockets.size} usuario(s) conectado(s)`
      : `Loop Chat v2.0.2 · agente P2P activo en ${HOSTNAME} · ${links.size + 1} PC(s) en la red`
  );
};

const server = TLS_OPTS ? https.createServer(TLS_OPTS, requestHandler) : http.createServer(requestHandler);

server.on('upgrade', (req, socket) => {
  const wsOrigin = String(req.headers.origin || '');
  if (req.url !== '/ws' || (wsOrigin && !originAllowed(wsOrigin))) {
    socket.destroy();
    return;
  }
  const key = req.headers['sec-websocket-key'];
  if (!key) {
    socket.destroy();
    return;
  }

  const accept = crypto
    .createHash('sha1')
    .update(`${key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`)
    .digest('base64');

  socket.write(
    [
      'HTTP/1.1 101 Switching Protocols',
      'Upgrade: websocket',
      'Connection: Upgrade',
      `Sec-WebSocket-Accept: ${accept}`,
      '\r\n'
    ].join('\r\n')
  );

  let rawRemote = req.socket.remoteAddress?.replace(/^::ffff:/, '') || '127.0.0.1';
  if (TRUST_PROXY) {
    const fwd = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
    if (fwd) rawRemote = fwd;
  }
  const resolvedIp =
    !SERVER_MODE && (rawRemote === '127.0.0.1' || rawRemote === '::1') ? getLanIps()[0] || '127.0.0.1' : rawRemote;
  if (SERVER_MODE) {
    const n = (ipConnections.get(rawRemote) || 0) + 1;
    if (n > MAX_CONN_PER_IP) {
      socket.destroy();
      return;
    }
    ipConnections.set(rawRemote, n);
  }
  localSockets.set(socket, { peerId: null, ip: resolvedIp, ipKey: rawRemote, authed: !SERVER_KEY, rateT: Date.now(), rateN: 0 });
  socket.on('close', () => {
    if (!SERVER_MODE) return;
    const left = (ipConnections.get(rawRemote) || 1) - 1;
    if (left <= 0) ipConnections.delete(rawRemote);
    else ipConnections.set(rawRemote, left);
  });

  let buffer = Buffer.alloc(0);
  let fragParts = [];
  let fragLen = 0;
  let fragActive = false;

  socket.on('data', (chunk) => {
    buffer = Buffer.concat([buffer, chunk]);
    if (buffer.length > 16 * 1024 * 1024) {
      socket.destroy();
      return;
    }
    while (buffer.length >= 2) {
      const firstByte = buffer[0];
      const secondByte = buffer[1];
      const opcode = firstByte & 0x0f;
      const masked = (secondByte & 0x80) !== 0;
      let payloadLen = secondByte & 0x7f;
      let offset = 2;

      if (payloadLen === 126) {
        if (buffer.length < 4) return;
        payloadLen = buffer.readUInt16BE(2);
        offset = 4;
      } else if (payloadLen === 127) {
        if (buffer.length < 10) return;
        payloadLen = Number(buffer.readBigUInt64BE(2));
        offset = 10;
      }

      const maskLen = masked ? 4 : 0;
      if (buffer.length < offset + maskLen + payloadLen) return;

      let payload = buffer.subarray(offset + maskLen, offset + maskLen + payloadLen);
      if (masked) {
        const mask = buffer.subarray(offset, offset + 4);
        const unmasked = Buffer.alloc(payloadLen);
        for (let i = 0; i < payloadLen; i++) {
          unmasked[i] = payload[i] ^ mask[i % 4];
        }
        payload = unmasked;
      }

      buffer = buffer.subarray(offset + maskLen + payloadLen);

      if (opcode === 0x8) {
        socket.end();
        return;
      }
      if (opcode === 0x9) {
        socket.write(Buffer.from([0x8a, 0x00]));
        continue;
      }
      // Mensajes grandes (banners, imágenes...): los navegadores los parten en varios frames.
      const fin = (firstByte & 0x80) !== 0;
      if (opcode === 0x1) {
        if (!fin) {
          fragParts = [payload];
          fragLen = payload.length;
          fragActive = true;
          continue;
        }
      } else if (opcode === 0x0) {
        if (!fragActive) continue;
        fragParts.push(payload);
        fragLen += payload.length;
        if (fragLen > 16 * 1024 * 1024) {
          socket.destroy();
          return;
        }
        if (!fin) continue;
        payload = Buffer.concat(fragParts);
        fragParts = [];
        fragLen = 0;
        fragActive = false;
      } else {
        continue;
      }

      let msg;
      try {
        msg = JSON.parse(payload.toString('utf8'));
      } catch {
        continue;
      }

      const meta = localSockets.get(socket);
      if (!meta) continue;

      // Protección contra inundación (más estricta en modo servidor)
      const nowT = Date.now();
      if (nowT - meta.rateT > 10000) {
        meta.rateT = nowT;
        meta.rateN = 0;
      }
      meta.rateN += 1;
      if (meta.rateN > (SERVER_MODE ? 200 : 800)) {
        if (meta.rateN === (SERVER_MODE ? 201 : 801)) {
          sendWs(socket, { type: 'rate:limited', error: 'Vas demasiado rápido. Espera unos segundos.' });
        }
        continue;
      }
      // Con clave de servidor, nadie hace nada hasta identificarse correctamente
      if (SERVER_KEY && !meta.authed && msg.type !== 'peer:hello') continue;

      if (msg.type === 'profile:get_banner') {
        const target = knownPeers.get(String(msg.peerId || ''));
        sendWs(socket, {
          type: 'profile:banner',
          peerId: String(msg.peerId || ''),
          rev: target?.bannerRev || '',
          image: target?.bannerImage || ''
        });
        continue;
      }
      if (msg.type === 'net:get') {
        sendWs(socket, { type: 'net:info', network: networkSnapshot() });
        continue;
      }
      if (msg.type === 'net:add_peer') {
        const addr = parseAddress(msg.address);
        if (!addr || !isAllowedRemoteIp(addr.ip)) {
          sendWs(socket, { type: 'net:error', error: 'Dirección no válida (usa una IP de tu red local, ej. 192.168.1.20).' });
          continue;
        }
        manualPeers.add(addr.port === P2P_PORT ? addr.ip : `${addr.ip}:${addr.port}`);
        dialTo(addr.ip, addr.port, null);
        scheduleSave();
        sendWs(socket, { type: 'net:info', network: networkSnapshot() });
        continue;
      }
      if (msg.type === 'peer:check_name') {
        const wanted = typeof msg.username === 'string' ? msg.username.trim().slice(0, 32) : '';
        const meta0 = localSockets.get(socket);
        sendWs(socket, {
          type: 'peer:name_check',
          username: wanted,
          available: Boolean(wanted) && !isUsernameTaken(wanted, msg.clientId || meta0?.peerId)
        });
        continue;
      }

      if (msg.type === 'peer:hello') {
        if (SERVER_KEY && !safeEqual(msg.accessKey || '', SERVER_KEY)) {
          sendWs(socket, {
            type: 'auth:error',
            error: msg.accessKey
              ? 'La clave de acceso del servidor es incorrecta.'
              : 'Este servidor necesita una clave de acceso.'
          });
          setTimeout(() => socket.destroy(), 250);
          continue;
        }
        meta.authed = true;
        const peerId =
          typeof msg.clientId === 'string' && msg.clientId.trim()
            ? msg.clientId.trim()
            : crypto.randomUUID();
        const hostname = String(msg.hostname || (SERVER_MODE ? 'Equipo' : HOSTNAME)).trim().slice(0, 48);

        const providedName = typeof msg.username === 'string' ? msg.username.trim().slice(0, 32) : '';
        const isAnonFormat = /^Anonimo_[A-Z0-9]{5}$/i.test(providedName);
        let desiredUsername = providedName || makeAnonName(peerId);

        if (isUsernameTaken(desiredUsername, peerId)) {
          let suffix = 2;
          while (isUsernameTaken(`${desiredUsername.slice(0, 28)}-${suffix}`, peerId)) {
            suffix += 1;
          }
          desiredUsername = `${desiredUsername.slice(0, 28)}-${suffix}`;
        }

        if (meta.peerId && meta.peerId !== peerId) {
          peerToSockets.get(meta.peerId)?.delete(socket);
        }

        const prevPeer = knownPeers.get(peerId);
        if (msg.passive && prevPeer && (peerToSockets.get(peerId)?.size || 0) > 0) {
          // Socket secundario (segundo plano de la extensión): no cambia perfil ni estado
          meta.peerId = peerId;
          peerToSockets.get(peerId).add(socket);
          sendWs(socket, {
            type: 'session:init',
            self: toPublicPeer(prevPeer),
            selfIp: SERVER_MODE ? undefined : meta.ip,
            peers: getPublicPeerList(),
            groupMessages,
            directMessages: directMessages.filter((m) => m.senderId === peerId || m.recipientId === peerId),
            forums,
            miniGroups: getMiniGroupsForPeer(peerId),
            friendRequests: getFriendsForPeer(peerId),
            network: networkSnapshot()
          });
          continue;
        }
        const wasOffline = !prevPeer || prevPeer.status === 'offline' || prevPeer.status === 'idle';
        const desiredStatus = sanitizePeerStatus(msg.status, 'online');
        const desiredDnd = Boolean(msg.dndEnabled || desiredStatus === 'dnd');

        const nextBanner =
          msg.bannerImage !== undefined ? sanitizeBanner(msg.bannerImage) ?? (prevPeer?.bannerImage || '') : prevPeer?.bannerImage || '';
        const nextCustom =
          msg.customStatus !== undefined ? sanitizeCustomStatus(msg.customStatus) ?? '' : prevPeer?.customStatus || '';

        const peer = {
          id: peerId,
          username: desiredUsername,
          hostname,
          ip: meta.ip,
          avatarUrl: sanitizeAvatar(msg.avatarUrl) || prevPeer?.avatarUrl,
          bio: typeof msg.bio === 'string' ? msg.bio.trim().slice(0, 160) : prevPeer?.bio || '',
          bannerColor: sanitizeHexColor(msg.bannerColor) || prevPeer?.bannerColor,
          nameColor: sanitizeHexColor(msg.nameColor) || prevPeer?.nameColor,
          connectedAt:
            prevPeer && prevPeer.status !== 'offline' && prevPeer.status !== 'idle'
              ? prevPeer.connectedAt
              : Date.now(),
          lastSeen: Date.now(),
          status: desiredStatus,
          dndEnabled: desiredDnd,
          browser: typeof msg.browser === 'string' ? msg.browser.slice(0, 32) : 'Navegador',
          osName: SERVER_MODE
            ? String(msg.osName || prevPeer?.osName || 'PC').slice(0, 24)
            : friendlyOsName(os.platform()),
          allowFriendRequests:
            msg.allowFriendRequests !== undefined ? msg.allowFriendRequests !== false : prevPeer?.allowFriendRequests !== false,
          hideHostname: msg.hideHostname !== undefined ? Boolean(msg.hideHostname) : Boolean(prevPeer?.hideHostname),
          bannerImage: nextBanner,
          bannerRev: bannerRevOf(nextBanner),
          customStatus: nextCustom,
          isUnnamed: Boolean(msg.isUnnamed) || isAnonFormat,
          hubId: HUB_INSTANCE_ID
        };

        meta.peerId = peerId;
        knownPeers.set(peerId, peer);
        if (!peerToSockets.has(peerId)) {
          peerToSockets.set(peerId, new Set());
        }
        peerToSockets.get(peerId).add(socket);

        const peerDms = directMessages.filter(
          (m) => m.senderId === peerId || m.recipientId === peerId
        );

        sendWs(socket, {
          type: 'session:init',
          self: toPublicPeer(peer),
          selfIp: SERVER_MODE ? undefined : meta.ip,
          peers: getPublicPeerList(),
          groupMessages,
          directMessages: peerDms,
          forums,
          miniGroups: getMiniGroupsForPeer(peerId),
          friendRequests: getFriendsForPeer(peerId),
          network: networkSnapshot()
        });

        const publicPeer = toPublicPeer(peer);
        if (wasOffline) {
          broadcastLocal({ type: 'peer:joined', peer: publicPeer }, socket);
        } else {
          broadcastLocal({ type: 'peer:updated', peer: publicPeer }, socket);
        }
        broadcastUdp({
          type: 'lan:peers',
          peers: [publicPeer]
        });
        continue;
      }

      if (!meta.peerId) continue;
      const peer = knownPeers.get(meta.peerId);
      if (!peer) continue;

      if (msg.type === 'peer:status') {
        const nextStatus = sanitizePeerStatus(msg.status, peer.status || 'online');
        const nextDnd =
          typeof msg.dndEnabled === 'boolean'
            ? msg.dndEnabled
            : nextStatus === 'dnd'
              ? true
              : nextStatus === 'online'
                ? false
                : Boolean(peer.dndEnabled);
        peer.status = nextStatus;
        peer.dndEnabled = nextDnd;
        peer.lastSeen = Date.now();
        knownPeers.set(peer.id, peer);
        const pub = toPublicPeer(peer);
        broadcastLocal({ type: 'peer:updated', peer: pub });
        broadcastUdp({ type: 'lan:peers', peers: [pub] });
      } else if (msg.type === 'peer:rename' || msg.type === 'peer:update_profile') {
        const nextName =
          typeof msg.username === 'string' && msg.username.trim()
            ? msg.username.trim().slice(0, 32)
            : peer.username;

        if (nextName !== peer.username && isUsernameTaken(nextName, peer.id)) {
          sendWs(socket, {
            type: 'peer:profile_error',
            error: `El nombre "${nextName}" ya está ocupado en la red.`
          });
          continue;
        }

        if (Object.prototype.hasOwnProperty.call(msg, 'avatarUrl')) {
          peer.avatarUrl = sanitizeAvatar(msg.avatarUrl);
        }
        if (Object.prototype.hasOwnProperty.call(msg, 'bio')) {
          peer.bio = typeof msg.bio === 'string' ? msg.bio.trim().slice(0, 160) : '';
        }
        if (Object.prototype.hasOwnProperty.call(msg, 'bannerColor')) {
          peer.bannerColor = sanitizeHexColor(msg.bannerColor);
        }
        if (Object.prototype.hasOwnProperty.call(msg, 'nameColor')) {
          peer.nameColor = sanitizeHexColor(msg.nameColor);
        }
        if (Object.prototype.hasOwnProperty.call(msg, 'allowFriendRequests')) {
          peer.allowFriendRequests = msg.allowFriendRequests !== false;
        }
        if (Object.prototype.hasOwnProperty.call(msg, 'hideHostname')) {
          peer.hideHostname = Boolean(msg.hideHostname);
        }
        if (Object.prototype.hasOwnProperty.call(msg, 'bannerImage')) {
          const nb = sanitizeBanner(msg.bannerImage);
          if (nb === undefined) {
            sendWs(socket, { type: 'peer:profile_error', error: 'El banner no es válido o pesa demasiado (máx. 900 KB, formatos GIF, PNG, JPG o WebP).' });
          } else {
            peer.bannerImage = nb;
            peer.bannerRev = bannerRevOf(nb);
          }
        }
        if (Object.prototype.hasOwnProperty.call(msg, 'customStatus')) {
          peer.customStatus = sanitizeCustomStatus(msg.customStatus) ?? '';
        }
        peer.username = nextName;
        peer.isUnnamed = /^Anonimo_[A-Z0-9]{5}$/i.test(nextName);
        peer.lastSeen = Date.now();
        knownPeers.set(peer.id, peer);

        for (const fr of friendRequests) {
          if (fr.fromId === peer.id) {
            fr.fromUsername = peer.username;
            fr.fromAvatar = peer.avatarUrl;
          }
          if (fr.toId === peer.id) {
            fr.toUsername = peer.username;
          }
        }

        const pub = toPublicPeer(peer);
        broadcastLocal({ type: 'peer:updated', peer: pub });
        broadcastUdp({ type: 'lan:peers', peers: [pub] });
      } else if (msg.type === 'chat:group') {
        const cleanText = typeof msg.text === 'string' ? msg.text.trim().slice(0, 2000) : '';
        const attachments = sanitizeAttachments(msg.attachments);
        const replyTo = sanitizeReplyTo(msg.replyTo);
        if (!cleanText && !attachments) continue;
        const chatMsg = {
          id: msg.id || crypto.randomUUID(),
          channel: 'group',
          senderId: peer.id,
          senderName: peer.username,
          senderHostname: peer.hostname,
          senderAvatar: peer.avatarUrl,
          senderNameColor: peer.nameColor,
          text: cleanText,
          attachments,
          replyTo,
          timestamp: Date.now(),
          kind: 'message',
          transport: 'relay'
        };
        if (pushUnique(groupMessages, chatMsg)) {
          broadcastLocal({ type: 'chat:group', message: chatMsg });
          const udpMsg = { ...chatMsg, senderAvatar: undefined };
          if (JSON.stringify(udpMsg).length > 6000000) {
            udpMsg.attachments = undefined;
            if (!udpMsg.text) udpMsg.text = '📎 Adjunto compartido en el Hub';
          }
          broadcastUdp({ type: 'lan:group', message: udpMsg });
        }
      } else if (msg.type === 'chat:dm') {
        const target = knownPeers.get(msg.toPeerId);
        const cleanText = typeof msg.text === 'string' ? msg.text.trim().slice(0, 2000) : '';
        const attachments = sanitizeAttachments(msg.attachments);
        const replyTo = sanitizeReplyTo(msg.replyTo);
        if (!target || (!cleanText && !attachments)) continue;
        const dmMsg = {
          id: msg.id || crypto.randomUUID(),
          channel: 'dm',
          senderId: peer.id,
          senderName: peer.username,
          senderHostname: peer.hostname,
          senderAvatar: peer.avatarUrl,
          senderNameColor: peer.nameColor,
          recipientId: target.id,
          recipientName: target.username,
          text: cleanText,
          attachments,
          replyTo,
          timestamp: Date.now(),
          kind: 'message',
          transport: 'relay'
        };
        if (pushUnique(directMessages, dmMsg)) {
          sendToLocalPeer(peer.id, { type: 'chat:dm', message: dmMsg });
          if (target.id !== peer.id) {
            sendToLocalPeer(target.id, { type: 'chat:dm', message: dmMsg });
          }
          const udpDm = { ...dmMsg, senderAvatar: undefined };
          if (JSON.stringify(udpDm).length > 6000000) {
            udpDm.attachments = undefined;
            if (!udpDm.text) udpDm.text = '📎 Adjunto compartido en el Hub';
          }
          broadcastUdp({ type: 'lan:dm', message: udpDm });
        }
      } else if (msg.type === 'group:create') {
        const name = typeof msg.name === 'string' ? msg.name.trim().slice(0, 48) : '';
        const rawMembers = Array.isArray(msg.memberIds) ? msg.memberIds : [];
        const memberSet = new Set([peer.id]);
        for (const m of rawMembers) {
          if (typeof m === 'string' && knownPeers.has(m)) memberSet.add(m);
        }
        if (!name || memberSet.size < 2) continue;
        const groupId = typeof msg.id === 'string' && msg.id ? msg.id : `mg-${crypto.randomUUID()}`;
        if (miniGroups.some((g) => g.id === groupId)) continue;
        const group = {
          id: groupId,
          name,
          avatarUrl: sanitizeAvatar(msg.avatarUrl),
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
          sendToLocalPeer(memberId, { type: 'group:created', group });
        }
        broadcastUdp({
          type: 'lan:group_create',
          group
        });
      } else if (msg.type === 'group:update') {
        const target = miniGroups.find((g) => g.id === msg.groupId);
        if (!target || !target.memberIds.includes(peer.id)) continue;
        if (typeof msg.name === 'string' && msg.name.trim()) {
          target.name = msg.name.trim().slice(0, 48);
        }
        if (Object.prototype.hasOwnProperty.call(msg, 'avatarUrl')) {
          target.avatarUrl = sanitizeAvatar(msg.avatarUrl);
        }
        for (const memberId of target.memberIds) {
          sendToLocalPeer(memberId, { type: 'group:updated', group: target });
        }
        broadcastUdp({
          type: 'lan:group_update',
          group: { id: target.id, name: target.name, avatarUrl: target.avatarUrl }
        });
      } else if (msg.type === 'chat:minigroup') {
        const target = miniGroups.find((g) => g.id === msg.groupId);
        const cleanText = typeof msg.text === 'string' ? msg.text.trim().slice(0, 2000) : '';
        const attachments = sanitizeAttachments(msg.attachments);
        const replyTo = sanitizeReplyTo(msg.replyTo);
        if (!target || !target.memberIds.includes(peer.id) || (!cleanText && !attachments)) continue;
        const msgId = msg.id || crypto.randomUUID();
        const chatMsg = {
          id: msgId,
          channel: 'minigroup',
          groupId: target.id,
          senderId: peer.id,
          senderName: peer.username,
          senderHostname: peer.hostname,
          senderAvatar: peer.avatarUrl,
          senderNameColor: peer.nameColor,
          text: cleanText,
          attachments,
          replyTo,
          timestamp: Date.now(),
          kind: 'message',
          transport: 'relay'
        };
        if (pushUnique(target.messages, chatMsg)) {
          for (const memberId of target.memberIds) {
            sendToLocalPeer(memberId, { type: 'chat:minigroup', groupId: target.id, message: chatMsg });
          }
          const udpMsg = { ...chatMsg, senderAvatar: undefined };
          if (JSON.stringify(udpMsg).length > 6000000) {
            udpMsg.attachments = undefined;
            if (!udpMsg.text) udpMsg.text = '📎 Adjunto compartido';
          }
          broadcastUdp({ type: 'lan:minigroup', groupId: target.id, message: udpMsg });
        }
      } else if (msg.type === 'friend:request') {
        const toUsername = typeof msg.toUsername === 'string' ? msg.toUsername.trim() : '';
        const note = typeof msg.note === 'string' ? msg.note.trim().slice(0, 120) : undefined;
        if (!toUsername) continue;
        const target = Array.from(knownPeers.values()).find(
          (p) => p.username.toLowerCase() === toUsername.toLowerCase() && !p.isAccessPoint
        );
        if (!target) {
          sendWs(socket, { type: 'friend:error', error: `No existe "${toUsername}" en esta red.` });
          continue;
        }
        if (target.id === peer.id) {
          sendWs(socket, { type: 'friend:error', error: 'No puedes enviarte solicitud a ti mismo.' });
          continue;
        }
        if (target.allowFriendRequests === false) {
          sendWs(socket, { type: 'friend:error', error: `${target.username} no acepta solicitudes de amistad ahora mismo.` });
          continue;
        }
        const existing = friendRequests.find(
          (fr) =>
            (fr.fromId === peer.id && fr.toId === target.id) ||
            (fr.fromId === target.id && fr.toId === peer.id)
        );
        let syncedFr = existing;
        if (existing) {
          if (existing.status === 'accepted') {
            sendWs(socket, { type: 'friend:error', error: `${target.username} ya es tu amigo.` });
            continue;
          }
          if (existing.status === 'pending') {
            if (existing.fromId === target.id) {
              existing.status = 'accepted';
              existing.updatedAt = Date.now();
            } else {
              sendWs(socket, { type: 'friend:error', error: `Solicitud ya enviada a ${target.username}.` });
              continue;
            }
          } else {
            existing.fromId = peer.id;
            existing.fromUsername = peer.username;
            existing.fromAvatar = peer.avatarUrl;
            existing.toId = target.id;
            existing.toUsername = target.username;
            existing.note = note;
            existing.status = 'pending';
            existing.createdAt = Date.now();
            existing.updatedAt = existing.createdAt;
          }
        } else {
          syncedFr = {
            id: `fr-${crypto.randomUUID()}`,
            fromId: peer.id,
            fromUsername: peer.username,
            fromAvatar: peer.avatarUrl,
            toId: target.id,
            toUsername: target.username,
            note,
            status: 'pending',
            createdAt: Date.now()
          };
          friendRequests.unshift(syncedFr);
        }
        sendToLocalPeer(peer.id, { type: 'friend:sync', friendRequests: getFriendsForPeer(peer.id) });
        sendToLocalPeer(target.id, { type: 'friend:sync', friendRequests: getFriendsForPeer(target.id) });
        broadcastUdp({
          type: 'lan:friend_sync',
          friendRequest: { ...syncedFr, fromAvatar: undefined }
        });
      } else if (msg.type === 'friend:respond') {
        const fr = friendRequests.find((item) => item.id === msg.requestId && item.toId === peer.id);
        if (!fr) continue;
        fr.status = msg.action === 'accept' ? 'accepted' : 'rejected';
        fr.updatedAt = Date.now();
        sendToLocalPeer(fr.fromId, { type: 'friend:sync', friendRequests: getFriendsForPeer(fr.fromId) });
        sendToLocalPeer(fr.toId, { type: 'friend:sync', friendRequests: getFriendsForPeer(fr.toId) });
        broadcastUdp({
          type: 'lan:friend_sync',
          friendRequest: { ...fr, fromAvatar: undefined }
        });
      } else if (msg.type === 'friend:remove') {
        const friendId = typeof msg.friendId === 'string' ? msg.friendId : '';
        const removed = friendRequests.find(
          (fr) =>
            fr.status !== 'removed' &&
            ((fr.fromId === peer.id && fr.toId === friendId) ||
              (fr.fromId === friendId && fr.toId === peer.id))
        );
        if (!removed) continue;
        removed.status = 'removed';
        removed.updatedAt = Date.now();
        sendToLocalPeer(peer.id, { type: 'friend:sync', friendRequests: getFriendsForPeer(peer.id) });
        sendToLocalPeer(friendId, { type: 'friend:sync', friendRequests: getFriendsForPeer(friendId) });
        broadcastUdp({
          type: 'lan:friend_sync',
          friendRequest: { ...removed, fromAvatar: undefined }
        });
      } else if (msg.type === 'chat:typing') {
        const targetRaw = typeof msg.target === 'string' ? msg.target : '';
        if (!targetRaw) continue;
        const isGroup = targetRaw === 'group';
        if (!isGroup && !knownPeers.has(targetRaw)) continue;
        const typingPayload = {
          type: 'chat:typing',
          fromPeerId: peer.id,
          username: peer.username,
          target: isGroup ? 'group' : 'dm',
          isTyping: Boolean(msg.isTyping)
        };
        if (isGroup) broadcastLocal(typingPayload, socket);
        else sendToLocalPeer(targetRaw, typingPayload);
        broadcastUdp({ type: 'lan:typing', payload: typingPayload, targetPeerId: isGroup ? undefined : targetRaw });
      } else if (msg.type === 'chat:ping') {
        const toPeerId = typeof msg.toPeerId === 'string' ? msg.toPeerId : '';
        if (!toPeerId || !knownPeers.has(toPeerId)) continue;
        const pingPayload = {
          type: 'chat:pinged',
          toPeerId,
          fromId: peer.id,
          fromUsername: peer.username,
          fromAvatar: peer.avatarUrl,
          timestamp: Date.now()
        };
        sendToLocalPeer(toPeerId, pingPayload);
        broadcastUdp({ type: 'lan:ping', payload: { ...pingPayload, fromAvatar: undefined } });
      } else if (msg.type === 'forum:create') {
        if (typeof msg.title !== 'string' || !msg.title.trim()) continue;
        const forumId = msg.id || `forum-${crypto.randomUUID()}`;
        if (forums.some((f) => f.id === forumId)) continue;
        const posts = [];
        const initialText = typeof msg.initialPost === 'string' ? msg.initialPost.trim().slice(0, 2000) : '';
        const initialAttachments = sanitizeAttachments(msg.attachments);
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
        const forum = {
          id: forumId,
          title: msg.title.trim().slice(0, 90),
          description: (msg.description || 'Servidor de foro en la red local.').trim().slice(0, 500),
          category: (msg.category || 'General').trim().slice(0, 32),
          iconUrl: sanitizeAvatar(msg.iconUrl),
          creatorId: peer.id,
          creatorName: peer.username,
          creatorHostname: peer.hostname,
          creatorAvatar: peer.avatarUrl,
          createdAt: Date.now(),
          posts
        };
        forums.unshift(forum);
        broadcastLocal({ type: 'forum:created', forum });
        broadcastUdp({
          type: 'lan:forum_create',
          forum: { ...forum, creatorAvatar: undefined }
        });
      } else if (msg.type === 'forum:update') {
        const f = forums.find((item) => item.id === msg.forumId);
        if (!f) continue;
        if (typeof msg.title === 'string' && msg.title.trim()) f.title = msg.title.trim().slice(0, 90);
        if (typeof msg.description === 'string') f.description = msg.description.trim().slice(0, 500);
        if (Object.prototype.hasOwnProperty.call(msg, 'iconUrl')) {
          f.iconUrl = sanitizeAvatar(msg.iconUrl);
        }
        broadcastLocal({ type: 'forum:updated', forum: f });
        broadcastUdp({
          type: 'lan:forum_update',
          forum: { id: f.id, title: f.title, description: f.description, iconUrl: f.iconUrl }
        });
      } else if (msg.type === 'forum:post') {
        const f = forums.find((item) => item.id === msg.forumId);
        const cleanText = typeof msg.text === 'string' ? msg.text.trim().slice(0, 2000) : '';
        const attachments = sanitizeAttachments(msg.attachments);
        const replyTo = sanitizeReplyTo(msg.replyTo);
        if (!f || (!cleanText && !attachments)) continue;
        const post = {
          id: msg.id || `post-${crypto.randomUUID()}`,
          forumId: f.id,
          authorId: peer.id,
          authorName: peer.username,
          authorHostname: peer.hostname,
          authorAvatar: peer.avatarUrl,
          authorNameColor: peer.nameColor,
          text: cleanText,
          attachments,
          replyTo,
          timestamp: Date.now()
        };
        if (!f.posts.some((p) => p.id === post.id)) {
          f.posts.push(post);
          broadcastLocal({ type: 'forum:posted', forumId: f.id, post });
          const udpPost = { ...post, authorAvatar: undefined };
          if (JSON.stringify(udpPost).length > 6000000) {
            udpPost.attachments = undefined;
            if (!udpPost.text) udpPost.text = '📎 Adjunto compartido en el Hub';
          }
          broadcastUdp({
            type: 'lan:forum_post',
            forumId: f.id,
            post: udpPost
          });
        }
      } else if (msg.type === 'chat:react') {
        const channel =
          msg.channel === 'dm'
            ? 'dm'
            : msg.channel === 'forum'
              ? 'forum'
              : msg.channel === 'minigroup'
                ? 'minigroup'
                : 'group';
        const messageId = typeof msg.messageId === 'string' ? msg.messageId : '';
        const forumId = typeof msg.forumId === 'string' ? msg.forumId : '';
        const groupId = typeof msg.groupId === 'string' ? msg.groupId : '';
        const emoji = typeof msg.emoji === 'string' ? msg.emoji.trim().slice(0, 16) : '';
        if (!messageId || !emoji) continue;
        let targetItem;
        let mgMembers;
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
        if (!targetItem) continue;
        const currentMap = { ...(targetItem.reactions || {}) };
        const list = Array.isArray(currentMap[emoji]) ? [...currentMap[emoji]] : [];
        const idx = list.indexOf(peer.id);
        if (idx >= 0) list.splice(idx, 1);
        else list.push(peer.id);
        if (list.length === 0) delete currentMap[emoji];
        else currentMap[emoji] = list;
        targetItem.reactions = currentMap;
        const reacted = {
          type: 'chat:reacted',
          channel,
          messageId,
          forumId: forumId || undefined,
          groupId: groupId || undefined,
          reactions: currentMap
        };
        if (channel === 'dm' && targetItem.senderId && targetItem.recipientId) {
          sendToLocalPeer(targetItem.senderId, reacted);
          if (targetItem.recipientId !== targetItem.senderId) {
            sendToLocalPeer(targetItem.recipientId, reacted);
          }
        } else if (channel === 'minigroup' && mgMembers) {
          for (const mId of mgMembers) sendToLocalPeer(mId, reacted);
        } else {
          broadcastLocal(reacted);
        }
        broadcastUdp({
          type: 'lan:react',
          channel,
          messageId,
          forumId: forumId || undefined,
          groupId: groupId || undefined,
          reactions: currentMap
        });
      } else if (
        (msg.type === 'webrtc:offer' || msg.type === 'webrtc:answer' || msg.type === 'webrtc:ice') &&
        msg.toPeerId
      ) {
        const target = knownPeers.get(msg.toPeerId);
        if (!target || !peerToSockets.has(msg.toPeerId)) continue;
        const forwarded = { ...msg, fromPeerId: peer.id };
        sendToLocalPeer(msg.toPeerId, forwarded);
        broadcastUdp({ type: 'lan:webrtc', payload: forwarded });
      }
    }
  });

  socket.on('close', () => {
    const meta = localSockets.get(socket);
    localSockets.delete(socket);
    if (meta?.peerId) {
      const set = peerToSockets.get(meta.peerId);
      if (set) {
        set.delete(socket);
        if (set.size === 0) {
          peerToSockets.delete(meta.peerId);
          const departing = knownPeers.get(meta.peerId);
          if (departing) {
            const wasInvisible = departing.status === 'offline';
            departing.status = wasInvisible || SERVER_MODE ? 'offline' : 'idle';
            departing.dndEnabled = false;
            departing.lastSeen = Date.now();
            knownPeers.set(meta.peerId, departing);
            broadcastLocal({ type: 'peer:updated', peer: toPublicPeer(departing) });
            broadcastUdp({ type: 'lan:peer_left', peerId: meta.peerId, status: departing.status });

            if (!wasInvisible && !SERVER_MODE) {
              void isLanIpAlive(departing.ip).then((alive) => {
                if (peerToSockets.has(meta.peerId)) return;
                const current = knownPeers.get(meta.peerId);
                if (!current) return;
                const verifiedStatus = alive ? 'idle' : 'offline';
                if (current.status !== verifiedStatus) {
                  current.status = verifiedStatus;
                  knownPeers.set(meta.peerId, current);
                  broadcastLocal({ type: 'peer:updated', peer: toPublicPeer(current) });
                  broadcastUdp({ type: 'lan:peer_left', peerId: meta.peerId, status: verifiedStatus });
                }
              });
            }
          }
        }
      }
    }
  });

  socket.on('error', () => {
    socket.destroy();
  });
});

setInterval(() => {
  for (const [peerId, p] of knownPeers.entries()) {
    if (SERVER_MODE || p.isAccessPoint || peerToSockets.has(peerId) || p.hubId !== HUB_INSTANCE_ID) continue;
    if (!p.ip) continue;
    void isLanIpAlive(p.ip).then((alive) => {
      if (peerToSockets.has(peerId)) return;
      const current = knownPeers.get(peerId);
      if (!current) return;
      const nextStatus = alive ? 'idle' : 'offline';
      if (current.status !== nextStatus) {
        current.status = nextStatus;
        knownPeers.set(peerId, current);
        broadcastLocal({ type: 'peer:updated', peer: toPublicPeer(current) });
        broadcastUdp({ type: 'lan:peer_left', peerId, status: nextStatus });
      }
    });
  }
}, 25000);

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.log(`\n[!] El puerto ${PORT} ya está en uso: probablemente Loop Chat ya está funcionando en este PC.\n`);
    process.exit(0);
  }
  console.log(`[!] Error del servidor local: ${err.message}`);
});

function inviteCode() {
  const payload = { u: PUBLIC_URL || `http://TU_IP_PUBLICA:${PORT}`, k: SERVER_KEY || '' };
  return `LC1-${Buffer.from(JSON.stringify(payload)).toString('base64url')}`;
}

server.listen(PORT, BIND_HOST, () => {
  const scheme = TLS_OPTS ? 'https' : 'http';
  console.log(`\n================================================`);
  if (SERVER_MODE) {
    console.log(`  LOOP CHAT v2.0.2 · SERVIDOR ACTIVO`);
    console.log(`  Escuchando en: ${BIND_HOST}:${PORT} (${TLS_OPTS ? 'https/wss' : 'http/ws'})`);
    console.log(`  Clave de acceso: ${SERVER_KEY ? 'SÍ (los usuarios deben introducirla)' : 'NO (cualquiera con la dirección puede entrar)'}`);
    console.log(`  Dirección pública: ${PUBLIC_URL || '(no indicada: usa --public-url https://tu-dominio)'}`);
    console.log(`  Código de invitación para tus usuarios:`);
    console.log(`     ${inviteCode()}`);
    console.log(`  Datos guardados en: ${DATA_DIR}`);
  } else {
    p2pServer.listen(P2P_PORT, '0.0.0.0');
    startDiscovery();
    setTimeout(dialManualPeers, 1500);
    console.log(`  LOOP CHAT v2.0.2 · AGENTE P2P ACTIVO en: ${HOSTNAME}`);
    console.log(`  Sistema: ${friendlyOsName(os.platform())} | Extensión -> ${scheme === 'https' ? 'wss' : 'ws'}://${BIND_HOST}:${PORT}/ws`);
    console.log(`  Red P2P: TCP ${P2P_PORT} | Descubrimiento automático: UDP ${UDP_PORT}`);
    if (manualPeers.size) console.log(`  PCs añadidos a mano: ${Array.from(manualPeers).join(', ')}`);
    console.log(`  Datos guardados en: ${DATA_DIR}`);
    console.log(`  Deja esta ventana abierta (o instala el autoarranque).`);
  }
  console.log(`================================================\n`);
});
