import fs from 'node:fs';
import path from 'node:path';
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import {
  buildLearningExportJson,
  createEmptyLearningStore,
  getDueRecallSummary,
  LEARNING_STORAGE_KEY,
  parseLearningStoreJson,
  rateRecallCard,
  setRecallCardArchived,
  type RecallCardMeta,
} from '../lib/learning';

const REPO_ROOT = path.resolve(__dirname, '../../..');
const FIXTURES_DIR = path.resolve(__dirname, './fixtures');
const MODULES_DIR = path.join(REPO_ROOT, 'data/modules');

const INDEX_JSON = JSON.stringify({
  schema_version: '1.0',
  updated_at: '2026-12-08T05:30:00Z',
  latest_date: '2026-12-08',
  editions: [
    {
      date: '2026-12-08',
      summary: 'Test summary',
      deck_count: 9,
      core_count: 3,
    },
  ],
});
const EDITION_DEC_08 = fs.readFileSync(
  path.join(FIXTURES_DIR, '2026-12-08.json'),
  'utf-8',
);
const MODULES_MANIFEST = fs.readFileSync(
  path.join(MODULES_DIR, 'manifest.json'),
  'utf-8',
);
const EMPIRES_MODULE = fs.readFileSync(
  path.join(MODULES_DIR, 'why-empires-overstretch.json'),
  'utf-8',
);

const SAMPLE_CARD: RecallCardMeta = {
  cardId: 'rc-empires-overstretch-1',
  moduleId: 'why-empires-overstretch',
  moduleTitle: 'Why Empires Overstretch',
  pillarId: 'history-power',
  question: "What is Paul Kennedy's concept of 'imperial overstretch'?",
  answer:
    'When external commitments outgrow the domestic economic engine sustaining them.',
};

describe('Client-Side ts-fsrs Engine & Portable Activity Telemetry', () => {
  it('separates Easy vs Hard vs Again intervals and logs FSRS review telemetry', () => {
    const day0 = new Date('2026-12-29T08:00:00Z');
    const empty = createEmptyLearningStore(day0);

    const againRes = rateRecallCard(empty, SAMPLE_CARD, 'Again', {
      source: 'module',
      thinkingMs: 4200,
      now: day0,
    });
    const hardRes = rateRecallCard(empty, SAMPLE_CARD, 'Hard', {
      source: 'module',
      thinkingMs: 3100,
      now: day0,
    });
    const goodRes = rateRecallCard(empty, SAMPLE_CARD, 'Good', {
      source: 'module',
      thinkingMs: 1800,
      now: day0,
    });
    const easyRes = rateRecallCard(empty, SAMPLE_CARD, 'Easy', {
      source: 'module',
      thinkingMs: 900,
      now: day0,
    });

    const againDue = Date.parse(againRes.nextDueAt);
    const hardDue = Date.parse(hardRes.nextDueAt);
    const goodDue = Date.parse(goodRes.nextDueAt);
    const easyDue = Date.parse(easyRes.nextDueAt);

    // Easy schedules strictly further out than Good > Hard > Again
    expect(againDue).toBeLessThan(hardDue);
    expect(hardDue).toBeLessThan(goodDue);
    expect(goodDue).toBeLessThan(easyDue);

    // Easy on Day 0 jumps multiple days ahead (>= 5 days), while Again returns within 1 day
    expect(againDue - day0.getTime()).toBeLessThanOrEqual(
      24 * 60 * 60 * 1000,
    );
    expect(easyDue - day0.getTime()).toBeGreaterThanOrEqual(
      5 * 24 * 60 * 60 * 1000,
    );

    const lastEvent = easyRes.nextStore.activityLog[0];
    expect(lastEvent?.type).toBe('recall_rated');
    if (lastEvent?.type === 'recall_rated') {
      expect(lastEvent.rating).toBe('Easy');
      expect(lastEvent.thinkingMs).toBe(900);
      expect(lastEvent.stability).toBeGreaterThan(0);
    }
  });

  it('caps due review sessions at 5 cards, supports archiving, and round-trips Export/Import JSON', () => {
    const day0 = new Date('2026-12-29T08:00:00Z');
    let store = createEmptyLearningStore(day0);

    for (let i = 1; i <= 7; i += 1) {
      const res = rateRecallCard(
        store,
        {
          ...SAMPLE_CARD,
          cardId: `rc-batch-${String(i)}`,
        },
        'Good',
        { source: 'module', now: day0 },
      );
      store = res.nextStore;
    }

    // Advance 30 days so all 7 cards become due
    const day30 = new Date('2027-01-28T08:00:00Z');
    const dueBeforeArchive = getDueRecallSummary(store, day30);
    expect(dueBeforeArchive.totalDueCount).toBe(7);
    expect(dueBeforeArchive.sessionQueue.length).toBe(5);

    // Archive 1 card permanently
    store = setRecallCardArchived(store, 'rc-batch-1', true, day30);
    const dueAfterArchive = getDueRecallSummary(store, day30);
    expect(dueAfterArchive.totalDueCount).toBe(6);
    expect(dueAfterArchive.archivedCardCount).toBe(1);

    // Export wrapped bundle with telemetry summary and restore cleanly
    const exportedJson = buildLearningExportJson(store, day30);
    const restored = parseLearningStoreJson(exportedJson);
    expect(restored).not.toBeNull();
    expect(Object.keys(restored?.cards ?? {}).length).toBe(7);
    expect(restored?.cards['rc-batch-1']?.archived).toBe(true);
    expect(restored?.activityLog.length).toBe(8);
  });
});

