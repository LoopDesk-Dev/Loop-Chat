const ext = typeof browser !== 'undefined' ? browser : typeof chrome !== 'undefined' ? chrome : null;

const GITHUB_OWNER = 'LoopDesk-Dev';
const GITHUB_REPO = 'Loop-Chat';
const GITHUB_RELEASE_API = `https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/releases/latest`;
const GITHUB_RAW_MANIFEST = `https://raw.githubusercontent.com/${GITHUB_OWNER}/${GITHUB_REPO}/main/extension/manifest.json`;
const GITHUB_REPO_URL = `https://github.com/${GITHUB_OWNER}/${GITHUB_REPO}`;

function compareSemver(a, b) {
  const pa = String(a || '0.0.0').replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
  const pb = String(b || '0.0.0').replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i++) {
    const diff = (pa[i] || 0) - (pb[i] || 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

async function checkGithubUpdates() {
  if (!ext?.runtime?.getManifest) return { hasUpdate: false };
  const currentVersion = ext.runtime.getManifest().version || '1.2.2';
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
    ext.storage.local.set({ githubUpdateInfo: info });
  }

  if (hasUpdate && ext.action?.setBadgeText) {
    ext.action.setBadgeBackgroundColor?.({ color: '#1374F6' });
    ext.action.setBadgeText({ text: 'UPD' });
    ext.notifications?.create?.({
      type: 'basic',
      iconUrl: 'icons/icon128.png',
      title: `Loop Chat v${latestVersion} disponible`,
      message: `Hay una nueva actualización en ${GITHUB_OWNER}/${GITHUB_REPO}.`
    });
  }

  return info;
}

if (ext?.runtime?.onInstalled) {
  ext.runtime.onInstalled.addListener(() => {
    if (ext.action?.setBadgeBackgroundColor) {
      ext.action.setBadgeBackgroundColor({ color: '#1374F6' });
    }
    if (ext.alarms?.create) {
      ext.alarms.create('loopchat-github-update', { periodInMinutes: 360 });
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
    await ext.tabs.sendMessage(tabId, { type: 'overlay:toggle' });
    return;
  } catch {
    // Content script not injected yet on pre-existing tab
  }

  const url = String(tab.url || '');
  const canInject = /^(https?|file):/i.test(url);
  if (canInject && ext.scripting?.executeScript) {
    try {
      await ext.scripting.executeScript({
        target: { tabId },
        files: ['content-overlay.js']
      });
      ext.tabs?.sendMessage?.(tabId, { type: 'overlay:toggle', forceOpen: true }).catch(() => {
        setTimeout(() => {
          ext.tabs?.sendMessage?.(tabId, { type: 'overlay:toggle', forceOpen: true }).catch(() => {});
        }, 60);
      });
      return;
    } catch {
      // ignore injection error on protected browser internal tabs
    }
  }

  if (ext.notifications?.create) {
    ext.notifications.create({
      type: 'basic',
      iconUrl: 'icons/icon128.png',
      title: 'Loop Chat',
      message: 'Abre cualquier página web (no una pestaña interna del navegador) para abrir Loop Chat.'
    });
  }
}

if (ext?.action?.onClicked) {
  ext.action.onClicked.addListener((tab) => {
    toggleInPageOverlay(tab);
  });
}

if (ext?.runtime?.onMessage) {
  ext.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg?.type === 'badge:set') {
      const count = Number(msg.count || 0);
      if (ext.action?.setBadgeText) {
        ext.action.setBadgeText({ text: count > 0 ? String(count > 99 ? '99+' : count) : '' });
      }
      sendResponse({ ok: true });
      return true;
    }

    if (msg?.type === 'github:check') {
      checkGithubUpdates().then((info) => sendResponse(info));
      return true;
    }

    if (msg?.type === 'github:download') {
      const url = typeof msg.url === 'string' && msg.url ? msg.url : `${GITHUB_REPO_URL}/releases`;
      const fallbackUrl = typeof msg.releaseUrl === 'string' && msg.releaseUrl ? msg.releaseUrl : `${GITHUB_REPO_URL}/releases`;
      if (ext.downloads?.download) {
        try {
          ext.downloads.download(
            {
              url,
              filename: `Loop-Chat-Extension-v${msg.version || 'latest'}.zip`,
              saveAs: true
            },
            (downloadId) => {
              if (ext.runtime?.lastError || !downloadId) {
                ext.tabs?.create?.({ url: fallbackUrl });
                sendResponse({ ok: false, openedGithub: true });
              } else {
                sendResponse({ ok: true, downloadId });
              }
            }
          );
          return true;
        } catch {
          // fallback below
        }
      }
      if (ext.tabs?.create) {
        ext.tabs.create({ url: fallbackUrl });
        sendResponse({ ok: false, openedGithub: true });
        return true;
      }
      sendResponse({ ok: false, openedGithub: false });
      return true;
    }

    if (msg?.type === 'notify:message' && ext.notifications?.create) {
      ext.notifications.create({
        type: 'basic',
        iconUrl: 'icons/icon128.png',
        title: msg.title || 'Loop Chat',
        message: msg.body || 'Nuevo mensaje en la red local'
      });
      sendResponse({ ok: true });
      return true;
    }
    return false;
  });
}
