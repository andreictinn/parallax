import fs from 'node:fs';
import path from 'node:path';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// In-memory stand-in for Android SharedPreferences. Like the real plugin, `get`
// returns the value as it was when called, even if the reply arrives late.
const phone = vi.hoisted(() => ({
  native: false,
  data: new Map<string, string>(),
  writes: [] as string[],
  gate: Promise.resolve(),
  failReads: false,
  failWritesTo: null as string | null,
}));

vi.mock('@capacitor/preferences', () => ({
  Preferences: {
    get: async ({ key }: { key: string }) => {
      const value = phone.data.get(key) ?? null;
      await phone.gate;
      if (phone.failReads) throw new Error('read failed');
      return { value };
    },
    set: ({ key, value }: { key: string; value: string }) => {
      if (phone.failWritesTo !== null && key.startsWith(phone.failWritesTo)) {
        return Promise.reject(new Error('write failed'));
      }
      phone.data.set(key, value);
      phone.writes.push(key);
      return Promise.resolve();
    },
    keys: () => Promise.resolve({ keys: [...phone.data.keys()] }),
  },
}));

vi.mock('../lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof ApiModule>()),
  isNativeCapacitorRuntime: () => phone.native,
}));

vi.mock('../lib/backupFile', async (importOriginal) => {
  const actual = await importOriginal<typeof BackupFileModule>();
  return { ...actual, saveBackupFile: vi.fn(actual.saveBackupFile) };
});

import { App } from '../App';
import type * as ApiModule from '../lib/api';
import type * as BackupFileModule from '../lib/backupFile';
import { saveBackupFile } from '../lib/backupFile';
import {
  createEmptyLearningStore,
  LEARNING_STORAGE_KEY,
  markModuleCompleted,
  migrateLearningData,
  parseLearningStoreJson,
  rateRecallCard,
  setRecallCardArchived,
  type ParallaxLearningStore,
} from '../lib/learning';

const REPO_ROOT = path.resolve(__dirname, '../../..');
const readRepo = (p: string) =>
  fs.readFileSync(path.join(REPO_ROOT, p), 'utf-8');

const INDEX_JSON = JSON.stringify({
  schema_version: '1.0',
  updated_at: '2026-12-08T05:30:00Z',
  latest_date: '2026-12-08',
  editions: [
    { date: '2026-12-08', summary: 'Test', deck_count: 9, core_count: 3 },
  ],
});

function storeWith(cardIds: string[], at = '2026-12-20T08:00:00Z') {
  let store = createEmptyLearningStore(new Date(at));
  for (const cardId of cardIds) {
    store = rateRecallCard(
      store,
      {
        cardId,
        moduleId: 'why-empires-overstretch',
        moduleTitle: 'Why Empires Overstretch',
        pillarId: 'history-power',
        question: 'Q',
        answer: 'A',
      },
      'Good',
      { source: 'module', now: new Date(at) },
    ).nextStore;
  }
  return store;
}

const newerVersion = (store: ParallaxLearningStore) =>
  JSON.stringify({ ...store, version: 99, addedLater: 'keep me' });

const settle = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 30));
  });

const localValues = () =>
  Array.from({ length: window.localStorage.length }, (_, i) =>
    window.localStorage.getItem(window.localStorage.key(i) ?? ''),
  );
const savedCards = (raw: string | null | undefined) =>
  Object.keys(parseLearningStoreJson(raw ?? '')?.cards ?? {}).sort();
const localCards = () =>
  savedCards(window.localStorage.getItem(LEARNING_STORAGE_KEY));
const phoneCards = () => savedCards(phone.data.get(LEARNING_STORAGE_KEY));

async function chooseBackup(raw: string) {
  fireEvent.click(screen.getByRole('button', { name: /Open settings/i }));
  const file = new File([raw], 'backup.json', { type: 'application/json' });
  // jsdom has no Blob.text(); Android's WebView does
  Object.assign(file, { text: () => Promise.resolve(raw) });
  fireEvent.change(screen.getByLabelText(/Import learning backup/i), {
    target: { files: [file] },
  });
  await settle();
}

