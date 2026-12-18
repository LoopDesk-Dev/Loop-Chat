const ONE_YEAR_SEC = 365 * 24 * 60 * 60;

export function setCookie(name: string, value: string, maxAgeSec = ONE_YEAR_SEC): void {
  if (typeof document === 'undefined') return;
  try {
    const secure =
      typeof window !== 'undefined' && window.location.protocol === 'https:' ? '; Secure' : '';
    document.cookie = `${encodeURIComponent(name)}=${encodeURIComponent(
      value
    )}; path=/; max-age=${maxAgeSec}; SameSite=Lax${secure}`;
  } catch {
    // ignore
  }
}

export function getCookie(name: string): string | null {
  if (typeof document === 'undefined') return null;
  try {
    const target = `${encodeURIComponent(name)}=`;
    const parts = document.cookie.split(';');
    for (const part of parts) {
      const trimmed = part.trim();
      if (trimmed.startsWith(target)) {
        return decodeURIComponent(trimmed.slice(target.length));
      }
    }
  } catch {
    // ignore
  }
  return null;
}

export function deleteCookie(name: string): void {
  if (typeof document === 'undefined') return;
  try {
    document.cookie = `${encodeURIComponent(name)}=; path=/; max-age=0; SameSite=Lax`;
  } catch {
    // ignore
  }
}

export function readPersistedValue(key: string): string | null {
  const fromCookie = getCookie(key);
  if (fromCookie !== null) return fromCookie;
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function writePersistedValue(key: string, value: string): void {
  if (value.length <= 3600) {
    setCookie(key, value);
  }
  try {
    localStorage.setItem(key, value);
  } catch {
    // ignore
  }
}

export function removePersistedValue(key: string): void {
  deleteCookie(key);
  try {
    localStorage.removeItem(key);
  } catch {
    // ignore
  }
}

/**
 * Codifica una IPv4 + puerto en un código corto legible (p. ej. LC-1E67W9Y)
 * para conectar ordenadores en red local sin servidor externo.
 */
export function encodeLanIpToCode(ip: string, port = 3980): string {
  const match = ip.trim().match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!match) return '';
  const octets = match.slice(1).map((n) => Number(n));
  if (octets.some((o) => Number.isNaN(o) || o < 0 || o > 255)) return '';
  const num =
    (((octets[0] << 24) >>> 0) |
      ((octets[1] << 16) >>> 0) |
      ((octets[2] << 8) >>> 0) |
      (octets[3] >>> 0)) >>>
    0;
  const ipCode = num.toString(36).toUpperCase();
  if (port && port !== 3980) {
    return `LC-${ipCode}-${Number(port).toString(36).toUpperCase()}`;
  }
  return `LC-${ipCode}`;
}

/**
 * Decodifica un código LC-XXXX[-PORT] a http://IP:PORT si es válido.
 */
export function decodeLanCodeToUrl(rawCode: string): string | null {
  const clean = rawCode.trim().toUpperCase();
  const match = clean.match(/^LC-([0-9A-Z]{1,8})(?:-([0-9A-Z]{1,5}))?$/);
  if (!match) return null;
  const num = parseInt(match[1], 36);
  if (!Number.isFinite(num) || num < 0 || num > 0xffffffff) return null;
  const port = match[2] ? parseInt(match[2], 36) : 3980;
  if (!Number.isFinite(port) || port < 1 || port > 65535) return null;
  const a = (num >>> 24) & 255;
  const b = (num >>> 16) & 255;
  const c = (num >>> 8) & 255;
  const d = num & 255;
  return `http://${a}.${b}.${c}.${d}:${port}`;
}
