#!/usr/bin/env node
/**
 * Loop Chat v1.3.0 — Hub de Red Local (cero dependencias externas)
 * Compatible con Linux, Windows y macOS.
 * Ejecutar en cualquier ordenador de la red: node loop-chat-hub.mjs
 * - Expone servidor HTTP + WebSocket en http://0.0.0.0:3980
 * - Un servidor compartido por toda la red local (30+ PCs en #general, MDs, Mini-grupos y Foros)
 * - Privacidad estricta: la IP de cada PC NUNCA se envía al resto de usuarios
 * - Detecta 4 estados: Conectado (verde), Ausente/sin extensión (naranja), No molestar (rojo) y Desconectado/apagado (gris)
 * - Descubre otros equipos/hubs en la red local vía UDP Broadcast (puerto 41234)
 */

import http from 'node:http';
import os from 'node:os';
import crypto from 'node:crypto';
import dgram from 'node:dgram';
import { execFile } from 'node:child_process';

const PORT = Number(process.env.PORT || 3980);
const UDP_PORT = Number(process.env.UDP_PORT || 41234);
const HUB_INSTANCE_ID = crypto.randomUUID();
const HOSTNAME = os.hostname();
const MAX_HISTORY = 350;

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

// Pre-seed LAN Access Point (DangerHoster) in idle (powered on without extension) until joined
knownPeers.set('lan-node-dangerhoster', {
  id: 'lan-node-dangerhoster',
  username: 'DangerHoster',
  hostname: 'Punto-Acceso-LAN',
  bio: 'Nodo de punto de acceso en la red local encendido. Pasa a Conectado si abre la extensión.',
  connectedAt: 0,
  lastSeen: Date.now(),
  status: 'idle',
  dndEnabled: false,
  browser: 'Punto de Red',
  osName: friendlyOsName(os.platform()),
  isUnnamed: false,
  isAccessPoint: true
});

function sanitizeAvatar(val) {
  if (typeof val !== 'string') return undefined;
  const trimmed = val.trim();
  if (!trimmed || trimmed.length > 160000) return undefined;
  return trimmed.startsWith('data:image/') ? trimmed : undefined;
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
  return friendRequests.filter((fr) => fr.fromId === peerId || fr.toId === peerId);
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
  socket.write(encodeWsFrame(JSON.stringify(data)));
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

const udp = dgram.createSocket({ type: 'udp4', reuseAddr: true });

function broadcastUdp(packet) {
  const msg = Buffer.from(JSON.stringify({ ...packet, hubId: HUB_INSTANCE_ID }), 'utf8');
  if (msg.length > 58000) return;
  for (const addr of getBroadcastAddresses()) {
    udp.send(msg, 0, msg.length, UDP_PORT, addr, () => {});
  }
}

udp.on('message', (raw) => {
  let pkt;
  try {
    pkt = JSON.parse(raw.toString('utf8'));
  } catch {
    return;
  }
  if (!pkt || pkt.hubId === HUB_INSTANCE_ID) return;

  if (pkt.type === 'lan:peers' && Array.isArray(pkt.peers)) {
    for (const remotePeer of pkt.peers) {
      if (!remotePeer?.id) continue;
      const existing = knownPeers.get(remotePeer.id);
      const updated = {
        ...existing,
        ...remotePeer,
        ip: undefined
      };
      knownPeers.set(updated.id, updated);
      const pub = toPublicPeer(updated);
      broadcastLocal({ type: existing ? 'peer:updated' : 'peer:joined', peer: pub });
    }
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
    const incoming = pkt.friendRequest;
    const idx = friendRequests.findIndex((fr) => fr.id === incoming.id);
    if (pkt.removed) {
      if (idx >= 0) friendRequests.splice(idx, 1);
    } else if (idx >= 0) {
      friendRequests[idx] = incoming;
    } else {
      friendRequests.unshift(incoming);
    }
    sendToLocalPeer(incoming.fromId, { type: 'friend:sync', friendRequests: getFriendsForPeer(incoming.fromId) });
    sendToLocalPeer(incoming.toId, { type: 'friend:sync', friendRequests: getFriendsForPeer(incoming.toId) });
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
});

udp.bind(UDP_PORT, () => {
  try {
    udp.setBroadcast(true);
  } catch {
    // ignore
  }
});

setInterval(() => {
  const ownPeers = Array.from(knownPeers.values()).filter(
    (p) => p.hubId === HUB_INSTANCE_ID && (p.status === 'online' || p.status === 'dnd' || p.status === 'idle')
  );
  if (ownPeers.length > 0) {
    broadcastUdp({
      type: 'lan:peers',
      peers: ownPeers.map((p) => ({ ...toPublicPeer(p), avatarUrl: undefined }))
    });
  }
}, 4500);

const hostCodes = new Map();

function makeShortHostCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 6; i += 1) {
    out += chars[crypto.randomInt(0, chars.length)];
  }
  return `HOST-${out}`;
}

