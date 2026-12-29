/**
 * Client-side FSRS Spaced Repetition & Durable Activity Telemetry (`parallax.learning.v1`).
 *
 * - Runs `open-spaced-repetition/ts-fsrs` (FSRS-6 model) 100% locally on-device.
 * - Dual-writes to `localStorage` (0ms synchronous cold-boot) and `@capacitor/preferences`
 *   (durable Android `SharedPreferences` surviving WebView cache evictions).
 * - Maintains a bounded 2,000-event activity journal + portable JSON backup/export
 *   for offline curriculum and pacing review at $0.00/month.
 */

import { Preferences } from '@capacitor/preferences';
import {
  dateChrono,
  defaultRelearningSteps,
  defineScheduler,
  Rating,
  schedulerDesiredRetentionMiddleware,
  schedulerLearningStepsMiddleware,
  schedulerMaximumIntervalMiddleware,
  schedulerMonotonicIntervalMiddleware,
  schedulerScheduledDaysMiddleware,
  schedulerStatsMiddleware,
  State,
  type Grade,
} from 'ts-fsrs';
import {
  FSRS6_DEFAULT_WEIGHTS,
  FSRS6Model,
} from 'ts-fsrs/models/fsrs-6';
import { isPillarId, type PillarId } from '../types/modules';
import { isNativeCapacitorRuntime } from './api';

export const LEARNING_STORAGE_KEY = 'parallax.learning.v1';
export const MAX_ACTIVITY_LOG_EVENTS = 2000;
export const REVIEW_SESSION_CAP = 5;

export type AppMode = 'briefing' | 'learn';
export type RecallRatingLabel = 'Again' | 'Hard' | 'Good' | 'Easy';

export const RECALL_RATINGS: readonly RecallRatingLabel[] = [
  'Again',
  'Hard',
  'Good',
  'Easy',
] as const;

const RATING_TO_GRADE: Record<RecallRatingLabel, Grade> = {
  Again: Rating.Again,
  Hard: Rating.Hard,
  Good: Rating.Good,
  Easy: Rating.Easy,
};

const GRADE_TO_RATING: Record<Grade, RecallRatingLabel> = {
  [Rating.Again]: 'Again',
  [Rating.Hard]: 'Hard',
  [Rating.Good]: 'Good',
  [Rating.Easy]: 'Easy',
};

// Build synchronous FSRS-6 scheduler tuned for commute microlearning:
// - `Again` re-queues in 10 minutes (same-day reinforcement).
// - `Hard / Good / Easy` use `allowModelOverride: true` so solid recall jumps
//   directly to multi-day FSRS intervals instead of trapping the reader in a 10m loop.
const LEARNING_STEPS = ['10m'] as const;
const RELEARNING_STEPS = defaultRelearningSteps;

const fsrsDefinition = defineScheduler({
  model: FSRS6Model,
  chrono: dateChrono,
})
  .use(schedulerDesiredRetentionMiddleware)
  .use(schedulerStatsMiddleware)
  .use(schedulerScheduledDaysMiddleware)
  .use(schedulerLearningStepsMiddleware)
  .use(schedulerMaximumIntervalMiddleware)
  .use(schedulerMonotonicIntervalMiddleware);

const fsrsScheduler = fsrsDefinition.create({
  config: {
    fractionalDays: false,
    weights: [...FSRS6_DEFAULT_WEIGHTS],
    enableShortTerm: true,
    numRelearningSteps: RELEARNING_STEPS.length,
    desiredRetention: 0.9,
    learningSteps: [...LEARNING_STEPS],
    relearningSteps: [...RELEARNING_STEPS],
    graduatingInterval: 1,
    allowModelOverride: true,
    maximumInterval: 365,
    clearStatsOnForget: false,
  },
});

type RuntimeFsrsCard = ReturnType<typeof fsrsScheduler.newCard>;

export interface SerializedFsrsCard {
  state: State;
  dueAt: string;
  lastReviewAt: string | null;
  stability: number;
  difficulty: number;
  reps: number;
  lapses: number;
  scheduledDays: number;
  learningStep: number;
}

