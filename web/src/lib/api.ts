import { Capacitor } from '@capacitor/core';
import {
  isValidDailyEdition,
  isValidEditionIndex,
  type DailyEdition,
  type EditionIndex,
} from '../types/edition';
import {
  isValidMicrolearningModule,
  isValidModulesManifest,
  type MicrolearningModule,
  type ModulesManifest,
} from '../types/modules';

const REMOTE_EDITIONS_BASE =
  'https://andreictinn.github.io/parallax/data/editions';
const REMOTE_MODULES_BASE =
  'https://andreictinn.github.io/parallax/data/modules';
const NATIVE_CACHE_PREFIX = 'parallax.native_cache.v1.';
const NATIVE_EDITION_PREFIX = `${NATIVE_CACHE_PREFIX}edition.`;
const FETCH_TIMEOUT_MS = 2500;
const CACHE_RETENTION_DAYS = 14;

export function isNativeCapacitorRuntime(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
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

export interface NativeCacheStats {
  editionCount: number;
  approxKb: number;
}

export function getNativeCacheStats(): NativeCacheStats {
  if (typeof window === 'undefined') {
    return { editionCount: 0, approxKb: 0 };
  }
  let editionCount = 0;
  let totalChars = 0;
  try {
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const key = window.localStorage.key(i);
      if (!key || !key.startsWith(NATIVE_CACHE_PREFIX)) continue;
      if (key.startsWith(NATIVE_EDITION_PREFIX)) {
        editionCount += 1;
      }
      const val = window.localStorage.getItem(key);
      if (val) totalChars += val.length + key.length;
    }
  } catch {
    return { editionCount: 0, approxKb: 0 };
  }
  return {
    editionCount,
    approxKb: Math.round((totalChars * 2) / 1024),
  };
}

export function clearNativeEditionCache(): void {
  if (typeof window === 'undefined') return;
  try {
    const keysToRemove: string[] = [];
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const key = window.localStorage.key(i);
      if (key && key.startsWith(NATIVE_CACHE_PREFIX)) {
        keysToRemove.push(key);
      }
    }
    for (const key of keysToRemove) {
      window.localStorage.removeItem(key);
    }
  } catch {
    // Ignore storage access errors
  }
}

export function pruneNativeEditionCache(referenceIsoDate: string): void {
  if (typeof window === 'undefined') return;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(referenceIsoDate)) return;
  const refMs = Date.parse(`${referenceIsoDate}T00:00:00Z`);
  if (Number.isNaN(refMs)) return;

  const maxAgeMs = CACHE_RETENTION_DAYS * 24 * 60 * 60 * 1000;
  try {
    const keysToRemove: string[] = [];
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const key = window.localStorage.key(i);
      if (!key || !key.startsWith(NATIVE_EDITION_PREFIX)) continue;
      const dateStr = key.slice(NATIVE_EDITION_PREFIX.length);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
        keysToRemove.push(key);
        continue;
      }
      const entryMs = Date.parse(`${dateStr}T00:00:00Z`);
      if (Number.isNaN(entryMs) || refMs - entryMs > maxAgeMs) {
        keysToRemove.push(key);
      }
    }
    for (const key of keysToRemove) {
      window.localStorage.removeItem(key);
    }
  } catch {
    // Ignore storage access errors
  }
}

async function fetchJsonWithValidator<T>(
  url: string,
  validator: (data: unknown) => data is T,
  label: string,
  timeoutMs?: number,
): Promise<T> {
  const controller =
    timeoutMs !== undefined && typeof AbortController !== 'undefined'
      ? new AbortController()
      : null;
  const timerId =
    controller && timeoutMs !== undefined
      ? globalThis.setTimeout(() => {
          controller.abort();
        }, timeoutMs)
      : null;

  try {
    const response = await fetch(url, {
      headers: { Accept: 'application/json' },
      signal: controller?.signal,
    });
    if (!response.ok) {
      throw new Error(
        `Unable to load ${label} (HTTP ${String(response.status)})`,
      );
    }
    const json: unknown = await response.json();
    if (!validator(json)) {
      throw new Error(`${label} failed schema v1.0 contract check.`);
    }
    return json;
  } finally {
    if (timerId !== null) {
      globalThis.clearTimeout(timerId);
    }
  }
}

