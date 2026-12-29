/**
 * Loading, saving and safety copies for on-device learning data.
 *
 * Rules that protect it:
 * 1. Nothing is saved until every stored copy has been read.
 * 2. Data that cannot be fully read is copied, byte for byte, before anything
 *    is written over it. If that copy fails, saving stays off.
 * 3. On Android, `@capacitor/preferences` (SharedPreferences) is the durable
 *    store; `localStorage` is a second copy that lets the app paint instantly.
 */

import { Preferences } from '@capacitor/preferences';
import { isNativeCapacitorRuntime } from './api';
import {
  createEmptyLearningStore,
  LEARNING_STORAGE_KEY,
  readLearningStoreJson,
  type ParallaxLearningStore,
} from './learning';

const COPY_PREFIX = 'parallax.learning.copy.';

const COPY_REASONS = [
  'corrupt',
  'newer',
  'partial',
  'before-migration',
  'before-restore',
] as const;
export type LearningCopyReason = (typeof COPY_REASONS)[number];

/** `blocked`: storage could not be opened safely, so nothing is being saved. */
export type LearningStorageStatus = 'loading' | 'ready' | 'blocked';

export interface OpenedLearningStore {
  store: ParallaxLearningStore;
  canSave: boolean;
  /** Plain-English message for the reader, or null if all is well. */
  notice: string | null;
}

export interface KeptLearningCopy {
  key: string;
  reason: LearningCopyReason;
  keptAt: Date;
}

export const STILL_LOADING_NOTICE =
  'Your learning data is still loading. New progress is not being saved yet.';
const BLOCKED_NOTICE =
  'Parallax could not safely open your learning data, so new progress is not being saved. Your existing data has not been changed. Close and reopen the app to try again.';

// --- Durable key/value access: SharedPreferences on Android, else localStorage ---

async function readDurable(key: string): Promise<string | null> {
  if (!isNativeCapacitorRuntime()) return window.localStorage.getItem(key);
  return (await Preferences.get({ key })).value;
}

async function writeDurable(key: string, value: string): Promise<void> {
  if (isNativeCapacitorRuntime()) {
    await Preferences.set({ key, value });
  } else {
    window.localStorage.setItem(key, value);
  }
}

async function listDurableKeys(): Promise<string[]> {
  if (isNativeCapacitorRuntime()) return (await Preferences.keys()).keys;
  return Array.from(
    { length: window.localStorage.length },
    (_, i) => window.localStorage.key(i) ?? '',
  );
}

// --- Safety copies ---

export async function listLearningCopies(): Promise<KeptLearningCopy[]> {
  const copies: KeptLearningCopy[] = [];
  for (const key of await listDurableKeys()) {
    if (!key.startsWith(COPY_PREFIX)) continue;
    const [stamp, reasonText] = key.slice(COPY_PREFIX.length).split('.');
    const reason = COPY_REASONS.find((r) => r === reasonText);
    if (reason) copies.push({ key, reason, keptAt: new Date(Number(stamp)) });
  }
  return copies.sort((a, b) => b.keptAt.getTime() - a.keptAt.getTime());
}

export function readLearningCopy(key: string): Promise<string | null> {
  return readDurable(key);
}

/** Stores `raw` unchanged under a new key. True only once it reads back intact. */
export async function keepLearningCopy(
  raw: string,
  reason: LearningCopyReason,
): Promise<boolean> {
  try {
    for (const copy of await listLearningCopies()) {
      if ((await readDurable(copy.key)) === raw) return true;
    }
    const taken = new Set(await listDurableKeys());
    let stamp = Date.now();
    while (taken.has(`${COPY_PREFIX}${String(stamp)}.${reason}`)) stamp += 1;
    const key = `${COPY_PREFIX}${String(stamp)}.${reason}`;
    await writeDurable(key, raw);
    return (await readDurable(key)) === raw;
  } catch {
    return false;
  }
}

// --- Main store ---

function hasData(store: ParallaxLearningStore): boolean {
  return (
    Object.keys(store.cards).length > 0 ||
    Object.keys(store.completedModules).length > 0 ||
    store.activityLog.length > 0
  );
}

/** Instant first paint from `localStorage`. Read-only; never used for saving. */
export function peekLearningStore(): ParallaxLearningStore {
  try {
    const raw = window.localStorage.getItem(LEARNING_STORAGE_KEY);
    const result = raw ? readLearningStoreJson(raw) : null;
    if (result?.status === 'ok') return result.store;
  } catch {
    // openLearningStore() reports storage problems
  }
  return createEmptyLearningStore();
}

/** Reads every stored copy, protects anything unreadable, and picks the newest. */
export async function openLearningStore(): Promise<OpenedLearningStore> {
  const rawCopies: string[] = [];
  try {
    const local = window.localStorage.getItem(LEARNING_STORAGE_KEY);
    if (local) rawCopies.push(local);
    if (isNativeCapacitorRuntime()) {
      const native = await readDurable(LEARNING_STORAGE_KEY);
      if (native) rawCopies.push(native);
    }
  } catch {
    return { store: peekLearningStore(), canSave: false, notice: BLOCKED_NOTICE };
  }

  let best: ParallaxLearningStore | null = null;
  let bestIsPartial = false;
  let foundProblem = false;
  let foundNewer = false;
  let allProtected = true;

  for (const raw of new Set(rawCopies)) {
    const result = readLearningStoreJson(raw);
    let reason: LearningCopyReason | null = null;
    if (result.status !== 'ok') reason = result.status;
    else if (result.droppedCount > 0) reason = 'partial';
    else if (result.migrated) reason = 'before-migration';

    if (reason) {
      foundProblem ||= reason !== 'before-migration';
      foundNewer ||= reason === 'newer';
      allProtected = (await keepLearningCopy(raw, reason)) && allProtected;
    }
    if (result.status !== 'ok' || !hasData(result.store)) continue;

    const isPartial = result.droppedCount > 0;
    const ageMs = best
      ? Date.parse(result.store.updatedAt) - Date.parse(best.updatedAt)
      : 1;
    // Newest wins; for the same save, prefer the copy with nothing missing
    if (ageMs > 0 || (ageMs === 0 && bestIsPartial && !isPartial)) {
      best = result.store;
      bestIsPartial = isPartial;
    }
  }

  const store = best ?? createEmptyLearningStore();
  if (!allProtected) return { store, canSave: false, notice: BLOCKED_NOTICE };
  if (!foundProblem) return { store, canSave: true, notice: null };

  const cause = foundNewer
    ? 'Some learning data was saved by a newer version of Parallax and cannot be read here.'
    : 'Some of your saved learning data could not be read.';
  const outcome = best
    ? 'Parallax opened everything it could read.'
    : 'Learn has started empty for now.';
  return {
    store,
    canSave: true,
    notice: `${cause} ${outcome} An untouched copy of the original is kept in Settings → Learning Data.`,
  };
}

/** Saves to both stores. True once the durable one has accepted the data. */
export async function saveLearningStore(
  store: ParallaxLearningStore,
): Promise<boolean> {
  const serialized = JSON.stringify(store);
  if (isNativeCapacitorRuntime()) {
    try {
      window.localStorage.setItem(LEARNING_STORAGE_KEY, serialized);
    } catch {
      // The durable native write below is the one that matters
    }
  }
  try {
    await writeDurable(LEARNING_STORAGE_KEY, serialized);
    return true;
  } catch {
    return false;
  }
}