export interface StoredRecallCard {
  cardId: string;
  moduleId: string;
  moduleTitle: string;
  pillarId: PillarId;
  question: string;
  answer: string;
  archived: boolean;
  fsrs: SerializedFsrsCard;
}

export interface ModuleCompletionRecord {
  completedAt: string;
  readCount: number;
  lastDurationSec: number;
}

export type LearningActivityEvent =
  | {
      type: 'mode_switched';
      at: string;
      toMode: AppMode;
      dueCount: number;
    }
  | {
      type: 'briefing_deck_completed';
      at: string;
      trackId: string;
      deckId: string;
      editionDate: string;
    }
  | {
      type: 'module_opened';
      at: string;
      moduleId: string;
      pillarId: PillarId;
    }
  | {
      type: 'module_explainer_tapped';
      at: string;
      moduleId: string;
      termId: string;
    }
  | {
      type: 'module_completed';
      at: string;
      moduleId: string;
      pillarId: PillarId;
      durationSec: number;
      explainersTapped: number;
    }
  | {
      type: 'recall_rated';
      at: string;
      cardId: string;
      moduleId: string;
      pillarId: PillarId;
      source: 'module' | 'review_queue';
      rating: RecallRatingLabel;
      thinkingMs: number;
      prevState: number;
      nextState: number;
      nextDueAt: string;
      scheduledDays: number;
      stability: number;
      difficulty: number;
      reps: number;
      lapses: number;
    }
  | {
      type: 'recall_reread_tapped';
      at: string;
      cardId: string;
      moduleId: string;
    }
  | {
      type: 'card_archived';
      at: string;
      cardId: string;
      moduleId: string;
      archived: boolean;
    };

export interface ParallaxLearningStore {
  version: 1;
  updatedAt: string;
  completedModules: Record<string, ModuleCompletionRecord>;
  cards: Record<string, StoredRecallCard>;
  activityLog: LearningActivityEvent[];
}

export interface RatingPreview {
  rating: RecallRatingLabel;
  label: string;
  dueAt: string;
  scheduledDays: number;
}

export interface DueRecallSummary {
  sessionQueue: StoredRecallCard[];
  totalDueCount: number;
  activeCardCount: number;
  archivedCardCount: number;
  nextUpcomingDueAt: string | null;
}

