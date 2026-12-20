(() => {
  if (window.top !== window.self) return;
  if (document.getElementById('loop-chat-extension-root')) return;

  const isBrowserNamespace =
    typeof browser !== 'undefined' && typeof browser?.runtime?.getURL === 'function';
  const ext = isBrowserNamespace ? browser : typeof chrome !== 'undefined' ? chrome : null;
  if (!ext?.runtime?.getURL) return;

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

  const host = document.createElement('div');
  host.id = 'loop-chat-extension-root';
  host.style.cssText = 'all: initial; position: fixed; inset: 0; pointer-events: none; z-index: 2147483647;';
  document.documentElement.appendChild(host);

  const shadow = host.attachShadow({ mode: 'open' });

  const style = document.createElement('style');
  style.textContent = `
    * { box-sizing: border-box; margin: 0; padding: 0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; }
    .lc-drawer {
      position: fixed;
      pointer-events: none;
      color-scheme: dark;
      forced-color-adjust: none;
      width: 780px;
      height: 560px;
      min-width: 390px;
      min-height: 430px;
      max-width: calc(100vw - 16px);
      max-height: calc(100vh - 16px);
      border-radius: 14px;
      overflow: hidden;
      border: 1px solid #252834;
      background: #17181e;
      box-shadow: 0 28px 64px rgba(0, 0, 0, 0.58);
      display: flex;
      flex-direction: column;
      opacity: 0;
      visibility: hidden;
      transform: translateY(-10px) scale(0.97);
      transition: opacity 0.18s cubic-bezier(0.2, 0.9, 0.3, 1), transform 0.2s cubic-bezier(0.2, 0.9, 0.3, 1), visibility 0.18s;
    }
    .lc-drawer.light {
      color-scheme: only light;
      border-color: #cbd5e1;
      background: #ffffff;
      box-shadow: 0 24px 54px rgba(15, 23, 42, 0.24);
    }
    .lc-drawer.open {
      pointer-events: auto;
      opacity: 1;
      visibility: visible;
      transform: translateY(0) scale(1);
    }
    .lc-drawer-bar {
      height: 36px;
      flex-shrink: 0;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      padding: 0 10px 0 12px;
      background: #0b0c0e;
      border-bottom: 1px solid #222530;
      color: #f4f4f5;
      cursor: grab;
      user-select: none;
      touch-action: none;
    }
    .lc-drawer-bar:active { cursor: grabbing; }
    .lc-drawer.light .lc-drawer-bar {
      background: #eef1f5;
      border-bottom-color: #d8dee8;
      color: #09090b;
    }
    .lc-bar-title {
      display: flex;
      align-items: center;
      gap: 8px;
      font-size: 12.5px;
      font-weight: 700;
      min-width: 0;
      flex: 1;
    }
    .lc-bar-title img {
      width: 18px;
      height: 18px;
      object-fit: contain;
      flex-shrink: 0;
      forced-color-adjust: none !important;
      filter: none !important;
    }
    .lc-bar-text {
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .lc-close-btn {
      width: 24px;
      height: 24px;
      border-radius: 6px;
      border: 1px solid transparent;
      background: transparent;
      color: #a1a1aa;
      font-size: 14px;
      line-height: 1;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      flex-shrink: 0;
      transition: background 0.14s ease, color 0.14s ease, border-color 0.14s ease;
    }
    .lc-close-btn:hover {
      background: rgba(239, 68, 68, 0.16);
      border-color: rgba(239, 68, 68, 0.35);
      color: #f87171;
    }
    .lc-drawer.light .lc-close-btn {
      color: #52525b;
    }
    .lc-drawer.light .lc-close-btn:hover {
      background: rgba(220, 38, 38, 0.12);
      border-color: rgba(220, 38, 38, 0.25);
      color: #dc2626;
    }
    .lc-iframe {
      width: 100%;
      flex: 1;
      border: none;
      background: transparent;
      color-scheme: inherit;
    }
    .lc-resize-edge {
      position: absolute;
      z-index: 6;
      touch-action: none;
    }
    .lc-resize-n { top: 0; left: 14px; right: 14px; height: 5px; cursor: ns-resize; z-index: 7; }
    .lc-resize-s { left: 14px; right: 14px; bottom: 0; height: 6px; cursor: ns-resize; }
    .lc-resize-e { top: 14px; right: 0; width: 6px; bottom: 14px; cursor: ew-resize; }
    .lc-resize-w { top: 14px; left: 0; width: 6px; bottom: 14px; cursor: ew-resize; }
    .lc-resize-nw { top: 0; left: 0; width: 14px; height: 14px; cursor: nwse-resize; z-index: 8; }
    .lc-resize-ne { top: 0; right: 0; width: 14px; height: 14px; cursor: nesw-resize; z-index: 8; }
    .lc-resize-sw { left: 0; bottom: 0; width: 14px; height: 14px; cursor: nesw-resize; z-index: 8; }
    .lc-resize-se {
      right: 0;
      bottom: 0;
      width: 16px;
      height: 16px;
      cursor: nwse-resize;
      z-index: 8;
      display: flex;
      align-items: flex-end;
      justify-content: flex-end;
      padding: 3px;
    }
    .lc-resize-se::after {
      content: "";
      width: 7px;
      height: 7px;
      border-right: 2px solid rgba(156, 163, 175, 0.72);
      border-bottom: 2px solid rgba(156, 163, 175, 0.72);
      border-radius: 0 0 2px 0;
    }
  `;

  const drawer = document.createElement('div');
  drawer.className = 'lc-drawer';

  // Top Hotbar: Logo + Loop Chat | Active context + Close button
  const bar = document.createElement('div');
  bar.className = 'lc-drawer-bar';

  const barTitle = document.createElement('div');
  barTitle.className = 'lc-bar-title';
  const barImg = document.createElement('img');
  barImg.alt = 'Loop Chat';
  const barSpan = document.createElement('span');
  barSpan.className = 'lc-bar-text';
  barSpan.textContent = 'Loop Chat | Chat grupal';
  barTitle.appendChild(barImg);
  barTitle.appendChild(barSpan);
  bar.appendChild(barTitle);

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'lc-close-btn';
  closeBtn.title = 'Cerrar Loop Chat';
  closeBtn.setAttribute('aria-label', 'Cerrar');
  closeBtn.textContent = '✕';
  closeBtn.addEventListener('pointerdown', (e) => {
    e.stopPropagation();
  });
  closeBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    toggleDrawer(false);
  });
  bar.appendChild(closeBtn);

  const iframe = document.createElement('iframe');
  iframe.className = 'lc-iframe';
  iframe.allow = 'clipboard-write';

  drawer.appendChild(bar);
  drawer.appendChild(iframe);

  const resizeDirections = ['n', 's', 'e', 'w', 'nw', 'ne', 'sw', 'se'];
  const resizeHandles = {};
  for (const dir of resizeDirections) {
    const h = document.createElement('div');
    h.className = `lc-resize-edge lc-resize-${dir}`;
    h.dataset.dir = dir;
    drawer.appendChild(h);
    resizeHandles[dir] = h;
  }

  shadow.appendChild(style);
  shadow.appendChild(drawer);

  const DEFAULT_SIZE = { width: 780, height: 560 };
  const MIN_WIDTH = 390;
  const MIN_HEIGHT = 430;

  let isOpen = false;
  let loadedFrame = false;
  let drawerPos = null;
  let drawerSize = { ...DEFAULT_SIZE };

  const setCookieJson = (name, obj) => {
    try {
      const val = encodeURIComponent(JSON.stringify(obj));
      document.cookie = `${name}=${val}; path=/; max-age=31536000; SameSite=Lax`;
    } catch {
      // ignore
    }
  };

  const getCookieJson = (name) => {
    try {
      const parts = document.cookie ? document.cookie.split('; ') : [];
      for (const part of parts) {
        const idx = part.indexOf('=');
        if (idx === -1) continue;
        if (part.slice(0, idx) === name) {
          return JSON.parse(decodeURIComponent(part.slice(idx + 1)));
        }
      }
    } catch {
      // ignore
    }
    return null;
  };

  const deleteCookie = (name) => {
    try {
      document.cookie = `${name}=; path=/; max-age=0; SameSite=Lax`;
    } catch {
      // ignore
    }
  };

  const clampDrawerSize = (width, height) => {
    const maxW = Math.max(MIN_WIDTH, window.innerWidth - 16);
    const maxH = Math.max(MIN_HEIGHT, window.innerHeight - 16);
    return {
      width: Math.min(maxW, Math.max(MIN_WIDTH, Math.round(width))),
      height: Math.min(maxH, Math.max(MIN_HEIGHT, Math.round(height)))
    };
  };

  const clampDrawerPos = (left, top, sizeOverride) => {
    const sz = clampDrawerSize(
      sizeOverride?.width ?? drawerSize.width,
      sizeOverride?.height ?? drawerSize.height
    );
    const maxL = Math.max(8, window.innerWidth - sz.width - 8);
    const maxT = Math.max(8, window.innerHeight - sz.height - 8);
    return {
      left: Math.min(maxL, Math.max(8, Math.round(left))),
      top: Math.min(maxT, Math.max(8, Math.round(top)))
    };
  };

  const applyDrawerGeometry = () => {
    const sz = clampDrawerSize(drawerSize.width, drawerSize.height);
    drawerSize = sz;
    drawer.style.width = `${sz.width}px`;
    drawer.style.height = `${sz.height}px`;

    if (drawerPos) {
      const clamped = clampDrawerPos(drawerPos.left, drawerPos.top, sz);
      drawerPos = clamped;
      drawer.style.left = `${clamped.left}px`;
      drawer.style.top = `${clamped.top}px`;
    } else {
      const def = clampDrawerPos(window.innerWidth - sz.width - 20, 16, sz);
      drawer.style.left = `${def.left}px`;
      drawer.style.top = `${def.top}px`;
    }
    drawer.style.right = 'auto';
    drawer.style.bottom = 'auto';
  };

  const resetPositions = () => {
    drawerPos = null;
    drawerSize = { ...DEFAULT_SIZE };
    applyDrawerGeometry();
    deleteCookie('loop_chat_overlay_pos');
    deleteCookie('loop_chat_overlay_size');
    if (ext.storage?.local) {
      callExt(ext.storage.local, 'remove', ['overlayPos', 'overlaySize', 'overlayCompact', 'fabPos']).catch(() => {});
    }
  };

  const syncTheme = (theme) => {
    const isLight = theme === 'light';
    drawer.classList.toggle('light', isLight);
    const logoPath = isLight ? 'icons/logo-light.png' : 'icons/logo-dark.png';
    barImg.src = ext.runtime.getURL(logoPath);
  };

  const cookiePos = getCookieJson('loop_chat_overlay_pos');
  if (cookiePos && typeof cookiePos.left === 'number' && typeof cookiePos.top === 'number') {
    drawerPos = cookiePos;
  }
  const cookieSize = getCookieJson('loop_chat_overlay_size');
  if (cookieSize && typeof cookieSize.width === 'number' && typeof cookieSize.height === 'number') {
    drawerSize = clampDrawerSize(cookieSize.width, cookieSize.height);
  }

  syncTheme('dark');

  if (ext.storage?.local) {
    callExt(ext.storage.local, 'get', ['theme', 'overlayPos', 'overlaySize'])
      .then((res) => {
        syncTheme(res?.theme === 'light' ? 'light' : 'dark');
        if (res?.overlayPos && typeof res.overlayPos.left === 'number') {
          drawerPos = res.overlayPos;
        }
        if (res?.overlaySize && typeof res.overlaySize.width === 'number') {
          drawerSize = clampDrawerSize(res.overlaySize.width, res.overlaySize.height);
        }
        if (isOpen) applyDrawerGeometry();
      })
      .catch(() => {});
  }

  if (ext.storage?.onChanged) {
    ext.storage.onChanged.addListener((changes) => {
      if (changes.theme) {
        syncTheme(changes.theme.newValue === 'light' ? 'light' : 'dark');
      }
      if (changes.resetPosAt) {
        resetPositions();
      }
    });
  }

  const toggleDrawer = (forceOpen) => {
    isOpen = typeof forceOpen === 'boolean' ? forceOpen : !isOpen;
    if (isOpen) {
      if (!loadedFrame) {
        iframe.src = ext.runtime.getURL('popup.html?overlay=1');
        loadedFrame = true;
      }
      applyDrawerGeometry();
    }
    drawer.classList.toggle('open', isOpen);
    try {
      iframe.contentWindow?.postMessage({ type: 'loopchat:visibility', open: isOpen }, '*');
    } catch {
      // ignore
    }
    try {
      callExt(ext.runtime, 'sendMessage', { type: 'overlay:state', open: isOpen }).catch(() => {});
    } catch {
      // ignore
    }
  };

  // Dragging with the top fake titlebar
  let drawerDrag = null;
  bar.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    const rect = drawer.getBoundingClientRect();
    drawerDrag = {
      pointerId: e.pointerId,
      offsetX: e.clientX - rect.left,
      offsetY: e.clientY - rect.top
    };
    iframe.style.pointerEvents = 'none';
    bar.setPointerCapture(e.pointerId);
  });

  bar.addEventListener('pointermove', (e) => {
    if (!drawerDrag || e.pointerId !== drawerDrag.pointerId) return;
    drawerPos = clampDrawerPos(e.clientX - drawerDrag.offsetX, e.clientY - drawerDrag.offsetY);
    applyDrawerGeometry();
  });

  const endDrawerDrag = (e) => {
    if (!drawerDrag || e.pointerId !== drawerDrag.pointerId) return;
    drawerDrag = null;
    iframe.style.pointerEvents = 'auto';
    try {
      bar.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    if (drawerPos) {
      setCookieJson('loop_chat_overlay_pos', drawerPos);
      if (ext.storage?.local) {
        callExt(ext.storage.local, 'set', { overlayPos: drawerPos }).catch(() => {});
      }
    }
  };

  bar.addEventListener('pointerup', endDrawerDrag);
  bar.addEventListener('pointercancel', endDrawerDrag);

  // Resizing from all 8 edges & corners
  let resizeDrag = null;
  for (const dir of resizeDirections) {
    const handle = resizeHandles[dir];
    handle.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const rect = drawer.getBoundingClientRect();
      resizeDrag = {
        dir,
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        startLeft: rect.left,
        startTop: rect.top,
        startWidth: rect.width,
        startHeight: rect.height
      };
      iframe.style.pointerEvents = 'none';
      handle.setPointerCapture(e.pointerId);
    });

    handle.addEventListener('pointermove', (e) => {
      if (!resizeDrag || e.pointerId !== resizeDrag.pointerId) return;
      const dx = e.clientX - resizeDrag.startX;
      const dy = e.clientY - resizeDrag.startY;
      let nextW = resizeDrag.startWidth;
      let nextH = resizeDrag.startHeight;
      let nextLeft = resizeDrag.startLeft;
      let nextTop = resizeDrag.startTop;

      if (resizeDrag.dir.includes('e')) {
        const maxE = Math.max(MIN_WIDTH, window.innerWidth - resizeDrag.startLeft - 8);
        nextW = Math.min(maxE, Math.max(MIN_WIDTH, resizeDrag.startWidth + dx));
      }
      if (resizeDrag.dir.includes('w')) {
        const rightEdge = resizeDrag.startLeft + resizeDrag.startWidth;
        const clampedLeft = Math.max(8, Math.min(rightEdge - MIN_WIDTH, resizeDrag.startLeft + dx));
        nextW = rightEdge - clampedLeft;
        nextLeft = clampedLeft;
      }
      if (resizeDrag.dir.includes('s')) {
        const maxS = Math.max(MIN_HEIGHT, window.innerHeight - resizeDrag.startTop - 8);
        nextH = Math.min(maxS, Math.max(MIN_HEIGHT, resizeDrag.startHeight + dy));
      }
      if (resizeDrag.dir.includes('n')) {
        const bottomEdge = resizeDrag.startTop + resizeDrag.startHeight;
        const clampedTop = Math.max(8, Math.min(bottomEdge - MIN_HEIGHT, resizeDrag.startTop + dy));
        nextH = bottomEdge - clampedTop;
        nextTop = clampedTop;
      }

      drawerSize = clampDrawerSize(nextW, nextH);
      drawerPos = clampDrawerPos(nextLeft, nextTop, drawerSize);
      applyDrawerGeometry();
    });

    const endResize = (e) => {
      if (!resizeDrag || e.pointerId !== resizeDrag.pointerId) return;
      resizeDrag = null;
      iframe.style.pointerEvents = 'auto';
      try {
        handle.releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }
      setCookieJson('loop_chat_overlay_size', drawerSize);
      if (drawerPos) setCookieJson('loop_chat_overlay_pos', drawerPos);
      if (ext.storage?.local) {
        callExt(ext.storage.local, 'set', {
          overlaySize: drawerSize,
          overlayPos: drawerPos
        }).catch(() => {});
      }
    };

    handle.addEventListener('pointerup', endResize);
    handle.addEventListener('pointercancel', endResize);
  }

  window.addEventListener('resize', () => {
    if (isOpen) applyDrawerGeometry();
  });

  // Click anywhere outside closes smoothly
  document.addEventListener(
    'pointerdown',
    (e) => {
      if (!isOpen || drawerDrag || resizeDrag) return;
      const path = typeof e.composedPath === 'function' ? e.composedPath() : [];
      if (path.includes(drawer)) return;
      toggleDrawer(false);
    },
    true
  );

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && isOpen) {
      toggleDrawer(false);
    }
  });

  window.addEventListener('message', (event) => {
    if (event.data?.type === 'loopchat:set-title' && typeof event.data.title === 'string') {
      barSpan.textContent = `Loop Chat | ${event.data.title}`;
    } else if (event.data?.type === 'loopchat:set-theme' && (event.data.theme === 'light' || event.data.theme === 'dark')) {
      syncTheme(event.data.theme);
    } else if (event.data?.type === 'loopchat:reset-position') {
      resetPositions();
    } else if (event.data?.type === 'loopchat:minimize') {
      toggleDrawer(false);
    }
  });

  if (ext.runtime?.onMessage) {
    ext.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
      if (msg?.type === 'overlay:toggle') {
        toggleDrawer(typeof msg.forceOpen === 'boolean' ? msg.forceOpen : undefined);
        sendResponse?.({ ok: true });
      } else if (msg?.type === 'overlay:reset-position') {
        resetPositions();
        sendResponse?.({ ok: true });
      }
      return false;
    });
  }
})();
