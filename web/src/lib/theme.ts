export type SurfaceTheme = 'paper' | 'white' | 'sepia' | 'slate' | 'oled';
export type AccentTheme =
  | 'burgundy'
  | 'navy'
  | 'forest'
  | 'amber'
  | 'teal'
  | 'plum';

export interface SurfaceThemeMeta {
  id: SurfaceTheme;
  label: string;
  subtitle: string;
  isDark: boolean;
  bgHex: string;
  cardHex: string;
  inkHex: string;
  borderHex: string;
}

export interface AccentThemeMeta {
  id: AccentTheme;
  label: string;
  lightSwatch: string;
  darkSwatch: string;
}

const DEFAULT_SURFACE_META: SurfaceThemeMeta = {
  id: 'paper',
  label: 'Warm Paper',
  subtitle: 'Editorial cream',
  isDark: false,
  bgHex: '#FAF6F0',
  cardHex: '#FFFDF9',
  inkHex: '#1C1917',
  borderHex: '#E4DDD0',
};

export const SURFACE_OPTIONS: readonly SurfaceThemeMeta[] = [
  DEFAULT_SURFACE_META,
  {
    id: 'white',
    label: 'Crisp White',
    subtitle: 'Bright daylight',
    isDark: false,
    bgHex: '#F5F7FA',
    cardHex: '#FFFFFF',
    inkHex: '#111827',
    borderHex: '#DDE2EA',
  },
  {
    id: 'sepia',
    label: 'Soft Sepia',
    subtitle: 'Low-glare warm',
    isDark: false,
    bgHex: '#F2E8D5',
    cardHex: '#FAF2E3',
    inkHex: '#261E15',
    borderHex: '#D7C6A9',
  },
  {
    id: 'slate',
    label: 'Slate Dark',
    subtitle: 'Soft night ink',
    isDark: true,
    bgHex: '#13171F',
    cardHex: '#1C222D',
    inkHex: '#EDF1F7',
    borderHex: '#2D3748',
  },
  {
    id: 'oled',
    label: 'Pure OLED',
    subtitle: 'True black night',
    isDark: true,
    bgHex: '#09090B',
    cardHex: '#141312',
    inkHex: '#F5F0E8',
    borderHex: '#2B2724',
  },
] as const;

const DEFAULT_ACCENT_META: AccentThemeMeta = {
  id: 'burgundy',
  label: 'Burgundy',
  lightSwatch: '#9E2A2B',
  darkSwatch: '#E57A7B',
};

export const ACCENT_OPTIONS: readonly AccentThemeMeta[] = [
  DEFAULT_ACCENT_META,
  {
    id: 'navy',
    label: 'Navy',
    lightSwatch: '#1D4E89',
    darkSwatch: '#7CC0FF',
  },
  {
    id: 'forest',
    label: 'Forest',
    lightSwatch: '#1F6348',
    darkSwatch: '#6EE7B7',
  },
  {
    id: 'amber',
    label: 'Amber',
    lightSwatch: '#B45A09',
    darkSwatch: '#FBBF60',
  },
  {
    id: 'teal',
    label: 'Teal',
    lightSwatch: '#0F626A',
    darkSwatch: '#5EEAD4',
  },
  {
    id: 'plum',
    label: 'Plum',
    lightSwatch: '#6D2E7F',
    darkSwatch: '#D896FF',
  },
] as const;

const SURFACE_SET = new Set<string>(SURFACE_OPTIONS.map((s) => s.id));
const ACCENT_SET = new Set<string>(ACCENT_OPTIONS.map((a) => a.id));

export function isSurfaceTheme(value: unknown): value is SurfaceTheme {
  return typeof value === 'string' && SURFACE_SET.has(value);
}

export function isAccentTheme(value: unknown): value is AccentTheme {
  return typeof value === 'string' && ACCENT_SET.has(value);
}

export function getSurfaceMeta(theme: SurfaceTheme): SurfaceThemeMeta {
  return (
    SURFACE_OPTIONS.find((item) => item.id === theme) ?? DEFAULT_SURFACE_META
  );
}

export function getAccentMeta(accent: AccentTheme): AccentThemeMeta {
  return ACCENT_OPTIONS.find((item) => item.id === accent) ?? DEFAULT_ACCENT_META;
}
