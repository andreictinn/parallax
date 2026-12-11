import {
  isValidDailyEdition,
  isValidEditionIndex,
  type DailyEdition,
  type EditionIndex,
} from '../types/edition';

const REMOTE_EDITIONS_BASE =
  'https://andreictinn.github.io/parallax/data/editions';
const NATIVE_CACHE_PREFIX = 'parallax.native_cache.v1.';

function isNativeCapacitorRuntime(): boolean {
  if (typeof window === 'undefined') return false;
  const win = window as unknown as {
    Capacitor?: { isNativePlatform?: () => boolean };
  };
  return Boolean(win.Capacitor?.isNativePlatform?.());
}

function readNativeCache<T>(
  key: string,
  validator: (data: unknown) => data is T,
): T | null {
  try {
    const raw = window.localStorage.getItem(`${NATIVE_CACHE_PREFIX}${key}`);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    return validator(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function writeNativeCache(key: string, value: unknown): void {
  try {
    window.localStorage.setItem(
      `${NATIVE_CACHE_PREFIX}${key}`,
      JSON.stringify(value),
    );
  } catch {
    // Ignore storage quota errors gracefully
  }
}

async function fetchJsonWithValidator<T>(
  url: string,
  validator: (data: unknown) => data is T,
  label: string,
): Promise<T> {
  const response = await fetch(url, {
    headers: { Accept: 'application/json' },
  });
  if (!response.ok) {
    throw new Error(`Unable to load ${label} (HTTP ${String(response.status)})`);
  }
  const json: unknown = await response.json();
  if (!validator(json)) {
    throw new Error(`${label} failed schema v1.0 contract check.`);
  }
  return json;
}

export async function fetchEditionIndex(): Promise<EditionIndex> {
  if (isNativeCapacitorRuntime()) {
    try {
      const remote = await fetchJsonWithValidator(
        `${REMOTE_EDITIONS_BASE}/index.json`,
        isValidEditionIndex,
        'remote edition index',
      );
      writeNativeCache('index', remote);
      return remote;
    } catch {
      const cached = readNativeCache('index', isValidEditionIndex);
      if (cached) return cached;
    }
  }

  return fetchJsonWithValidator(
    './data/editions/index.json',
    isValidEditionIndex,
    'edition index',
  );
}

export async function fetchDailyEdition(date: string): Promise<DailyEdition> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    throw new Error(`Invalid edition date format: ${date}`);
  }

  if (isNativeCapacitorRuntime()) {
    try {
      const remote = await fetchJsonWithValidator(
        `${REMOTE_EDITIONS_BASE}/${date}.json`,
        isValidDailyEdition,
        `remote edition ${date}`,
      );
      writeNativeCache(`edition.${date}`, remote);
      return remote;
    } catch {
      const cached = readNativeCache(`edition.${date}`, isValidDailyEdition);
      if (cached) return cached;
    }
  }

  return fetchJsonWithValidator(
    `./data/editions/${date}.json`,
    isValidDailyEdition,
    `edition ${date}`,
  );
}

const SHORT_FORMATTER = new Intl.DateTimeFormat('en-GB', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
});

const LONG_FORMATTER = new Intl.DateTimeFormat('en-GB', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});

export function formatEditionDateShort(isoDate: string): string {
  const ms = Date.parse(`${isoDate}T12:00:00Z`);
  if (Number.isNaN(ms)) return isoDate;
  return SHORT_FORMATTER.format(new Date(ms));
}

export function formatEditionDateLong(isoDate: string): string {
  const ms = Date.parse(`${isoDate}T12:00:00Z`);
  if (Number.isNaN(ms)) return isoDate;
  return LONG_FORMATTER.format(new Date(ms));
}
