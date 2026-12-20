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

const GITHUB_OWNER = 'LoopDesk-Dev';
const GITHUB_REPO = 'Loop-Chat';
const GITHUB_RELEASE_API = `https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/releases/latest`;
const GITHUB_RAW_MANIFEST = `https://raw.githubusercontent.com/${GITHUB_OWNER}/${GITHUB_REPO}/main/extension/manifest.json`;
const GITHUB_REPO_URL = `https://github.com/${GITHUB_OWNER}/${GITHUB_REPO}`;

function compareSemver(a, b) {
  const pa = String(a || '0.0.0').replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
  const pb = String(b || '0.0.0').replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < 4; i++) {
    const diff = (pa[i] || 0) - (pb[i] || 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

async function checkGithubUpdates() {
  if (!ext?.runtime?.getManifest) return { hasUpdate: false };
  const currentVersion = ext.runtime.getManifest().version || '2.0.2';
  let latestVersion = currentVersion;
  let releaseUrl = `${GITHUB_REPO_URL}/releases`;
  let downloadUrl = `${GITHUB_REPO_URL}/archive/refs/heads/main.zip`;
  let notes = '';

  try {
    const relRes = await fetch(GITHUB_RELEASE_API, {
      headers: { Accept: 'application/vnd.github+json' },
      cache: 'no-store'
    });
    if (relRes.ok) {
      const rel = await relRes.json();
      if (rel?.tag_name) {
        latestVersion = String(rel.tag_name).replace(/^v/i, '');
        releaseUrl = rel.html_url || releaseUrl;
        notes = rel.body || '';
        const zipAsset = Array.isArray(rel.assets)
          ? rel.assets.find((a) => String(a.name || '').toLowerCase().includes('extension') && String(a.name || '').endsWith('.zip')) ||
            rel.assets.find((a) => String(a.name || '').endsWith('.zip'))
          : null;
        if (zipAsset?.browser_download_url) {
          downloadUrl = zipAsset.browser_download_url;
        }
      }
    } else {
      const rawRes = await fetch(GITHUB_RAW_MANIFEST, { cache: 'no-store' });
      if (rawRes.ok) {
        const remoteManifest = await rawRes.json();
        if (remoteManifest?.version) {
          latestVersion = String(remoteManifest.version);
        }
      }
    }
  } catch {
    return {
      hasUpdate: false,
      currentVersion,
      latestVersion: currentVersion,
      releaseUrl,
      downloadUrl,
      repoUrl: GITHUB_REPO_URL,
      error: 'Sin conexión a GitHub',
      checkedAt: Date.now()
    };
  }

  const hasUpdate = compareSemver(latestVersion, currentVersion) > 0;
  const info = {
    hasUpdate,
    currentVersion,
    latestVersion,
    releaseUrl,
    downloadUrl,
    notes,
    repoUrl: GITHUB_REPO_URL,
    checkedAt: Date.now()
  };

  if (ext.storage?.local) {
    callExt(ext.storage.local, 'set', { githubUpdateInfo: info }).catch(() => {});
  }

  if (hasUpdate && ext.action?.setBadgeText) {
    callExt(ext.action, 'setBadgeBackgroundColor', { color: '#1374F6' }).catch(() => {});
    callExt(ext.action, 'setBadgeText', { text: 'UPD' }).catch(() => {});
    callExt(ext.notifications, 'create', {
      type: 'basic',
      iconUrl: 'icons/icon128.png',
      title: `Loop Chat v${latestVersion} disponible`,
      message: `Hay una nueva actualización en ${GITHUB_OWNER}/${GITHUB_REPO}.`
    }).catch(() => {});
  }

  return info;
}

if (ext?.runtime?.onInstalled) {
  ext.runtime.onInstalled.addListener(() => {
    callExt(ext.action, 'setBadgeBackgroundColor', { color: '#1374F6' }).catch(() => {});
    if (ext.alarms?.create) {
      try {
        ext.alarms.create('loopchat-github-update', { periodInMinutes: 360 });
      } catch {
        // ignore
      }
    }
    checkGithubUpdates();
  });
}

if (ext?.runtime?.onStartup) {
  ext.runtime.onStartup.addListener(() => {
    checkGithubUpdates();
  });
}

if (ext?.alarms?.onAlarm) {
  ext.alarms.onAlarm.addListener((alarm) => {
    if (alarm?.name === 'loopchat-github-update') {
      checkGithubUpdates();
    }
  });
}

async function toggleInPageOverlay(tab) {
  if (!tab?.id) return;
  const tabId = tab.id;
  try {
    await callExt(ext.tabs, 'sendMessage', tabId, { type: 'overlay:toggle' });
    return;
  } catch {
    // Content script not injected yet on pre-existing tab or ungranted MV3 host permission in Firefox
  }

  const url = String(tab.url || '');
  const canInject = /^(https?|file):/i.test(url);
  if (canInject && ext.scripting?.executeScript) {
    try {
      await callExt(ext.scripting, 'executeScript', {
        target: { tabId },
        files: ['content-overlay.js']
      });
      await new Promise((r) => setTimeout(r, 35));
      try {
        await callExt(ext.tabs, 'sendMessage', tabId, { type: 'overlay:toggle', forceOpen: true });
      } catch {
        setTimeout(() => {
          callExt(ext.tabs, 'sendMessage', tabId, { type: 'overlay:toggle', forceOpen: true }).catch(() => {});
        }, 75);
      }
      return;
    } catch {
      // ignore injection error on protected browser internal tabs
    }
  }

  callExt(ext.notifications, 'create', {
    type: 'basic',
    iconUrl: 'icons/icon128.png',
    title: 'Loop Chat',
    message: 'Abre cualquier página web (no una pestaña interna del navegador) para abrir Loop Chat.'
  }).catch(() => {});
}

if (ext?.action?.onClicked) {
  ext.action.onClicked.addListener((tab) => {
    toggleInPageOverlay(tab);
  });
}

// Background WebSocket bridge so Firefox/Chrome never get blocked by HTTPS page Mixed Content on ws://LAN_IP:3980
if (ext?.runtime?.onConnect) {
  ext.runtime.onConnect.addListener((port) => {
    if (port?.name !== 'ws-bridge') return;
    let bridgeWs = null;
    let closed = false;

    const safePost = (payload) => {
      if (closed) return;
      try {
        port.postMessage(payload);
      } catch {
        // ignore disconnected port
      }
    };

    const closeSocket = () => {
      if (bridgeWs) {
        try {
          bridgeWs.close();
        } catch {
          // ignore
        }
        bridgeWs = null;
      }
    };

    port.onMessage.addListener((msg) => {
      if (!msg || typeof msg !== 'object') return;
      if (msg.type === 'open' && typeof msg.url === 'string') {
        closeSocket();
        try {
          bridgeWs = new WebSocket(msg.url);
        } catch (err) {
          safePost({ type: 'error', message: err?.message || 'WS open error' });
          safePost({ type: 'close' });
          return;
        }
        const currentWs = bridgeWs;
        currentWs.addEventListener('open', () => {
          if (bridgeWs !== currentWs) return;
          safePost({ type: 'open' });
        });
        currentWs.addEventListener('message', (ev) => {
          if (bridgeWs !== currentWs) return;
          safePost({ type: 'message', data: String(ev.data) });
        });
        currentWs.addEventListener('error', () => {
          if (bridgeWs !== currentWs) return;
          safePost({ type: 'error' });
        });
        currentWs.addEventListener('close', () => {
          if (bridgeWs !== currentWs) return;
          bridgeWs = null;
          safePost({ type: 'close' });
        });
      } else if (msg.type === 'send' && typeof msg.data === 'string') {
        if (bridgeWs && bridgeWs.readyState === WebSocket.OPEN) {
          try {
            bridgeWs.send(msg.data);
          } catch {
            // ignore
          }
        }
      } else if (msg.type === 'close') {
        closeSocket();
      }
    });

    port.onDisconnect.addListener(() => {
      closed = true;
      closeSocket();
    });
  });
}

if (ext?.runtime?.onMessage) {
  ext.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg?.type === 'overlay:state') {
      const tabId = _sender?.tab?.id ?? 'x';
      if (msg.open) {
        bg.openTabs.add(tabId);
      } else {
        bg.openTabs.delete(tabId);
        bg.visibleKey.delete(tabId);
      }
      recomputeBadge();
      sendResponse({ ok: true });
      return false;
    }

    if (msg?.type === 'view:active') {
      const tabId = _sender?.tab?.id ?? 'x';
      if (msg.visible && msg.key) {
        bg.visibleKey.set(tabId, String(msg.key));
        if (bg.unread[msg.key]) {
          delete bg.unread[msg.key];
          persistUnread();
        }
      } else {
        bg.visibleKey.delete(tabId);
      }
      recomputeBadge();
      sendResponse({ ok: true });
      return false;
    }

    if (msg?.type === 'unread:clear') {
      if (msg.key && bg.unread[msg.key]) {
        delete bg.unread[msg.key];
        persistUnread();
        recomputeBadge();
      }
      sendResponse({ ok: true });
      return false;
    }

    if (msg?.type === 'unread:clearAll') {
      bg.unread = {};
      persistUnread();
      recomputeBadge();
      sendResponse({ ok: true });
      return false;
    }

    if (msg?.type === 'agent:reconnect') {
      bg.authBlockedFor = '';
      bgReconnectNow();
      sendResponse({ ok: true });
      return false;
    }

    if (msg?.type === 'github:check') {
      checkGithubUpdates()
        .then((info) => sendResponse(info))
        .catch(() => sendResponse({ hasUpdate: false }));
      return true;
    }

    if (msg?.type === 'github:download') {
      const url = typeof msg.url === 'string' && msg.url ? msg.url : `${GITHUB_REPO_URL}/releases`;
      const fallbackUrl =
        typeof msg.releaseUrl === 'string' && msg.releaseUrl
          ? msg.releaseUrl
          : `${GITHUB_REPO_URL}/releases`;
      if (ext.downloads?.download) {
        callExt(ext.downloads, 'download', {
          url,
          filename: `Loop-Chat-Extension-v${msg.version || 'latest'}.zip`,
          saveAs: true
        })
          .then((downloadId) => {
            if (!downloadId) {
              callExt(ext.tabs, 'create', { url: fallbackUrl }).catch(() => {});
              sendResponse({ ok: false, openedGithub: true });
            } else {
              sendResponse({ ok: true, downloadId });
            }
          })
          .catch(() => {
            callExt(ext.tabs, 'create', { url: fallbackUrl }).catch(() => {});
            sendResponse({ ok: false, openedGithub: true });
          });
        return true;
      }
      if (ext.tabs?.create) {
        callExt(ext.tabs, 'create', { url: fallbackUrl }).catch(() => {});
        sendResponse({ ok: false, openedGithub: true });
        return true;
      }
      sendResponse({ ok: false, openedGithub: false });
      return true;
    }

    if (msg?.type === 'notify:message' && ext.notifications?.create) {
      // Varias pestañas pueden tener la ventana abierta: evita avisos duplicados
      const dedupeKey = `${msg.title || ''}|${msg.body || ''}`;
      const nowTs = Date.now();
      if (bg.lastNotif[dedupeKey] && nowTs - bg.lastNotif[dedupeKey] < 2500) {
        sendResponse({ ok: true, deduped: true });
        return false;
      }
      bg.lastNotif[dedupeKey] = nowTs;
      callExt(ext.notifications, 'create', {
        type: 'basic',
        iconUrl: 'icons/icon128.png',
        title: msg.title || 'Loop Chat',
        message: msg.body || 'Nuevo mensaje en la red local'
      })
        .then(() => sendResponse({ ok: true }))
        .catch(() => sendResponse({ ok: false }));
      return true;
    }
    return false;
  });
}


