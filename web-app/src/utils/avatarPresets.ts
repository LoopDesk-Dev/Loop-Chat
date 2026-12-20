export interface AvatarPreset {
  id: string;
  label: string;
  dataUrl: string;
}

function encodeSvgDataUrl(svg: string): string {
  const bytes = new TextEncoder().encode(svg);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return `data:image/svg+xml;base64,${btoa(binary)}`;
}

const PRESET_DEFS: Array<{ id: string; label: string; bg: string; fg: string; path: string }> = [
  {
    id: 'loop',
    label: 'Órbita',
    bg: '#1374F6',
    fg: '#FFFFFF',
    path: '<path d="M26 42h14l12 20h14v-20H52l-12 20H26V42z" fill="none" stroke="currentColor" stroke-width="6" stroke-linejoin="round"/>'
  },
  {
    id: 'orange',
    label: 'Chispa',
    bg: '#EA7D00',
    fg: '#FFFFFF',
    path: '<path d="M52 20L32 50h14l-4 26 22-32H50l2-24z" fill="currentColor"/>'
  },
  {
    id: 'terminal',
    label: 'Terminal',
    bg: '#18181B',
    fg: '#38BDF8',
    path: '<path d="M26 34l14 14-14 14M44 62h24" fill="none" stroke="currentColor" stroke-width="6.5" stroke-linecap="round" stroke-linejoin="round"/>'
  },
  {
    id: 'shield',
    label: 'Escudo',
    bg: '#0F766E',
    fg: '#ECFEFF',
    path: '<path d="M48 20l22 9v18c0 14-9.4 24.4-22 29-12.6-4.6-22-15-22-29V29l22-9z" fill="none" stroke="currentColor" stroke-width="6" stroke-linejoin="round"/>'
  },
  {
    id: 'cube',
    label: 'Nodo',
    bg: '#312E81',
    fg: '#E0E7FF',
    path: '<path d="M48 21l22 12.5v29L48 75 26 62.5v-29L48 21zm0 0v27m0 0l22-14.5M48 48L26 33.5" fill="none" stroke="currentColor" stroke-width="5.5" stroke-linejoin="round"/>'
  },
  {
    id: 'wave',
    label: 'Señal',
    bg: '#1D4ED8',
    fg: '#DBEAFE',
    path: '<circle cx="48" cy="58" r="5" fill="currentColor"/><path d="M35 45a18.5 18.5 0 0 1 26 0M25 35a32.5 32.5 0 0 1 46 0" fill="none" stroke="currentColor" stroke-width="6" stroke-linecap="round"/>'
  },
  {
    id: 'compass',
    label: 'Brújula',
    bg: '#B45309',
    fg: '#FEF3C7',
    path: '<circle cx="48" cy="48" r="24" fill="none" stroke="currentColor" stroke-width="5.5"/><polygon points="57,39 51,51 39,57 45,45" fill="currentColor"/>'
  },
  {
    id: 'astro',
    label: 'Visor',
    bg: '#27272A',
    fg: '#F4F4F5',
    path: '<rect x="24" y="30" width="48" height="36" rx="14" fill="none" stroke="currentColor" stroke-width="6"/><circle cx="39" cy="48" r="4.5" fill="#1374F6"/><circle cx="57" cy="48" r="4.5" fill="#1374F6"/>'
  }
];

export const AVATAR_PRESETS: AvatarPreset[] = PRESET_DEFS.map((item) => {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96" width="96" height="96"><rect width="96" height="96" rx="22" fill="${item.bg}"/><g color="${item.fg}">${item.path}</g></svg>`;
  return {
    id: item.id,
    label: item.label,
    dataUrl: encodeSvgDataUrl(svg)
  };
});
