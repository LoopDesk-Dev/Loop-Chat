import type { PeerStatus } from '../types/chat';

const ANON_ALPHABET = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';

export function generateAnonUsername(): string {
  let code = '';
  for (let i = 0; i < 5; i += 1) {
    const idx = Math.floor(Math.random() * ANON_ALPHABET.length);
    code += ANON_ALPHABET[idx];
  }
  return `Anonimo_${code}`;
}

export function resolveEffectiveStatus(
  status?: PeerStatus | string,
  dndEnabled?: boolean
): PeerStatus {
  if (dndEnabled || status === 'dnd') return 'dnd';
  if (status === 'idle') return 'idle';
  if (status === 'offline') return 'offline';
  return 'online';
}

export function getPresenceMeta(status?: PeerStatus | string, dndEnabled?: boolean): {
  key: PeerStatus;
  label: string;
  description: string;
  dotClass: string;
  textClass: string;
} {
  const effective = resolveEffectiveStatus(status, dndEnabled);
  switch (effective) {
    case 'dnd':
      return {
        key: 'dnd',
        label: 'No molestar',
        description: 'Avisos y pings silenciados',
        dotClass: 'bg-red-500',
        textClass: 'text-red-500'
      };
    case 'idle':
      return {
        key: 'idle',
        label: 'Ausente',
        description: 'PC encendido sin la extensión activa',
        dotClass: 'bg-amber-500',
        textClass: 'text-amber-500'
      };
    case 'offline':
      return {
        key: 'offline',
        label: 'Desconectado',
        description: 'PC apagado o en modo invisible',
        dotClass: 'bg-zinc-500',
        textClass: 'text-zinc-400'
      };
    case 'online':
    default:
      return {
        key: 'online',
        label: 'Conectado',
        description: 'En línea con la extensión activa',
        dotClass: 'bg-emerald-500',
        textClass: 'text-emerald-500'
      };
  }
}

export function sortPeersByPresence<
  T extends { status?: PeerStatus | string; dndEnabled?: boolean; username: string }
>(list: T[]): T[] {
  const rank = (item: T): number => {
    const s = resolveEffectiveStatus(item.status, item.dndEnabled);
    if (s === 'online') return 0;
    if (s === 'dnd') return 1;
    if (s === 'idle') return 2;
    return 3;
  };
  return [...list].sort((a, b) => {
    const diff = rank(a) - rank(b);
    if (diff !== 0) return diff;
    return a.username.localeCompare(b.username);
  });
}