beforeEach(() => {
  window.localStorage.clear();
  Object.assign(phone, {
    native: false,
    data: new Map<string, string>(),
    writes: [],
    gate: Promise.resolve(),
    failReads: false,
    failWritesTo: null,
  });
  vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
    const url =
      input instanceof Request
        ? input.url
        : input instanceof URL
          ? input.href
          : input;
    let body: string | null = null;
    if (url.endsWith('editions/index.json')) body = INDEX_JSON;
    else if (url.endsWith('2026-12-08.json'))
      body = readRepo('web/src/__tests__/fixtures/2026-12-08.json');
    else if (url.endsWith('modules/manifest.json'))
      body = readRepo('data/modules/manifest.json');
    return Promise.resolve(
      new Response(body ?? '', { status: body === null ? 404 : 200 }),
    );
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('Learning data that cannot be read is kept, never overwritten', () => {
  const unreadable: Array<[string, string]> = [
    ['corrupt', '{"version":1,"cards":{"rc-1"'],
    ['newer-version', newerVersion(storeWith(['rc-1']))],
  ];

  for (const [label, raw] of unreadable) {
    it(`keeps an untouched copy of a ${label} browser store and says so`, async () => {
      window.localStorage.setItem(LEARNING_STORAGE_KEY, raw);
      render(<App />);
      await settle();
      expect(localValues()).toContain(raw);
      expect(screen.getByText(/untouched copy/i)).toBeInTheDocument();
    });

    it(`keeps an untouched copy of a ${label} Android store and says so`, async () => {
      phone.native = true;
      phone.data.set(LEARNING_STORAGE_KEY, raw);
      render(<App />);
      await settle();
      expect([...phone.data.values()]).toContain(raw);
      expect(screen.getByText(/untouched copy/i)).toBeInTheDocument();
    });
  }

  it('recovers from the readable Android copy when the browser copy is corrupt', async () => {
    phone.native = true;
    window.localStorage.setItem(LEARNING_STORAGE_KEY, 'not json');
    phone.data.set(
      LEARNING_STORAGE_KEY,
      JSON.stringify(storeWith(['rc-1', 'rc-2'])),
    );
    render(<App />);
    await settle();
    expect(localCards()).toEqual(['rc-1', 'rc-2']);
    expect(phoneCards()).toEqual(['rc-1', 'rc-2']);
    expect([...phone.data.values()]).toContain('not json');
  });

  it('keeps the original when only some records are unreadable', async () => {
    const store = storeWith(['rc-1', 'rc-2']);
    const raw = JSON.stringify({
      ...store,
      cards: { ...store.cards, 'rc-2': { cardId: 'rc-2' } },
    });
    window.localStorage.setItem(LEARNING_STORAGE_KEY, raw);
    render(<App />);
    await settle();
    expect(localCards()).toEqual(['rc-1']);
    expect(localValues()).toContain(raw);
    expect(screen.getByText(/untouched copy/i)).toBeInTheDocument();
  });

  it('writes nothing over the original if the copy cannot be made', async () => {
    phone.native = true;
    phone.failWritesTo = 'parallax.learning.copy';
    phone.data.set(LEARNING_STORAGE_KEY, 'not json');
    render(<App />);
    await settle();
    fireEvent.click(screen.getByRole('tab', { name: /^Learn/i }));
    await settle();
    expect(phone.data.get(LEARNING_STORAGE_KEY)).toBe('not json');
    expect(screen.getByText(/not being saved/i)).toBeInTheDocument();
  });
});

describe('Nothing is saved until native storage has loaded', () => {
  it('waits for a slow read, then keeps both old cards and new activity', async () => {
    phone.native = true;
    phone.data.set(LEARNING_STORAGE_KEY, JSON.stringify(storeWith(['rc-1'])));
    let finishRead = () => {};
    phone.gate = new Promise<void>((resolve) => {
      finishRead = resolve;
    });

    render(<App />);
    await settle();
    fireEvent.click(screen.getByRole('tab', { name: /^Learn/i }));
    await settle();
    expect(phone.writes).toEqual([]);
    expect(window.localStorage.getItem(LEARNING_STORAGE_KEY)).toBeNull();

    finishRead();
    await settle();
    expect(phoneCards()).toEqual(['rc-1']);
    const events = parseLearningStoreJson(
      phone.data.get(LEARNING_STORAGE_KEY) ?? '',
    )?.activityLog.map((e) => e.type);
    expect(events).toEqual(['recall_rated', 'mode_switched']);
  });

  it('never writes if native storage fails to open, and says so', async () => {
    phone.native = true;
    phone.failReads = true;
    const raw = JSON.stringify(storeWith(['rc-1']));
    phone.data.set(LEARNING_STORAGE_KEY, raw);
    render(<App />);
    await settle();
    fireEvent.click(screen.getByRole('tab', { name: /^Learn/i }));
    await settle();
    expect(phone.data.get(LEARNING_STORAGE_KEY)).toBe(raw);
    expect(phone.writes).toEqual([]);
    expect(screen.getByText(/not being saved/i)).toBeInTheDocument();
  });

  it('says so when a save fails', async () => {
    phone.native = true;
    phone.failWritesTo = LEARNING_STORAGE_KEY;
    render(<App />);
    await settle();
    expect(screen.getByText(/could not be saved/i)).toBeInTheDocument();
  });
});

describe('Restoring a backup', () => {
  const current = storeWith(['now-1', 'now-2']);
  const backup = JSON.stringify(storeWith(['old-1']));

  beforeEach(() => {
    window.localStorage.setItem(LEARNING_STORAGE_KEY, JSON.stringify(current));
  });

  it('shows what will be replaced and changes nothing until confirmed', async () => {
    render(<App />);
    await settle();
    await chooseBackup(backup);
    expect(localCards()).toEqual(['now-1', 'now-2']);
    expect(
      screen.getByRole('row', { name: /Recall cards 2 1/i }),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /^Cancel/i }));
    await settle();
    expect(localCards()).toEqual(['now-1', 'now-2']);
  });

  it('keeps an automatic copy that can itself be restored', async () => {
    render(<App />);
    await settle();
    await chooseBackup(backup);
    fireEvent.click(
      screen.getByRole('button', { name: /Replace my learning data/i }),
    );
    await waitFor(() => {
      expect(localCards()).toEqual(['old-1']);
    });
    await settle();

    fireEvent.click(screen.getByRole('button', { name: /^Restore copy/i }));
    await settle();
    fireEvent.click(
      screen.getByRole('button', { name: /Replace my learning data/i }),
    );
    await waitFor(() => {
      expect(localCards()).toEqual(['now-1', 'now-2']);
    });
  });

  it('refuses to replace data if the automatic copy cannot be made', async () => {
    phone.native = true;
    phone.failWritesTo = 'parallax.learning.copy';
    phone.data.set(LEARNING_STORAGE_KEY, JSON.stringify(current));
    render(<App />);
    await settle();
    await chooseBackup(backup);
    fireEvent.click(
      screen.getByRole('button', { name: /Replace my learning data/i }),
    );
    await settle();
    expect(phoneCards()).toEqual(['now-1', 'now-2']);
    expect(screen.getByText(/nothing was changed/i)).toBeInTheDocument();
  });

  it('restores everything from a saved backup file on a fresh install', async () => {
    let full = markModuleCompleted(current, {
      moduleId: 'why-empires-overstretch',
      pillarId: 'history-power',
      durationSec: 90,
      explainersTapped: 1,
      now: new Date('2026-12-21T08:00:00Z'),
    });
    full = setRecallCardArchived(full, 'now-1', true);
    window.localStorage.setItem(LEARNING_STORAGE_KEY, JSON.stringify(full));
    const save = vi.mocked(saveBackupFile).mockResolvedValue(true);

    const firstPhone = render(<App />);
    await settle();
    fireEvent.click(screen.getByRole('button', { name: /Open settings/i }));
    fireEvent.click(screen.getByRole('button', { name: /Save backup file/i }));
    await settle();
    const backupFile = save.mock.calls[0]?.[1] ?? '';
    firstPhone.unmount();
    window.localStorage.clear();

    render(<App />);
    await settle();
    await chooseBackup(backupFile);
    fireEvent.click(
      screen.getByRole('button', { name: /Replace my learning data/i }),
    );
    await settle();
    const restored = parseLearningStoreJson(
      window.localStorage.getItem(LEARNING_STORAGE_KEY) ?? '',
    );
    // Only the save time may differ
    expect({ ...restored, updatedAt: '' }).toEqual({ ...full, updatedAt: '' });
  });

  it('does not claim success when saving the file is cancelled', async () => {
    vi.mocked(saveBackupFile).mockResolvedValue(false);
    render(<App />);
    await settle();
    fireEvent.click(screen.getByRole('button', { name: /Open settings/i }));
    fireEvent.click(screen.getByRole('button', { name: /Save backup file/i }));
    await settle();
    expect(screen.getByText(/No file saved/i)).toBeInTheDocument();
  });

  it('explains that a newer backup needs a newer app', async () => {
    render(<App />);
    await settle();
    await chooseBackup(newerVersion(current));
    expect(screen.getByText(/newer version of Parallax/i)).toBeInTheDocument();
    expect(localCards()).toEqual(['now-1', 'now-2']);
  });
});

describe('Versioned migration path', () => {
  it('runs each step in order and keeps the data', () => {
    const migrated = migrateLearningData({ version: 1, cards: 'kept' }, 1, 3, {
      1: (data) => ({ ...data, steps: ['1→2'] }),
      2: (data) => ({ ...data, steps: [...(data['steps'] as string[]), '2→3'] }),
    });
    expect(migrated).toEqual({
      version: 3,
      cards: 'kept',
      steps: ['1→2', '2→3'],
    });
  });

  it('refuses to guess when a step is missing', () => {
    expect(migrateLearningData({ version: 1 }, 1, 2, {})).toBeNull();
  });
});