export async function fetchEditionIndex(): Promise<EditionIndex> {
  if (isNativeCapacitorRuntime()) {
    try {
      const remote = await fetchJsonWithValidator(
        `${REMOTE_EDITIONS_BASE}/index.json`,
        isValidEditionIndex,
        'remote edition index',
        FETCH_TIMEOUT_MS,
      );
      writeNativeCache('index', remote);
      const refDate = remote.latest_date ?? remote.editions[0]?.date;
      if (refDate) {
        pruneNativeEditionCache(refDate);
      }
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

export async function fetchDailyEdition(
  date: string,
  onRevalidated?: (updated: DailyEdition) => void,
): Promise<DailyEdition> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    throw new Error(`Invalid edition date format: ${date}`);
  }

  if (isNativeCapacitorRuntime()) {
    const cached = readNativeCache(`edition.${date}`, isValidDailyEdition);
    if (cached) {
      void fetchJsonWithValidator(
        `${REMOTE_EDITIONS_BASE}/${date}.json`,
        isValidDailyEdition,
        `remote edition ${date}`,
        FETCH_TIMEOUT_MS,
      )
        .then((remote) => {
          if (remote.generated_at !== cached.generated_at) {
            writeNativeCache(`edition.${date}`, remote);
            onRevalidated?.(remote);
          }
        })
        .catch(() => {});
      return cached;
    }

    try {
      const remote = await fetchJsonWithValidator(
        `${REMOTE_EDITIONS_BASE}/${date}.json`,
        isValidDailyEdition,
        `remote edition ${date}`,
        FETCH_TIMEOUT_MS,
      );
      writeNativeCache(`edition.${date}`, remote);
      return remote;
    } catch {
      // Fall through to bundled APK assets
    }
  }

  return fetchJsonWithValidator(
    `./data/editions/${date}.json`,
    isValidDailyEdition,
    `edition ${date}`,
  );
}

/** Save tomorrow's edition on the phone early, so it opens offline in the morning. */
export function prefetchNextEdition(
  index: EditionIndex,
  openDate: string,
): void {
  if (!isNativeCapacitorRuntime()) return;
  for (const { date } of index.editions) {
    if (date > openDate) {
      void fetchDailyEdition(date).catch(() => {});
    }
  }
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

const GENERATED_FORMATTER = new Intl.DateTimeFormat('en-GB', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
  timeZone: 'Europe/London',
});

/** When an edition was made, in UK time, or null if the time is unreadable. */
export function formatGeneratedAt(
  generatedAt: string | undefined,
): string | null {
  const ms = Date.parse(generatedAt ?? '');
  if (Number.isNaN(ms)) return null;
  const parts = Object.fromEntries(
    GENERATED_FORMATTER.formatToParts(new Date(ms)).map((part) => [
      part.type,
      part.value,
    ]),
  );
  return `${String(parts['weekday'])} ${String(parts['day'])} ${String(parts['month'])}, ${String(parts['hour'])}:${String(parts['minute'])}`;
}

export function localIsoDate(now: Date): string {
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${String(now.getFullYear())}-${month}-${day}`;
}

/**
 * The edition to open: the newest one that is not for a future day. Tomorrow's
 * edition is made this evening, and must not replace today's before midnight.
 */
export function pickEditionDate(index: EditionIndex, now: Date): string {
  const today = localIsoDate(now);
  const newest = index.editions
    .map((entry) => entry.date)
    .filter((date) => date <= today)
    .sort()
    .at(-1);
  return newest ?? index.latest_date ?? index.editions[0]?.date ?? '';
}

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

export async function fetchModulesManifest(): Promise<ModulesManifest> {
  if (isNativeCapacitorRuntime()) {
    try {
      const remote = await fetchJsonWithValidator(
        `${REMOTE_MODULES_BASE}/manifest.json`,
        isValidModulesManifest,
        'remote modules manifest',
        FETCH_TIMEOUT_MS,
      );
      writeNativeCache('modules_manifest', remote);
      return remote;
    } catch {
      const cached = readNativeCache(
        'modules_manifest',
        isValidModulesManifest,
      );
      if (cached) return cached;
    }
  }

  return fetchJsonWithValidator(
    './data/modules/manifest.json',
    isValidModulesManifest,
    'modules manifest',
  );
}

export async function fetchMicrolearningModule(
  moduleId: string,
  onRevalidated?: (updated: MicrolearningModule) => void,
): Promise<MicrolearningModule> {
  if (!/^[a-z0-9-]+$/.test(moduleId)) {
    throw new Error(`Invalid module identifier: ${moduleId}`);
  }

  const cacheKey = `module.${moduleId}`;
  if (isNativeCapacitorRuntime()) {
    const cached = readNativeCache(cacheKey, isValidMicrolearningModule);
    if (cached) {
      void fetchJsonWithValidator(
        `${REMOTE_MODULES_BASE}/${moduleId}.json`,
        isValidMicrolearningModule,
        `remote module ${moduleId}`,
        FETCH_TIMEOUT_MS,
      )
        .then((remote) => {
          if (remote.generated_at !== cached.generated_at) {
            writeNativeCache(cacheKey, remote);
            onRevalidated?.(remote);
          }
        })
        .catch(() => {});
      return cached;
    }

    try {
      const remote = await fetchJsonWithValidator(
        `${REMOTE_MODULES_BASE}/${moduleId}.json`,
        isValidMicrolearningModule,
        `remote module ${moduleId}`,
        FETCH_TIMEOUT_MS,
      );
      writeNativeCache(cacheKey, remote);
      return remote;
    } catch {
      // Fall through to bundled APK assets
    }
  }

  return fetchJsonWithValidator(
    `./data/modules/${moduleId}.json`,
    isValidMicrolearningModule,
    `module ${moduleId}`,
  );
}