// ======================================================================
//  v2.0.2 — Conexión permanente con el agente local (P2P)
//  Mantiene el contador del icono (mensajes sin leer + solicitudes de amistad)
//  y los avisos aunque la ventana de Loop Chat esté cerrada.
// ======================================================================
const bg = {
  ws: null,
  selfId: '',
  pendingRequests: 0,
  unread: {},
  popupPorts: 0,
  openTabs: new Set(),
  visibleKey: new Map(),
  reconnectTimer: null,
  keepAliveTimer: null,
  lastNotif: {},
  seenRequestIds: new Set(),
  firstInit: true,
  profile: {}
};

const PROFILE_KEYS = [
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
  'notificationsEnabled',
  'connectionMode',
  'serverUrl',
  'serverKey',
  'notifyFriend',
  'notifyPreview',
  'quietOn',
  'quietFrom',
  'quietTo',
  'bgUnread',
  'bgSeenRequests'
];

function bgWsUrl(httpBase) {
  const clean = String(httpBase || 'http://127.0.0.1:3980')
    .trim()
    .replace(/\/+$/, '')
    .replace(/^http:\/\/localhost(?=[:/]|$)/i, 'http://127.0.0.1');
  if (clean.startsWith('https://')) return `${clean.replace(/^https:\/\//, 'wss://')}/ws`;
  if (clean.startsWith('http://')) return `${clean.replace(/^http:\/\//, 'ws://')}/ws`;
  return `ws://${clean}/ws`;
}

