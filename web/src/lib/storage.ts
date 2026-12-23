/**
 * Versioned Local Device Storage (`parallax.state.v1`).
 *
 * Tracks completed story deck IDs, reading surface, editorial accent colour,
 * text size, and default landing track locally on Android with automatic
 * 14-day pruning so `localStorage` stays tiny.
 */

import type { TrackId } from '../types/edition';
import {
  isAccentTheme,
  isSurfaceTheme,
  type AccentTheme,
  type SurfaceTheme,
} from './theme';

export type ThemeMode = SurfaceTheme;
export type TextSize = 'standard' | 'large' | 'xl';
export type { AccentTheme, SurfaceTheme };

export interface ParallaxLocalState {
  version: 1;
  theme: SurfaceTheme;
  accent?: AccentTheme;
  textSize?: TextSize;
  defaultTrack?: TrackId;
  /** Map of deckId -> YYYY-MM-DD completion date */
  completedDecks: Record<string, string>;
}

export const STORAGE_KEY = 'parallax.state.v1';
const RETENTION_DAYS = 14;

const VALID_TEXT_SIZES = new Set<string>(['standard', 'large', 'xl']);
const VALID_TRACK_IDS = new Set<string>([
  'core-geopolitics',
  'enterprise-ai',
  'uk-northwest-money',
  'macro-energy-climate',
  'frontier-science',
  'pc-film-sff',
]);

function isTextSize(value: unknown): value is TextSize {
  return typeof value === 'string' && VALID_TEXT_SIZES.has(value);
}

function isTrackId(value: unknown): value is TrackId {
  return typeof value === 'string' && VALID_TRACK_IDS.has(value);
}

function defaultState(): Required<ParallaxLocalState> {
  const prefersDark =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-color-scheme: dark)').matches;

  return {
    version: 1,
    theme: prefersDark ? 'oled' : 'paper',
    accent: 'burgundy',
    textSize: 'standard',
    defaultTrack: 'core-geopolitics',
    completedDecks: {},
  };
}

function parseIsoDayMs(isoDate: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return null;
  const ms = Date.parse(`${isoDate}T00:00:00Z`);
  return Number.isNaN(ms) ? null : ms;
}

export function pruneCompletedDecks(
  completedDecks: Record<string, string>,
  referenceIsoDate: string,
): Record<string, string> {
  const refMs = parseIsoDayMs(referenceIsoDate);
  if (refMs === null) return completedDecks;

  const maxAgeMs = RETENTION_DAYS * 24 * 60 * 60 * 1000;
  const next: Record<string, string> = {};

  for (const [deckId, dateStr] of Object.entries(completedDecks)) {
    const entryMs = parseIsoDayMs(dateStr);
    if (entryMs !== null && refMs - entryMs <= maxAgeMs) {
      next[deckId] = dateStr;
    }
  }
  return next;
}

export function loadLocalState(
  referenceIsoDate?: string,
): Required<ParallaxLocalState> {
  const fallback = defaultState();
  if (typeof window === 'undefined') return fallback;

  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return fallback;

    const parsed: unknown = JSON.parse(raw);
    if (
      typeof parsed !== 'object' ||
      parsed === null ||
      (parsed as { version?: unknown }).version !== 1
    ) {
      return fallback;
    }

    const record = parsed as Record<string, unknown>;
    const theme: SurfaceTheme = isSurfaceTheme(record['theme'])
      ? record['theme']
      : fallback.theme;
    const accent: AccentTheme = isAccentTheme(record['accent'])
      ? record['accent']
      : fallback.accent;
    const textSize: TextSize = isTextSize(record['textSize'])
      ? record['textSize']
      : fallback.textSize;
    const defaultTrack: TrackId = isTrackId(record['defaultTrack'])
      ? record['defaultTrack']
      : fallback.defaultTrack;

    const rawCompleted = record['completedDecks'];
    const completedDecks: Record<string, string> = {};
    if (typeof rawCompleted === 'object' && rawCompleted !== null) {
      for (const [k, v] of Object.entries(rawCompleted)) {
        if (typeof v === 'string') {
          completedDecks[k] = v;
        }
      }
    }

    return {
      version: 1,
      theme,
      accent,
      textSize,
      defaultTrack,
      completedDecks: referenceIsoDate
        ? pruneCompletedDecks(completedDecks, referenceIsoDate)
        : completedDecks,
    };
  } catch {
    return fallback;
  }
}

export function saveLocalState(state: ParallaxLocalState): void {
  if (typeof window === 'undefined') return;
  try {
    const normalized: Required<ParallaxLocalState> = {
      version: 1,
      theme: state.theme,
      accent: state.accent ?? 'burgundy',
      textSize: state.textSize ?? 'standard',
      defaultTrack: state.defaultTrack ?? 'core-geopolitics',
      completedDecks: state.completedDecks,
    };
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(normalized));
  } catch {
    // Ignore storage quota / restricted webview errors gracefully
  }
}