function encodeLanCode(ip, port) {
  const m = String(ip || '').match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!m) return undefined;
  const o = m.slice(1).map(Number);
  const num = (((o[0] << 24) >>> 0) | ((o[1] << 16) >>> 0) | ((o[2] << 8) >>> 0) | (o[3] >>> 0)) >>> 0;
  const base = num.toString(36).toUpperCase();
  return port !== 3980 ? `LC-${base}-${port.toString(36).toUpperCase()}` : `LC-${base}`;
}

const server = http.createServer((req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  if (req.url === '/api/system-info') {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(
      JSON.stringify({
        hostname: HOSTNAME,
        platform: os.platform(),
        lanIps: getLanIps(),
        wsPort: PORT
      })
    );
    return;
  }

  if (req.url === '/api/host-codes' && req.method === 'POST') {
    let rawBody = '';
    req.on('data', (chunk) => {
      rawBody += chunk.toString('utf8');
    });
    req.on('end', () => {
      let body = {};
      try {
        body = rawBody ? JSON.parse(rawBody) : {};
      } catch {
        // ignore
      }
      const lanIp = getLanIps()[0] || '127.0.0.1';
      let code = makeShortHostCode();
      while (hostCodes.has(code)) code = makeShortHostCode();
      const lanCode = encodeLanCode(lanIp, PORT);
      const entry = {
        code,
        lanCode,
        hubUrl: `http://${lanIp}:${PORT}`,
        hostName: (body.hostName || HOSTNAME).slice(0, 32),
        hostname: HOSTNAME,
        lanIp,
        wsPort: PORT,
        createdAt: Date.now()
      };
      hostCodes.set(code, entry);
      if (lanCode) hostCodes.set(lanCode, entry);
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(entry));
    });
    return;
  }

  if (req.url && req.url.startsWith('/api/host-codes/') && req.method === 'GET') {
    const code = decodeURIComponent(req.url.slice('/api/host-codes/'.length)).trim().toUpperCase();
    const found = hostCodes.get(code);
    res.writeHead(found ? 200 : 404, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(found ? { found: true, ...found } : { found: false }));
    return;
  }

  res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end(`Loop Chat v1.3.0 Hub activo en ${HOSTNAME} (puerto ${PORT})`);
});

