(() => {
  const isBrowserNamespace =
    typeof browser !== 'undefined' && typeof browser?.runtime?.getURL === 'function';
  const ext = isBrowserNamespace ? browser : typeof chrome !== 'undefined' ? chrome : null;

  function callExt(ctx, methodName, ...args) {
    const fn = ctx?.[methodName];
    if (typeof fn !== 'function') return Promise.resolve(undefined);
    if (isBrowserNamespace) {
      try {
        return Promise.resolve(fn.apply(ctx, args));
      } catch (err) {
        return Promise.reject(err);
      }
    }
    return new Promise((resolve, reject) => {
      try {
        let settled = false;
        const maybePromise = fn.apply(ctx, [
          ...args,
          (res) => {
            if (settled) return;
            settled = true;
            const lastErr = ext?.runtime?.lastError;
            if (lastErr) reject(new Error(lastErr.message || String(lastErr)));
            else resolve(res);
          }
        ]);
        if (maybePromise && typeof maybePromise.then === 'function') {
          maybePromise.then(
            (res) => {
              if (!settled) {
                settled = true;
                resolve(res);
              }
            },
            (err) => {
              if (!settled) {
                settled = true;
                reject(err);
              }
            }
          );
        }
      } catch (err) {
        reject(err);
      }
    });
  }

  const PRESET_AVATARS = [
    { id: 'cyber', label: 'Nexo', bg: '#1374F6', fg: '#FFFFFF', glyph: '◈' },
    { id: 'solar', label: 'Solar', bg: '#EA7D00', fg: '#FFFFFF', glyph: '☀' },
    { id: 'mint', label: 'Nodo', bg: '#059669', fg: '#FFFFFF', glyph: '⬢' },
    { id: 'violet', label: 'Pulsar', bg: '#7C3AED', fg: '#FFFFFF', glyph: '✦' },
    { id: 'crimson', label: 'Fénix', bg: '#DC2626', fg: '#FFFFFF', glyph: '▲' },
    { id: 'slate', label: 'Acero', bg: '#334155', fg: '#E2E8F0', glyph: '⌘' },
    { id: 'teal', label: 'Onda', bg: '#0D9488', fg: '#FFFFFF', glyph: '≈' },
    { id: 'gold', label: 'Faro', bg: '#D97706', fg: '#FFFFFF', glyph: '★' }
  ].map((p) => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="16" fill="${p.bg}"/><text x="50%" y="54%" dominant-baseline="middle" text-anchor="middle" font-family="Arial,sans-serif" font-size="30" font-weight="700" fill="${p.fg}">${p.glyph}</text></svg>`;
    return { ...p, dataUrl: `data:image/svg+xml;utf8,${encodeURIComponent(svg)}` };
  });

  const CAT_COLORS = ['#1374F6', '#EA7D00', '#22C55E', '#A855F7', '#EC4899', '#EF4444', '#14B8A6', '#EAB308'];
  const PROFILE_COLOR_PRESETS = ['#1374F6', '#5865F2', '#EA7D00', '#7C3AED', '#EC4899', '#10B981', '#EF4444', '#F59E0B', '#06B6D4', '#E4E4E7'];
  const QUICK_EMOJIS = ['👍', '❤️', '😂', '🔥', '🎉', '👀', '✅', '🚀'];

  function sanitizeHexColor(val) {
    if (typeof val !== 'string') return '';
    const trimmed = val.trim();
    return /^#[0-9a-fA-F]{6}$/.test(trimmed) ? trimmed.toUpperCase() : '';
  }

  const state = {
    theme: 'dark',
    selfId: '',
    selfIp: '',
    showSelfIp: false,
    username: '',
    bio: '',
    avatarUrl: '',
    bannerColor: '',
    nameColor: '',
    presenceStatus: 'online', // 'online' | 'idle' | 'dnd' | 'offline'
    dndEnabled: false,
    hostname: detectDefaultHost(),
    browserLabel: detectBrowserLabel(),
    osLabel: detectOsLabel(),
    hubUrl: 'http://127.0.0.1:3980',
    connected: false,
    peers: [],
    groupMessages: [],
    dmMessages: [],
    miniGroups: [],
    friendRequests: [],
    forums: [],
    typingByTarget: {},
    activeView: 'group', // 'friends' | 'peers' | 'group' | 'dm:<id>' | 'mg:<id>' | 'forum:<id>'
    friendsSubTab: 'online', // 'online' | 'all' | 'pending' | 'add'
    unreadByKey: {}, // 'group' | 'dm:<peerId>' | 'mg:<id>' | 'forum:<id>'
    unreadSenders: {}, // peerId -> { count, lastChannelKey }
    lastActivityByDm: {}, // peerId -> timestamp
    closedDmIds: [],
    pinCategories: [], // [{ id, name, color, peerIds: [] }]
    nicknames: {}, // peerId -> local mote
    membersOpen: true,
    chatSearch: '',
    friendsSearch: '',
    peersSearch: '',
    pendingAttachments: [],
    replyTo: null,
    notificationsEnabled: true,
    soundEnabled: true,
    network: null,
    bannerImage: '',
    bannerCache: {},
    profileModalPeerId: null,
    customStatus: '',
    accent: '',
    compact: false,
    quietOn: false,
    quietFrom: '22:00',
    quietTo: '08:00',
    drafts: {},
    lastTypingSent: 0,
    connectionMode: 'local',
    serverUrl: '',
    serverKey: '',
    authError: '',
    authBlocked: false,
    bootGrace: true,
    uiScale: 100,
    timeFormat: '24',
    reduceMotion: false,
    soundVolume: 60,
    notifyPreview: true,
    notifyFriend: true,
    notifyGroup: false,
    allowFriendRequests: true,
    hideHostname: false,
    overlayOpen: true,
    setupDone: false,
    setupAvatarDraft: '',
    setupBannerDraft: '',
    hostSession: null,
    githubInfo: null,
    editingForumId: null,
    forumIconDraft: undefined,
    editingMiniGroupId: null,
    mgAvatarDraft: undefined,
    moteTargetPeerId: null,
    selectedCatColor: CAT_COLORS[0]
  };

  let ws = null;
  let wsBridgePort = null;
  let wsBridgeOpen = false;
  let preferWsBridge = false;
  let reconnectTimer = null;
  let typingTimer = null;
  let splashDone = false;
  const rtcMap = new Map();

  // DOM helpers
  const $ = (id) => document.getElementById(id);

  function detectDefaultHost() {
    const plat = (navigator.platform || 'PC').split(' ')[0];
    return `${plat}-Local`;
  }

  function detectOsLabel() {
    const ua = navigator.userAgent || '';
    if (/Linux/i.test(ua)) return 'Linux';
    if (/Windows/i.test(ua)) return 'Windows';
    if (/Mac/i.test(ua)) return 'macOS';
    return navigator.platform || 'PC';
  }

  function detectBrowserLabel() {
    const ua = navigator.userAgent || '';
    if (/OPR|Opera/i.test(ua)) return 'Opera';
    if (/Edg/i.test(ua)) return 'Edge';
    if (/Firefox/i.test(ua)) return 'Firefox';
    if (/Safari/i.test(ua) && !/Chrome/i.test(ua)) return 'Safari';
    return 'Chrome';
  }

  const ANON_CHARS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';

  function makeAnonName(seed) {
    let code = '';
    if (seed) {
      let hash = 2166136261;
      const s = String(seed);
      for (let i = 0; i < s.length; i += 1) {
        hash ^= s.charCodeAt(i);
        hash = Math.imul(hash, 16777619) >>> 0;
      }
      for (let i = 0; i < 5; i += 1) {
        hash = Math.imul(hash ^ (i * 37), 1664525) + 1013904223;
        code += ANON_CHARS[(hash >>> 0) % ANON_CHARS.length];
      }
    } else {
      for (let i = 0; i < 5; i += 1) {
        code += ANON_CHARS[Math.floor(Math.random() * ANON_CHARS.length)];
      }
    }
    return `Anonimo_${code}`;
  }

  const SYNC_PERSIST_KEYS = new Set([
    'theme',
    'clientId',
    'username',
    'bio',
    'bannerColor',
    'nameColor',
    'profileSetupDone',
    'presenceStatus',
    'dndEnabled',
    'hubUrl',
    'nicknames',
    'pinCategories',
    'connectionMode',
    'serverUrl',
    'uiScale',
    'timeFormat',
    'reduceMotion',
    'soundVolume',
    'notifyPreview',
    'notifyFriend',
    'notifyGroup',
    'allowFriendRequests',
    'hideHostname',
    'customStatus',
    'accent',
    'compact',
    'quietOn',
    'quietFrom',
    'quietTo'
  ]);

  function getCookieVal(name) {
    try {
      const target = `${encodeURIComponent(name)}=`;
      for (const part of String(document.cookie || '').split(';')) {
        const trimmed = part.trim();
        if (trimmed.startsWith(target)) {
          return JSON.parse(decodeURIComponent(trimmed.slice(target.length)));
        }
      }
    } catch {
      // ignore
    }
    return undefined;
  }

  function setCookieVal(name, value) {
    try {
      const serialized = JSON.stringify(value);
      if (serialized.length > 1800) return;
      document.cookie = `${encodeURIComponent(name)}=${encodeURIComponent(serialized)}; path=/; max-age=${365 * 24 * 60 * 60}; SameSite=Lax`;
    } catch {
      // ignore
    }
  }

  async function readStorageArea(area, keys) {
    if (!area) return {};
    try {
      const res = await callExt(area, 'get', keys);
      return res || {};
    } catch {
      return {};
    }
  }

  async function storageGet(keys) {
    const [localRes, syncRes] = await Promise.all([
      readStorageArea(ext?.storage?.local, keys),
      readStorageArea(ext?.storage?.sync, keys)
    ]);
    const out = {};
    for (const k of keys) {
      if (localRes[k] !== undefined && localRes[k] !== '') {
        out[k] = localRes[k];
        continue;
      }
      if (syncRes[k] !== undefined && syncRes[k] !== '') {
        out[k] = syncRes[k];
        continue;
      }
      try {
        const raw = localStorage.getItem(`lc_ext_${k}`);
        if (raw !== null) {
          const parsed = JSON.parse(raw);
          if (parsed !== '') {
            out[k] = parsed;
            continue;
          }
        }
      } catch {
        // ignore
      }
      const ck = getCookieVal(`lc_ext_${k}`);
      if (ck !== undefined && ck !== '') {
        out[k] = ck;
      }
    }
    return out;
  }

  function storageSet(obj) {
    if (ext?.storage?.local) {
      callExt(ext.storage.local, 'set', obj).catch(() => {});
    }
    const syncPayload = {};
    for (const [k, v] of Object.entries(obj)) {
      if (SYNC_PERSIST_KEYS.has(k)) {
        syncPayload[k] = v;
        setCookieVal(`lc_ext_${k}`, v);
      }
      try {
        localStorage.setItem(`lc_ext_${k}`, JSON.stringify(v));
      } catch {
        // ignore
      }
    }
    if (Object.keys(syncPayload).length > 0 && ext?.storage?.sync) {
      callExt(ext.storage.sync, 'set', syncPayload).catch(() => {});
    }
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function formatClock(ts) {
    return new Date(ts || Date.now()).toLocaleTimeString('es-ES', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: state.timeFormat === '12'
    });
  }

  function resolveEffectiveStatus(status, dndEnabled) {
    if (dndEnabled || status === 'dnd') return 'dnd';
    if (status === 'idle') return 'idle';
    if (status === 'offline') return 'offline';
    return 'online';
  }

  function getPresenceMeta(status, dndEnabled) {
    const key = resolveEffectiveStatus(status, dndEnabled);
    if (key === 'dnd') {
      return { key: 'dnd', label: 'No molestar', shortLabel: 'No molestar', isAway: false };
    }
    if (key === 'idle') {
      return {
        key: 'idle',
        label: 'Ausente (sin extensión)',
        shortLabel: 'Ausente',
        isAway: true
      };
    }
    if (key === 'offline') {
      return {
        key: 'offline',
        label: 'Desconectado (PC apagado)',
        shortLabel: 'Desconectado',
        isAway: true
      };
    }
    return { key: 'online', label: 'Conectado (En línea)', shortLabel: 'En línea', isAway: false };
  }

  function getStatusRank(peer) {
    const s = resolveEffectiveStatus(peer?.status, peer?.dndEnabled);
    if (s === 'online') return 0;
    if (s === 'dnd') return 1;
    if (s === 'idle') return 2;
    return 3;
  }

  function getDisplayName(peer) {
    if (!peer) return 'Usuario';
    const mote = state.nicknames[peer.id];
    if (mote && mote.trim()) return mote.trim();
    return peer.username || 'Usuario';
  }

  function getPeerById(id) {
    return state.peers.find((p) => p.id === id) || null;
  }

  function getInitials(name) {
    const parts = String(name || '?').trim().split(/\s+/).slice(0, 2);
    return parts.map((p) => p[0] || '').join('').toUpperCase() || '?';
  }

  // Avatares por defecto: animal + color de fondo. Se asignan solos (según el ID del usuario)
  // únicamente cuando el perfil NO tiene foto. No son "iconos rápidos": no se pueden elegir.
  const DEFAULT_ANIMALS = ['python', 'armadillo', 'iguana', 'quagga', 'skunk', 'raccoon'];
  const DEFAULT_AVATAR_COLORS = ['#1374F6', '#EA7D00', '#22A06B', '#8B5CF6', '#E5484D', '#14B8A6', '#D6409F', '#B7791F'];

  function hashString(str) {
    let h = 2166136261;
    const v = String(str || '?');
    for (let i = 0; i < v.length; i += 1) {
      h ^= v.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  function defaultAvatarFor(id, name) {
    const h = hashString(id || name || '?');
    return {
      animal: DEFAULT_ANIMALS[h % DEFAULT_ANIMALS.length],
      color: DEFAULT_AVATAR_COLORS[(h >>> 8) % DEFAULT_AVATAR_COLORS.length]
    };
  }

  function defaultAvatarHtml(id, name) {
    const d = defaultAvatarFor(id, name);
    return `<span class="def-av" style="background:${d.color}"><img src="icons/animals/${d.animal}.png" alt="" draggable="false" /></span>`;
  }

  function renderAvatarHtml(name, avatarUrl, cls = 'avatar-sm', status = null, id = null) {
    const inner = avatarUrl
      ? `<img src="${escapeHtml(avatarUrl)}" alt="${escapeHtml(name)}" />`
      : id
        ? defaultAvatarHtml(id, name)
        : `<span>${escapeHtml(getInitials(name))}</span>`;
    const dotKey = status ? resolveEffectiveStatus(status, false) : null;
    const dot = dotKey ? `<span class="status-dot ${dotKey}"></span>` : '';
    return `<div class="avatar-wrap"><div class="${cls}">${inner}</div>${dot}</div>`;
  }

  function playSubtlePing() {
    if (!state.soundEnabled || state.soundVolume <= 0) return;
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(680, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(920, ctx.currentTime + 0.08);
      gain.gain.setValueAtTime(Math.max(0.002, 0.11 * (state.soundVolume / 100)), ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.24);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.25);
    } catch {
      // ignore audio context block
    }
  }

  function applyTheme(nextTheme) {
    state.theme = nextTheme === 'light' ? 'light' : 'dark';
    const isLight = state.theme === 'light';
    document.documentElement.classList.toggle('theme-light', isLight);
    document.documentElement.classList.toggle('theme-dark', !isLight);
    document.body.classList.toggle('theme-light', isLight);
    document.body.classList.toggle('theme-dark', !isLight);
    document.documentElement.style.colorScheme = isLight ? 'only light' : 'dark';
    const meta = $('colorSchemeMeta');
    if (meta) meta.setAttribute('content', isLight ? 'only light' : 'dark');
    const logoPath = isLight ? 'icons/logo-light.png' : 'icons/logo-dark.png';
    if ($('railHomeImg')) $('railHomeImg').src = logoPath;
    if ($('splashLogo')) $('splashLogo').src = logoPath;
    $('pickDarkThemeBtn')?.classList.toggle('active', !isLight);
    $('pickLightThemeBtn')?.classList.toggle('active', isLight);
    storageSet({ theme: state.theme });
    try {
      if (window.parent && window.parent !== window) {
        window.parent.postMessage({ type: 'loopchat:set-theme', theme: state.theme }, '*');
      }
    } catch {
      // ignore
    }
  }

  function syncOverlayTitle(label) {
    try {
      if (window.parent && window.parent !== window) {
        window.parent.postMessage({ type: 'loopchat:set-title', title: label }, '*');
      }
    } catch {
      // ignore
    }
  }

  function sanitizeHubHttpUrl(raw) {
    const clean = String(raw || '').trim().replace(/\/+$/, '');
    if (!clean || /github\.com/i.test(clean)) return '';
    return clean
      .replace(/^https:\/\/(localhost|127\.0\.0\.1)(?=[:/]|$)/i, 'http://$1')
      .replace(/^http:\/\/localhost(?=[:/]|$)/i, 'http://127.0.0.1');
  }

  function normalizeHubHttpUrl(rawInput) {
    const raw = sanitizeHubHttpUrl(rawInput);
    if (!raw) return 'http://127.0.0.1:3980';
    if (raw.startsWith('http://') || raw.startsWith('https://')) return raw;
    if (raw.includes(':')) return `http://${raw}`;
    return `http://${raw}:3980`;
  }

  function decodeLanCodeToUrl(code) {
    const m = String(code || '').trim().toUpperCase().match(/^LC-([0-9A-Z]{1,8})(?:-([0-9A-Z]{1,5}))?$/);
    if (!m) return null;
    const num = parseInt(m[1], 36);
    const port = m[2] ? parseInt(m[2], 36) : 3980;
    if (!Number.isFinite(num) || port < 1 || port > 65535) return null;
    const ip = `${(num >>> 24) & 255}.${(num >>> 16) & 255}.${(num >>> 8) & 255}.${num & 255}`;
    return `http://${ip}:${port}`;
  }

  function toWsUrl(httpBase) {
    if (httpBase.startsWith('https://')) return `${httpBase.replace(/^https:\/\//, 'wss://')}/ws`;
    if (httpBase.startsWith('http://')) return `${httpBase.replace(/^http:\/\//, 'ws://')}/ws`;
    return `ws://${httpBase}/ws`;
  }

  function sendWs(payload) {
    const raw = JSON.stringify(payload);
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(raw);
    } else if (wsBridgePort && wsBridgeOpen) {
      try {
        wsBridgePort.postMessage({ type: 'send', data: raw });
      } catch {
        // ignore
      }
    }
  }

  function applyBanner(el, color, image) {
    if (!el) return;
    el.style.background = color || '';
    if (image) {
      el.style.backgroundImage = `url("${String(image).replace(/"/g, '%22')}")`;
      el.style.backgroundSize = 'cover';
      el.style.backgroundPosition = 'center';
      el.style.backgroundRepeat = 'no-repeat';
    } else {
      el.style.backgroundImage = '';
    }
  }

  function isQuietNow() {
    if (!state.quietOn) return false;
    const toMin = (v) => {
      const m = /^(\d{1,2}):(\d{2})$/.exec(String(v || ''));
      return m ? Number(m[1]) * 60 + Number(m[2]) : null;
    };
    const from = toMin(state.quietFrom);
    const to = toMin(state.quietTo);
    if (from === null || to === null || from === to) return false;
    const now = new Date();
    const cur = now.getHours() * 60 + now.getMinutes();
    return from < to ? cur >= from && cur < to : cur >= from || cur < to;
  }

  function isNotifyMuted() {
    return Boolean(state.dndEnabled || state.presenceStatus === 'dnd' || isQuietNow());
  }

  function sendBg(payload) {
    if (!ext?.runtime?.sendMessage) return;
    try {
      callExt(ext.runtime, 'sendMessage', payload).catch(() => {});
    } catch {
      // ignore
    }
  }

  // Una vista cuenta como "vista" solo si la ventana está abierta y es la activa
  function isViewVisible(key) {
    return state.overlayOpen && state.activeView === key;
  }

  // Friend helpers
  function getAcceptedFriendIds() {
    const ids = new Set();
    for (const fr of state.friendRequests) {
      if (fr.status === 'accepted') {
        if (fr.fromId === state.selfId) ids.add(fr.toId);
        else if (fr.toId === state.selfId) ids.add(fr.fromId);
      }
    }
    return ids;
  }

  function getIncomingPendingRequests() {
    return state.friendRequests.filter((fr) => fr.toId === state.selfId && fr.status === 'pending');
  }

  function getOutgoingPendingRequests() {
    return state.friendRequests.filter((fr) => fr.fromId === state.selfId && fr.status === 'pending');
  }

  // Other peers (deduplicated & never including self)
  function getOtherPeers() {
    const map = new Map();
    for (const p of state.peers) {
      if (!p || !p.id || p.id === state.selfId) continue;
      map.set(p.id, p);
    }
    const list = Array.from(map.values());
    list.sort((a, b) => {
      const rankDiff = getStatusRank(a) - getStatusRank(b);
      if (rankDiff !== 0) return rankDiff;
      if (Boolean(a.isAccessPoint) !== Boolean(b.isAccessPoint)) return a.isAccessPoint ? 1 : -1;
      return getDisplayName(a).localeCompare(getDisplayName(b), 'es');
    });
    return list;
  }

  // Badge + Rail unread computation
  function syncExtensionBadge() {
    // El número del icono lo calcula el segundo plano (mensajes sin leer + solicitudes pendientes)
    // para que funcione con la ventana cerrada. Aquí solo le decimos qué vista se está mirando.
    sendBg({ type: 'view:active', key: state.activeView, visible: state.overlayOpen });
  }

  function bumpUnread(key, senderPeer) {
    state.unreadByKey[key] = (state.unreadByKey[key] || 0) + 1;
    if (senderPeer && senderPeer.id && senderPeer.id !== state.selfId) {
      const prev = state.unreadSenders[senderPeer.id] || { count: 0, lastKey: key };
      state.unreadSenders[senderPeer.id] = { count: prev.count + 1, lastKey: key };
    }
    syncExtensionBadge();
  }

  function clearUnreadForKey(key) {
    state.unreadByKey[key] = 0;
    sendBg({ type: 'unread:clear', key });
    if (key.startsWith('dm:')) {
      const pid = key.slice(3);
      delete state.unreadSenders[pid];
    } else if (key === 'group') {
      for (const [pid, meta] of Object.entries(state.unreadSenders)) {
        if (meta.lastKey === 'group') delete state.unreadSenders[pid];
      }
    }
    syncExtensionBadge();
  }

  // View Switching
  function setActiveView(viewKey) {
    const draftInput = $('messageInput');
    if (draftInput) state.drafts[state.activeView] = draftInput.value;
    state.activeView = viewKey;
    state.replyTo = null;
    state.pendingAttachments = [];
    $('emojiPopover')?.classList.add('hidden');
    clearUnreadForKey(viewKey);

    if (viewKey.startsWith('dm:')) {
      const pid = viewKey.slice(3);
      state.closedDmIds = state.closedDmIds.filter((id) => id !== pid);
      storageSet({ closedDmIds: state.closedDmIds });
      startP2P(pid);
    }

    renderAll();
    if (draftInput) draftInput.value = state.drafts[viewKey] || '';
    const list = $('messagesList');
    if (list) list.scrollTop = list.scrollHeight;
  }

  // Image resize utility
  function resizeImageFile(file, maxSize = 256, maxBytes = 120000) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const img = new Image();
        img.onload = () => {
          const canvas = document.createElement('canvas');
          const scale = Math.min(1, maxSize / Math.max(img.width, img.height));
          canvas.width = Math.max(1, Math.round(img.width * scale));
          canvas.height = Math.max(1, Math.round(img.height * scale));
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          let out = canvas.toDataURL('image/webp', 0.84);
          if (out.length > maxBytes) out = canvas.toDataURL('image/jpeg', 0.72);
          resolve(out);
        };
        img.onerror = reject;
        img.src = reader.result;
      };
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  }

  function processComposerFiles(files) {
    const arr = Array.from(files || []);
    if (arr.length === 0) return;
    $('composerError').classList.add('hidden');
    for (const file of arr) {
      if (state.pendingAttachments.length >= 3) {
        $('composerError').textContent = 'Máximo 3 adjuntos por mensaje.';
        $('composerError').classList.remove('hidden');
        break;
      }
      if (file.type.startsWith('image/')) {
        resizeImageFile(file, 960, 460000)
          .then((dataUrl) => {
            state.pendingAttachments.push({
              id: `att-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              kind: 'image',
              name: file.name || 'imagen.jpg',
              mime: 'image/webp',
              size: file.size || 0,
              dataUrl
            });
            renderComposerPending();
          })
          .catch(() => {});
      } else {
        if (file.size > 400000) {
          $('composerError').textContent = `Archivo "${file.name}" supera 400 KB.`;
          $('composerError').classList.remove('hidden');
          continue;
        }
        const reader = new FileReader();
        reader.onload = () => {
          state.pendingAttachments.push({
            id: `att-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            kind: 'file',
            name: file.name || 'archivo',
            mime: file.type || 'application/octet-stream',
            size: file.size || 0,
            dataUrl: String(reader.result || '')
          });
          renderComposerPending();
        };
        reader.readAsDataURL(file);
      }
    }
  }

  // WebRTC P2P
  function startP2P(peerId) {
    if (typeof RTCPeerConnection === 'undefined') return null;
    const existing = rtcMap.get(peerId);
    if (existing && existing.pc.connectionState !== 'failed' && existing.pc.connectionState !== 'closed') {
      return existing;
    }
    const target = getPeerById(peerId);
    if (!target || target.status === 'offline') return null;

    const pc = new RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] });
    const entry = { pc, dc: null, ready: false };
    rtcMap.set(peerId, entry);

    const attachDc = (dc) => {
      entry.dc = dc;
      dc.addEventListener('open', () => { entry.ready = true; });
      dc.addEventListener('close', () => { entry.ready = false; });
      dc.addEventListener('message', (ev) => {
        try {
          const parsed = JSON.parse(String(ev.data));
          if (parsed?.type === 'p2p:dm' && parsed.message) {
            handleIncomingDm(parsed.message);
          } else if (parsed?.type === 'p2p:react' && parsed.messageId && parsed.reactions) {
            state.dmMessages = state.dmMessages.map((m) =>
              m.id === parsed.messageId ? { ...m, reactions: parsed.reactions } : m
            );
            renderStageContent();
          }
        } catch {
          // ignore
        }
      });
    };

    pc.addEventListener('datachannel', (ev) => attachDc(ev.channel));
    pc.addEventListener('icecandidate', (ev) => {
      if (ev.candidate) {
        sendWs({ type: 'webrtc:ice', toPeerId: peerId, candidate: ev.candidate });
      }
    });

    const dc = pc.createDataChannel('loop-chat-p2p');
    attachDc(dc);
    pc.createOffer()
      .then((offer) => pc.setLocalDescription(offer).then(() => offer))
      .then((offer) => sendWs({ type: 'webrtc:offer', toPeerId: peerId, sdp: offer }))
      .catch(() => {});

    return entry;
  }

  function handleIncomingDm(msg) {
    if (!msg || state.dmMessages.some((m) => m.id === msg.id)) return;
    state.dmMessages.push(msg);
    const otherId = msg.senderId === state.selfId ? msg.recipientId : msg.senderId;
    if (otherId) {
      state.lastActivityByDm[otherId] = msg.timestamp || Date.now();
      state.closedDmIds = state.closedDmIds.filter((id) => id !== otherId);
      storageSet({ closedDmIds: state.closedDmIds });
    }
    const key = `dm:${otherId}`;
    if (msg.senderId !== state.selfId && !isViewVisible(key)) {
      const senderPeer = getPeerById(msg.senderId) || { id: msg.senderId, username: msg.senderName, avatarUrl: msg.senderAvatar };
      bumpUnread(key, senderPeer);
      const isDnd = isNotifyMuted();
      if (state.notificationsEnabled && !isDnd) {
        playSubtlePing();
        if (ext?.runtime?.sendMessage) {
          callExt(ext.runtime, 'sendMessage', {
            type: 'notify:message',
            title: `MD de ${getDisplayName(senderPeer)}`,
            body: state.notifyPreview ? msg.text || '📎 Archivo adjunto' : 'Tienes un mensaje nuevo'
          }).catch(() => {});
        }
      }
    }
    renderAll();
  }

  function closeActiveSockets() {
    if (ws) {
      try { ws.close(); } catch {}
      ws = null;
    }
    if (wsBridgePort) {
      try { wsBridgePort.postMessage({ type: 'close' }); } catch {}
      try { wsBridgePort.disconnect(); } catch {}
      wsBridgePort = null;
    }
    wsBridgeOpen = false;
  }

  function sendHelloOnOpen() {
    state.connected = true;
    if (!state.username) {
      state.username = makeAnonName(state.selfId);
      storageSet({ username: state.username });
    }
    sendWs({
      type: 'peer:hello',
      clientId: state.selfId,
      username: state.username,
      isUnnamed: /^Anonimo_[A-Z0-9]{5}$/i.test(state.username),
      hostname: state.hostname,
      avatarUrl: state.avatarUrl || undefined,
      bio: state.bio || '',
      bannerColor: state.bannerColor || '',
      nameColor: state.nameColor || '',
      browser: state.browserLabel,
      hostname: state.hostname,
      osName: state.osLabel,
      bannerImage: state.bannerImage || '',
      customStatus: state.customStatus || '',
      accessKey: state.connectionMode === 'server' ? state.serverKey || undefined : undefined,
      allowFriendRequests: state.allowFriendRequests,
      hideHostname: state.hideHostname,
      status: state.presenceStatus || 'online',
      dndEnabled: Boolean(state.dndEnabled)
    });
    renderDock();
  }

  // WebSocket Connection (Direct + Automatic Background Bridge for Firefox/HTTPS Mixed Content)
  function connectWebSocket() {
    if (reconnectTimer) clearTimeout(reconnectTimer);
    closeActiveSockets();
    if (state.connectionMode === 'server' && !state.serverUrl) {
      state.connected = false;
      renderDock();
      return;
    }
    if (state.authBlocked) return;
    const targetWsUrl = toWsUrl(activeBaseUrl());

    if (preferWsBridge && ext?.runtime?.connect) {
      connectViaBackgroundBridge(targetWsUrl);
      return;
    }

    let openedThisAttempt = false;
    try {
      ws = new WebSocket(targetWsUrl);
    } catch {
      if (ext?.runtime?.connect) {
        preferWsBridge = true;
        connectViaBackgroundBridge(targetWsUrl);
        return;
      }
      state.connected = false;
      renderDock();
      reconnectTimer = setTimeout(connectWebSocket, 3000);
      return;
    }

    const currentWs = ws;
    currentWs.addEventListener('open', () => {
      if (ws !== currentWs) return;
      openedThisAttempt = true;
      sendHelloOnOpen();
    });

    currentWs.addEventListener('message', (ev) => {
      if (ws !== currentWs) return;
      handleWsPayload(String(ev.data));
    });

    currentWs.addEventListener('close', () => {
      if (ws !== currentWs) return;
      ws = null;
      state.connected = false;
      renderDock();
      if (!openedThisAttempt && ext?.runtime?.connect) {
        preferWsBridge = true;
        connectViaBackgroundBridge(targetWsUrl);
        return;
      }
      reconnectTimer = setTimeout(connectWebSocket, 2500);
    });
  }

  function connectViaBackgroundBridge(targetWsUrl) {
    try {
      const port = ext.runtime.connect({ name: 'ws-bridge' });
      wsBridgePort = port;
      wsBridgeOpen = false;
      let bridgeOpenedOnce = false;

      port.onMessage.addListener((pkt) => {
        if (wsBridgePort !== port || !pkt) return;
        if (pkt.type === 'open') {
          bridgeOpenedOnce = true;
          wsBridgeOpen = true;
          sendHelloOnOpen();
        } else if (pkt.type === 'message' && typeof pkt.data === 'string') {
          handleWsPayload(pkt.data);
        } else if (pkt.type === 'close') {
          wsBridgeOpen = false;
          state.connected = false;
          renderDock();
          if (!bridgeOpenedOnce) preferWsBridge = false;
          reconnectTimer = setTimeout(connectWebSocket, 2500);
        }
      });

      port.onDisconnect.addListener(() => {
        if (wsBridgePort !== port) return;
        wsBridgePort = null;
        wsBridgeOpen = false;
        state.connected = false;
        renderDock();
        reconnectTimer = setTimeout(connectWebSocket, 2500);
      });

      port.postMessage({ type: 'open', url: targetWsUrl });
    } catch {
      preferWsBridge = false;
      state.connected = false;
      renderDock();
      reconnectTimer = setTimeout(connectWebSocket, 3000);
    }
  }

  async function handleWsPayload(rawText) {
      let data;
      try {
        data = JSON.parse(rawText);
      } catch {
        return;
      }

      switch (data.type) {
        case 'session:init': {
          if (data.self) {
            state.selfId = data.self.id;
            if (data.self.username && !state.username) {
              state.username = data.self.username;
              storageSet({ username: state.username });
            }
            if (data.self.bio && !state.bio) state.bio = data.self.bio;
            if (data.self.bannerColor && !state.bannerColor) {
              state.bannerColor = sanitizeHexColor(data.self.bannerColor);
            }
            if (data.self.nameColor && !state.nameColor) {
              state.nameColor = sanitizeHexColor(data.self.nameColor);
            }
          }
          if (typeof data.selfIp === 'string') {
            state.selfIp = data.selfIp;
          }
          state.peers = Array.isArray(data.peers) ? data.peers : [];
          state.groupMessages = Array.isArray(data.groupMessages) ? data.groupMessages : [];
          state.dmMessages = Array.isArray(data.directMessages) ? data.directMessages : [];
          state.forums = Array.isArray(data.forums) ? data.forums : [];
          state.miniGroups = Array.isArray(data.miniGroups) ? data.miniGroups : [];
          state.friendRequests = Array.isArray(data.friendRequests) ? data.friendRequests : [];
          if (data.network) state.network = data.network;
          state.authError = '';
          for (const m of state.dmMessages) {
            const oid = m.senderId === state.selfId ? m.recipientId : m.senderId;
            if (oid) {
              state.lastActivityByDm[oid] = Math.max(state.lastActivityByDm[oid] || 0, m.timestamp || 0);
            }
          }
          finishSplash('Conectado a la red local');
          renderAll();
          renderNetworkPanel();
          break;
        }
        case 'net:info': {
          if (data.network) state.network = data.network;
          renderNetworkPanel();
          renderAll();
          break;
        }
        case 'net:error': {
          if ($('addPeerFeedback')) {
            $('addPeerFeedback').textContent = data.error || 'No se pudo añadir el ordenador.';
            $('addPeerFeedback').classList.add('error');
            $('addPeerFeedback').classList.remove('hidden');
          }
          break;
        }
        case 'auth:error': {
          state.authError = data.error || 'No se pudo entrar al servidor.';
          state.authBlocked = true;
          state.connected = false;
          closeActiveSockets();
          if (reconnectTimer) clearTimeout(reconnectTimer);
          renderDock();
          renderConnectionPanel();
          break;
        }
        case 'rate:limited': {
          break;
        }
        case 'profile:banner': {
          if (data.peerId) state.bannerCache[data.peerId] = { rev: data.rev || '', image: data.image || '' };
          if (
            state.profileModalPeerId === data.peerId &&
            $('profileModal') &&
            !$('profileModal').classList.contains('hidden') &&
            data.image
          ) {
            applyBanner($('profileModalBanner'), getPeerById(data.peerId)?.bannerColor, data.image);
          }
          break;
        }
        case 'peer:name_check': {
          handleNameCheck(data);
          break;
        }
        case 'peer:joined':
        case 'peer:updated': {
          const incoming = data.peer;
          if (!incoming?.id) break;
          const idx = state.peers.findIndex((p) => p.id === incoming.id);
          if (idx >= 0) state.peers[idx] = incoming;
          else state.peers.push(incoming);
          if (incoming.id === state.selfId) {
            if (incoming.username) state.username = incoming.username;
            state.avatarUrl = incoming.avatarUrl || '';
            state.bio = incoming.bio || '';
            state.bannerColor = sanitizeHexColor(incoming.bannerColor);
            state.nameColor = sanitizeHexColor(incoming.nameColor);
            if (incoming.status) state.presenceStatus = incoming.status;
            if (typeof incoming.dndEnabled === 'boolean') state.dndEnabled = incoming.dndEnabled;
            storageSet({
              username: state.username,
              avatarUrl: state.avatarUrl,
              bio: state.bio,
              bannerColor: state.bannerColor,
              nameColor: state.nameColor,
              presenceStatus: state.presenceStatus,
              dndEnabled: state.dndEnabled
            });
          }
          renderAll();
          break;
        }
        case 'peer:left': {
          const pid = data.peerId;
          const nextStatus = data.status === 'idle' ? 'idle' : 'offline';
          state.peers = state.peers.map((p) =>
            p.id === pid ? { ...p, status: nextStatus, dndEnabled: false, lastSeen: Date.now() } : p
          );
          renderAll();
          break;
        }
        case 'peer:profile_error': {
          showSetupMessage(data.error || 'Error guardando perfil', true);
          if ($('profileFormMsg')) {
            $('profileFormMsg').textContent = data.error || 'Error guardando perfil';
            $('profileFormMsg').classList.add('error');
            $('profileFormMsg').classList.remove('hidden');
          }
          break;
        }
        case 'chat:group': {
          const msg = data.message;
          if (!msg || state.groupMessages.some((m) => m.id === msg.id)) break;
          state.groupMessages.push(msg);
          if (msg.kind === 'message' && msg.senderId !== state.selfId && !isViewVisible('group')) {
            const senderPeer = getPeerById(msg.senderId) || { id: msg.senderId, username: msg.senderName, avatarUrl: msg.senderAvatar };
            bumpUnread('group', senderPeer);
            if (state.notifyGroup && state.notificationsEnabled && !isNotifyMuted()) {
              playSubtlePing();
            }
          }
          renderAll();
          break;
        }
        case 'chat:dm': {
          handleIncomingDm(data.message);
          break;
        }
        case 'group:created': {
          const mg = data.group;
          if (mg && !state.miniGroups.some((g) => g.id === mg.id)) {
            state.miniGroups.unshift(mg);
            renderAll();
          }
          break;
        }
        case 'group:updated': {
          const mg = data.group;
          if (mg) {
            state.miniGroups = state.miniGroups.map((g) => (g.id === mg.id ? mg : g));
            renderAll();
          }
          break;
        }
        case 'chat:minigroup': {
          const gid = data.groupId;
          const msg = data.message;
          const mg = state.miniGroups.find((g) => g.id === gid);
          if (mg && msg && !mg.messages.some((m) => m.id === msg.id)) {
            mg.messages.push(msg);
            if (msg.senderId !== state.selfId && !isViewVisible(`mg:${gid}`)) {
              bumpUnread(`mg:${gid}`, getPeerById(msg.senderId));
            }
            renderAll();
          }
          break;
        }
        case 'friend:sync': {
          state.friendRequests = Array.isArray(data.friendRequests) ? data.friendRequests : [];
          if ($('addFriendStatus') && !$('addFriendPanel')?.classList.contains('hidden')) {
            $('addFriendStatus').textContent = 'Lista de amigos actualizada.';
            $('addFriendStatus').classList.remove('error', 'hidden');
          }
          renderAll();
          break;
        }
        case 'friend:error': {
          if ($('addFriendStatus')) {
            $('addFriendStatus').textContent = data.error || 'No se pudo enviar la solicitud.';
            $('addFriendStatus').classList.add('error');
            $('addFriendStatus').classList.remove('hidden');
          }
          break;
        }
        case 'chat:pinged': {
          if (isNotifyMuted()) {
            break;
          }
          playSubtlePing();
          const fromName = data.fromUsername || 'Un usuario';
          $('pingToastTitle').textContent = `Ping de ${fromName}`;
          $('pingToastSub').textContent = 'Te están llamando en Loop Chat';
          $('pingToastAvatar').innerHTML = data.fromAvatar
            ? `<img src="${escapeHtml(data.fromAvatar)}" alt="" />`
            : defaultAvatarHtml(data.fromId, fromName);
          $('pingToastOpen').onclick = () => {
            $('pingToast').classList.add('hidden');
            if (data.fromId) setActiveView(`dm:${data.fromId}`);
          };
          $('pingToast').classList.remove('hidden');
          setTimeout(() => $('pingToast')?.classList.add('hidden'), 6500);
          break;
        }
        case 'forum:created': {
          const f = data.forum;
          if (f && !state.forums.some((item) => item.id === f.id)) {
            state.forums.unshift(f);
            renderAll();
          }
          break;
        }
        case 'forum:updated': {
          const f = data.forum;
          if (f) {
            state.forums = state.forums.map((item) => (item.id === f.id ? f : item));
            renderAll();
          }
          break;
        }
        case 'forum:posted': {
          const f = state.forums.find((item) => item.id === data.forumId);
          if (f && data.post && !f.posts.some((p) => p.id === data.post.id)) {
            f.posts.push(data.post);
            if (data.post.authorId !== state.selfId && !isViewVisible(`forum:${f.id}`)) {
              bumpUnread(`forum:${f.id}`, getPeerById(data.post.authorId));
            }
            renderAll();
          }
          break;
        }
        case 'chat:reacted': {
          const { channel, messageId, forumId, groupId, reactions } = data;
          if (channel === 'group') {
            state.groupMessages = state.groupMessages.map((m) => (m.id === messageId ? { ...m, reactions } : m));
          } else if (channel === 'dm') {
            state.dmMessages = state.dmMessages.map((m) => (m.id === messageId ? { ...m, reactions } : m));
          } else if (channel === 'minigroup') {
            const mg = state.miniGroups.find((g) => g.id === groupId);
            if (mg) mg.messages = mg.messages.map((m) => (m.id === messageId ? { ...m, reactions } : m));
          } else if (channel === 'forum') {
            const f = state.forums.find((item) => item.id === forumId);
            if (f) f.posts = f.posts.map((p) => (p.id === messageId ? { ...p, reactions } : p));
          }
          renderStageContent();
          break;
        }
        case 'chat:typing': {
          const fromId = data.fromPeerId;
          const target = data.target || 'group';
          if (fromId === state.selfId) break;
          const key = target === 'group' ? 'group' : `dm:${fromId}`;
          const list = state.typingByTarget[key] || [];
          state.typingByTarget[key] = data.isTyping
            ? list.includes(data.username) ? list : [...list, data.username]
            : list.filter((u) => u !== data.username);
          renderTyping();
          if (data.isTyping) {
            setTimeout(() => {
              state.typingByTarget[key] = (state.typingByTarget[key] || []).filter((u) => u !== data.username);
              renderTyping();
            }, 6000);
          }
          break;
        }
        case 'webrtc:offer': {
          const entry = startP2P(data.fromPeerId);
          if (entry && data.sdp) {
            try {
              await entry.pc.setRemoteDescription(new RTCSessionDescription(data.sdp));
              const ans = await entry.pc.createAnswer();
              await entry.pc.setLocalDescription(ans);
              sendWs({ type: 'webrtc:answer', toPeerId: data.fromPeerId, sdp: ans });
            } catch {}
          }
          break;
        }
        case 'webrtc:answer': {
          const entry = rtcMap.get(data.fromPeerId);
          if (entry && data.sdp) {
            try { await entry.pc.setRemoteDescription(new RTCSessionDescription(data.sdp)); } catch {}
          }
          break;
        }
        case 'webrtc:ice': {
          const entry = rtcMap.get(data.fromPeerId);
          if (entry && data.candidate) {
            try { await entry.pc.addIceCandidate(new RTCIceCandidate(data.candidate)); } catch {}
          }
          break;
        }
      }
  }

  // GitHub Update Check + Auto-download attempt
  async function checkUpdatesOnStartup(autoTriggerDownload = true) {
    try {
      const info = ext?.runtime?.sendMessage
        ? await callExt(ext.runtime, 'sendMessage', { type: 'github:check' }).catch(() => null)
        : null;
      if (info) {
        state.githubInfo = info;
        updateSettingsUpdateUI();
        if (info.hasUpdate) {
          $('updateBannerText').textContent = `Actualización v${info.latestVersion} disponible en GitHub (tienes v${info.currentVersion}).`;
          $('updateGithubLink').href = info.releaseUrl || 'https://github.com/LoopDesk-Dev/Loop-Chat/releases';
          $('updateBanner').classList.remove('hidden');

          if (autoTriggerDownload) {
            // Try downloading silently/automatically once per detected version
            const triedKey = `updTried_${info.latestVersion}`;
            const stored = await storageGet([triedKey]);
            if (!stored[triedKey]) {
              storageSet({ [triedKey]: true });
              triggerGithubUpdateDownload(info);
            }
          }
        }
      }
    } catch {
      // ignore
    }
  }

  function triggerGithubUpdateDownload(info) {
    const targetInfo = info || state.githubInfo;
    if (!targetInfo) return;
    if (ext?.runtime?.sendMessage) {
      callExt(ext.runtime, 'sendMessage', {
        type: 'github:download',
        url: targetInfo.downloadUrl,
        releaseUrl: targetInfo.releaseUrl,
        version: targetInfo.latestVersion
      })
        .then((res) => {
          if (!res?.ok) {
            $('updateBannerText').textContent = `No se pudo auto-descargar v${targetInfo.latestVersion}. Pulsa Actualizar o GitHub.`;
            $('updateBanner').classList.remove('hidden');
          }
        })
        .catch(() => {
          $('updateBannerText').textContent = `No se pudo auto-descargar v${targetInfo.latestVersion}. Pulsa Actualizar o GitHub.`;
          $('updateBanner').classList.remove('hidden');
        });
    }
  }

  function finishSplash(statusText) {
    if (splashDone) return;
    splashDone = true;
    if ($('splashStatus') && statusText) $('splashStatus').textContent = statusText;
    setTimeout(() => {
      $('splashScreen')?.classList.add('fade-out');
    }, 350);
  }

  // Rendering Functions
  function renderRail() {
    const isHomeActive = !state.activeView.startsWith('forum:');
    $('railHomeBtn').classList.toggle('active', isHomeActive);
    $('pillHome').classList.toggle('active', isHomeActive);

    const homeUnread = Object.entries(state.unreadByKey)
      .filter(([k]) => !k.startsWith('forum:'))
      .reduce((acc, [, v]) => acc + (v || 0), 0);
    if (homeUnread > 0) {
      $('homeUnreadBadge').textContent = homeUnread > 99 ? '99+' : String(homeUnread);
      $('homeUnreadBadge').classList.remove('hidden');
    } else {
      $('homeUnreadBadge').classList.add('hidden');
    }

    // Point 15: Unread Notification Icons in Rail (person's avatar + red pill)
    const pinsEl = $('railUnreadPins');
    pinsEl.innerHTML = '';
    for (const [peerId, meta] of Object.entries(state.unreadSenders)) {
      if (!meta || meta.count <= 0) continue;
      const p = getPeerById(peerId);
      const name = p ? getDisplayName(p) : 'Mensaje';
      const wrap = document.createElement('div');
      wrap.className = 'guild-item-wrap';
      wrap.innerHTML = `
        <span class="guild-pill"></span>
        <button type="button" class="guild-btn" title="Nuevo mensaje de ${escapeHtml(name)}">
          ${p?.avatarUrl ? `<img src="${escapeHtml(p.avatarUrl)}" alt="${escapeHtml(name)}" />` : defaultAvatarHtml(peerId, name)}
        </button>
        <span class="rail-red-badge">${meta.count > 99 ? '99+' : meta.count}</span>
      `;
      wrap.querySelector('button').addEventListener('click', () => {
        setActiveView(meta.lastKey || `dm:${peerId}`);
      });
      pinsEl.appendChild(wrap);
    }

    // Point 8: Forums as Discord Servers
    const forumsEl = $('railForumServers');
    forumsEl.innerHTML = '';
    for (const f of state.forums) {
      const key = `forum:${f.id}`;
      const active = state.activeView === key;
      const unread = state.unreadByKey[key] || 0;
      const wrap = document.createElement('div');
      wrap.className = 'guild-item-wrap';
      wrap.innerHTML = `
        <span class="guild-pill ${active ? 'active' : ''}"></span>
        <button type="button" class="guild-btn forum-guild ${active ? 'active' : ''}" title="${escapeHtml(f.title)}">
          ${f.iconUrl ? `<img src="${escapeHtml(f.iconUrl)}" alt="${escapeHtml(f.title)}" />` : `<span>${escapeHtml(getInitials(f.title))}</span>`}
        </button>
        ${unread > 0 ? `<span class="rail-red-badge">${unread > 99 ? '99+' : unread}</span>` : ''}
      `;
      wrap.querySelector('button').addEventListener('click', () => setActiveView(key));
      forumsEl.appendChild(wrap);
    }
  }

  function renderSidebar() {
    $('navFriendsBtn').classList.toggle('active', state.activeView === 'friends');
    $('navPeersBtn').classList.toggle('active', state.activeView === 'peers');
    $('navGroupBtn').classList.toggle('active', state.activeView === 'group');

    const pendingIn = getIncomingPendingRequests().length;
    if (pendingIn > 0) {
      $('navPendingBadge').textContent = String(pendingIn);
      $('navPendingBadge').classList.remove('hidden');
    } else {
      $('navPendingBadge').classList.add('hidden');
    }

    const others = getOtherPeers();
    const onlineCount = others.filter((p) => {
      const eff = resolveEffectiveStatus(p.status, p.dndEnabled);
      return eff === 'online' || eff === 'dnd';
    }).length;
    $('navOnlineCount').textContent = String(onlineCount);
    $('groupMemberChip').textContent = String(onlineCount + (state.presenceStatus === 'offline' ? 0 : 1));
    $('groupUnreadDot').classList.toggle('hidden', !(state.unreadByKey.group > 0));

    // Mini-groups
    const mgContainer = $('miniGroupsList');
    mgContainer.innerHTML = '';
    for (const mg of state.miniGroups) {
      const key = `mg:${mg.id}`;
      const unread = state.unreadByKey[key] || 0;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `dm-item ${state.activeView === key ? 'active' : ''} ${unread > 0 ? 'has-unread' : ''}`;
      btn.innerHTML = `
        ${renderAvatarHtml(mg.name, mg.avatarUrl, 'avatar-sm')}
        <div class="dm-item-texts">
          <div class="dm-name-row">
            <span class="dm-name">${escapeHtml(mg.name)}</span>
            ${unread > 0 ? '<span class="theme-unread-dot"></span>' : ''}
          </div>
          <div class="dm-sub">${mg.memberIds.length} miembros</div>
        </div>
      `;
      btn.addEventListener('click', () => setActiveView(key));
      mgContainer.appendChild(btn);
    }

    // DMs grouped by Pin Categories + Auto-sorted Recent Activity
    const dmContainer = $('dmListContainer');
    dmContainer.innerHTML = '';
    const openPeers = others.filter((p) => !state.closedDmIds.includes(p.id) && !p.isAccessPoint);

    const pinnedPeerIds = new Set();
    for (const cat of state.pinCategories) {
      const catPeers = openPeers.filter((p) => cat.peerIds.includes(p.id));
      if (catPeers.length === 0) continue;
      for (const p of catPeers) pinnedPeerIds.add(p.id);
      const header = document.createElement('div');
      header.className = 'cat-header';
      header.style.color = cat.color;
      header.innerHTML = `<span>${escapeHtml(cat.name)}</span><span>${catPeers.length}</span>`;
      dmContainer.appendChild(header);
      for (const p of sortDmPeers(catPeers)) {
        dmContainer.appendChild(createDmRow(p));
      }
    }

    const unpinnedPeers = sortDmPeers(openPeers.filter((p) => !pinnedPeerIds.has(p.id)));
    if (unpinnedPeers.length === 0 && pinnedPeerIds.size === 0) {
      const empty = document.createElement('div');
      empty.className = 'muted-note';
      empty.style.padding = '4px 6px';
      empty.textContent = 'Usa + o Equipos para abrir un chat directo.';
      dmContainer.appendChild(empty);
    } else {
      for (const p of unpinnedPeers) {
        dmContainer.appendChild(createDmRow(p));
      }
    }
  }

  function sortDmPeers(list) {
    return [...list].sort((a, b) => {
      const actA = state.lastActivityByDm[a.id] || 0;
      const actB = state.lastActivityByDm[b.id] || 0;
      if (actA !== actB) return actB - actA;
      const rankDiff = getStatusRank(a) - getStatusRank(b);
      if (rankDiff !== 0) return rankDiff;
      return getDisplayName(a).localeCompare(getDisplayName(b), 'es');
    });
  }

  function createDmRow(peer) {
    const key = `dm:${peer.id}`;
    const unread = state.unreadByKey[key] || 0;
    const displayName = getDisplayName(peer);
    const effStatus = resolveEffectiveStatus(peer.status, peer.dndEnabled);
    const meta = getPresenceMeta(peer.status, peer.dndEnabled);
    const row = document.createElement('div');
    row.className = `dm-item ${state.activeView === key ? 'active' : ''} ${unread > 0 ? 'has-unread' : ''}`;
    row.role = 'button';
    row.tabIndex = 0;
    row.innerHTML = `
      ${renderAvatarHtml(displayName, peer.avatarUrl, 'avatar-sm', effStatus, peer.id)}
      <div class="dm-item-texts">
        <div class="dm-name-row">
          <span class="dm-name">${escapeHtml(displayName)}</span>
          ${unread > 0 ? '<span class="theme-unread-dot" title="Mensajes sin leer"></span>' : ''}
        </div>
        <div class="dm-sub">${effStatus === 'online' ? escapeHtml(peer.hostname) : escapeHtml(meta.shortLabel)}</div>
      </div>
      <button type="button" class="dm-close-btn" title="Cerrar MD (sin borrar historial)">✕</button>
    `;

    row.addEventListener('click', (e) => {
      if (e.target.closest('.dm-close-btn')) {
        e.stopPropagation();
        closeDmForPeer(peer.id);
        return;
      }
      setActiveView(key);
    });

    row.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      openUserContextMenu(e.clientX, e.clientY, peer, true);
    });

    return row;
  }

  function closeDmForPeer(peerId) {
    if (!state.closedDmIds.includes(peerId)) {
      state.closedDmIds.push(peerId);
      storageSet({ closedDmIds: state.closedDmIds });
    }
    if (state.activeView === `dm:${peerId}`) {
      setActiveView('group');
    } else {
      renderSidebar();
    }
  }

  function setSelfPresence(nextStatus, nextDnd) {
    const resolvedDnd =
      typeof nextDnd === 'boolean'
        ? nextDnd
        : nextStatus === 'dnd'
          ? true
          : nextStatus === 'online'
            ? false
            : state.dndEnabled;
    state.presenceStatus = nextStatus;
    state.dndEnabled = resolvedDnd;
    storageSet({ presenceStatus: nextStatus, dndEnabled: resolvedDnd });
    sendWs({ type: 'peer:status', status: nextStatus, dndEnabled: resolvedDnd });
    renderDock();
    renderSelfProfilePopover();
    renderMembersDrawer(state.peers);
  }

  function renderSelfProfilePopover() {
    const shownName = state.username || state.hostname || 'Anonimo';
    const effKey = state.connected ? resolveEffectiveStatus(state.presenceStatus, state.dndEnabled) : 'offline';
    const meta = state.connected
      ? getPresenceMeta(state.presenceStatus, state.dndEnabled)
      : { key: 'offline', label: 'Desconectado', shortLabel: 'Desconectado' };

    if ($('selfPopBanner')) {
      applyBanner($('selfPopBanner'), state.bannerColor, state.bannerImage);
    }
    if ($('selfPopCustom')) {
      $('selfPopCustom').textContent = state.customStatus || '';
      $('selfPopCustom').classList.toggle('hidden', !state.customStatus);
    }
    if ($('selfPopAvatar')) {
      $('selfPopAvatar').innerHTML = state.avatarUrl
        ? `<img src="${escapeHtml(state.avatarUrl)}" alt="" />`
        : defaultAvatarHtml(state.selfId, shownName);
    }
    if ($('selfPopStatusDot')) {
      $('selfPopStatusDot').className = `status-dot ${effKey} status-dot-lg`;
    }
    if ($('selfPopDisplayName')) {
      $('selfPopDisplayName').textContent = shownName;
      $('selfPopDisplayName').style.color = state.nameColor || '';
    }
    if ($('selfPopHandle')) $('selfPopHandle').textContent = `@${shownName} · ${state.hostname}`;
    if ($('selfPopBio')) {
      $('selfPopBio').textContent = state.bio?.trim()
        ? state.bio
        : 'Haz clic en Editar perfil para cambiar nombre, avatar o descripción.';
    }
    if ($('selfPopCurrentDot')) {
      $('selfPopCurrentDot').className = `status-dot-inline ${effKey}`;
    }
    if ($('selfPopCurrentLabel')) {
      $('selfPopCurrentLabel').textContent = meta.shortLabel;
    }
    if ($('selfDndQuickToggle')) {
      $('selfDndQuickToggle').checked = Boolean(state.dndEnabled || state.presenceStatus === 'dnd');
    }
    document.querySelectorAll('[data-status-opt]').forEach((btn) => {
      const opt = btn.getAttribute('data-status-opt');
      btn.classList.toggle('active', opt === (state.presenceStatus || 'online'));
    });
  }

  function renderDock() {
    setTimeout(() => {
      renderConnBanner();
      renderConnectionPanel();
    }, 0);
    const shownName = state.username || state.hostname || 'Conectando...';
    const effKey = state.connected
      ? resolveEffectiveStatus(state.presenceStatus, state.dndEnabled)
      : 'offline';
    const meta = state.connected
      ? getPresenceMeta(state.presenceStatus, state.dndEnabled)
      : { key: 'offline', shortLabel: 'Buscando agente...' };

    $('selfDockAvatar').innerHTML = state.avatarUrl
      ? `<img src="${escapeHtml(state.avatarUrl)}" alt="" />`
      : defaultAvatarHtml(state.selfId, shownName);
    $('selfStatusDot').className = `status-dot ${effKey}`;
    $('selfDockName').textContent = shownName;
    $('selfDockSub').textContent = state.connected ? `${meta.shortLabel} · ${state.hostname}` : 'Buscando agente local...';
    renderSelfProfilePopover();
  }

  function renderStageContent() {
    const v = state.activeView;
    $('chatPane').classList.add('hidden');
    $('friendsView').classList.add('hidden');
    $('peersView').classList.add('hidden');
    $('membersDrawer').classList.add('hidden');
    $('forumHero').classList.add('hidden');
    $('editGroupBtn').classList.add('hidden');
    $('toggleMembersBtn').classList.add('hidden');
    $('chatSearchWrap').classList.add('hidden');

    if (v === 'friends') {
      $('stageIcon').textContent = '👥';
      $('stageTitle').textContent = 'Amigos';
      $('stageSub').textContent = 'Añade por nombre de usuario único';
      syncOverlayTitle('Amigos');
      $('friendsView').classList.remove('hidden');
      renderFriendsView();
      return;
    }

    if (v === 'peers') {
      $('stageIcon').textContent = '🖥️';
      $('stageTitle').textContent = 'Equipos';
      $('stageSub').textContent =
        state.network?.mode === 'server'
          ? `${state.network.usersOnline || 1} usuario(s) en línea en el servidor`
          : `${state.network?.total || 1} ordenador(es) detectado(s) en la red local`;
      syncOverlayTitle('Equipos');
      $('peersView').classList.remove('hidden');
      renderPeersView();
      return;
    }

    $('chatPane').classList.remove('hidden');
    $('chatSearchWrap').classList.remove('hidden');

    let items = [];
    let channelKind = 'group';

    if (v === 'group') {
      $('stageIcon').textContent = '#';
      $('stageTitle').textContent = 'general';
      {
        const n = state.network?.total || 1;
        $('stageSub').textContent =
          state.network?.mode === 'server'
            ? `Chat principal · ${state.network.usersOnline || 1} usuario(s) en línea en el servidor`
            : `Chat principal · ${n} ${n === 1 ? 'ordenador' : 'ordenadores'} en la red local`;
      }
      $('messageInput').placeholder = 'Enviar mensaje a #general...';
      $('toggleMembersBtn').classList.remove('hidden');
      $('toggleMembersBtn').classList.toggle('active', state.membersOpen);
      if (state.membersOpen) {
        $('membersDrawer').classList.remove('hidden');
        renderMembersDrawer(state.peers);
      }
      syncOverlayTitle('Chat grupal (#general)');
      items = state.groupMessages;
      channelKind = 'group';
    } else if (v.startsWith('dm:')) {
      const pid = v.slice(3);
      const peer = getPeerById(pid);
      const name = peer ? getDisplayName(peer) : 'Usuario';
      const meta = getPresenceMeta(peer?.status, peer?.dndEnabled);
      $('stageIcon').textContent = '@';
      $('stageTitle').textContent = name;
      $('stageSub').textContent = peer ? `${peer.hostname} · ${meta.label}` : 'Desconectado (se entregará al volver)';
      $('messageInput').placeholder = `Enviar mensaje a @${name}...`;
      syncOverlayTitle(`MD · ${name}`);
      items = state.dmMessages.filter(
        (m) => (m.senderId === state.selfId && m.recipientId === pid) || (m.senderId === pid && m.recipientId === state.selfId)
      );
      channelKind = 'dm';
    } else if (v.startsWith('mg:')) {
      const gid = v.slice(3);
      const mg = state.miniGroups.find((g) => g.id === gid);
      const name = mg?.name || 'Mini-grupo';
      $('stageIcon').textContent = '💬';
      $('stageTitle').textContent = name;
      $('stageSub').textContent = `${mg?.memberIds.length || 0} participantes`;
      $('messageInput').placeholder = `Enviar mensaje a ${name}...`;
      $('editGroupBtn').classList.remove('hidden');
      $('toggleMembersBtn').classList.remove('hidden');
      $('toggleMembersBtn').classList.toggle('active', state.membersOpen);
      if (state.membersOpen && mg) {
        $('membersDrawer').classList.remove('hidden');
        const mgPeers = state.peers.filter((p) => mg.memberIds.includes(p.id));
        renderMembersDrawer(mgPeers);
      }
      syncOverlayTitle(`Grupo: ${name}`);
      items = mg?.messages || [];
      channelKind = 'minigroup';
    } else if (v.startsWith('forum:')) {
      const fid = v.slice(6);
      const forum = state.forums.find((f) => f.id === fid);
      $('stageIcon').textContent = '💬';
      $('stageTitle').textContent = forum?.title || 'Foro';
      $('stageSub').textContent = forum?.category || 'Foro de red';
      $('messageInput').placeholder = `Responder en ${forum?.title || 'el foro'}...`;
      if (forum) {
        $('forumHero').classList.remove('hidden');
        $('forumHeroAvatar').innerHTML = forum.iconUrl
          ? `<img src="${escapeHtml(forum.iconUrl)}" alt="" />`
          : escapeHtml(getInitials(forum.title));
        $('forumHeroCat').textContent = forum.category;
        $('forumHeroAuthor').textContent = `Creado por ${forum.creatorName}`;
        $('forumHeroTitle').textContent = forum.title;
        $('forumHeroDesc').textContent = forum.description;
      }
      syncOverlayTitle(`Foro: ${forum?.title || 'Red'}`);
      items = (forum?.posts || []).map((p) => ({
        id: p.id,
        senderId: p.authorId,
        senderName: p.authorName,
        senderHostname: p.authorHostname,
        senderAvatar: p.authorAvatar,
        senderNameColor: p.authorNameColor,
        text: p.text,
        attachments: p.attachments,
        replyTo: p.replyTo,
        reactions: p.reactions,
        timestamp: p.timestamp,
        kind: 'message'
      }));
      channelKind = 'forum';
    }

    renderMessagesList(items, channelKind);
    renderTyping();
    renderComposerPending();
  }

  function renderMessagesList(rawItems, channelKind) {
    const container = $('messagesList');
    const q = state.chatSearch.trim().toLowerCase();
    const items = q
      ? rawItems.filter(
          (m) =>
            (m.text && m.text.toLowerCase().includes(q)) ||
            (m.senderName && m.senderName.toLowerCase().includes(q))
        )
      : rawItems;

    container.innerHTML = '';
    if (items.length === 0) {
      container.innerHTML = `
        <div class="empty-welcome">
          <h3>${q ? 'Sin coincidencias en este chat' : 'Conversación lista'}</h3>
          <p>${q ? 'Prueba otra palabra en el buscador.' : 'Envía el primer mensaje, imagen o archivo aquí abajo.'}</p>
        </div>
      `;
      return;
    }

    let lastDayKey = '';
    const dayLabel = (ts) => {
      const d = new Date(ts || Date.now());
      const today = new Date();
      const yest = new Date();
      yest.setDate(today.getDate() - 1);
      if (d.toDateString() === today.toDateString()) return 'Hoy';
      if (d.toDateString() === yest.toDateString()) return 'Ayer';
      return d.toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' });
    };
    items.forEach((msg, idx) => {
      const dayKey = new Date(msg.timestamp || Date.now()).toDateString();
      const dayChanged = dayKey !== lastDayKey;
      if (dayChanged) {
        lastDayKey = dayKey;
        const sep = document.createElement('div');
        sep.className = 'day-sep';
        sep.innerHTML = `<span>${escapeHtml(dayLabel(msg.timestamp))}</span>`;
        container.appendChild(sep);
      }
      if (msg.kind === 'system') {
        const div = document.createElement('div');
        div.className = 'sys-notice';
        div.textContent = `— ${msg.text} · ${formatClock(msg.timestamp)} —`;
        container.appendChild(div);
        return;
      }

      const prev = idx > 0 ? items[idx - 1] : null;
      const grouped =
        Boolean(prev) &&
        prev.kind === 'message' &&
        prev.senderId === msg.senderId &&
        msg.timestamp - prev.timestamp < 300000 &&
        !dayChanged &&
        !msg.replyTo;

      const peerObj = getPeerById(msg.senderId);
      const shownName =
        msg.senderId === state.selfId
          ? state.username || state.hostname
          : peerObj
            ? getDisplayName(peerObj)
            : msg.senderName;
      const shownAvatar =
        msg.senderId === state.selfId ? state.avatarUrl : peerObj?.avatarUrl || msg.senderAvatar;
      const shownNameColor =
        msg.senderId === state.selfId
          ? state.nameColor || sanitizeHexColor(msg.senderNameColor)
          : sanitizeHexColor(peerObj?.nameColor) || sanitizeHexColor(msg.senderNameColor);

      const row = document.createElement('div');
      row.className = `msg-row ${grouped ? 'grouped' : ''} ${q ? 'highlight' : ''}`;

      const attachmentsHtml = Array.isArray(msg.attachments)
        ? `<div class="msg-attachments">${msg.attachments
            .map((att) =>
              att.kind === 'image'
                ? `<img src="${escapeHtml(att.dataUrl)}" alt="${escapeHtml(att.name)}" class="msg-img-thumb" data-lightbox="${escapeHtml(att.dataUrl)}" data-cap="${escapeHtml(att.name)}" />`
                : `<a href="${escapeHtml(att.dataUrl)}" download="${escapeHtml(att.name)}" class="msg-file-chip">📎 ${escapeHtml(att.name)}</a>`
            )
            .join('')}</div>`
        : '';

      const reactionsHtml =
        msg.reactions && Object.keys(msg.reactions).length > 0
          ? `<div class="msg-reactions">${Object.entries(msg.reactions)
              .map(([emoji, users]) => {
                const mine = Array.isArray(users) && users.includes(state.selfId);
                return `<button type="button" class="react-pill ${mine ? 'mine' : ''}" data-react-id="${escapeHtml(msg.id)}" data-emoji="${escapeHtml(emoji)}">${escapeHtml(emoji)} <span>${users.length}</span></button>`;
              })
              .join('')}</div>`
          : '';

      const replyHtml = msg.replyTo
        ? `<div class="msg-reply-quote">Responde a <strong>${escapeHtml(msg.replyTo.senderName)}</strong>: ${escapeHtml(msg.replyTo.text)}</div>`
        : '';

      row.innerHTML = `
        <div class="msg-hover-bar">
          <button type="button" class="hover-act-btn" data-quick-react="👍" data-mid="${escapeHtml(msg.id)}">👍</button>
          <button type="button" class="hover-act-btn" data-quick-react="❤️" data-mid="${escapeHtml(msg.id)}">❤️</button>
          <button type="button" class="hover-act-btn" data-quick-react="😂" data-mid="${escapeHtml(msg.id)}">😂</button>
          <button type="button" class="hover-act-btn" data-reply-id="${escapeHtml(msg.id)}" data-reply-name="${escapeHtml(shownName)}" data-reply-text="${escapeHtml(msg.text || '📎 Adjunto')}">↩</button>
        </div>
        ${
          grouped
            ? `<div class="msg-time-gutter">${formatClock(msg.timestamp)}</div>`
            : `<button type="button" class="avatar-trigger" style="border:none;background:transparent;padding:0;" data-profile-id="${escapeHtml(msg.senderId)}">${renderAvatarHtml(shownName, shownAvatar, 'avatar-md', null, msg.senderId)}</button>`
        }
        <div class="msg-content">
          ${replyHtml}
          ${
            grouped
              ? ''
              : `<div class="msg-head">
                  <button type="button" class="msg-author ${msg.senderId === state.selfId ? 'self' : ''}"${shownNameColor ? ` style="color:${escapeHtml(shownNameColor)}"` : ''} data-profile-id="${escapeHtml(msg.senderId)}">${escapeHtml(shownName)}</button>
                  <span class="msg-meta">${escapeHtml(msg.senderHostname || '')} · ${formatClock(msg.timestamp)}</span>
                </div>`
          }
          ${msg.text ? `<div class="msg-text">${escapeHtml(msg.text)}</div>` : ''}
          ${attachmentsHtml}
          ${reactionsHtml}
        </div>
      `;

      // Events inside message row
      row.querySelectorAll('[data-profile-id]').forEach((el) => {
        el.addEventListener('click', () => {
          const pid = el.getAttribute('data-profile-id');
          if (pid) openProfileModal(pid);
        });
        el.addEventListener('contextmenu', (e) => {
          const pid = el.getAttribute('data-profile-id');
          const target = getPeerById(pid);
          if (target && target.id !== state.selfId) {
            e.preventDefault();
            openUserContextMenu(e.clientX, e.clientY, target, false);
          }
        });
      });

      row.querySelectorAll('[data-lightbox]').forEach((img) => {
        img.addEventListener('click', () => {
          $('lightboxImg').src = img.getAttribute('data-lightbox');
          $('lightboxCaption').textContent = img.getAttribute('data-cap') || '';
          $('lightboxModal').classList.remove('hidden');
        });
      });

      row.querySelectorAll('[data-quick-react]').forEach((btn) => {
        btn.addEventListener('click', () => {
          triggerReaction(channelKind, btn.getAttribute('data-mid'), btn.getAttribute('data-quick-react'));
        });
      });

      row.querySelectorAll('[data-react-id]').forEach((btn) => {
        btn.addEventListener('click', () => {
          triggerReaction(channelKind, btn.getAttribute('data-react-id'), btn.getAttribute('data-emoji'));
        });
      });

      row.querySelectorAll('[data-reply-id]').forEach((btn) => {
        btn.addEventListener('click', () => {
          state.replyTo = {
            id: btn.getAttribute('data-reply-id'),
            senderName: btn.getAttribute('data-reply-name'),
            text: btn.getAttribute('data-reply-text')
          };
          renderComposerPending();
          $('messageInput')?.focus();
        });
      });

      container.appendChild(row);
    });
  }

  function triggerReaction(channelKind, messageId, emoji) {
    if (!messageId || !emoji) return;
    const v = state.activeView;
    const forumId = v.startsWith('forum:') ? v.slice(6) : undefined;
    const groupId = v.startsWith('mg:') ? v.slice(3) : undefined;
    sendWs({ type: 'chat:react', channel: channelKind, messageId, emoji, forumId, groupId });
  }

  function renderTyping() {
    const users = state.typingByTarget[state.activeView] || [];
    if (users.length > 0) {
      $('typingIndicator').textContent = `${users.join(', ')} ${users.length === 1 ? 'está' : 'están'} escribiendo...`;
      $('typingIndicator').classList.remove('hidden');
    } else {
      $('typingIndicator').classList.add('hidden');
    }
  }

  function renderComposerPending() {
    if (state.replyTo) {
      $('replyBarText').textContent = `Respondiendo a ${state.replyTo.senderName}: ${state.replyTo.text}`;
      $('replyBar').classList.remove('hidden');
    } else {
      $('replyBar').classList.add('hidden');
    }

    const attEl = $('attachmentsPreview');
    attEl.innerHTML = '';
    if (state.pendingAttachments.length > 0) {
      attEl.classList.remove('hidden');
      state.pendingAttachments.forEach((att, idx) => {
        const chip = document.createElement('div');
        chip.className = 'pending-att-item';
        chip.innerHTML = `<span>${att.kind === 'image' ? '🖼️' : '📎'} ${escapeHtml(att.name)}</span><button type="button" class="btn-icon-xs">✕</button>`;
        chip.querySelector('button').addEventListener('click', () => {
          state.pendingAttachments.splice(idx, 1);
          renderComposerPending();
        });
        attEl.appendChild(chip);
      });
    } else {
      attEl.classList.add('hidden');
    }
  }

  function renderMembersDrawer(list) {
    const body = $('membersDrawerBody');
    body.innerHTML = '';
    const dedup = [];
    const seen = new Set();
    for (const p of list) {
      if (p?.id && !seen.has(p.id)) {
        seen.add(p.id);
        dedup.push(p);
      }
    }
    const activeGroup = [];
    const idleGroup = [];
    const offlineGroup = [];

    for (const p of dedup) {
      const eff =
        p.id === state.selfId
          ? resolveEffectiveStatus(state.presenceStatus, state.dndEnabled)
          : resolveEffectiveStatus(p.status, p.dndEnabled);
      if (eff === 'idle') idleGroup.push(p);
      else if (eff === 'offline') offlineGroup.push(p);
      else activeGroup.push(p);
    }

    const appendGroup = (title, items, isOff) => {
      if (items.length === 0) return;
      const h = document.createElement('div');
      h.className = 'members-group-title';
      h.textContent = `${title} — ${items.length}`;
      body.appendChild(h);
      for (const p of items) {
        const isSelf = p.id === state.selfId;
        const name = isSelf ? state.username || state.hostname : getDisplayName(p);
        const eff = isSelf
          ? resolveEffectiveStatus(state.presenceStatus, state.dndEnabled)
          : resolveEffectiveStatus(p.status, p.dndEnabled);
        const meta = isSelf
          ? getPresenceMeta(state.presenceStatus, state.dndEnabled)
          : getPresenceMeta(p.status, p.dndEnabled);
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `member-row ${isOff ? 'offline' : ''}`;
        btn.innerHTML = `
          ${renderAvatarHtml(name, isSelf ? state.avatarUrl : p.avatarUrl, 'avatar-sm', eff, isSelf ? state.selfId : p.id)}
          <div class="member-row-texts">
            <div class="member-row-name">${escapeHtml(name)}</div>
            <div class="member-row-sub">${escapeHtml(p.isAccessPoint ? 'Punto de red' : (isSelf ? state.customStatus : p.customStatus) || meta.shortLabel + ' · ' + p.hostname)}</div>
          </div>
        `;
        btn.addEventListener('click', () => (isSelf ? toggleSelfProfilePopover(true) : openProfileModal(p.id)));
        btn.addEventListener('contextmenu', (e) => {
          if (!isSelf) {
            e.preventDefault();
            openUserContextMenu(e.clientX, e.clientY, p, false);
          }
        });
        body.appendChild(btn);
      }
    };

    appendGroup('Conectado', activeGroup, false);
    appendGroup('Ausente (sin extensión)', idleGroup, false);
    appendGroup('Desconectado', offlineGroup, true);
  }

  function renderFriendsView() {
    document.querySelectorAll('.subtab-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.getAttribute('data-ftab') === state.friendsSubTab);
    });

    const incomingPending = getIncomingPendingRequests();
    const outgoingPending = getOutgoingPendingRequests();
    const pendingTotal = incomingPending.length;
    if (pendingTotal > 0) {
      $('pendingSubBadge').textContent = String(pendingTotal);
      $('pendingSubBadge').classList.remove('hidden');
    } else {
      $('pendingSubBadge').classList.add('hidden');
    }

    const isAdd = state.friendsSubTab === 'add';
    $('friendsAddPanel').classList.toggle('hidden', !isAdd);
    $('friendsSearchRow').classList.toggle('hidden', isAdd);

    const listEl = $('friendsListBody');
    listEl.innerHTML = '';
    if (isAdd) return;

    const q = state.friendsSearch.trim().toLowerCase();

    if (state.friendsSubTab === 'pending') {
      if (incomingPending.length === 0 && outgoingPending.length === 0) {
        listEl.innerHTML = '<div class="muted-note" style="padding:18px;text-align:center;">No hay solicitudes de amistad pendientes.</div>';
        return;
      }
      for (const req of incomingPending) {
        const peer = getPeerById(req.fromId);
        const name = peer ? getDisplayName(peer) : req.fromUsername;
        const row = document.createElement('div');
        row.className = 'dir-row';
        row.innerHTML = `
          <div class="dir-row-left">
            ${renderAvatarHtml(name, peer?.avatarUrl || req.fromAvatar, 'avatar-md', peer?.status || 'offline', req.fromId)}
            <div style="min-width:0;">
              <div class="dir-row-name">${escapeHtml(name)} <span class="dir-tag">Entrante</span></div>
              <div class="dir-row-sub">${escapeHtml(req.note || 'Quiere agregarte como amigo')}</div>
            </div>
          </div>
          <div class="dir-row-actions">
            <button type="button" class="circle-act-btn accept" title="Aceptar">✓</button>
            <button type="button" class="circle-act-btn reject" title="Rechazar">✕</button>
          </div>
        `;
        row.querySelector('.accept').addEventListener('click', () => {
          sendWs({ type: 'friend:respond', requestId: req.id, action: 'accept' });
        });
        row.querySelector('.reject').addEventListener('click', () => {
          sendWs({ type: 'friend:respond', requestId: req.id, action: 'reject' });
        });
        listEl.appendChild(row);
      }
      for (const req of outgoingPending) {
        const peer = getPeerById(req.toId);
        const name = peer ? getDisplayName(peer) : req.toUsername;
        const row = document.createElement('div');
        row.className = 'dir-row';
        row.innerHTML = `
          <div class="dir-row-left">
            ${renderAvatarHtml(name, peer?.avatarUrl, 'avatar-md', peer?.status || 'offline', req.toId)}
            <div style="min-width:0;">
              <div class="dir-row-name">${escapeHtml(name)} <span class="dir-tag">Enviada</span></div>
              <div class="dir-row-sub">Esperando respuesta...</div>
            </div>
          </div>
          <div class="dir-row-actions">
            <button type="button" class="circle-act-btn reject" title="Cancelar solicitud">✕</button>
          </div>
        `;
        row.querySelector('.reject').addEventListener('click', () => {
          sendWs({ type: 'friend:remove', friendId: req.toId });
        });
        listEl.appendChild(row);
      }
      return;
    }

    const acceptedIds = getAcceptedFriendIds();
    const friendPeers = getOtherPeers().filter((p) => {
      if (!acceptedIds.has(p.id)) return false;
      const eff = resolveEffectiveStatus(p.status, p.dndEnabled);
      if (state.friendsSubTab === 'online' && eff === 'offline') return false;
      if (q) {
        const dn = getDisplayName(p).toLowerCase();
        return dn.includes(q) || p.username.toLowerCase().includes(q) || p.hostname.toLowerCase().includes(q);
      }
      return true;
    });

    if (friendPeers.length === 0) {
      listEl.innerHTML = `<div class="muted-note" style="padding:20px;text-align:center;">${
        state.friendsSubTab === 'online'
          ? 'Ninguno de tus amigos está en línea ahora.'
          : 'Todavía no tienes amigos agregados. Usa "Añadir amigo" con su nombre único.'
      }</div>`;
      return;
    }

    for (const p of friendPeers) {
      const dn = getDisplayName(p);
      const eff = resolveEffectiveStatus(p.status, p.dndEnabled);
      const meta = getPresenceMeta(p.status, p.dndEnabled);
      const row = document.createElement('div');
      row.className = `dir-row ${eff === 'offline' ? 'offline' : ''}`;
      row.innerHTML = `
        <div class="dir-row-left">
          ${renderAvatarHtml(dn, p.avatarUrl, 'avatar-md', eff, p.id)}
          <div style="min-width:0;">
            <div class="dir-row-name">${escapeHtml(dn)}</div>
            <div class="dir-row-sub">@${escapeHtml(p.username)} · ${escapeHtml(meta.label)}</div>
          </div>
        </div>
        <div class="dir-row-actions">
          <button type="button" class="circle-act-btn" title="Abrir mensaje directo">💬</button>
          <button type="button" class="circle-act-btn" title="Ver perfil">👤</button>
        </div>
      `;
      const btns = row.querySelectorAll('button');
      btns[0].addEventListener('click', () => setActiveView(`dm:${p.id}`));
      btns[1].addEventListener('click', () => openProfileModal(p.id));
      row.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        openUserContextMenu(e.clientX, e.clientY, p, false);
      });
      listEl.appendChild(row);
    }
  }

  // Equipos View (Conectado -> Ausente sin extensión -> Desconectado apagado, NO remote IPs)
  function renderPeersView() {
    const listEl = $('peersListBody');
    listEl.innerHTML = '';
    const q = state.peersSearch.trim().toLowerCase();

    const filtered = getOtherPeers().filter((p) => {
      if (!q) return true;
      const dn = getDisplayName(p).toLowerCase();
      return (
        dn.includes(q) ||
        p.username.toLowerCase().includes(q) ||
        p.hostname.toLowerCase().includes(q)
      );
    });

    const connectedList = filtered.filter((p) => {
      const eff = resolveEffectiveStatus(p.status, p.dndEnabled);
      return eff === 'online' || eff === 'dnd';
    });
    const idleList = filtered.filter((p) => resolveEffectiveStatus(p.status, p.dndEnabled) === 'idle');
    const offlineList = filtered.filter((p) => resolveEffectiveStatus(p.status, p.dndEnabled) === 'offline');

    const renderGroup = (title, arr, isOffline) => {
      if (arr.length === 0) return;
      const h = document.createElement('div');
      h.className = 'dir-section-title';
      h.textContent = `${title} — ${arr.length}`;
      listEl.appendChild(h);

      for (const p of arr) {
        const dn = getDisplayName(p);
        const eff = resolveEffectiveStatus(p.status, p.dndEnabled);
        const meta = getPresenceMeta(p.status, p.dndEnabled);
        const row = document.createElement('div');
        row.className = `dir-row ${isOffline ? 'offline' : ''}`;
        row.innerHTML = `
          <div class="dir-row-left">
            ${renderAvatarHtml(dn, p.avatarUrl, 'avatar-md', eff, p.id)}
            <div style="min-width:0;">
              <div class="dir-row-name">
                <span>${escapeHtml(dn)}</span>
                ${p.isAccessPoint ? '<span class="dir-tag">Punto de Red</span>' : ''}
                ${p.isUnnamed ? '<span class="dir-tag">Automático</span>' : ''}
              </div>
              <div class="dir-row-sub">${escapeHtml(p.hostname)} · ${escapeHtml(p.osName || p.browser || 'Equipo LAN')} · ${escapeHtml(meta.label)}</div>
            </div>
          </div>
          <div class="dir-row-actions">
            ${!p.isAccessPoint ? '<button type="button" class="circle-act-btn" title="Mensaje directo">💬</button>' : ''}
            <button type="button" class="circle-act-btn" title="Ver perfil">👤</button>
          </div>
        `;
        const btns = row.querySelectorAll('button');
        if (!p.isAccessPoint) {
          btns[0].addEventListener('click', () => setActiveView(`dm:${p.id}`));
          btns[1].addEventListener('click', () => openProfileModal(p.id));
        } else {
          btns[0].addEventListener('click', () => openProfileModal(p.id));
        }
        row.addEventListener('contextmenu', (e) => {
          e.preventDefault();
          openUserContextMenu(e.clientX, e.clientY, p, false);
        });
        listEl.appendChild(row);
      }
    };

    renderGroup('En línea', connectedList, false);
    renderGroup('Ausente (PC encendido sin extensión)', idleList, false);
    renderGroup('Desconectado (PC apagado)', offlineList, true);

    if (connectedList.length === 0 && idleList.length === 0 && offlineList.length === 0) {
      listEl.innerHTML = '<div class="muted-note" style="padding:20px;text-align:center;">No hay otros equipos detectados con ese filtro.</div>';
    }
  }

  // Right-Click Context Menu
  function closeContextMenu() {
    $('contextMenu').classList.add('hidden');
  }

  function openUserContextMenu(x, y, peer, fromDmList) {
    const menu = $('contextMenu');
    const isSelf = peer.id === state.selfId;
    if (isSelf) return;

    const acceptedIds = getAcceptedFriendIds();
    const isFriend = acceptedIds.has(peer.id);

    let html = `
      <button type="button" class="ctx-item" data-act="profile"><span>Ver perfil</span><span>👤</span></button>
      <button type="button" class="ctx-item" data-act="ping"><span>Hacer Ping</span><span>🔔</span></button>
      <button type="button" class="ctx-item" data-act="dm"><span>Enviar Mensaje Directo</span><span>💬</span></button>
      <button type="button" class="ctx-item" data-act="mote"><span>Cambiar mote (solo tú)</span><span>✏️</span></button>
      <button type="button" class="ctx-item" data-act="friend"><span>${isFriend ? 'Eliminar amigo' : 'Añadir amigo'}</span><span>${isFriend ? '➖' : '➕'}</span></button>
      <div class="ctx-divider"></div>
      <div class="ctx-sub-header">Añadir a categoría (Pin DMs)</div>
    `;

    for (const cat of state.pinCategories) {
      const inCat = cat.peerIds.includes(peer.id);
      html += `<button type="button" class="ctx-item" data-act="toggle-cat" data-cid="${escapeHtml(cat.id)}">
        <span><span class="cat-dot-swatch" style="background:${escapeHtml(cat.color)};margin-right:6px;"></span>${escapeHtml(cat.name)}</span>
        <span>${inCat ? '✓' : ''}</span>
      </button>`;
    }

    html += `<button type="button" class="ctx-item" data-act="new-cat"><span>+ Añadir categoría</span><span>🏷️</span></button>`;

    if (fromDmList) {
      html += `<div class="ctx-divider"></div>
      <button type="button" class="ctx-item danger" data-act="close-dm"><span>Cerrar MD</span><span>✕</span></button>`;
    }

    menu.innerHTML = html;
    menu.classList.remove('hidden');

    const rect = menu.getBoundingClientRect();
    const left = Math.min(x, window.innerWidth - rect.width - 8);
    const top = Math.min(y, window.innerHeight - rect.height - 8);
    menu.style.left = `${Math.max(6, left)}px`;
    menu.style.top = `${Math.max(6, top)}px`;

    menu.querySelectorAll('.ctx-item').forEach((btn) => {
      btn.addEventListener('click', () => {
        const act = btn.getAttribute('data-act');
        closeContextMenu();
        if (act === 'profile') openProfileModal(peer.id);
        else if (act === 'ping') sendWs({ type: 'chat:ping', toPeerId: peer.id });
        else if (act === 'dm') setActiveView(`dm:${peer.id}`);
        else if (act === 'mote') openMoteModal(peer.id);
        else if (act === 'friend') {
          if (isFriend) sendWs({ type: 'friend:remove', friendId: peer.id });
          else sendWs({ type: 'friend:request', toUsername: peer.username });
        } else if (act === 'toggle-cat') {
          togglePeerInCategory(peer.id, btn.getAttribute('data-cid'));
        } else if (act === 'new-cat') {
          openNewCategoryModal(peer.id);
        } else if (act === 'close-dm') {
          closeDmForPeer(peer.id);
        }
      });
    });
  }

  let pendingCategoryPeerId = null;
  function openNewCategoryModal(peerId) {
    pendingCategoryPeerId = peerId || null;
    $('catNameInput').value = '';
    renderCategorySwatches();
    $('categoryModal').classList.remove('hidden');
    $('catNameInput').focus();
  }

  function renderCategorySwatches() {
    const grid = $('catColorsGrid');
    grid.innerHTML = '';
    for (const c of CAT_COLORS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `cat-color-btn ${state.selectedCatColor === c ? 'active' : ''}`;
      btn.style.background = c;
      btn.addEventListener('click', () => {
        state.selectedCatColor = c;
        renderCategorySwatches();
      });
      grid.appendChild(btn);
    }
  }

  function togglePeerInCategory(peerId, categoryId) {
    for (const cat of state.pinCategories) {
      if (cat.id === categoryId) {
        if (cat.peerIds.includes(peerId)) {
          cat.peerIds = cat.peerIds.filter((id) => id !== peerId);
        } else {
          cat.peerIds.push(peerId);
        }
      } else {
        cat.peerIds = cat.peerIds.filter((id) => id !== peerId);
      }
    }
    storageSet({ pinCategories: state.pinCategories });
    renderSidebar();
  }

  // Profile Card Modal (Point 24)
  function openProfileModal(peerId) {
    const isSelf = peerId === state.selfId;
    const peer = isSelf
      ? {
          id: state.selfId,
          username: state.username || state.hostname,
          hostname: state.hostname,
          avatarUrl: state.avatarUrl,
          bio: state.bio,
          bannerColor: state.bannerColor,
          nameColor: state.nameColor,
          customStatus: state.customStatus,
          status: state.connected ? state.presenceStatus : 'offline',
          dndEnabled: state.dndEnabled
        }
      : getPeerById(peerId);
    if (!peer) return;

    const mote = !isSelf ? state.nicknames[peer.id] : '';
    const displayName = mote || peer.username;
    const eff = resolveEffectiveStatus(peer.status, peer.dndEnabled);
    const meta = getPresenceMeta(peer.status, peer.dndEnabled);
    const peerBannerColor = sanitizeHexColor(peer.bannerColor);
    const peerNameColor = sanitizeHexColor(peer.nameColor);

    if ($('profileModalBanner')) {
      const cached = state.bannerCache[peer.id];
      const shownImage = isSelf ? state.bannerImage : cached && cached.rev === peer.bannerRev ? cached.image : '';
      applyBanner($('profileModalBanner'), peerBannerColor, shownImage);
      state.profileModalPeerId = peer.id;
      if (!isSelf && peer.hasBannerImage && !shownImage) {
        sendWs({ type: 'profile:get_banner', peerId: peer.id });
      }
    }
    $('profileModalAvatar').innerHTML = peer.avatarUrl
      ? `<img src="${escapeHtml(peer.avatarUrl)}" alt="" />`
      : defaultAvatarHtml(peer.id, displayName);
    $('profileStatusPill').textContent = meta.label;
    $('profileStatusPill').className = `status-pill ${eff}`;
    $('profileDisplayName').textContent = displayName;
    $('profileDisplayName').style.color = peerNameColor || '';
    $('profileUsernameLine').textContent = `@${peer.username} · ${peer.hostname}`;
    if ($('profileCustomStatus')) {
      $('profileCustomStatus').textContent = peer.customStatus || '';
      $('profileCustomStatus').classList.toggle('hidden', !peer.customStatus);
    }

    if (mote) {
      $('profileMoteBadge').textContent = `Mote local: ${mote}`;
      $('profileMoteBadge').classList.remove('hidden');
    } else {
      $('profileMoteBadge').classList.add('hidden');
    }

    $('profileBioText').textContent = peer.bio && peer.bio.trim() ? peer.bio : 'Este usuario aún no escribió su descripción.';

    const actionsEl = $('profileActionsRow');
    actionsEl.innerHTML = '';
    if (isSelf) {
      const editBtn = document.createElement('button');
      editBtn.type = 'button';
      editBtn.className = 'btn-primary-sm';
      editBtn.textContent = 'Editar mi perfil y descripción';
      editBtn.addEventListener('click', () => {
        $('profileModal').classList.add('hidden');
        openSettingsModal('account');
      });
      actionsEl.appendChild(editBtn);
    } else {
      const dmBtn = document.createElement('button');
      dmBtn.type = 'button';
      dmBtn.className = 'btn-primary-sm';
      dmBtn.textContent = 'Enviar MD';
      dmBtn.addEventListener('click', () => {
        $('profileModal').classList.add('hidden');
        setActiveView(`dm:${peer.id}`);
      });

      const pingBtn = document.createElement('button');
      pingBtn.type = 'button';
      pingBtn.className = 'btn-ghost-xs';
      pingBtn.textContent = '🔔 Ping';
      pingBtn.addEventListener('click', () => {
        sendWs({ type: 'chat:ping', toPeerId: peer.id });
      });

      const moteBtn = document.createElement('button');
      moteBtn.type = 'button';
      moteBtn.className = 'btn-ghost-xs';
      moteBtn.textContent = 'Cambiar mote';
      moteBtn.addEventListener('click', () => {
        $('profileModal').classList.add('hidden');
        openMoteModal(peer.id);
      });

      actionsEl.appendChild(dmBtn);
      actionsEl.appendChild(pingBtn);
      actionsEl.appendChild(moteBtn);
    }

    $('profileModal').classList.remove('hidden');
  }

  function openMoteModal(peerId) {
    state.moteTargetPeerId = peerId;
    $('moteInput').value = state.nicknames[peerId] || '';
    $('moteModal').classList.remove('hidden');
    $('moteInput').focus();
  }

  // Settings Modal
  const SETTINGS_TITLES = {
    account: 'Mi cuenta',
    privacy: 'Privacidad',
    connection: 'Conexión y Red',
    help: 'Guía paso a paso',
    data: 'Datos y copia de seguridad',
    appearance: 'Apariencia',
    notifications: 'Notificaciones',
    updates: 'Actualizaciones GitHub',
    systems: 'Navegador y Sistemas'
  };

  function openSettingsModal(tab = 'account') {
    switchSettingsTab(tab);
    if ($('settingsPreviewBanner')) {
      applyBanner($('settingsPreviewBanner'), state.bannerColor, state.bannerImage);
    }
    $('settingsPreviewAvatar').innerHTML = state.avatarUrl
      ? `<img src="${escapeHtml(state.avatarUrl)}" alt="" />`
      : defaultAvatarHtml(state.selfId, state.username || state.hostname);
    $('settingsPreviewName').textContent = state.username || state.hostname;
    $('settingsPreviewName').style.color = state.nameColor || '';
    $('settingsPreviewHost').textContent = state.hostname;
    $('settingsUsernameInput').value = state.username || '';
    $('settingsBioInput').value = state.bio || '';
    if ($('bannerColorInput')) {
      $('bannerColorInput').value = state.bannerColor || (state.theme === 'light' ? '#EA7D00' : '#1374F6');
    }
    if ($('nameColorInput')) {
      $('nameColorInput').value = state.nameColor || (state.theme === 'light' ? '#EA7D00' : '#1374F6');
    }
    $('profileFormMsg').classList.add('hidden');
    $('hubInput').value = state.hubUrl;
    $('connHubText').textContent = state.hubUrl;
    sendWs({ type: 'net:get' });
    renderNetworkPanel();
    renderConnectionPanel();
    syncSettingsControls();
    updateSelfIpDisplay();
    $('sysBrowserText').textContent = state.browserLabel;
    $('sysOsText').textContent = state.osLabel;
    renderPresetsGrid();
    renderColorSwatches();
    updateSettingsUpdateUI();
    $('settingsModal').classList.remove('hidden');
  }

  // ======================================================================
  //  v2.0.2 — Modos de conexión (Red local / Servidor), guía y diagnóstico
  // ======================================================================
  function activeBaseUrl() {
    return state.connectionMode === 'server' ? state.serverUrl : state.hubUrl;
  }

  function hostOf(url) {
    try {
      return new URL(url).host;
    } catch {
      return String(url || '');
    }
  }

  function normalizeServerUrl(raw) {
    let v = String(raw || '').trim().replace(/\s+/g, '');
    if (!v) return '';
    v = v.replace(/\/ws\/?$/i, '').replace(/\/+$/, '');
    if (!/^https?:\/\//i.test(v)) {
      if (/^\d{1,3}(\.\d{1,3}){3}(:\d+)?$/.test(v) || /^localhost(:\d+)?$/i.test(v)) {
        v = `http://${v}${/:\d+$/.test(v) ? '' : ':3980'}`;
      } else {
        v = `https://${v}`;
      }
    }
    return v.replace(/^http:\/\/localhost(?=[:/]|$)/i, 'http://127.0.0.1');
  }

  function parseInviteCode(raw) {
    const m = String(raw || '').trim().match(/^LC1-([A-Za-z0-9_-]+)$/);
    if (!m) return null;
    try {
      const b64 = m[1].replace(/-/g, '+').replace(/_/g, '/');
      const pad = b64 + '='.repeat((4 - (b64.length % 4)) % 4);
      const json = decodeURIComponent(escape(atob(pad)));
      const obj = JSON.parse(json);
      if (!obj || typeof obj.u !== 'string') return null;
      return { url: obj.u, key: typeof obj.k === 'string' ? obj.k : '' };
    } catch {
      return null;
    }
  }

  function makeInviteCode(url, key) {
    const json = JSON.stringify({ u: url, k: key || '' });
    const b64 = btoa(unescape(encodeURIComponent(json))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    return `LC1-${b64}`;
  }

  function applyServerConfig(url, key) {
    state.serverUrl = normalizeServerUrl(url);
    state.serverKey = String(key || '');
    state.connectionMode = 'server';
    state.authBlocked = false;
    state.authError = '';
    preferWsBridge = false;
    storageSet({ connectionMode: 'server', serverUrl: state.serverUrl, serverKey: state.serverKey });
    sendBg({ type: 'agent:reconnect' });
    connectWebSocket();
  }

  function setConnectionMode(mode) {
    state.connectionMode = mode === 'server' ? 'server' : 'local';
    state.authBlocked = false;
    state.authError = '';
    state.network = null;
    preferWsBridge = false;
    storageSet({ connectionMode: state.connectionMode });
    sendBg({ type: 'agent:reconnect' });
    connectWebSocket();
    renderConnectionPanel();
    renderNetworkPanel();
    renderAll();
  }

  function setFeedback(id, text, kind) {
    const el = $(id);
    if (!el) return;
    el.textContent = text;
    el.classList.toggle('error', kind === 'error');
    el.classList.remove('hidden');
  }

  function describeConnection() {
    const server = state.connectionMode === 'server';
    if (state.connected) {
      if (server) {
        const u = state.network?.usersOnline;
        return {
          tone: 'on',
          title: 'Conectado al servidor',
          text: `Estás dentro de ${hostOf(state.serverUrl)}${u ? ` · ${u} usuario(s) en línea ahora mismo` : ''}. Todo funciona.`
        };
      }
      const n = state.network?.total || 1;
      return {
        tone: n > 1 ? 'on' : 'warn',
        title: n > 1 ? 'Conectado a tu red local' : 'Conectado, pero estás solo en la red',
        text:
          n > 1
            ? `El agente de este ordenador funciona y veo ${n} ordenadores en tu red (contándote a ti). Ya podéis hablar.`
            : 'El agente de este ordenador funciona, pero todavía no veo a nadie más. Pide a los demás que hagan el Paso 2 en su ordenador (misma Wi-Fi o red).'
      };
    }
    if (server) {
      if (!state.serverUrl) {
        return { tone: 'off', title: 'Falta la dirección del servidor', text: 'Pega abajo el código de invitación que te haya dado el administrador (Paso 2).' };
      }
      if (state.authError) {
        return { tone: 'off', title: 'Clave de acceso incorrecta', text: `${state.authError} Pídele otra vez el código de invitación al administrador y pégalo en el Paso 2.` };
      }
      return {
        tone: 'off',
        title: 'No consigo llegar al servidor',
        text: `Estoy intentando entrar en ${hostOf(state.serverUrl)} pero no responde. Mira que tengas internet, que la dirección esté bien escrita y que el servidor esté encendido. Pulsa “Probar mi conexión” para saber qué falla.`
      };
    }
    return {
      tone: 'off',
      title: 'Falta abrir el agente de este ordenador',
      text: 'En modo Red local hace falta un programita (el “agente”) abierto en este ordenador. Sigue el Paso 2 de abajo: en cuanto lo abras, esto se conectará solo.'
    };
  }

  function renderConnectionPanel() {
    if (!$('connHero')) return;
    const pane = $('stab-connection');
    const visible = pane && !pane.classList.contains('hidden');
    if (!visible) return;
    const d = describeConnection();
    $('connHero').className = `conn-hero ${d.tone}`;
    $('connHeroTitle').textContent = d.title;
    $('connHeroText').textContent = d.text;
    const server = state.connectionMode === 'server';
    $('modeLocalBtn').classList.toggle('active', !server);
    $('modeServerBtn').classList.toggle('active', server);
    $('modeLocalPanel').classList.toggle('hidden', server);
    $('modeServerPanel').classList.toggle('hidden', !server);

    $('connStatusText').textContent = state.connected ? 'Conectado y listo' : 'No encuentro el agente';
    const agentEl = $('stepAgentState');
    agentEl.textContent = state.connected ? '✔ Agente funcionando' : '✖ Todavía no lo encuentro';
    agentEl.className = `step-state ${state.connected ? 'ok' : 'bad'}`;
    const peersEl = $('stepPeersState');
    const n = state.network?.total || 1;
    if (!state.connected) {
      peersEl.textContent = '— (primero arranca tu agente)';
      peersEl.className = 'step-state';
    } else if (n > 1) {
      peersEl.textContent = `✔ ${n - 1} ordenador(es) más detectado(s)`;
      peersEl.className = 'step-state ok';
    } else {
      peersEl.textContent = 'Aún no veo a nadie más';
      peersEl.className = 'step-state';
    }
    $('serverShownUrl').textContent = state.serverUrl ? hostOf(state.serverUrl) : 'sin configurar';
    $('serverUsersText').textContent = state.connected && server ? String(state.network?.usersOnline ?? '—') : '—';
    if (document.activeElement !== $('serverUrlInput') && !$('serverUrlInput').value) $('serverUrlInput').value = state.serverUrl || '';
    if (document.activeElement !== $('serverKeyInput') && !$('serverKeyInput').value) $('serverKeyInput').value = state.serverKey || '';
  }

  let bannerGraceTimer = null;
  function renderConnBanner() {
    const el = $('connBanner');
    if (!el) return;
    const needsHelp = state.setupDone && !state.connected && !state.bootGrace;
    el.classList.toggle('hidden', !needsHelp);
    if (!needsHelp) return;
    const d = describeConnection();
    el.classList.toggle('warn', false);
    $('connBannerIcon').textContent = '⚠️';
    $('connBannerText').textContent = `${d.title}. ${state.connectionMode === 'server' && state.serverUrl && !state.authError ? 'Reintentando solo...' : ''}`.trim();
    $('connBannerBtn').textContent = 'Ver cómo arreglarlo';
  }

  async function fetchJson(url, ms = 4000) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), ms);
    try {
      const res = await fetch(url, { signal: ctrl.signal, cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } finally {
      clearTimeout(timer);
    }
  }

  async function runConnectionTest() {
    const out = $('connTestResult');
    out.classList.remove('hidden');
    const lines = [];
    const push = (kind, text) => {
      lines.push(`<div class="t-${kind}">${kind === 'ok' ? '✔' : kind === 'bad' ? '✖' : 'ℹ'} ${escapeHtml(text)}</div>`);
      out.innerHTML = lines.join('');
    };
    out.innerHTML = '<div>Probando...</div>';
    const server = state.connectionMode === 'server';

    if (!server) {
      let info = null;
      try {
        info = await fetchJson(`${state.hubUrl}/api/system-info`);
        push('ok', `He encontrado el agente en este ordenador (versión ${info.version || '?'}).`);
      } catch {
        push('bad', `No encuentro el agente en ${state.hubUrl}.`);
        push('warn', 'Qué hacer: abre la carpeta “lan-hub” y haz doble clic en “iniciar-agente-windows.bat” (o instala el autoarranque). Si no tienes Node.js, instálalo antes desde nodejs.org.');
        return;
      }
      if (info.mode === 'server') push('warn', 'Ojo: esa dirección es un SERVIDOR, no el agente local. Si querías usar un servidor, cambia al modo “Servidor”.');
      if (state.connected) push('ok', 'La extensión está conectada al agente.');
      else push('bad', 'El agente existe, pero la extensión aún no está conectada. Pulsa “Reconectar ahora”.');
      const n = state.network?.total || 1;
      if (n > 1) push('ok', `Veo ${n} ordenadores en tu red (contándote a ti). ¡Todo bien!`);
      else {
        push('warn', 'Estás solo en la red. Si hay más gente, comprueba que: 1) tienen el agente abierto; 2) están en tu misma Wi-Fi/red; 3) el Firewall dejó pasar a Node.js; 4) la red no es de “invitados” (suelen aislar a los equipos).');
        push('warn', 'Truco: usa “Añadir un ordenador por IP” con la IP del otro PC. Si aun así no va, usa el modo Servidor.');
      }
      return;
    }

    if (!state.serverUrl) {
      push('bad', 'Todavía no has puesto la dirección del servidor.');
      push('warn', 'Pega el código de invitación (empieza por LC1-) o escribe la dirección en el Paso 2.');
      return;
    }
    push('ok', `Dirección configurada: ${state.serverUrl}`);
    let info = null;
    try {
      info = await fetchJson(`${state.serverUrl}/api/system-info`);
      push('ok', `El servidor responde (versión ${info.version || '?'}).`);
    } catch {
      push('bad', 'No consigo llegar al servidor.');
      push('warn', 'Revisa: 1) que tienes internet; 2) que la dirección está bien escrita; 3) que el servidor está encendido; 4) si empieza por http:// que el puerto es el correcto (normalmente :3980); 5) que ninguna VPN o firewall lo bloquea.');
      return;
    }
    if (info.mode !== 'server') push('warn', 'Ojo: esa dirección responde, pero parece un agente local y no un servidor. ¿Es la dirección correcta?');
    if (info.authRequired && !state.serverKey) push('bad', 'El servidor pide una clave de acceso y tú no has puesto ninguna.');
    else if (info.authRequired) push('ok', 'El servidor pide clave y tú has puesto una.');
    if (state.authError) push('bad', state.authError);
    else if (state.connected) push('ok', `Estás conectado. Usuarios en línea: ${state.network?.usersOnline ?? '?'}.`);
    else push('warn', 'El servidor responde pero aún no has entrado. Pulsa “Reconectar ahora”.');
  }

  // ---------- ajustes de interfaz ----------
  function applyUiScale() {
    const z = Math.min(1.4, Math.max(0.8, (Number(state.uiScale) || 100) / 100));
    document.documentElement.style.zoom = z === 1 ? '' : String(z);
  }

  const ACCENT_COLORS = [
    { name: 'Predeterminado', hex: '' },
    { name: 'Azul', hex: '#1374F6' },
    { name: 'Naranja', hex: '#EA7D00' },
    { name: 'Verde', hex: '#22A06B' },
    { name: 'Morado', hex: '#8B5CF6' },
    { name: 'Rosa', hex: '#D6409F' },
    { name: 'Rojo', hex: '#E5484D' },
    { name: 'Turquesa', hex: '#14B8A6' }
  ];

  function shade(hex, pct) {
    const n = parseInt(hex.slice(1), 16);
    const f = (c) => Math.max(0, Math.min(255, Math.round(c * (1 + pct))));
    const r = f((n >> 16) & 255);
    const g = f((n >> 8) & 255);
    const b = f(n & 255);
    return `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)}`;
  }

  function applyAccent() {
    const hex = /^#[0-9a-fA-F]{6}$/.test(state.accent || '') ? state.accent : '';
    for (const el of [document.documentElement, document.body]) {
      if (!el) continue;
      if (hex) {
        el.style.setProperty('--accent', hex);
        el.style.setProperty('--accent-hover', shade(hex, -0.16));
        el.style.setProperty('--unread-dot', hex);
      } else {
        el.style.removeProperty('--accent');
        el.style.removeProperty('--accent-hover');
        el.style.removeProperty('--unread-dot');
      }
    }
  }

  function applyCompact() {
    document.body.classList.toggle('compact', Boolean(state.compact));
  }

  function renderAccentSwatches() {
    const wrap = $('accentSwatches');
    if (!wrap) return;
    wrap.innerHTML = '';
    for (const c of ACCENT_COLORS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.title = c.name;
      btn.className = `accent-swatch ${c.hex === (state.accent || '') ? 'active' : ''} ${c.hex ? '' : 'default'}`;
      if (c.hex) btn.style.background = c.hex;
      btn.textContent = c.hex ? '' : '↺';
      btn.addEventListener('click', () => {
        state.accent = c.hex;
        storageSet({ accent: state.accent });
        applyAccent();
        renderAccentSwatches();
      });
      wrap.appendChild(btn);
    }
  }

  const STATUS_CHIPS = ['🎮 Jugando', '💼 Trabajando', '📚 Estudiando', '🎧 Escuchando música', '🍕 Comiendo', '🏖️ De vacaciones'];

  function renderStatusChips() {
    const wrap = $('statusChips');
    if (!wrap) return;
    wrap.innerHTML = '';
    for (const text of [...STATUS_CHIPS, '✖ Quitar']) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'status-chip';
      btn.textContent = text;
      btn.addEventListener('click', () => {
        const val = text === '✖ Quitar' ? '' : text;
        $('settingsStatusInput').value = val;
        saveCustomStatus(val);
      });
      wrap.appendChild(btn);
    }
  }

  function saveCustomStatus(val) {
    state.customStatus = String(val || '').slice(0, 80);
    storageSet({ customStatus: state.customStatus });
    sendWs({ type: 'peer:update_profile', customStatus: state.customStatus });
    renderAll();
  }

  // ---- banner (imagen o GIF) ----
  function fileToDataUrl(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(new Error('No se pudo leer el archivo.'));
      reader.readAsDataURL(file);
    });
  }

  function resizeBannerImage(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        try {
          const W = 720;
          const H = 240;
          const canvas = document.createElement('canvas');
          canvas.width = W;
          canvas.height = H;
          const ctx = canvas.getContext('2d');
          if (!ctx) throw new Error('no-canvas');
          const scale = Math.max(W / img.width, H / img.height);
          const w = img.width * scale;
          const h = img.height * scale;
          ctx.drawImage(img, (W - w) / 2, (H - h) / 2, w, h);
          let out = canvas.toDataURL('image/jpeg', 0.85);
          if (out.length > 800000) out = canvas.toDataURL('image/jpeg', 0.65);
          URL.revokeObjectURL(url);
          resolve(out);
        } catch (err) {
          URL.revokeObjectURL(url);
          reject(err);
        }
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error('No se pudo abrir esa imagen.'));
      };
      img.src = url;
    });
  }

  async function readBannerFile(file) {
    if (!/^image\/(gif|png|jpeg|webp)$/.test(file.type)) throw new Error('Usa un GIF, PNG, JPG o WebP.');
    if (file.type === 'image/gif') {
      if (file.size > 900 * 1024) {
        throw new Error(`Ese GIF pesa ${(file.size / 1048576).toFixed(1)} MB y el máximo es 0,9 MB. Puedes comprimirlo gratis en ezgif.com (Optimizar GIF).`);
      }
      return fileToDataUrl(file);
    }
    try {
      return await resizeBannerImage(file);
    } catch {
      if (file.size > 900 * 1024) throw new Error('La imagen es demasiado grande (máx. 0,9 MB).');
      return fileToDataUrl(file);
    }
  }

  function setBannerImage(dataUrl) {
    state.bannerImage = dataUrl || '';
    storageSet({ bannerImage: state.bannerImage });
    sendWs({ type: 'peer:update_profile', bannerImage: state.bannerImage });
    applyBanner($('settingsPreviewBanner'), state.bannerColor, state.bannerImage);
    applyBanner($('selfPopBanner'), state.bannerColor, state.bannerImage);
  }

  function applyReduceMotion() {
    document.body.classList.toggle('reduce-motion', Boolean(state.reduceMotion));
  }

  function syncSettingsControls() {
    $('uiScaleSelect').value = String(state.uiScale);
    $('timeFormatSelect').value = state.timeFormat;
    $('reduceMotionToggle').checked = state.reduceMotion;
    $('notifyPreviewToggle').checked = state.notifyPreview;
    $('notifyFriendToggle').checked = state.notifyFriend;
    $('notifyGroupToggle').checked = state.notifyGroup;
    $('volumeRange').value = String(state.soundVolume);
    $('volumeLabel').textContent = `${state.soundVolume}%`;
    $('allowFriendToggle').checked = state.allowFriendRequests;
    $('compactToggle').checked = state.compact;
    $('quietToggle').checked = state.quietOn;
    $('quietFrom').value = state.quietFrom;
    $('quietTo').value = state.quietTo;
    if (document.activeElement !== $('settingsStatusInput')) $('settingsStatusInput').value = state.customStatus || '';
    renderAccentSwatches();
    renderStatusChips();
    $('hideHostToggle').checked = state.hideHostname;
    const ver = ext?.runtime?.getManifest?.().version || '2.0.2';
    $('navVersionLabel').textContent = `LOOP CHAT v${ver}`;
    $('sysVersionText').textContent = `v${ver}`;
    $('sysModeText').textContent = state.connectionMode === 'server' ? 'Servidor (internet)' : 'Red local (P2P)';
  }

  function collectDiagnostics() {
    const ver = ext?.runtime?.getManifest?.().version || '2.0.2';
    return [
      `Loop Chat v${ver}`,
      `Navegador: ${state.browserLabel} · Sistema: ${state.osLabel}`,
      `Modo: ${state.connectionMode === 'server' ? 'Servidor' : 'Red local'}`,
      `Destino: ${state.connectionMode === 'server' ? hostOf(state.serverUrl) || '(sin configurar)' : state.hubUrl}`,
      `Conectado: ${state.connected ? 'sí' : 'no'}`,
      `Error de acceso: ${state.authError || 'ninguno'}`,
      `Ordenadores en red: ${state.network?.total ?? '?'} · Usuarios en línea: ${state.network?.usersOnline ?? '?'}`,
      `Perfil configurado: ${state.setupDone ? 'sí' : 'no'}`,
      `Fecha: ${new Date().toISOString()}`
    ].join('\n');
  }

  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      try {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        const ok = document.execCommand('copy');
        ta.remove();
        return ok;
      } catch {
        return false;
      }
    }
  }

  const BACKUP_KEYS = [
    'clientId', 'username', 'bio', 'avatarUrl', 'bannerColor', 'nameColor', 'profileSetupDone', 'theme',
    'notificationsEnabled', 'soundEnabled', 'notifyPreview', 'notifyFriend', 'notifyGroup', 'soundVolume',
    'uiScale', 'timeFormat', 'reduceMotion', 'allowFriendRequests', 'hideHostname', 'connectionMode', 'serverUrl',
    'hubUrl', 'nicknames', 'pinCategories', 'bannerImage', 'customStatus', 'accent', 'compact', 'quietOn', 'quietFrom', 'quietTo'
  ];
  const SETTING_KEYS_ONLY = [
    'notificationsEnabled', 'soundEnabled', 'notifyPreview', 'notifyFriend', 'notifyGroup', 'soundVolume',
    'uiScale', 'timeFormat', 'reduceMotion', 'allowFriendRequests', 'hideHostname'
  ];

  async function exportBackup() {
    const data = await readStorageArea(ext?.storage?.local, BACKUP_KEYS);
    const payload = {
      app: 'loop-chat',
      version: ext?.runtime?.getManifest?.().version || '2.0.2',
      exportedAt: new Date().toISOString(),
      note: 'Copia de perfil y ajustes. No incluye mensajes ni la clave del servidor.',
      data
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `loop-chat-copia-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      URL.revokeObjectURL(a.href);
      a.remove();
    }, 500);
    setFeedback('dataFeedback', 'Copia descargada. Guárdala en un sitio seguro.');
  }

  async function importBackup(file) {
    try {
      const parsed = JSON.parse(await file.text());
      if (parsed?.app !== 'loop-chat' || typeof parsed.data !== 'object') throw new Error('bad');
      const clean = {};
      for (const k of BACKUP_KEYS) if (k in parsed.data) clean[k] = parsed.data[k];
      if (clean.avatarUrl && !String(clean.avatarUrl).startsWith('data:image/')) delete clean.avatarUrl;
      if (clean.bannerImage && !/^data:image\/(gif|png|jpeg|webp);base64,/.test(String(clean.bannerImage))) delete clean.bannerImage;
      storageSet(clean);
      setFeedback('dataFeedback', 'Copia restaurada. Recargando...');
      sendBg({ type: 'agent:reconnect' });
      setTimeout(() => location.reload(), 900);
    } catch {
      setFeedback('dataFeedback', 'Ese archivo no es una copia válida de Loop Chat.', 'error');
    }
  }

  async function wipeEverything() {
    try {
      if (ext?.storage?.local) await callExt(ext.storage.local, 'clear');
      if (ext?.storage?.sync) await callExt(ext.storage.sync, 'clear');
    } catch {
      // ignore
    }
    try {
      localStorage.clear();
      for (const part of String(document.cookie || '').split(';')) {
        const name = part.split('=')[0].trim();
        if (name.startsWith('lc_ext_')) document.cookie = `${name}=; path=/; max-age=0`;
      }
    } catch {
      // ignore
    }
    sendBg({ type: 'agent:reconnect' });
    setTimeout(() => location.reload(), 400);
  }

  function bindConnectionSettings() {
    $('modeLocalBtn').addEventListener('click', () => setConnectionMode('local'));
    $('modeServerBtn').addEventListener('click', () => setConnectionMode('server'));
    $('connTestBtn').addEventListener('click', runConnectionTest);
    $('connReconnectBtn').addEventListener('click', () => {
      preferWsBridge = false;
      state.authBlocked = false;
      state.authError = '';
      sendBg({ type: 'agent:reconnect' });
      connectWebSocket();
      setFeedback('connFeedback', 'Reconectando...');
      $('connTestResult').classList.add('hidden');
      renderConnectionPanel();
    });
    $('connBannerBtn').addEventListener('click', () => openSettingsModal('connection'));

    $('applyInviteBtn').addEventListener('click', () => {
      const parsed = parseInviteCode($('inviteCodeInput').value);
      if (!parsed) {
        setFeedback('serverFeedback', 'Ese código no es válido. Cópialo entero: empieza por LC1-', 'error');
        return;
      }
      if (/TU_IP_PUBLICA/.test(parsed.url)) {
        setFeedback('serverFeedback', 'Ese código no trae una dirección real. Pídele al administrador que arranque el servidor con --public-url.', 'error');
        return;
      }
      $('serverUrlInput').value = normalizeServerUrl(parsed.url);
      $('serverKeyInput').value = parsed.key;
      applyServerConfig(parsed.url, parsed.key);
      $('inviteCodeInput').value = '';
      setFeedback('serverFeedback', `Código aceptado. Conectando con ${hostOf(state.serverUrl)}...`);
      renderConnectionPanel();
    });

    $('serverForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const url = normalizeServerUrl($('serverUrlInput').value);
      if (!url) {
        setFeedback('serverFeedback', 'Escribe la dirección del servidor.', 'error');
        return;
      }
      $('serverUrlInput').value = url;
      applyServerConfig(url, $('serverKeyInput').value.trim());
      setFeedback('serverFeedback', `Guardado. Conectando con ${hostOf(url)}...`);
      renderConnectionPanel();
    });

    $('toggleKeyBtn').addEventListener('click', () => {
      const inp = $('serverKeyInput');
      const show = inp.type === 'password';
      inp.type = show ? 'text' : 'password';
      $('toggleKeyBtn').textContent = show ? 'Ocultar' : 'Ver';
    });

    $('copyInviteBtn').addEventListener('click', async () => {
      if (!state.serverUrl) {
        setFeedback('serverFeedback', 'Primero configura un servidor para poder compartir su código.', 'error');
        return;
      }
      const ok = await copyText(makeInviteCode(state.serverUrl, state.serverKey));
      setFeedback('serverFeedback', ok ? 'Código copiado. Pásalo por WhatsApp o correo (lleva la clave dentro: solo a gente de confianza).' : 'No pude copiarlo automáticamente.', ok ? '' : 'error');
    });
  }

  function bindExtraSettings() {
    $('uiScaleSelect').addEventListener('change', (e) => {
      state.uiScale = Number(e.target.value) || 100;
      storageSet({ uiScale: state.uiScale });
      applyUiScale();
    });
    $('timeFormatSelect').addEventListener('change', (e) => {
      state.timeFormat = e.target.value === '12' ? '12' : '24';
      storageSet({ timeFormat: state.timeFormat });
      renderAll();
    });
    $('reduceMotionToggle').addEventListener('change', (e) => {
      state.reduceMotion = e.target.checked;
      storageSet({ reduceMotion: state.reduceMotion });
      applyReduceMotion();
    });
    $('notifyPreviewToggle').addEventListener('change', (e) => {
      state.notifyPreview = e.target.checked;
      storageSet({ notifyPreview: state.notifyPreview });
    });
    $('notifyFriendToggle').addEventListener('change', (e) => {
      state.notifyFriend = e.target.checked;
      storageSet({ notifyFriend: state.notifyFriend });
    });
    $('notifyGroupToggle').addEventListener('change', (e) => {
      state.notifyGroup = e.target.checked;
      storageSet({ notifyGroup: state.notifyGroup });
    });
    $('volumeRange').addEventListener('input', (e) => {
      state.soundVolume = Number(e.target.value) || 0;
      $('volumeLabel').textContent = `${state.soundVolume}%`;
    });
    $('volumeRange').addEventListener('change', () => storageSet({ soundVolume: state.soundVolume }));
    $('testSoundBtn').addEventListener('click', () => {
      const prev = state.soundEnabled;
      state.soundEnabled = true;
      playSubtlePing();
      state.soundEnabled = prev;
    });

    $('allowFriendToggle').addEventListener('change', (e) => {
      state.allowFriendRequests = e.target.checked;
      storageSet({ allowFriendRequests: state.allowFriendRequests });
      sendWs({ type: 'peer:update_profile', allowFriendRequests: state.allowFriendRequests });
    });
    $('hideHostToggle').addEventListener('change', (e) => {
      state.hideHostname = e.target.checked;
      storageSet({ hideHostname: state.hideHostname });
      sendWs({ type: 'peer:update_profile', hideHostname: state.hideHostname });
    });

    $('compactToggle').addEventListener('change', (e) => {
      state.compact = e.target.checked;
      storageSet({ compact: state.compact });
      applyCompact();
    });
    $('quietToggle').addEventListener('change', (e) => {
      state.quietOn = e.target.checked;
      storageSet({ quietOn: state.quietOn });
    });
    for (const id of ['quietFrom', 'quietTo']) {
      $(id).addEventListener('change', (e) => {
        const key = id;
        state[key] = e.target.value || state[key];
        storageSet({ [key]: state[key] });
      });
    }
    let statusTimer = null;
    $('settingsStatusInput').addEventListener('input', (e) => {
      clearTimeout(statusTimer);
      statusTimer = setTimeout(() => saveCustomStatus(e.target.value.trim()), 600);
    });
    $('bannerImageInput').addEventListener('change', async (e) => {
      const f = e.target.files?.[0];
      e.target.value = '';
      if (!f) return;
      try {
        const dataUrl = await readBannerFile(f);
        setBannerImage(dataUrl);
        setFeedback('bannerImageMsg', f.type === 'image/gif' ? 'GIF puesto como banner. Se anima en tu perfil.' : 'Banner actualizado.');
      } catch (err) {
        setFeedback('bannerImageMsg', err?.message || 'No se pudo usar esa imagen.', 'error');
      }
    });
    $('bannerImageClearBtn').addEventListener('click', () => {
      setBannerImage('');
      setFeedback('bannerImageMsg', 'Imagen quitada. Se usa el color del banner.');
    });
    $('exportBackupBtn').addEventListener('click', exportBackup);
    $('importBackupInput').addEventListener('change', (e) => {
      const f = e.target.files?.[0];
      if (f) importBackup(f);
      e.target.value = '';
    });
    $('clearUnreadBtn').addEventListener('click', () => {
      state.unreadByKey = {};
      state.unreadSenders = {};
      sendBg({ type: 'unread:clearAll' });
      renderAll();
      setFeedback('dataFeedback', 'Todo marcado como leído.');
    });
    $('resetSettingsBtn').addEventListener('click', () => {
      const defaults = {
        notificationsEnabled: true, soundEnabled: true, notifyPreview: true, notifyFriend: true, notifyGroup: false,
        soundVolume: 60, uiScale: 100, timeFormat: '24', reduceMotion: false, allowFriendRequests: true, hideHostname: false,
        accent: '', compact: false, quietOn: false, quietFrom: '22:00', quietTo: '08:00'
      };
      storageSet(defaults);
      setFeedback('dataFeedback', 'Ajustes restablecidos. Recargando...');
      setTimeout(() => location.reload(), 700);
    });
    let wipeArmed = false;
    $('wipeAllBtn').addEventListener('click', () => {
      if (!wipeArmed) {
        wipeArmed = true;
        $('wipeAllBtn').textContent = 'Pulsa otra vez para confirmar (5 s)';
        $('wipeAllBtn').classList.add('confirm');
        setTimeout(() => {
          wipeArmed = false;
          $('wipeAllBtn').textContent = 'Borrar todo y empezar de cero';
          $('wipeAllBtn').classList.remove('confirm');
        }, 5000);
        return;
      }
      wipeEverything();
    });

    $('copyDiagBtn').addEventListener('click', async () => {
      const ok = await copyText(collectDiagnostics());
      setFeedback('diagFeedback', ok ? 'Informe copiado. Pégalo donde te estén ayudando.' : 'No pude copiarlo automáticamente.', ok ? '' : 'error');
    });
  }

  function renderNetworkPanel() {
    const list = $('netComputersList');
    if (!list) return;
    const net = state.network;
    $('netTotalText').textContent = state.connected ? String(net?.total || 1) : '—';
    list.innerHTML = '';
    if (!state.connected) {
      $('netEmptyHint').textContent =
        'No hay conexión con el agente de este PC. Abre lan-hub/iniciar-host (o instala el autoarranque) y se conectará solo.';
      $('netEmptyHint').classList.remove('hidden');
      return;
    }
    const computers = net?.computers || [];
    for (const c of computers) {
      const row = document.createElement('div');
      row.className = 'net-computer';
      row.innerHTML = `
        <span class="net-live"><span class="status-dot-inline online"></span>
          <strong>${escapeHtml(c.hostname || 'PC')}${c.self ? ' (este PC)' : ''}</strong></span>
        <small>${escapeHtml(c.osName || '')} · ${c.users || 0} usuario(s) activo(s)</small>`;
      list.appendChild(row);
    }
    if ((net?.total || 1) <= 1) {
      $('netEmptyHint').textContent =
        'Aún no hay otros ordenadores. Ejecuta el agente en otro PC de la misma red (se detectan solos) o añádelo por IP.';
      $('netEmptyHint').classList.remove('hidden');
    } else {
      $('netEmptyHint').classList.add('hidden');
    }
  }

  // ---------- Bienvenida / primer inicio ----------
  let pendingNameCheck = null;

  function handleNameCheck(data) {
    if (pendingNameCheck && pendingNameCheck.name.toLowerCase() === String(data.username || '').toLowerCase()) {
      pendingNameCheck.resolve(Boolean(data.available));
      pendingNameCheck = null;
    }
  }

  function checkNameAvailable(name) {
    return new Promise((resolve) => {
      if (!state.connected) {
        resolve(true); // sin agente no se puede comprobar; el agente avisará al conectar
        return;
      }
      pendingNameCheck = { name, resolve };
      sendWs({ type: 'peer:check_name', username: name, clientId: state.selfId });
      setTimeout(() => {
        if (pendingNameCheck && pendingNameCheck.name === name) {
          pendingNameCheck = null;
          resolve(true);
        }
      }, 1600);
    });
  }

  function showSetupMessage(text, isError) {
    const el = $('setupMsg');
    if (!el || $('setupScreen')?.classList.contains('hidden')) return;
    el.textContent = text;
    el.classList.toggle('error', Boolean(isError));
    el.classList.remove('hidden');
  }

  function isValidChosenName(name) {
    return name.length >= 2 && name.length <= 32 && !/^Anonimo_[A-Z0-9]{5}$/i.test(name);
  }

  function renderSetupAvatar() {
    const name = $('setupUsername')?.value.trim() || '?';
    $('setupAvatar').innerHTML = state.setupAvatarDraft
      ? `<img src="${escapeHtml(state.setupAvatarDraft)}" alt="" />`
      : defaultAvatarHtml(state.selfId, name);
    $('setupAvatar').style.background = state.setupBannerDraft || '';
    const sw = $('setupBannerSwatches');
    sw.innerHTML = '';
    for (const hex of PROFILE_COLOR_PRESETS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `color-swatch-btn ${state.setupBannerDraft === hex ? 'active' : ''}`;
      btn.style.background = hex;
      btn.title = hex;
      btn.addEventListener('click', () => {
        state.setupBannerDraft = hex;
        renderSetupAvatar();
      });
      sw.appendChild(btn);
    }
  }

  function showSetupScreen() {
    const screen = $('setupScreen');
    if (!screen) return;
    $('setupLogo').src = state.theme === 'light' ? 'icons/logo-light.png' : 'icons/logo-dark.png';
    state.setupAvatarDraft = state.avatarUrl || '';
    state.setupBannerDraft = state.bannerColor || PROFILE_COLOR_PRESETS[0];
    const current = /^Anonimo_[A-Z0-9]{5}$/i.test(state.username || '') ? '' : state.username || '';
    $('setupUsername').value = current;
    $('setupBio').value = state.bio || '';
    $('setupMsg').classList.add('hidden');
    renderSetupAvatar();
    screen.classList.remove('hidden');
    setTimeout(() => $('setupUsername')?.focus(), 80);
  }

  function bindSetupEvents() {
    let nameTimer = null;
    $('setupUsername').addEventListener('input', () => {
      renderSetupAvatar();
      const name = $('setupUsername').value.trim();
      const hint = $('setupNameHint');
      hint.className = 'setup-hint';
      if (!name) {
        hint.textContent = 'Entre 2 y 32 caracteres.';
        return;
      }
      if (!isValidChosenName(name)) {
        hint.textContent = 'Elige un nombre propio (mín. 2 caracteres, sin el formato Anonimo_XXXXX).';
        hint.classList.add('bad');
        return;
      }
      clearTimeout(nameTimer);
      nameTimer = setTimeout(async () => {
        const ok = await checkNameAvailable(name);
        if ($('setupUsername').value.trim() !== name) return;
        hint.textContent = ok ? '✓ Nombre disponible en la red' : 'Ese nombre ya lo usa otro usuario de la red.';
        hint.className = `setup-hint ${ok ? 'ok' : 'bad'}`;
      }, 350);
    });

    $('setupAvatarInput').addEventListener('change', async (e) => {
      const f = e.target.files?.[0];
      if (!f) return;
      try {
        state.setupAvatarDraft = await resizeImageFile(f, 192, 120000);
        renderSetupAvatar();
      } catch {
        showSetupMessage('No se pudo leer esa imagen. Prueba con otra.', true);
      }
    });
    document.querySelectorAll('input[name="setupMode"]').forEach((r) => {
      r.addEventListener('change', () => {
        const server = document.querySelector('input[name="setupMode"]:checked')?.value === 'server';
        $('setupServerBox').classList.toggle('hidden', !server);
      });
    });
    $('setupAvatarClear').addEventListener('click', () => {
      state.setupAvatarDraft = '';
      renderSetupAvatar();
    });

    $('setupForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const name = $('setupUsername').value.trim();
      const bio = $('setupBio').value.trim();
      if (!isValidChosenName(name)) {
        showSetupMessage('Elige un nombre de usuario de 2 a 32 caracteres (no puede ser Anonimo_XXXXX).', true);
        return;
      }
      const wantsServer = document.querySelector('input[name="setupMode"]:checked')?.value === 'server';
      let serverCfg = null;
      if (wantsServer) {
        const invite = parseInviteCode($('setupInvite').value);
        if (invite && !/TU_IP_PUBLICA/.test(invite.url)) {
          serverCfg = { url: invite.url, key: invite.key };
        } else if ($('setupServerUrl').value.trim()) {
          serverCfg = { url: $('setupServerUrl').value.trim(), key: $('setupServerKey').value.trim() };
        } else {
          showSetupMessage('Pega tu código de invitación (LC1-...) o escribe la dirección del servidor.', true);
          return;
        }
      }
      $('setupSubmit').disabled = true;
      const ok = wantsServer ? true : await checkNameAvailable(name);
      $('setupSubmit').disabled = false;
      if (!ok) {
        showSetupMessage('Ese nombre ya lo usa otro usuario de la red. Prueba con otro.', true);
        return;
      }
      state.username = name;
      state.bio = bio;
      state.avatarUrl = state.setupAvatarDraft || '';
      state.bannerColor = sanitizeHexColor(state.setupBannerDraft) || state.bannerColor;
      state.setupDone = true;
      storageSet({
        username: state.username,
        bio: state.bio,
        avatarUrl: state.avatarUrl,
        bannerColor: state.bannerColor,
        profileSetupDone: true
      });
      sendWs({
        type: 'peer:update_profile',
        username: state.username,
        avatarUrl: state.avatarUrl,
        bio: state.bio,
        bannerColor: state.bannerColor,
        nameColor: state.nameColor
      });
      $('setupScreen').classList.add('hidden');
      if (serverCfg) applyServerConfig(serverCfg.url, serverCfg.key);
      renderAll();
      renderDock();
    });
  }

  function renderColorSwatches() {
    const bannerWrap = $('bannerColorSwatches');
    if (bannerWrap) {
      bannerWrap.innerHTML = '';
      for (const hex of PROFILE_COLOR_PRESETS) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `color-swatch-btn ${state.bannerColor === hex ? 'active' : ''}`;
        btn.style.background = hex;
        btn.title = hex;
        btn.addEventListener('click', () => applyProfileColors(hex, state.nameColor));
        bannerWrap.appendChild(btn);
      }
    }

    const nameWrap = $('nameColorSwatches');
    if (nameWrap) {
      nameWrap.innerHTML = '';
      for (const hex of PROFILE_COLOR_PRESETS) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `color-swatch-btn ${state.nameColor === hex ? 'active' : ''}`;
        btn.style.background = hex;
        btn.title = hex;
        btn.addEventListener('click', () => applyProfileColors(state.bannerColor, hex));
        nameWrap.appendChild(btn);
      }
    }
  }

  function applyProfileColors(nextBanner, nextName) {
    state.bannerColor = sanitizeHexColor(nextBanner);
    state.nameColor = sanitizeHexColor(nextName);
    storageSet({ bannerColor: state.bannerColor, nameColor: state.nameColor });
    if ($('settingsPreviewBanner')) {
      applyBanner($('settingsPreviewBanner'), state.bannerColor, state.bannerImage);
    }
    if ($('settingsPreviewName')) {
      $('settingsPreviewName').style.color = state.nameColor || '';
    }
    if ($('bannerColorInput')) {
      $('bannerColorInput').value = state.bannerColor || (state.theme === 'light' ? '#EA7D00' : '#1374F6');
    }
    if ($('nameColorInput')) {
      $('nameColorInput').value = state.nameColor || (state.theme === 'light' ? '#EA7D00' : '#1374F6');
    }
    renderColorSwatches();
    sendWs({
      type: 'peer:update_profile',
      username: state.username,
      avatarUrl: state.avatarUrl || '',
      bio: state.bio,
      bannerColor: state.bannerColor,
      nameColor: state.nameColor
    });
    renderAll();
  }

  function switchSettingsTab(tab) {
    $('settingsPaneTitle').textContent = SETTINGS_TITLES[tab] || 'Ajustes';
    document.querySelectorAll('.settings-tab-btn').forEach((b) => {
      b.classList.toggle('active', b.getAttribute('data-stab') === tab);
    });
    document.querySelectorAll('.settings-pane').forEach((p) => p.classList.add('hidden'));
    $(`stab-${tab}`)?.classList.remove('hidden');
    if (tab === 'connection') {
      sendWs({ type: 'net:get' });
      renderConnectionPanel();
      renderNetworkPanel();
    }
    if (tab === 'privacy' || tab === 'appearance' || tab === 'notifications' || tab === 'systems') syncSettingsControls();
  }

  function updateSelfIpDisplay() {
    const val = state.selfIp ? (state.showSelfIp ? state.selfIp : '•••.•••.•••.•••') : 'No detectada';
    $('selfPrivateIpValue').textContent = val;
    $('connSelfIpText').textContent = state.showSelfIp && state.selfIp ? state.selfIp : 'Oculta (solo tú puedes verla)';
    $('toggleSelfIpBtn').textContent = state.showSelfIp ? 'Ocultar mi IP' : 'Mostrar mi IP';
  }

  function renderPresetsGrid() {
    const grid = $('presetAvatarsGrid');
    grid.innerHTML = '';
    for (const p of PRESET_AVATARS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `preset-btn ${state.avatarUrl === p.dataUrl ? 'active' : ''}`;
      btn.title = p.label;
      btn.innerHTML = `<img src="${escapeHtml(p.dataUrl)}" alt="${escapeHtml(p.label)}" />`;
      btn.addEventListener('click', () => {
        state.avatarUrl = p.dataUrl;
        storageSet({ avatarUrl: state.avatarUrl });
        sendWs({
          type: 'peer:update_profile',
          username: state.username,
          avatarUrl: state.avatarUrl,
          bio: state.bio,
          bannerColor: state.bannerColor,
          nameColor: state.nameColor
        });
        openSettingsModal('account');
        renderAll();
      });
      grid.appendChild(btn);
    }
  }

  function updateSettingsUpdateUI() {
    const cur = state.githubInfo?.currentVersion || ext?.runtime?.getManifest?.().version || '2.0.2';
    const lat = state.githubInfo?.latestVersion || cur;
    $('updCurrentText').textContent = `v${cur}`;
    $('updLatestText').textContent = `v${lat}`;
    $('installUpdateBtn').classList.toggle('hidden', !state.githubInfo?.hasUpdate);
  }

  // Quick Search / Reopen Closed DMs Modal (Point 5 & 19)
  function openQuickSearchModal(title = 'Busca o inicia una conversación') {
    $('quickSearchTitle').textContent = title;
    $('quickSearchInput').value = '';
    renderQuickSearchResults();
    $('quickSearchModal').classList.remove('hidden');
    $('quickSearchInput').focus();
  }

  function renderQuickSearchResults() {
    const q = $('quickSearchInput').value.trim().toLowerCase();
    const resEl = $('quickSearchResults');
    resEl.innerHTML = '';

    const candidates = getOtherPeers().filter((p) => !p.isAccessPoint);
    for (const p of candidates) {
      const dn = getDisplayName(p);
      if (q && !dn.toLowerCase().includes(q) && !p.username.toLowerCase().includes(q) && !p.hostname.toLowerCase().includes(q)) {
        continue;
      }
      const isClosed = state.closedDmIds.includes(p.id);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'quick-res-item';
      const eff = resolveEffectiveStatus(p.status, p.dndEnabled);
      btn.innerHTML = `
        ${renderAvatarHtml(dn, p.avatarUrl, 'avatar-sm', eff, p.id)}
        <div style="min-width:0;flex:1;">
          <div style="font-weight:700;font-size:12.5px;">${escapeHtml(dn)} ${isClosed ? '<span class="dir-tag">Reabrir MD</span>' : ''}</div>
          <div style="font-size:11px;color:var(--text-muted);">@${escapeHtml(p.username)} · ${escapeHtml(p.hostname)}</div>
        </div>
      `;
      btn.addEventListener('click', () => {
        $('quickSearchModal').classList.add('hidden');
        setActiveView(`dm:${p.id}`);
      });
      resEl.appendChild(btn);
    }

    if (resEl.children.length === 0) {
      resEl.innerHTML = '<div class="muted-note" style="padding:12px;text-align:center;">No se encontraron conversaciones.</div>';
    }
  }

  // Forum & Mini-Group Modals
  function openForumModal(forumId = null) {
    state.editingForumId = forumId;
    const f = forumId ? state.forums.find((item) => item.id === forumId) : null;
    $('forumModalTitle').textContent = f ? 'Editar Foro (Servidor)' : 'Crear nuevo Foro';
    $('forumTitleInput').value = f?.title || '';
    $('forumCategoryInput').value = f?.category || 'General';
    $('forumDescInput').value = f?.description || '';
    state.forumIconDraft = f?.iconUrl;
    $('forumIconInput').value = '';
    $('forumModal').classList.remove('hidden');
    $('forumTitleInput').focus();
  }

  function openMiniGroupModal(groupId = null) {
    state.editingMiniGroupId = groupId;
    const mg = groupId ? state.miniGroups.find((g) => g.id === groupId) : null;
    $('miniGroupModalTitle').textContent = mg ? 'Editar Mini-Grupo' : 'Crear Mini-Grupo';
    $('mgNameInput').value = mg?.name || '';
    state.mgAvatarDraft = mg?.avatarUrl;
    $('mgAvatarInput').value = '';
    $('mgMembersPickerWrap').classList.toggle('hidden', Boolean(mg));

    if (!mg) {
      const picker = $('mgMembersPicker');
      picker.innerHTML = '';
      for (const p of getOtherPeers().filter((o) => !o.isAccessPoint)) {
        const label = document.createElement('label');
        label.className = 'mg-picker-item';
        label.innerHTML = `
          <input type="checkbox" value="${escapeHtml(p.id)}" />
          ${renderAvatarHtml(getDisplayName(p), p.avatarUrl, 'avatar-sm', resolveEffectiveStatus(p.status, p.dndEnabled), p.id)}
          <span style="font-weight:600;font-size:12px;">${escapeHtml(getDisplayName(p))}</span>
        `;
        picker.appendChild(label);
      }
    }

    $('miniGroupModal').classList.remove('hidden');
    $('mgNameInput').focus();
  }

  function renderAll() {
    renderRail();
    renderSidebar();
    renderDock();
    renderStageContent();
  }

  // Event Wiring
  function bindEvents() {
    $('railHomeBtn').addEventListener('click', () => {
      if (state.activeView.startsWith('forum:')) setActiveView('group');
      else setActiveView('group');
    });
    $('railCreateForumBtn').addEventListener('click', () => openForumModal(null));
    $('editForumBtn').addEventListener('click', () => {
      if (state.activeView.startsWith('forum:')) openForumModal(state.activeView.slice(6));
    });
    $('editGroupBtn').addEventListener('click', () => {
      if (state.activeView.startsWith('mg:')) openMiniGroupModal(state.activeView.slice(3));
    });

    $('navFriendsBtn').addEventListener('click', () => setActiveView('friends'));
    $('navPeersBtn').addEventListener('click', () => setActiveView('peers'));
    $('navGroupBtn').addEventListener('click', () => setActiveView('group'));

    $('quickSearchBtn').addEventListener('click', () => openQuickSearchModal('Busca o inicia conversación'));
    $('addDmBtn').addEventListener('click', () => openQuickSearchModal('Abrir Mensaje Directo (+)'));
    $('addMiniGroupBtn').addEventListener('click', () => openMiniGroupModal(null));

    function toggleSelfProfilePopover(forceOpen) {
      const pop = $('selfProfilePopover');
      const sub = $('selfStatusSubmenu');
      if (!pop) return;
      const shouldOpen = typeof forceOpen === 'boolean' ? forceOpen : pop.classList.contains('hidden');
      if (shouldOpen) {
        renderSelfProfilePopover();
        pop.classList.remove('hidden');
        sub?.classList.add('hidden');
      } else {
        pop.classList.add('hidden');
        sub?.classList.add('hidden');
      }
    }

    $('userDockProfileBtn').addEventListener('click', (e) => {
      e.stopPropagation();
      toggleSelfProfilePopover();
    });
    $('selfPopEditBtn')?.addEventListener('click', () => {
      toggleSelfProfilePopover(false);
      openSettingsModal('account');
    });
    $('selfPopStatusTrigger')?.addEventListener('click', (e) => {
      e.stopPropagation();
      $('selfStatusSubmenu')?.classList.toggle('hidden');
    });
    document.querySelectorAll('[data-status-opt]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const opt = btn.getAttribute('data-status-opt') || 'online';
        setSelfPresence(opt);
        $('selfStatusSubmenu')?.classList.add('hidden');
      });
    });
    $('selfDndQuickToggle')?.addEventListener('change', (e) => {
      const isChecked = Boolean(e.target.checked);
      setSelfPresence(state.presenceStatus || 'online', isChecked);
    });
    $('openSettingsBtn').addEventListener('click', () => openSettingsModal('account'));

    $('toggleMembersBtn').addEventListener('click', () => {
      state.membersOpen = !state.membersOpen;
      renderStageContent();
    });

    $('chatSearchInput').addEventListener('input', (e) => {
      state.chatSearch = e.target.value;
      renderStageContent();
    });

    // Emoji quick popover
    const emojiPop = $('emojiPopover');
    emojiPop.innerHTML = QUICK_EMOJIS.map((em) => `<button type="button" class="emoji-pick">${em}</button>`).join('');
    emojiPop.querySelectorAll('.emoji-pick').forEach((btn) => {
      btn.addEventListener('click', () => {
        $('messageInput').value += btn.textContent;
        emojiPop.classList.add('hidden');
        $('messageInput').focus();
      });
    });

    $('emojiBtn').addEventListener('click', (e) => {
      e.stopPropagation();
      emojiPop.classList.toggle('hidden');
    });

    $('attachBtn').addEventListener('click', () => $('fileInput').click());
    $('fileInput').addEventListener('change', (e) => {
      processComposerFiles(e.target.files);
      e.target.value = '';
    });

    $('clearReplyBtn').addEventListener('click', () => {
      state.replyTo = null;
      renderComposerPending();
    });

    $('messageInput').addEventListener('paste', (e) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      const files = [];
      for (const item of items) {
        if (item.kind === 'file') {
          const f = item.getAsFile();
          if (f) files.push(f);
        }
      }
      if (files.length > 0) {
        e.preventDefault();
        processComposerFiles(files);
      }
    });

    $('messageInput').addEventListener('input', () => {
      const target =
        state.activeView === 'group'
          ? 'group'
          : state.activeView.startsWith('dm:')
            ? state.activeView.slice(3)
            : null;
      if (!target) return;
      const nowTs = Date.now();
      if (nowTs - state.lastTypingSent > 2200) {
        state.lastTypingSent = nowTs;
        sendWs({ type: 'chat:typing', target, isTyping: true });
      }
      if (typingTimer) clearTimeout(typingTimer);
      typingTimer = setTimeout(() => {
        sendWs({ type: 'chat:typing', target, isTyping: false });
      }, 1500);
    });

    $('messageForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const text = $('messageInput').value.trim();
      const atts = state.pendingAttachments.length > 0 ? [...state.pendingAttachments] : undefined;
      if (!text && !atts) return;
      const replyTo = state.replyTo || undefined;
      const v = state.activeView;

      if (v === 'group') {
        sendWs({ type: 'chat:group', id: `grp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, text, attachments: atts, replyTo });
      } else if (v.startsWith('dm:')) {
        const toPeerId = v.slice(3);
        const msgId = `dm-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        const rtc = rtcMap.get(toPeerId);
        if (rtc?.ready && rtc.dc?.readyState === 'open') {
          const p2pMsg = {
            id: msgId,
            channel: 'dm',
            senderId: state.selfId,
            senderName: state.username || state.hostname,
            senderHostname: state.hostname,
            senderAvatar: state.avatarUrl || undefined,
            senderNameColor: state.nameColor || undefined,
            recipientId: toPeerId,
            text,
            attachments: atts,
            replyTo,
            timestamp: Date.now(),
            kind: 'message',
            transport: 'p2p'
          };
          try {
            rtc.dc.send(JSON.stringify({ type: 'p2p:dm', message: p2pMsg }));
            handleIncomingDm(p2pMsg);
          } catch {
            sendWs({ type: 'chat:dm', id: msgId, toPeerId, text, attachments: atts, replyTo });
          }
        } else {
          sendWs({ type: 'chat:dm', id: msgId, toPeerId, text, attachments: atts, replyTo });
        }
      } else if (v.startsWith('mg:')) {
        sendWs({ type: 'chat:minigroup', groupId: v.slice(3), text, attachments: atts, replyTo });
      } else if (v.startsWith('forum:')) {
        sendWs({ type: 'forum:post', forumId: v.slice(6), text, attachments: atts, replyTo });
      }

      $('messageInput').value = '';
      state.pendingAttachments = [];
      state.replyTo = null;
      emojiPop.classList.add('hidden');
      renderComposerPending();
      const list = $('messagesList');
      setTimeout(() => { if (list) list.scrollTop = list.scrollHeight; }, 30);
    });

    // Amigos view controls
    document.querySelectorAll('.subtab-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.friendsSubTab = btn.getAttribute('data-ftab') || 'online';
        $('addFriendStatus').classList.add('hidden');
        renderFriendsView();
      });
    });

    $('friendsSearchInput').addEventListener('input', (e) => {
      state.friendsSearch = e.target.value;
      renderFriendsView();
    });

    $('peersSearchInput').addEventListener('input', (e) => {
      state.peersSearch = e.target.value;
      renderPeersView();
    });

    $('addFriendForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const targetUser = $('addFriendUsername').value.trim();
      const note = $('addFriendNote').value.trim();
      if (!targetUser) return;
      sendWs({ type: 'friend:request', toUsername: targetUser, note: note || undefined });
      $('addFriendUsername').value = '';
      $('addFriendNote').value = '';
    });

    // Settings tabs & actions
    document.querySelectorAll('.settings-tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => switchSettingsTab(btn.getAttribute('data-stab')));
    });

    $('bannerColorInput')?.addEventListener('input', (e) => {
      applyProfileColors(e.target.value, state.nameColor);
    });
    $('resetBannerColorBtn')?.addEventListener('click', () => {
      applyProfileColors('', state.nameColor);
    });
    $('nameColorInput')?.addEventListener('input', (e) => {
      applyProfileColors(state.bannerColor, e.target.value);
    });
    $('resetNameColorBtn')?.addEventListener('click', () => {
      applyProfileColors(state.bannerColor, '');
    });

    $('avatarFileInput').addEventListener('change', async (e) => {
      const f = e.target.files?.[0];
      if (!f) return;
      try {
        const dataUrl = await resizeImageFile(f, 192, 120000);
        state.avatarUrl = dataUrl;
        storageSet({ avatarUrl: dataUrl });
        sendWs({
          type: 'peer:update_profile',
          username: state.username,
          avatarUrl: dataUrl,
          bio: state.bio,
          bannerColor: state.bannerColor,
          nameColor: state.nameColor
        });
        openSettingsModal('account');
        renderAll();
      } catch {}
    });

    $('clearAvatarBtn').addEventListener('click', () => {
      state.avatarUrl = '';
      storageSet({ avatarUrl: '' });
      sendWs({
        type: 'peer:update_profile',
        username: state.username,
        avatarUrl: '',
        bio: state.bio,
        bannerColor: state.bannerColor,
        nameColor: state.nameColor
      });
      openSettingsModal('account');
      renderAll();
    });

    $('profileForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const nextName = $('settingsUsernameInput').value.trim();
      const nextBio = $('settingsBioInput').value.trim();
      if (!nextName) return;
      state.username = nextName;
      state.bio = nextBio;
      storageSet({
        username: nextName,
        bio: nextBio,
        bannerColor: state.bannerColor,
        nameColor: state.nameColor
      });
      sendWs({
        type: 'peer:update_profile',
        username: nextName,
        avatarUrl: state.avatarUrl || '',
        bio: nextBio,
        bannerColor: state.bannerColor,
        nameColor: state.nameColor
      });
      $('profileFormMsg').textContent = 'Perfil guardado y sincronizado en la red.';
      $('profileFormMsg').classList.remove('error', 'hidden');
      renderDock();
    });

    $('toggleSelfIpBtn').addEventListener('click', () => {
      state.showSelfIp = !state.showSelfIp;
      updateSelfIpDisplay();
    });

    $('addPeerForm')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const raw = $('addPeerInput').value.trim();
      if (!raw) return;
      $('addPeerFeedback').textContent = `Conectando con ${raw}...`;
      $('addPeerFeedback').classList.remove('error', 'hidden');
      sendWs({ type: 'net:add_peer', address: raw });
      $('addPeerInput').value = '';
    });

    $('connectHubForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const raw = $('hubInput').value.trim();
      if (!raw) return;
      const decoded = decodeLanCodeToUrl(raw);
      const nextUrl = decoded || normalizeHubHttpUrl(raw);
      state.hubUrl = nextUrl;
      storageSet({ hubUrl: nextUrl });
      $('connHubText').textContent = nextUrl;
      $('connFeedback').textContent = `Conectando a ${nextUrl}...`;
      $('connFeedback').classList.remove('error', 'hidden');
      connectWebSocket();
    });

    $('resetHubBtn').addEventListener('click', () => {
      state.hubUrl = 'http://127.0.0.1:3980';
      storageSet({ hubUrl: state.hubUrl });
      $('hubInput').value = state.hubUrl;
      connectWebSocket();
    });

    $('resetLayoutBtn').addEventListener('click', () => {
      try { window.parent?.postMessage({ type: 'loopchat:reset-position' }, '*'); } catch {}
      storageSet({ resetPosAt: Date.now() });
    });

    $('pickDarkThemeBtn').addEventListener('click', () => applyTheme('dark'));
    $('pickLightThemeBtn').addEventListener('click', () => applyTheme('light'));

    $('notifyToggle').addEventListener('change', (e) => {
      state.notificationsEnabled = e.target.checked;
      storageSet({ notificationsEnabled: state.notificationsEnabled });
    });
    $('soundToggle').addEventListener('change', (e) => {
      state.soundEnabled = e.target.checked;
      storageSet({ soundEnabled: state.soundEnabled });
    });

    $('checkUpdatesNowBtn').addEventListener('click', async () => {
      $('updatesFeedback').textContent = 'Consultando GitHub...';
      $('updatesFeedback').classList.remove('hidden');
      await checkUpdatesOnStartup(false);
      $('updatesFeedback').textContent = state.githubInfo?.hasUpdate
        ? `¡Nueva v${state.githubInfo.latestVersion} disponible!`
        : 'Ya estás en la última versión.';
    });

    $('installUpdateBtn').addEventListener('click', () => triggerGithubUpdateDownload());
    $('updateDownloadBtn').addEventListener('click', () => triggerGithubUpdateDownload());
    $('updateDismissBtn').addEventListener('click', () => $('updateBanner').classList.add('hidden'));
    $('pingToastClose').addEventListener('click', () => $('pingToast').classList.add('hidden'));

    // Quick search & modals
    $('quickSearchInput').addEventListener('input', renderQuickSearchResults);

    $('forumIconInput').addEventListener('change', async (e) => {
      const f = e.target.files?.[0];
      if (!f) return;
      try { state.forumIconDraft = await resizeImageFile(f, 160, 100000); } catch {}
    });
    $('forumClearIconBtn').addEventListener('click', () => {
      state.forumIconDraft = '';
      $('forumIconInput').value = '';
    });
    $('forumModalForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const title = $('forumTitleInput').value.trim();
      if (!title) return;
      const description = $('forumDescInput').value.trim();
      const category = $('forumCategoryInput').value;
      if (state.editingForumId) {
        sendWs({
          type: 'forum:update',
          forumId: state.editingForumId,
          title,
          description,
          iconUrl: state.forumIconDraft
        });
      } else {
        sendWs({
          type: 'forum:create',
          title,
          description,
          category,
          iconUrl: state.forumIconDraft
        });
      }
      $('forumModal').classList.add('hidden');
    });

    $('mgAvatarInput').addEventListener('change', async (e) => {
      const f = e.target.files?.[0];
      if (!f) return;
      try { state.mgAvatarDraft = await resizeImageFile(f, 160, 100000); } catch {}
    });
    $('mgClearAvatarBtn').addEventListener('click', () => {
      state.mgAvatarDraft = '';
      $('mgAvatarInput').value = '';
    });
    $('miniGroupForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const name = $('mgNameInput').value.trim();
      if (!name) return;
      if (state.editingMiniGroupId) {
        sendWs({
          type: 'group:update',
          groupId: state.editingMiniGroupId,
          name,
          avatarUrl: state.mgAvatarDraft
        });
      } else {
        const checked = Array.from($('mgMembersPicker').querySelectorAll('input:checked')).map((i) => i.value);
        if (checked.length === 0) return;
        sendWs({
          type: 'group:create',
          name,
          memberIds: checked,
          avatarUrl: state.mgAvatarDraft
        });
      }
      $('miniGroupModal').classList.add('hidden');
    });

    $('categoryForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const name = $('catNameInput').value.trim();
      if (!name) return;
      const cat = {
        id: `cat-${Date.now()}`,
        name,
        color: state.selectedCatColor,
        peerIds: pendingCategoryPeerId ? [pendingCategoryPeerId] : []
      };
      if (pendingCategoryPeerId) {
        for (const old of state.pinCategories) {
          old.peerIds = old.peerIds.filter((id) => id !== pendingCategoryPeerId);
        }
      }
      state.pinCategories.push(cat);
      storageSet({ pinCategories: state.pinCategories });
      $('categoryModal').classList.add('hidden');
      renderSidebar();
    });

    $('moteForm').addEventListener('submit', (e) => {
      e.preventDefault();
      if (!state.moteTargetPeerId) return;
      const val = $('moteInput').value.trim();
      if (val) state.nicknames[state.moteTargetPeerId] = val;
      else delete state.nicknames[state.moteTargetPeerId];
      storageSet({ nicknames: state.nicknames });
      $('moteModal').classList.add('hidden');
      renderAll();
    });

    document.querySelectorAll('[data-close-modal]').forEach((btn) => {
      btn.addEventListener('click', () => {
        $(btn.getAttribute('data-close-modal'))?.classList.add('hidden');
      });
    });

    document.addEventListener('click', (e) => {
      if (!e.target.closest('#contextMenu')) closeContextMenu();
      if (!e.target.closest('#emojiBtn') && !e.target.closest('#emojiPopover')) {
        $('emojiPopover')?.classList.add('hidden');
      }
      if (
        !e.target.closest('#selfProfilePopover') &&
        !e.target.closest('#userDockProfileBtn')
      ) {
        $('selfProfilePopover')?.classList.add('hidden');
        $('selfStatusSubmenu')?.classList.add('hidden');
      }
    });
  }

  // Bootstrap
  async function init() {
    const saved = await storageGet([
      'theme',
      'clientId',
      'username',
      'bio',
      'avatarUrl',
      'bannerColor',
      'nameColor',
      'profileSetupDone',
      'presenceStatus',
      'dndEnabled',
      'hubUrl',
      'closedDmIds',
      'pinCategories',
      'nicknames',
      'notificationsEnabled',
      'soundEnabled',
      'connectionMode',
      'serverUrl',
      'serverKey',
      'uiScale',
      'timeFormat',
      'reduceMotion',
      'soundVolume',
      'notifyPreview',
      'notifyFriend',
      'notifyGroup',
      'allowFriendRequests',
      'hideHostname',
      'bannerImage',
      'customStatus',
      'accent',
      'compact',
      'quietOn',
      'quietFrom',
      'quietTo'
    ]);

    state.selfId = saved.clientId || (crypto.randomUUID ? crypto.randomUUID() : `lc-${Date.now()}`);
    if (!saved.clientId) storageSet({ clientId: state.selfId });

    state.username = (typeof saved.username === 'string' && saved.username.trim())
      ? saved.username.trim()
      : makeAnonName(state.selfId);
    // Persist generated or existing identity across local, sync & cookie immediately so updates never re-prompt
    storageSet({ username: state.username });

    state.bio = saved.bio || '';
    state.avatarUrl = saved.avatarUrl || '';
    state.bannerColor = sanitizeHexColor(saved.bannerColor);
    // Perfil ya configurado (v2.0.2) o usuario de versiones anteriores que ya eligió un nombre propio
    state.setupDone =
      saved.profileSetupDone === true ||
      (typeof saved.username === 'string' && saved.username.trim() && !/^Anonimo_[A-Z0-9]{5}$/i.test(saved.username.trim()));
    if (state.setupDone && saved.profileSetupDone !== true) storageSet({ profileSetupDone: true });
    state.nameColor = sanitizeHexColor(saved.nameColor);
    state.presenceStatus = ['online', 'idle', 'dnd', 'offline'].includes(saved.presenceStatus)
      ? saved.presenceStatus
      : 'online';
    state.dndEnabled = Boolean(saved.dndEnabled);
    state.hubUrl = sanitizeHubHttpUrl(saved.hubUrl) || 'http://127.0.0.1:3980';
    state.closedDmIds = Array.isArray(saved.closedDmIds) ? saved.closedDmIds : [];
    state.pinCategories = Array.isArray(saved.pinCategories) ? saved.pinCategories : [];
    state.nicknames = saved.nicknames && typeof saved.nicknames === 'object' ? saved.nicknames : {};
    state.notificationsEnabled = saved.notificationsEnabled !== false;
    state.soundEnabled = saved.soundEnabled !== false;
    $('notifyToggle').checked = state.notificationsEnabled;
    $('soundToggle').checked = state.soundEnabled;
    state.connectionMode = saved.connectionMode === 'server' ? 'server' : 'local';
    state.serverUrl = normalizeServerUrl(saved.serverUrl || '');
    state.serverKey = typeof saved.serverKey === 'string' ? saved.serverKey : '';
    state.uiScale = [90, 100, 112, 125].includes(Number(saved.uiScale)) ? Number(saved.uiScale) : 100;
    state.timeFormat = saved.timeFormat === '12' ? '12' : '24';
    state.reduceMotion = Boolean(saved.reduceMotion);
    state.soundVolume = Number.isFinite(Number(saved.soundVolume)) && saved.soundVolume !== undefined ? Math.min(100, Math.max(0, Number(saved.soundVolume))) : 60;
    state.notifyPreview = saved.notifyPreview !== false;
    state.notifyFriend = saved.notifyFriend !== false;
    state.notifyGroup = Boolean(saved.notifyGroup);
    state.allowFriendRequests = saved.allowFriendRequests !== false;
    state.hideHostname = Boolean(saved.hideHostname);
    state.bannerImage = /^data:image\/(gif|png|jpeg|webp);base64,/.test(String(saved.bannerImage || '')) ? saved.bannerImage : '';
    state.customStatus = typeof saved.customStatus === 'string' ? saved.customStatus.slice(0, 80) : '';
    state.accent = /^#[0-9a-fA-F]{6}$/.test(saved.accent || '') ? saved.accent : '';
    state.compact = Boolean(saved.compact);
    state.quietOn = Boolean(saved.quietOn);
    state.quietFrom = /^\d{1,2}:\d{2}$/.test(saved.quietFrom || '') ? saved.quietFrom : '22:00';
    state.quietTo = /^\d{1,2}:\d{2}$/.test(saved.quietTo || '') ? saved.quietTo : '08:00';

    applyTheme(saved.theme || 'dark');
    applyUiScale();
    applyReduceMotion();
    applyAccent();
    applyCompact();
    document.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        $('quickSearchBtn')?.click();
      }
    });
    bindEvents();
    bindConnectionSettings();
    bindExtraSettings();
    bindSetupEvents();
    setTimeout(() => {
      state.bootGrace = false;
      renderConnBanner();
    }, 4500);
    renderAll();
    if (!state.setupDone) showSetupScreen();

    // Avisa al segundo plano de que hay una ventana viva (él se encarga de avisos si no la hay)
    try {
      if (ext?.runtime?.connect) ext.runtime.connect({ name: 'popup-alive' });
    } catch {
      // ignore
    }
    window.addEventListener('message', (event) => {
      if (event.data?.type === 'loopchat:visibility') {
        state.overlayOpen = Boolean(event.data.open);
        if (state.overlayOpen) clearUnreadForKey(state.activeView);
        syncExtensionBadge();
        renderAll();
      }
    });
    syncExtensionBadge();

    // Check GitHub updates & connect WS during splash
    checkUpdatesOnStartup(true);
    connectWebSocket();

    // Fallback splash timeout if LAN Hub isn't running yet
    setTimeout(() => {
      if (!splashDone) finishSplash('Listo · Abre Ajustes › Conexión y Red si necesitas ayuda para conectar');
    }, 1450);
  }

  init();
})();