export function createEmptyLearningStore(
  now: Date = new Date(),
): ParallaxLearningStore {
  return {
    version: 1,
    updatedAt: now.toISOString(),
    completedModules: {},
    cards: {},
    activityLog: [],
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isValidIsoTimestamp(value: unknown): value is string {
  return typeof value === 'string' && !Number.isNaN(Date.parse(value));
}

function serializeFsrsCard(card: RuntimeFsrsCard): SerializedFsrsCard {
  return {
    state: card.state,
    dueAt: card.dueAt.toISOString(),
    lastReviewAt: card.lastReviewAt ? card.lastReviewAt.toISOString() : null,
    stability: Number(card.stability.toFixed(4)),
    difficulty: Number(card.difficulty.toFixed(4)),
    reps: card.reps,
    lapses: card.lapses,
    scheduledDays: card.scheduledDays,
    learningStep: card.learningStep,
  };
}

function deriveScheduleStatus(
  state: State,
): RuntimeFsrsCard['scheduleStatus'] {
  if (state === State.New) return 'new';
  if (state === State.Review) return 'review';
  return 'learning';
}

function deserializeFsrsCard(
  serialized: SerializedFsrsCard,
  now: Date,
): RuntimeFsrsCard {
  const dueMs = Date.parse(serialized.dueAt);
  const lastMs = serialized.lastReviewAt
    ? Date.parse(serialized.lastReviewAt)
    : Number.NaN;

  return {
    state: serialized.state,
    scheduleStatus: deriveScheduleStatus(serialized.state),
    dueAt: Number.isNaN(dueMs) ? now : new Date(dueMs),
    lastReviewAt: Number.isNaN(lastMs) ? null : new Date(lastMs),
    stability: serialized.stability,
    difficulty: serialized.difficulty,
    reps: serialized.reps,
    lapses: serialized.lapses,
    scheduledDays: serialized.scheduledDays,
    learningStep: serialized.learningStep,
  };
}

export function formatIntervalLabel(dueAt: Date, now: Date): string {
  const diffMs = Math.max(0, dueAt.getTime() - now.getTime());
  const diffMinutes = Math.round(diffMs / 60_000);
  if (diffMinutes < 60) {
    return `${String(Math.max(1, diffMinutes))}m`;
  }
  const diffHours = Math.round(diffMinutes / 60);
  if (diffHours < 24) {
    return `${String(diffHours)}h`;
  }
  const diffDays = Math.round(diffMs / 86_400_000);
  if (diffDays < 30) {
    return `${String(Math.max(1, diffDays))}d`;
  }
  const diffMonths = Math.round(diffDays / 30);
  if (diffMonths < 12) {
    return `${String(Math.max(1, diffMonths))}mo`;
  }
  const diffYears = (diffDays / 365).toFixed(1);
  return `${diffYears}y`;
}

export function formatRelativeDueText(dueIso: string, now: Date = new Date()): string {
  const dueMs = Date.parse(dueIso);
  if (Number.isNaN(dueMs)) return 'soon';
  const diffMs = dueMs - now.getTime();
  if (diffMs <= 0) return 'now';
  const diffHours = Math.round(diffMs / 3_600_000);
  if (diffHours < 1) {
    const mins = Math.max(1, Math.round(diffMs / 60_000));
    return `in ${String(mins)} min`;
  }
  if (diffHours < 24) {
    return `in ${String(diffHours)} hr`;
  }
  const diffDays = Math.max(1, Math.round(diffMs / 86_400_000));
  return diffDays === 1 ? 'tomorrow' : `in ${String(diffDays)} days`;
}

export function previewRecallRatings(
  existing: StoredRecallCard | undefined,
  now: Date = new Date(),
): Record<RecallRatingLabel, RatingPreview> {
  const card = existing
    ? deserializeFsrsCard(existing.fsrs, now)
    : fsrsScheduler.newCard({ now });

  const previews = {} as Record<RecallRatingLabel, RatingPreview>;
  for (const item of fsrsScheduler.preview({ card, now })) {
    const labelName = GRADE_TO_RATING[item.grade];
    previews[labelName] = {
      rating: labelName,
      label: formatIntervalLabel(item.card.dueAt, now),
      dueAt: item.card.dueAt.toISOString(),
      scheduledDays: item.card.scheduledDays,
    };
  }
  return previews;
}

export function appendActivityEvent(
  store: ParallaxLearningStore,
  event: LearningActivityEvent,
): ParallaxLearningStore {
  const nextLog = [...store.activityLog, event];
  const trimmed =
    nextLog.length > MAX_ACTIVITY_LOG_EVENTS
      ? nextLog.slice(nextLog.length - MAX_ACTIVITY_LOG_EVENTS)
      : nextLog;

  return {
    ...store,
    updatedAt: event.at,
    activityLog: trimmed,
  };
}

export interface RecallCardMeta {
  cardId: string;
  moduleId: string;
  moduleTitle: string;
  pillarId: PillarId;
  question: string;
  answer: string;
}

export function rateRecallCard(
  store: ParallaxLearningStore,
  meta: RecallCardMeta,
  ratingLabel: RecallRatingLabel,
  options: {
    source: 'module' | 'review_queue';
    thinkingMs?: number;
    now?: Date;
  },
): { nextStore: ParallaxLearningStore; scheduledLabel: string; nextDueAt: string } {
  const now = options.now ?? new Date();
  const existing = store.cards[meta.cardId];
  const runtimeCard = existing
    ? deserializeFsrsCard(existing.fsrs, now)
    : fsrsScheduler.newCard({ now });

  const prevState = runtimeCard.state;
  const grade = RATING_TO_GRADE[ratingLabel];
  const reviewed = fsrsScheduler.review({ card: runtimeCard, grade, now });
  const serialized = serializeFsrsCard(reviewed.card);

  const updatedCard: StoredRecallCard = {
    cardId: meta.cardId,
    moduleId: meta.moduleId,
    moduleTitle: meta.moduleTitle,
    pillarId: meta.pillarId,
    question: meta.question,
    answer: meta.answer,
    archived: false,
    fsrs: serialized,
  };

  const withCard: ParallaxLearningStore = {
    ...store,
    updatedAt: now.toISOString(),
    cards: {
      ...store.cards,
      [meta.cardId]: updatedCard,
    },
  };

  const nextStore = appendActivityEvent(withCard, {
    type: 'recall_rated',
    at: now.toISOString(),
    cardId: meta.cardId,
    moduleId: meta.moduleId,
    pillarId: meta.pillarId,
    source: options.source,
    rating: ratingLabel,
    thinkingMs: Math.max(0, Math.round(options.thinkingMs ?? 0)),
    prevState,
    nextState: serialized.state,
    nextDueAt: serialized.dueAt,
    scheduledDays: serialized.scheduledDays,
    stability: serialized.stability,
    difficulty: serialized.difficulty,
    reps: serialized.reps,
    lapses: serialized.lapses,
  });

  return {
    nextStore,
    scheduledLabel: formatIntervalLabel(reviewed.card.dueAt, now),
    nextDueAt: serialized.dueAt,
  };
}

export function markModuleCompleted(
  store: ParallaxLearningStore,
  params: {
    moduleId: string;
    pillarId: PillarId;
    durationSec: number;
    explainersTapped: number;
    now?: Date;
  },
): ParallaxLearningStore {
  const now = params.now ?? new Date();
  const prev = store.completedModules[params.moduleId];
  const withCompletion: ParallaxLearningStore = {
    ...store,
    updatedAt: now.toISOString(),
    completedModules: {
      ...store.completedModules,
      [params.moduleId]: {
        completedAt: now.toISOString(),
        readCount: (prev?.readCount ?? 0) + 1,
        lastDurationSec: Math.max(1, Math.round(params.durationSec)),
      },
    },
  };

  return appendActivityEvent(withCompletion, {
    type: 'module_completed',
    at: now.toISOString(),
    moduleId: params.moduleId,
    pillarId: params.pillarId,
    durationSec: Math.max(1, Math.round(params.durationSec)),
    explainersTapped: Math.max(0, params.explainersTapped),
  });
}

export function setRecallCardArchived(
  store: ParallaxLearningStore,
  cardId: string,
  archived: boolean,
  now: Date = new Date(),
): ParallaxLearningStore {
  const existing = store.cards[cardId];
  if (!existing) return store;

  const updated: ParallaxLearningStore = {
    ...store,
    updatedAt: now.toISOString(),
    cards: {
      ...store.cards,
      [cardId]: {
        ...existing,
        archived,
      },
    },
  };

  return appendActivityEvent(updated, {
    type: 'card_archived',
    at: now.toISOString(),
    cardId,
    moduleId: existing.moduleId,
    archived,
  });
}

export function getDueRecallSummary(
  store: ParallaxLearningStore,
  now: Date = new Date(),
  sessionLimit: number = REVIEW_SESSION_CAP,
): DueRecallSummary {
  const nowMs = now.getTime();
  const allCards = Object.values(store.cards);
  const activeCards = allCards.filter((c) => !c.archived);
  const archivedCardCount = allCards.length - activeCards.length;

  const dueCards: StoredRecallCard[] = [];
  let earliestFutureMs: number | null = null;
  let earliestFutureIso: string | null = null;

  for (const card of activeCards) {
    const dueMs = Date.parse(card.fsrs.dueAt);
    if (Number.isNaN(dueMs) || dueMs <= nowMs) {
      dueCards.push(card);
    } else if (earliestFutureMs === null || dueMs < earliestFutureMs) {
      earliestFutureMs = dueMs;
      earliestFutureIso = card.fsrs.dueAt;
    }
  }

  dueCards.sort(
    (a, b) => Date.parse(a.fsrs.dueAt) - Date.parse(b.fsrs.dueAt),
  );

  return {
    sessionQueue: dueCards.slice(0, Math.max(1, sessionLimit)),
    totalDueCount: dueCards.length,
    activeCardCount: activeCards.length,
    archivedCardCount,
    nextUpcomingDueAt: earliestFutureIso,
  };
}

// --- Parsing, Durable Persistence & Portable JSON Backup/Telemetry ---

function parseStoredRecallCard(raw: unknown): StoredRecallCard | null {
  if (!isRecord(raw)) return null;
  if (
    typeof raw['cardId'] !== 'string' ||
    typeof raw['moduleId'] !== 'string' ||
    typeof raw['moduleTitle'] !== 'string' ||
    !isPillarId(raw['pillarId']) ||
    typeof raw['question'] !== 'string' ||
    typeof raw['answer'] !== 'string'
  ) {
    return null;
  }

  const fsrsRaw = raw['fsrs'];
  if (!isRecord(fsrsRaw)) return null;
  if (
    typeof fsrsRaw['state'] !== 'number' ||
    !isValidIsoTimestamp(fsrsRaw['dueAt']) ||
    (fsrsRaw['lastReviewAt'] !== null &&
      !isValidIsoTimestamp(fsrsRaw['lastReviewAt'])) ||
    typeof fsrsRaw['stability'] !== 'number' ||
    typeof fsrsRaw['difficulty'] !== 'number' ||
    typeof fsrsRaw['reps'] !== 'number' ||
    typeof fsrsRaw['lapses'] !== 'number' ||
    typeof fsrsRaw['scheduledDays'] !== 'number'
  ) {
    return null;
  }

  return {
    cardId: raw['cardId'],
    moduleId: raw['moduleId'],
    moduleTitle: raw['moduleTitle'],
    pillarId: raw['pillarId'],
    question: raw['question'],
    answer: raw['answer'],
    archived: Boolean(raw['archived']),
    fsrs: {
      state: fsrsRaw['state'] as State,
      dueAt: fsrsRaw['dueAt'],
      lastReviewAt: fsrsRaw['lastReviewAt'],
      stability: fsrsRaw['stability'],
      difficulty: fsrsRaw['difficulty'],
      reps: fsrsRaw['reps'],
      lapses: fsrsRaw['lapses'],
      scheduledDays: fsrsRaw['scheduledDays'],
      learningStep:
        typeof fsrsRaw['learningStep'] === 'number'
          ? fsrsRaw['learningStep']
          : 0,
    },
  };
}

export function parseLearningStoreJson(
  rawJson: string,
): ParallaxLearningStore | null {
  try {
    const parsed: unknown = JSON.parse(rawJson);
    if (!isRecord(parsed)) return null;

    // Support both raw ParallaxLearningStore and wrapped ExportBundle (`store` field)
    const candidate = isRecord(parsed['store']) ? parsed['store'] : parsed;
    if (candidate['version'] !== 1) return null;

    const updatedAt = isValidIsoTimestamp(candidate['updatedAt'])
      ? candidate['updatedAt']
      : new Date().toISOString();

    const completedModules: Record<string, ModuleCompletionRecord> = {};
    if (isRecord(candidate['completedModules'])) {
      for (const [modId, rec] of Object.entries(candidate['completedModules'])) {
        if (
          isRecord(rec) &&
          isValidIsoTimestamp(rec['completedAt']) &&
          typeof rec['readCount'] === 'number' &&
          typeof rec['lastDurationSec'] === 'number'
        ) {
          completedModules[modId] = {
            completedAt: rec['completedAt'],
            readCount: rec['readCount'],
            lastDurationSec: rec['lastDurationSec'],
          };
        }
      }
    }

    const cards: Record<string, StoredRecallCard> = {};
    if (isRecord(candidate['cards'])) {
      for (const [id, rawCard] of Object.entries(candidate['cards'])) {
        const validCard = parseStoredRecallCard(rawCard);
        if (validCard) {
          cards[id] = validCard;
        }
      }
    }

    const activityLog: LearningActivityEvent[] = [];
    if (Array.isArray(candidate['activityLog'])) {
      for (const item of candidate['activityLog']) {
        if (
          isRecord(item) &&
          typeof item['type'] === 'string' &&
          isValidIsoTimestamp(item['at'])
        ) {
          activityLog.push(item as unknown as LearningActivityEvent);
        }
      }
    }

    return {
      version: 1,
      updatedAt,
      completedModules,
      cards,
      activityLog: activityLog.slice(-MAX_ACTIVITY_LOG_EVENTS),
    };
  } catch {
    return null;
  }
}

export function loadLearningStore(): ParallaxLearningStore {
  if (typeof window === 'undefined') return createEmptyLearningStore();
  try {
    const raw = window.localStorage.getItem(LEARNING_STORAGE_KEY);
    if (!raw) return createEmptyLearningStore();
    return parseLearningStoreJson(raw) ?? createEmptyLearningStore();
  } catch {
    return createEmptyLearningStore();
  }
}

export function saveLearningStore(store: ParallaxLearningStore): void {
  const serialized = JSON.stringify(store);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(LEARNING_STORAGE_KEY, serialized);
    } catch {
      // Ignore WebView localStorage quota warnings
    }
  }
  if (isNativeCapacitorRuntime()) {
    void Preferences.set({
      key: LEARNING_STORAGE_KEY,
      value: serialized,
    }).catch(() => {});
  }
}

