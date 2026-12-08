/**
 * Versioned Local Device Storage (`parallax.state.v1`).
 *
 * Tracks completed story deck IDs and visual theme preference locally on Android
 * with automatic 14-day pruning so `localStorage` remains tiny and resilient.
 */

export type ThemeMode = 'paper' | 'oled';

export interface ParallaxLocalState {
  version: 1;
  theme: ThemeMode;
  /** Map of deckId -> YYYY-MM-DD completion date */
  completedDecks: Record<string, string>;
}

export const STORAGE_KEY = 'parallax.state.v1';
const RETENTION_DAYS = 14;

function defaultState(): ParallaxLocalState {
  const prefersDark =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-color-scheme: dark)').matches;

  return {
    version: 1,
    theme: prefersDark ? 'oled' : 'paper',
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

export function loadLocalState(referenceIsoDate?: string): ParallaxLocalState {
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
    const theme: ThemeMode =
      record['theme'] === 'oled' || record['theme'] === 'paper'
        ? record['theme']
        : fallback.theme;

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
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota / restricted webview errors gracefully
  }
}