server.on('upgrade', (req, socket) => {
  if (req.url !== '/ws') {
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

  const rawRemote = req.socket.remoteAddress?.replace(/^::ffff:/, '') || '127.0.0.1';
  const resolvedIp =
    rawRemote === '127.0.0.1' || rawRemote === '::1' ? getLanIps()[0] || '127.0.0.1' : rawRemote;
  localSockets.set(socket, { peerId: null, ip: resolvedIp });

  let buffer = Buffer.alloc(0);

  socket.on('data', (chunk) => {
    buffer = Buffer.concat([buffer, chunk]);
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
      if (opcode !== 0x1) continue;

      let msg;
      try {
        msg = JSON.parse(payload.toString('utf8'));
      } catch {
        continue;
      }

      const meta = localSockets.get(socket);
      if (!meta) continue;

      if (msg.type === 'peer:hello') {
        const peerId =
          typeof msg.clientId === 'string' && msg.clientId.trim()
            ? msg.clientId.trim()
            : crypto.randomUUID();
        const hostname = (msg.hostname || HOSTNAME).trim().slice(0, 48);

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
        const wasOffline = !prevPeer || prevPeer.status === 'offline' || prevPeer.status === 'idle';
        const desiredStatus = sanitizePeerStatus(msg.status, 'online');
        const desiredDnd = Boolean(msg.dndEnabled || desiredStatus === 'dnd');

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
          osName: friendlyOsName(os.platform()),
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
          selfIp: meta.ip,
          peers: getPublicPeerList(),
          groupMessages,
          directMessages: peerDms,
          forums,
          miniGroups: getMiniGroupsForPeer(peerId),
          friendRequests: getFriendsForPeer(peerId)
        });

        const publicPeer = toPublicPeer(peer);
        if (wasOffline) {
          broadcastLocal({ type: 'peer:joined', peer: publicPeer }, socket);
        } else {
          broadcastLocal({ type: 'peer:updated', peer: publicPeer }, socket);
        }
        broadcastUdp({
          type: 'lan:peers',
          peers: [{ ...publicPeer, avatarUrl: undefined }]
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
        broadcastUdp({ type: 'lan:peers', peers: [{ ...pub, avatarUrl: undefined }] });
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
        broadcastUdp({ type: 'lan:peers', peers: [{ ...pub, avatarUrl: undefined }] });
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
          if (JSON.stringify(udpMsg).length > 54000) {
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
          if (JSON.stringify(udpDm).length > 54000) {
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
          group: { ...group, avatarUrl: undefined }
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
          group: { id: target.id, name: target.name, avatarUrl: undefined }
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
          if (JSON.stringify(udpMsg).length > 54000) {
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
          sendWs(socket, { type: 'friend:error', error: `No existe "${toUsername}" en la red local.` });
          continue;
        }
        if (target.id === peer.id) {
          sendWs(socket, { type: 'friend:error', error: 'No puedes enviarte solicitud a ti mismo.' });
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
        sendToLocalPeer(fr.fromId, { type: 'friend:sync', friendRequests: getFriendsForPeer(fr.fromId) });
        sendToLocalPeer(fr.toId, { type: 'friend:sync', friendRequests: getFriendsForPeer(fr.toId) });
        broadcastUdp({
          type: 'lan:friend_sync',
          friendRequest: { ...fr, fromAvatar: undefined }
        });
      } else if (msg.type === 'friend:remove') {
        const friendId = typeof msg.friendId === 'string' ? msg.friendId : '';
        const idx = friendRequests.findIndex(
          (fr) =>
            (fr.fromId === peer.id && fr.toId === friendId) ||
            (fr.fromId === friendId && fr.toId === peer.id)
        );
        if (idx === -1) continue;
        const [removed] = friendRequests.splice(idx, 1);
        sendToLocalPeer(peer.id, { type: 'friend:sync', friendRequests: getFriendsForPeer(peer.id) });
        sendToLocalPeer(friendId, { type: 'friend:sync', friendRequests: getFriendsForPeer(friendId) });
        broadcastUdp({
          type: 'lan:friend_sync',
          friendRequest: { ...removed, fromAvatar: undefined },
          removed: true
        });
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
          forum: { ...forum, creatorAvatar: undefined, iconUrl: undefined, posts: [] }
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
          forum: { id: f.id, title: f.title, description: f.description, iconUrl: undefined }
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
          if (JSON.stringify(udpPost).length > 54000) {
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
            departing.status = wasInvisible ? 'offline' : 'idle';
            departing.dndEnabled = false;
            departing.lastSeen = Date.now();
            knownPeers.set(meta.peerId, departing);
            broadcastLocal({ type: 'peer:updated', peer: toPublicPeer(departing) });
            broadcastUdp({ type: 'lan:peer_left', peerId: meta.peerId, status: departing.status });

            if (!wasInvisible) {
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
    if (p.isAccessPoint || peerToSockets.has(peerId) || p.hubId !== HUB_INSTANCE_ID) continue;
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

server.listen(PORT, '0.0.0.0', () => {
  const ips = getLanIps();
  console.log(`\n================================================`);
  console.log(`  LOOP CHAT v1.3.0 HOST ACTIVO en: ${HOSTNAME}`);
  console.log(`  Sistema: ${friendlyOsName(os.platform())} | Puerto local: ${PORT}`);
  if (ips.length > 0) {
    for (const ip of ips) {
      const code = encodeLanCode(ip, PORT);
      console.log(`  IP del host: ${ip}:${PORT}`);
      if (code) {
        console.log(`  Codigo facil para amigos: ${code}`);
      }
    }
  } else {
    console.log('  Aviso: no se detecto IP externa, usa localhost:3980 en este PC.');
  }
  console.log(`  Descubrimiento automatico LAN activo (UDP ${UDP_PORT})`);
  console.log(`================================================\n`);
});
