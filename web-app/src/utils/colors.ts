export const PROFILE_COLOR_PRESETS: string[] = [
  '#1374F6',
  '#5865F2',
  '#EA7D00',
  '#7C3AED',
  '#EC4899',
  '#10B981',
  '#EF4444',
  '#F59E0B',
  '#06B6D4',
  '#E4E4E7'
];

export function sanitizeHexColor(val: unknown): string | undefined {
  if (typeof val !== 'string') return undefined;
  const trimmed = val.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) {
    return trimmed.toUpperCase();
  }
  return undefined;
}