export async function hydrateLearningStoreFromPreferences(
  current: ParallaxLearningStore,
): Promise<ParallaxLearningStore | null> {
  if (!isNativeCapacitorRuntime()) return null;
  try {
    const { value } = await Preferences.get({ key: LEARNING_STORAGE_KEY });
    if (!value) {
      // Seed native SharedPreferences if localStorage already has records
      if (
        Object.keys(current.cards).length > 0 ||
        current.activityLog.length > 0
      ) {
        await Preferences.set({
          key: LEARNING_STORAGE_KEY,
          value: JSON.stringify(current),
        });
      }
      return null;
    }

    const fromNative = parseLearningStoreJson(value);
    if (!fromNative) return null;

    const currentHasData =
      Object.keys(current.cards).length > 0 ||
      Object.keys(current.completedModules).length > 0 ||
      current.activityLog.length > 0;

    // Restore from native SharedPreferences if localStorage was empty/evicted
    // or if native preferences has a newer timestamp
    if (
      !currentHasData ||
      Date.parse(fromNative.updatedAt) > Date.parse(current.updatedAt)
    ) {
      if (typeof window !== 'undefined') {
        window.localStorage.setItem(
          LEARNING_STORAGE_KEY,
          JSON.stringify(fromNative),
        );
      }
      return fromNative;
    }
    return null;
  } catch {
    return null;
  }
}