function totalUnread() {
  return Object.values(bg.unread).reduce((a, b2) => a + (b2 || 0), 0);
}

function recomputeBadge() {
  const total = totalUnread() + bg.pendingRequests;
  if (!ext?.action?.setBadgeText) return;
  callExt(ext.action, 'setBadgeBackgroundColor', { color: bg.pendingRequests > 0 ? '#ED4245' : '#1374F6' }).catch(() => {});
  callExt(ext.action, 'setBadgeText', { text: total > 0 ? (total > 99 ? '99+' : String(total)) : '' }).catch(() => {});
}

function persistUnread() {
  if (ext?.storage?.local) {
    callExt(ext.storage.local, 'set', { bgUnread: bg.unread }).catch(() => {});
  }
}

function isKeyBeingViewed(key) {
  for (const k of bg.visibleKey.values()) {
    if (k === key) return true;
  }
  return false;
}

function bgInQuietHours(prof) {
  if (!prof.quietOn) return false;
  const toMin = (v) => {
    const m = /^(\d{1,2}):(\d{2})$/.exec(String(v || ''));
    return m ? Number(m[1]) * 60 + Number(m[2]) : null;
  };
  const from = toMin(prof.quietFrom || '22:00');
  const to = toMin(prof.quietTo || '08:00');
  if (from === null || to === null || from === to) return false;
  const now = new Date();
  const cur = now.getHours() * 60 + now.getMinutes();
  return from < to ? cur >= from && cur < to : cur >= from || cur < to;
}