describe('Parallax v2.0 Learn Mode & Module/Recall UI Flow', () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
      let url = '';
      if (typeof input === 'string') {
        url = input;
      } else if (input instanceof URL) {
        url = input.toString();
      } else {
        url = input.url;
      }
      if (url.endsWith('editions/index.json')) {
        return Promise.resolve(new Response(INDEX_JSON, { status: 200 }));
      }
      if (url.endsWith('2026-12-08.json')) {
        return Promise.resolve(new Response(EDITION_DEC_08, { status: 200 }));
      }
      if (url.endsWith('modules/manifest.json')) {
        return Promise.resolve(new Response(MODULES_MANIFEST, { status: 200 }));
      }
      if (url.endsWith('why-empires-overstretch.json')) {
        return Promise.resolve(new Response(EMPIRES_MODULE, { status: 200 }));
      }
      return Promise.resolve(new Response('Not found', { status: 404 }));
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('switches to Learn, reads a module with Tap-to-Explain, schedules FSRS recall checks, and logs activity', async () => {
    render(<App />);

    await screen.findByText(/Romania and Littoral Allies Link Coastal Radar/i);

    // 1. Switch from Briefing to Learn
    fireEvent.click(screen.getByRole('tab', { name: /^Learn/i }));
    const moduleBtn = await screen.findByRole('button', {
      name: /Open module: Why Empires Overstretch/i,
    });
    expect(moduleBtn).toBeInTheDocument();

    // 2. Open module and test inline Tap-to-Explain
    fireEvent.click(moduleBtn);
    expect(
      await screen.findByText(/Winning is cheap\. Keeping is expensive\./i),
    ).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole('button', { name: /Explain imperial overstretch/i }),
    );
    expect(screen.getByText('Grand Strategy')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Close explainer/i }));

    // 3. Step through Cards 2 -> 3 -> 4 -> Recall Check 1
    fireEvent.click(screen.getByRole('button', { name: /Next Card \(2\/4\)/i }));
    fireEvent.click(screen.getByRole('button', { name: /Next Card \(3\/4\)/i }));
    fireEvent.click(screen.getByRole('button', { name: /Next Card \(4\/4\)/i }));
    fireEvent.click(screen.getByRole('button', { name: /Start Recall Check/i }));

    // 4. Reveal & rate Recall Question 1 (Good) and Question 2 (Easy)
    expect(screen.getByText(/Active Recall · 1 of 2/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Reveal Answer/i }));
    fireEvent.click(screen.getByRole('button', { name: /^Good/i }));
    fireEvent.click(
      screen.getByRole('button', { name: /Next Recall Question/i }),
    );

    expect(screen.getByText(/Active Recall · 2 of 2/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Reveal Answer/i }));
    fireEvent.click(screen.getByRole('button', { name: /^Easy/i }));
    fireEvent.click(screen.getByRole('button', { name: /Module Complete/i }));

    // 5. Module now marked Learned with 2 cards tracked in FSRS and activity persisted
    expect(await screen.findByText(/✓ Learned/i)).toBeInTheDocument();
    expect(screen.getAllByText(/2 in FSRS/i).length).toBeGreaterThanOrEqual(1);

    const savedRaw = window.localStorage.getItem(LEARNING_STORAGE_KEY);
    expect(savedRaw).not.toBeNull();
    const saved = parseLearningStoreJson(savedRaw ?? '');
    expect(Object.keys(saved?.cards ?? {}).length).toBe(2);
    expect(saved?.completedModules['why-empires-overstretch']?.readCount).toBe(
      1,
    );
    const eventTypes = (saved?.activityLog ?? []).map((e) => e.type);
    expect(eventTypes).toContain('mode_switched');
    expect(eventTypes).toContain('module_opened');
    expect(eventTypes).toContain('module_explainer_tapped');
    expect(eventTypes).toContain('recall_rated');
    expect(eventTypes).toContain('module_completed');
  });
});