export interface LearningExportBundle {
  schema: 'parallax.learning.export.v1';
  exportedAt: string;
  summary: {
    completedModulesCount: number;
    trackedRecallCardsCount: number;
    archivedCardsCount: number;
    totalReviewsLogged: number;
    briefingDecksLogged: number;
    ratingBreakdown: Record<RecallRatingLabel, number>;
    activityEventsCount: number;
  };
  store: ParallaxLearningStore;
}

export function buildLearningExportJson(
  store: ParallaxLearningStore,
  now: Date = new Date(),
): string {
  const ratingBreakdown: Record<RecallRatingLabel, number> = {
    Again: 0,
    Hard: 0,
    Good: 0,
    Easy: 0,
  };
  let totalReviewsLogged = 0;
  let briefingDecksLogged = 0;

  for (const ev of store.activityLog) {
    if (ev.type === 'recall_rated') {
      totalReviewsLogged += 1;
      ratingBreakdown[ev.rating] += 1;
    } else if (ev.type === 'briefing_deck_completed') {
      briefingDecksLogged += 1;
    }
  }

  const allCards = Object.values(store.cards);
  const bundle: LearningExportBundle = {
    schema: 'parallax.learning.export.v1',
    exportedAt: now.toISOString(),
    summary: {
      completedModulesCount: Object.keys(store.completedModules).length,
      trackedRecallCardsCount: allCards.length,
      archivedCardsCount: allCards.filter((c) => c.archived).length,
      totalReviewsLogged,
      briefingDecksLogged,
      ratingBreakdown,
      activityEventsCount: store.activityLog.length,
    },
    store,
  };

  return JSON.stringify(bundle, null, 2);
}