function bgNotify(title, message) {
  if (bg.popupPorts > 0) return; // si hay una ventana viva, ella se encarga de los avisos
  if (bg.profile.notificationsEnabled === false) return;
  if (bg.profile.dndEnabled || bg.profile.presenceStatus === 'dnd' || bgInQuietHours(bg.profile)) return;
  const key = `${title}|${message}`;
  const now = Date.now();
  if (bg.lastNotif[key] && now - bg.lastNotif[key] < 2500) return;
  bg.lastNotif[key] = now;
  callExt(ext.notifications, 'create', {
    type: 'basic',
    iconUrl: 'icons/icon128.png',
    title,
    message: String(message || '').slice(0, 140)
  }).catch(() => {});
}

function bumpBg(key, title, body) {
  if (isKeyBeingViewed(key)) return;
  bg.unread[key] = (bg.unread[key] || 0) + 1;
  persistUnread();
  recomputeBadge();
  if (title) bgNotify(title, body);
}

function updatePendingRequests(list, announce) {
  const incoming = (Array.isArray(list) ? list : []).filter(
    (fr) => fr && fr.toId === bg.selfId && fr.status === 'pending'
  );
  bg.pendingRequests = incoming.length;
  for (const fr of incoming) {
    if (!bg.seenRequestIds.has(fr.id)) {
      bg.seenRequestIds.add(fr.id);
      if (announce) {
        if (bg.profile.notifyFriend !== false && bg.openTabs.size === 0 && bg.profile.notificationsEnabled !== false && !bg.profile.dndEnabled && bg.profile.presenceStatus !== 'dnd' && !bgInQuietHours(bg.profile)) {
          callExt(ext.notifications, 'create', {
            type: 'basic',
            iconUrl: 'icons/icon128.png',
            title: 'Nueva solicitud de amistad',
            message: `${fr.fromUsername || 'Alguien'} quiere ser tu amigo en Loop Chat`
          }).catch(() => {});
        }
      }
    }
  }
  if (ext?.storage?.local) {
    callExt(ext.storage.local, 'set', { bgSeenRequests: Array.from(bg.seenRequestIds).slice(-200) }).catch(() => {});
  }
  recomputeBadge();
}

function bgHandle(raw) {
  let data;
  try {
    data = JSON.parse(raw);
  } catch {
    return;
  }
  switch (data.type) {
    case 'session:init':
      if (data.self?.id) bg.selfId = data.self.id;
      updatePendingRequests(data.friendRequests, !bg.firstInit);
      bg.firstInit = false;
      break;
    case 'auth:error':
      bg.authBlockedFor = `${bg.profile.connectionMode === 'server' ? bg.profile.serverUrl : bg.profile.hubUrl}|${bg.profile.serverKey || ''}`;
      break;
    case 'friend:sync':
      updatePendingRequests(data.friendRequests, true);
      break;
    case 'chat:dm': {
      const m = data.message;
      if (!m || m.senderId === bg.selfId) break;
      bumpBg(`dm:${m.senderId}`, `MD de ${m.senderName || 'un usuario'}`, bg.profile.notifyPreview === false ? 'Tienes un mensaje nuevo' : m.text || '📎 Archivo adjunto');
      break;
    }
    case 'chat:group': {
      const m = data.message;
      if (!m || m.kind !== 'message' || m.senderId === bg.selfId) break;
      bumpBg('group', null);
      break;
    }
    case 'chat:minigroup': {
      const m = data.message;
      if (!m || m.senderId === bg.selfId) break;
      bumpBg(`mg:${data.groupId}`, null);
      break;
    }
    case 'forum:posted': {
      const p = data.post;
      if (!p || p.authorId === bg.selfId) break;
      bumpBg(`forum:${data.forumId}`, null);
      break;
    }
    case 'chat:pinged':
      bgNotify(`Ping de ${data.fromUsername || 'un usuario'}`, 'Te están llamando en Loop Chat');
      break;
    default:
      break;
  }
}

async function bgReadProfile() {
  if (!ext?.storage?.local) return {};
  try {
    return (await callExt(ext.storage.local, 'get', PROFILE_KEYS)) || {};
  } catch {
    return {};
  }
}

async function bgConnect() {
  if (bg.ws && (bg.ws.readyState === WebSocket.CONNECTING || bg.ws.readyState === WebSocket.OPEN)) return;
  const prof = await bgReadProfile();
  bg.profile = prof;
  if (prof.bgUnread && typeof prof.bgUnread === 'object' && Object.keys(bg.unread).length === 0) {
    bg.unread = prof.bgUnread;
  }
  if (Array.isArray(prof.bgSeenRequests)) for (const id of prof.bgSeenRequests) bg.seenRequestIds.add(id);

  // Hasta que el usuario no haya creado su perfil no nos anunciamos en la red
  const hasName = typeof prof.username === 'string' && prof.username.trim() && !/^Anonimo_[A-Z0-9]{5}$/i.test(prof.username.trim());
  if (!prof.clientId || !(prof.profileSetupDone === true || hasName)) {
    recomputeBadge();
    return;
  }

  let socket;
  try {
    const target = prof.connectionMode === 'server' ? prof.serverUrl : prof.hubUrl;
    if (prof.connectionMode === 'server' && !prof.serverUrl) return;
    if (bg.authBlockedFor && bg.authBlockedFor === `${target}|${prof.serverKey || ''}`) return;
    socket = new WebSocket(bgWsUrl(target));
  } catch {
    bgScheduleReconnect();
    return;
  }
  bg.ws = socket;
  socket.addEventListener('open', () => {
    if (bg.ws !== socket) return;
    bg.selfId = prof.clientId;
    socket.send(
      JSON.stringify({
        type: 'peer:hello',
        passive: true,
        accessKey: prof.connectionMode === 'server' ? prof.serverKey || undefined : undefined,
        clientId: prof.clientId,
        username: prof.username,
        bio: prof.bio || '',
        avatarUrl: prof.avatarUrl || undefined,
        bannerColor: prof.bannerColor || '',
        nameColor: prof.nameColor || '',
        browser: 'Navegador',
        status: ['online', 'idle', 'dnd', 'offline'].includes(prof.presenceStatus) ? prof.presenceStatus : 'online',
        dndEnabled: Boolean(prof.dndEnabled)
      })
    );
    clearInterval(bg.keepAliveTimer);
    bg.keepAliveTimer = setInterval(() => {
      try {
        if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type: 'keepalive' }));
      } catch {
        // ignore
      }
    }, 20000);
  });
  socket.addEventListener('message', (ev) => {
    if (bg.ws !== socket) return;
    bgHandle(String(ev.data));
  });
  const onDown = () => {
    if (bg.ws !== socket) return;
    bg.ws = null;
    clearInterval(bg.keepAliveTimer);
    bgScheduleReconnect();
  };
  socket.addEventListener('close', onDown);
  socket.addEventListener('error', () => {
    try {
      socket.close();
    } catch {
      // ignore
    }
  });
}

function bgScheduleReconnect() {
  if (bg.reconnectTimer) return;
  bg.reconnectTimer = setTimeout(() => {
    bg.reconnectTimer = null;
    bgConnect();
  }, 3000);
}

function bgReconnectNow() {
  try {
    bg.ws?.close();
  } catch {
    // ignore
  }
  bg.ws = null;
  bgConnect();
}

// Identidad estable: el fondo crea el clientId si aún no existe (la ventana lo reutiliza)
async function bgEnsureIdentity() {
  if (!ext?.storage?.local) return;
  const cur = await bgReadProfile();
  if (!cur.clientId) {
    const id = crypto.randomUUID ? crypto.randomUUID() : `lc-${Date.now()}-${Math.random().toString(16).slice(2)}`;
    await callExt(ext.storage.local, 'set', { clientId: id }).catch(() => {});
  }
}

if (ext?.runtime?.onConnect) {
  ext.runtime.onConnect.addListener((port) => {
    if (port?.name !== 'popup-alive') return;
    bg.popupPorts += 1;
    port.onDisconnect.addListener(() => {
      bg.popupPorts = Math.max(0, bg.popupPorts - 1);
    });
  });
}

if (ext?.storage?.onChanged) {
  ext.storage.onChanged.addListener((changes, area) => {
    if (area && area !== 'local') return;
    if (changes.profileSetupDone || changes.hubUrl || changes.username || changes.connectionMode || changes.serverUrl || changes.serverKey) {
      bg.authBlockedFor = '';
      bgReconnectNow();
    }
  });
}

if (ext?.tabs?.onRemoved) {
  ext.tabs.onRemoved.addListener((tabId) => {
    bg.openTabs.delete(tabId);
    bg.visibleKey.delete(tabId);
  });
}

if (ext?.alarms?.create) {
  try {
    ext.alarms.create('loopchat-agent-keepalive', { periodInMinutes: 1 });
  } catch {
    // ignore
  }
  ext.alarms.onAlarm.addListener((alarm) => {
    if (alarm?.name === 'loopchat-agent-keepalive') bgConnect();
  });
}

bgEnsureIdentity().then(() => bgConnect());
