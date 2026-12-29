import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { App as CapApp } from '@capacitor/app';
import { SystemBars, SystemBarsStyle } from '@capacitor/core';
import {
  fetchDailyEdition,
  fetchEditionIndex,
  fetchMicrolearningModule,
  fetchModulesManifest,
  formatEditionDateLong,
  formatEditionDateShort,
  formatGeneratedAt,
  pickEditionDate,
  prefetchNextEdition,
  isNativeCapacitorRuntime,
} from './lib/api';
import {
  appendActivityEvent,
  getDueRecallSummary,
  markModuleCompleted,
  rateRecallCard,
  setRecallCardArchived,
  type AppMode,
  type ParallaxLearningStore,
  type RecallCardMeta,
  type RecallRatingLabel,
  type StoredRecallCard,
} from './lib/learning';
import {
  keepLearningCopy,
  openLearningStore,
  peekLearningStore,
  saveLearningStore,
  STILL_LOADING_NOTICE,
  type LearningStorageStatus,
} from './lib/learningStorage';
import {
  loadLocalState,
  saveLocalState,
  type AccentTheme,
  type ParallaxLocalState,
  type SurfaceTheme,
  type TextSize,
} from './lib/storage';
import { getSurfaceMeta } from './lib/theme';
import { stripInlineTokens } from './lib/tokens';
import type {
  DailyEdition,
  EditionIndex,
  InlineExplainer,
  StoryDeck,
  StoryThread,
  TrackId,
} from './types/edition';
import { isSingleSource } from './types/edition';
import type {
  MicrolearningModule,
  ModuleManifestEntry,
  ModulesManifest,
} from './types/modules';
import { DeckReaderModal } from './components/DeckReaderModal';
import { EditionSwitcherSheet } from './components/EditionSwitcherSheet';
import { ExplainerSheet } from './components/ExplainerSheet';
import { LearnView } from './components/LearnView';
import { ModuleReaderModal } from './components/ModuleReaderModal';
import { RecallReviewModal } from './components/RecallReviewModal';
import { SettingsSheet } from './components/SettingsSheet';
import { SingleSourceLabel } from './components/SingleSourceLabel';
import { ThreadSheet } from './components/ThreadSheet';

const DOCK_TRACK_LABELS: Record<TrackId, string> = {
  'core-geopolitics': 'Core · IR',
  'enterprise-ai': 'Enterprise AI',
  'uk-northwest-money': 'UK & Money',
  'macro-energy-climate': 'Macro & Energy',
  'frontier-science': 'Science 101',
  'pc-film-sff': 'PC & Sci-Fi',
};

interface ActiveThreadState {
  thread: StoryThread;
  headline: string;
  date: string;
}

type LearningUpdate = (prev: ParallaxLearningStore) => ParallaxLearningStore;

export function App() {
  const [localState, setLocalState] = useState<Required<ParallaxLocalState>>(
    () => loadLocalState(),
  );
  const [learningStore, setLearningStoreState] =
    useState<ParallaxLearningStore>(() => peekLearningStore());
  const [learningStatus, setLearningStatus] =
    useState<LearningStorageStatus>('loading');
  const [learningNotice, setLearningNotice] = useState<string | null>(null);
  // Changes made before storage has loaded, replayed onto the loaded data
  const pendingLearningUpdatesRef = useRef<LearningUpdate[] | null>([]);
  const setLearningStore = useCallback((update: LearningUpdate) => {
    pendingLearningUpdatesRef.current?.push(update);
    setLearningStoreState(update);
  }, []);
  const [mode, setMode] = useState<AppMode>('briefing');

  // Briefing states
  const [editionIndex, setEditionIndex] = useState<EditionIndex | null>(null);
  const [activeDate, setActiveDate] = useState<string>('');
  const [edition, setEdition] = useState<DailyEdition | null>(null);
  const [activeTrackId, setActiveTrackId] = useState<TrackId>(
    () => localState.defaultTrack,
  );
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  // Microlearning states
  const [modulesManifest, setModulesManifest] =
    useState<ModulesManifest | null>(null);
  const [modulesLoading, setModulesLoading] = useState<boolean>(false);
  const [modulesError, setModulesError] = useState<string | null>(null);
  const [openingModuleId, setOpeningModuleId] = useState<string | null>(null);
  const [activeModule, setActiveModule] = useState<MicrolearningModule | null>(
    null,
  );
  const [reviewSessionQueue, setReviewSessionQueue] = useState<
    StoredRecallCard[] | null
  >(null);

  const [isOffline, setIsOffline] = useState<boolean>(
    typeof navigator !== 'undefined' ? !navigator.onLine : false,
  );

  // Overlay states
  const [activeDeck, setActiveDeck] = useState<StoryDeck | null>(null);
  const [activeExplainer, setActiveExplainer] =
    useState<InlineExplainer | null>(null);
  const [activeThread, setActiveThread] = useState<ActiveThreadState | null>(
    null,
  );
  const [isSwitcherOpen, setIsSwitcherOpen] = useState<boolean>(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState<boolean>(false);
  const [isRefreshingIndex, setIsRefreshingIndex] = useState<boolean>(false);
  const lastIndexFetchMsRef = useRef<number>(0);

  const surfaceMeta = useMemo(
    () => getSurfaceMeta(localState.theme),
    [localState.theme],
  );

  const dueSummary = useMemo(
    () => getDueRecallSummary(learningStore),
    [learningStore],
  );

  // Open saved learning data. Nothing is written until this has finished.
  useEffect(() => {
    let cancelled = false;
    const slowTimer = window.setTimeout(() => {
      setLearningNotice(STILL_LOADING_NOTICE);
    }, 5000);
    void openLearningStore().then((opened) => {
      window.clearTimeout(slowTimer);
      if (cancelled) return;
      const pending = pendingLearningUpdatesRef.current ?? [];
      pendingLearningUpdatesRef.current = null;
      setLearningStoreState(
        pending.reduce((store, update) => update(store), opened.store),
      );
      setLearningNotice(opened.notice);
      setLearningStatus(opened.canSave ? 'ready' : 'blocked');
    });
    return () => {
      cancelled = true;
      window.clearTimeout(slowTimer);
    };
  }, []);

  // Persist learning data whenever it changes, once storage is safely open
  useEffect(() => {
    if (learningStatus !== 'ready') return;
    void saveLearningStore(learningStore).then((saved) => {
      if (!saved) {
        setLearningNotice(
          'Your latest learning progress could not be saved. Save a backup file from Settings, then restart Parallax.',
        );
      }
    });
  }, [learningStatus, learningStore]);

  // Sync reading surface + accent + text size + Android native system bars
  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute('data-theme', localState.theme);
    root.setAttribute('data-accent', localState.accent);
    root.setAttribute('data-text-size', localState.textSize);
    root.setAttribute(
      'data-color-scheme',
      surfaceMeta.isDark ? 'dark' : 'light',
    );

    const metaTheme = document.getElementById('meta-theme-color');
    if (metaTheme) {
      metaTheme.setAttribute('content', surfaceMeta.bgHex);
    }

    if (isNativeCapacitorRuntime()) {
      void SystemBars.setStyle({
        style: surfaceMeta.isDark
          ? SystemBarsStyle.Dark
          : SystemBarsStyle.Light,
      }).catch(() => {});
    }
    saveLocalState(localState);
  }, [localState, surfaceMeta]);

  // Network status indicator for offline rail commutes
  useEffect(() => {
    const onOnline = () => {
      setIsOffline(false);
    };
    const onOffline = () => {
      setIsOffline(true);
    };
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  // Android hardware/gesture Back button overlay dismissal stack
  useEffect(() => {
    if (!isNativeCapacitorRuntime()) return;
    let listenerHandle: { remove: () => Promise<void> } | null = null;
    let disposed = false;

    void CapApp.addListener('backButton', () => {
      if (activeExplainer) {
        setActiveExplainer(null);
      } else if (activeThread) {
        setActiveThread(null);
      } else if (isSettingsOpen) {
        setIsSettingsOpen(false);
      } else if (isSwitcherOpen) {
        setIsSwitcherOpen(false);
      } else if (activeDeck) {
        setActiveDeck(null);
      } else if (activeModule) {
        setActiveModule(null);
      } else if (reviewSessionQueue) {
        setReviewSessionQueue(null);
      } else if (mode === 'learn') {
        setMode('briefing');
      } else {
        void CapApp.exitApp();
      }
    }).then((handle) => {
      if (disposed) {
        void handle.remove();
      } else {
        listenerHandle = handle;
      }
    });

    return () => {
      disposed = true;
      if (listenerHandle) {
        void listenerHandle.remove();
      }
    };
  }, [
    activeDeck,
    activeExplainer,
    activeModule,
    activeThread,
    isSettingsOpen,
    isSwitcherOpen,
    mode,
    reviewSessionQueue,
  ]);

  const openDeck = useCallback((deck: StoryDeck) => {
    setActiveDeck(deck);
  }, []);

  // Initial briefing index load + quiet modules manifest prefetch
  useEffect(() => {
    let cancelled = false;
    async function init() {
      setLoading(true);
      setError(null);
      try {
        const idx = await fetchEditionIndex();
        if (cancelled) return;
        lastIndexFetchMsRef.current = Date.now();
        setEditionIndex(idx);

        const initialDate = pickEditionDate(idx, new Date());
        prefetchNextEdition(idx, initialDate);
        if (!initialDate) {
          setLoading(false);
          return;
        }
        setActiveDate(initialDate);
        setLocalState((prev) => ({
          ...loadLocalState(initialDate),
          theme: prev.theme,
          accent: prev.accent,
          textSize: prev.textSize,
          defaultTrack: prev.defaultTrack,
        }));
      } catch (err) {
        if (cancelled) return;
        setError(
          err instanceof Error ? err.message : 'Unable to load Parallax index.',
        );
        setLoading(false);
      }
    }

    void init();
    void fetchModulesManifest()
      .then((manifest) => {
        if (!cancelled) {
          setModulesManifest(manifest);
        }
      })
      .catch(() => {
        // Silent prefetch fallback; explicit error shown only if Learn tab fails to load
      });

    return () => {
      cancelled = true;
    };
  }, []);

  // Ensure modules manifest is loaded when switching to Learn mode
  useEffect(() => {
    if (mode !== 'learn' || modulesManifest) return;
    let cancelled = false;
    setModulesLoading(true);
    setModulesError(null);

    void fetchModulesManifest()
      .then((manifest) => {
        if (!cancelled) {
          setModulesManifest(manifest);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setModulesError(
            err instanceof Error
              ? err.message
              : 'Unable to load microlearning library.',
          );
        }
      })
      .finally(() => {
        if (!cancelled) {
          setModulesLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [mode, modulesManifest]);

  // On resume: move to a new day's edition, and check for newly made ones
  useEffect(() => {
    if (!isNativeCapacitorRuntime()) return;
    const REFRESH_INTERVAL_MS = 15 * 60 * 1000;
    let listenerHandle: { remove: () => Promise<void> } | null = null;
    let disposed = false;

    void CapApp.addListener('appStateChange', ({ isActive }) => {
      if (!isActive) return;
      const dueNow = editionIndex && pickEditionDate(editionIndex, new Date());
      if (dueNow && dueNow > activeDate) {
        setActiveDate(dueNow);
      }
      if (Date.now() - lastIndexFetchMsRef.current < REFRESH_INTERVAL_MS) {
        return;
      }
      void fetchEditionIndex()
        .then((idx) => {
          lastIndexFetchMsRef.current = Date.now();
          setEditionIndex(idx);
          const nextLatest = pickEditionDate(idx, new Date());
          prefetchNextEdition(idx, nextLatest);
          if (nextLatest && nextLatest > activeDate) {
            setActiveDate(nextLatest);
          }
        })
        .catch(() => {});
      void fetchModulesManifest()
        .then((manifest) => {
          setModulesManifest(manifest);
        })
        .catch(() => {});
    }).then((handle) => {
      if (disposed) {
        void handle.remove();
      } else {
        listenerHandle = handle;
      }
    });

    return () => {
      disposed = true;
      if (listenerHandle) {
        void listenerHandle.remove();
      }
    };
  }, [activeDate, editionIndex]);

  // Load selected daily edition payload
  useEffect(() => {
    if (!activeDate) return;
    let cancelled = false;

    async function loadEdition() {
      setLoading(true);
      setError(null);
      try {
        const loaded = await fetchDailyEdition(activeDate, (updated) => {
          if (!cancelled) {
            setEdition(updated);
          }
        });
        if (cancelled) return;
        setEdition(loaded);
      } catch (err) {
        if (cancelled) return;
        setError(
          err instanceof Error
            ? err.message
            : `Unable to load edition ${activeDate}.`,
        );
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }
    void loadEdition();
    return () => {
      cancelled = true;
    };
  }, [activeDate]);

  const switchMode = useCallback(
    (nextMode: AppMode) => {
      if (nextMode === mode) return;
      setMode(nextMode);
      setLearningStore((prev) =>
        appendActivityEvent(prev, {
          type: 'mode_switched',
          at: new Date().toISOString(),
          toMode: nextMode,
          dueCount: getDueRecallSummary(prev).totalDueCount,
        }),
      );
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    [mode, setLearningStore],
  );

  const setSurface = useCallback((nextSurface: SurfaceTheme) => {
    setLocalState((prev) => ({ ...prev, theme: nextSurface }));
  }, []);

  const setAccent = useCallback((nextAccent: AccentTheme) => {
    setLocalState((prev) => ({ ...prev, accent: nextAccent }));
  }, []);

  const setTextSize = useCallback((nextSize: TextSize) => {
    setLocalState((prev) => ({ ...prev, textSize: nextSize }));
  }, []);

  const setDefaultTrack = useCallback((nextTrack: TrackId) => {
    setLocalState((prev) => ({ ...prev, defaultTrack: nextTrack }));
  }, []);

  const resetTodayProgress = useCallback(() => {
    if (!activeDate) return;
    setLocalState((prev) => {
      const nextCompleted: Record<string, string> = {};
      for (const [deckId, dateStr] of Object.entries(prev.completedDecks)) {
        if (dateStr !== activeDate && !deckId.startsWith(`${activeDate}-`)) {
          nextCompleted[deckId] = dateStr;
        }
      }
      return { ...prev, completedDecks: nextCompleted };
    });
  }, [activeDate]);

  const resetAllProgress = useCallback(() => {
    setLocalState((prev) => ({ ...prev, completedDecks: {} }));
  }, []);

  const handleRefreshIndex = useCallback(() => {
    if (isRefreshingIndex) return;
    setIsRefreshingIndex(true);
    void fetchModulesManifest()
      .then((manifest) => {
        setModulesManifest(manifest);
      })
      .catch(() => {});
    void fetchEditionIndex()
      .then((idx) => {
        lastIndexFetchMsRef.current = Date.now();
        setEditionIndex(idx);
        const nextLatest = pickEditionDate(idx, new Date());
          prefetchNextEdition(idx, nextLatest);
        if (nextLatest && nextLatest > activeDate) {
          setActiveDate(nextLatest);
        }
      })
      .catch(() => {})
      .finally(() => {
        setIsRefreshingIndex(false);
      });
  }, [activeDate, isRefreshingIndex]);

  const markDeckCompleted = useCallback(
    (deckId: string) => {
      const completionDate =
        activeDate || new Date().toISOString().slice(0, 10);
      setLocalState((prev) => {
        if (prev.completedDecks[deckId]) return prev;
        return {
          ...prev,
          completedDecks: {
            ...prev.completedDecks,
            [deckId]: completionDate,
          },
        };
      });

      const matchingTrack =
        edition?.tracks.find((t) => t.decks.some((d) => d.id === deckId))?.id ??
        activeTrackId;

      setLearningStore((prev) =>
        appendActivityEvent(prev, {
          type: 'briefing_deck_completed',
          at: new Date().toISOString(),
          trackId: matchingTrack,
          deckId,
          editionDate: completionDate,
        }),
      );
    },
    [activeDate, activeTrackId, edition, setLearningStore],
  );

  // --- Microlearning & FSRS Handlers ---

  const openModuleById = useCallback(
    (moduleId: string, pillarFallback?: ModuleManifestEntry['pillar_id']) => {
      setOpeningModuleId(moduleId);
      setModulesError(null);
      void fetchMicrolearningModule(moduleId, (revalidated) => {
        setActiveModule((curr) =>
          curr && curr.id === revalidated.id ? revalidated : curr,
        );
      })
        .then((loaded) => {
          setActiveModule(loaded);
          setLearningStore((prev) =>
            appendActivityEvent(prev, {
              type: 'module_opened',
              at: new Date().toISOString(),
              moduleId: loaded.id,
              pillarId: pillarFallback ?? loaded.pillar_id,
            }),
          );
        })
        .catch((err: unknown) => {
          setModulesError(
            err instanceof Error
              ? err.message
              : `Unable to open module ${moduleId}.`,
          );
        })
        .finally(() => {
          setOpeningModuleId(null);
        });
    },
    [setLearningStore],
  );

  const handleOpenModuleEntry = useCallback(
    (entry: ModuleManifestEntry) => {
      if (entry.status !== 'available') return;
      openModuleById(entry.id, entry.pillar_id);
    },
    [openModuleById],
  );

  const handleRateModuleRecall = useCallback(
    (meta: RecallCardMeta, rating: RecallRatingLabel, thinkingMs: number) => {
      let labelOut = '';
      setLearningStore((prev) => {
        const res = rateRecallCard(prev, meta, rating, {
          source: 'module',
          thinkingMs,
        });
        labelOut = res.scheduledLabel;
        return res.nextStore;
      });
      return { scheduledLabel: labelOut || 'soon' };
    },
    [setLearningStore],
  );

  const handleRateQueueRecall = useCallback(
    (meta: RecallCardMeta, rating: RecallRatingLabel, thinkingMs: number) => {
      setLearningStore((prev) => {
        const res = rateRecallCard(prev, meta, rating, {
          source: 'review_queue',
          thinkingMs,
        });
        return res.nextStore;
      });
    },
    [setLearningStore],
  );

  const handleCompleteModule = useCallback(
    (
      completedMod: MicrolearningModule,
      durationSec: number,
      explainersTapped: number,
    ) => {
      setLearningStore((prev) =>
        markModuleCompleted(prev, {
          moduleId: completedMod.id,
          pillarId: completedMod.pillar_id,
          durationSec,
          explainersTapped,
        }),
      );
    },
    [setLearningStore],
  );

  const handleArchiveCard = useCallback((cardId: string) => {
    setLearningStore((prev) => setRecallCardArchived(prev, cardId, true));
  }, [setLearningStore]);

  const handleJumpToModuleFromReview = useCallback(
    (cardId: string, moduleId: string) => {
      setLearningStore((prev) =>
        appendActivityEvent(prev, {
          type: 'recall_reread_tapped',
          at: new Date().toISOString(),
          cardId,
          moduleId,
        }),
      );
      setReviewSessionQueue(null);
      openModuleById(moduleId);
    },
    [openModuleById, setLearningStore],
  );

  const handleReplaceLearningStore = useCallback(
    async (incoming: ParallaxLearningStore): Promise<boolean> => {
      if (learningStatus !== 'ready') return false;
      const kept = await keepLearningCopy(
        JSON.stringify(learningStore),
        'before-restore',
      );
      if (!kept) return false;
      setLearningStore(() => ({
        ...incoming,
        updatedAt: new Date().toISOString(),
      }));
      return true;
    },
    [learningStatus, learningStore, setLearningStore],
  );

  const coreTrack = useMemo(
    () => edition?.tracks.find((t) => t.id === 'core-geopolitics') ?? null,
    [edition],
  );

  const coreStats = useMemo(() => {
    const decks = coreTrack?.decks ?? [];
    const completed = decks.filter((d) =>
      Boolean(localState.completedDecks[d.id]),
    ).length;
    return {
      total: decks.length,
      completed,
      isAllDone: decks.length > 0 && completed === decks.length,
    };
  }, [coreTrack, localState.completedDecks]);

  const activeTrack = useMemo(
    () =>
      edition?.tracks.find((t) => t.id === activeTrackId) ??
      edition?.tracks[0] ??
      null,
    [activeTrackId, edition],
  );

  const totalCompletedCount = useMemo(
    () => Object.keys(localState.completedDecks).length,
    [localState.completedDecks],
  );

  const generatedAt = formatGeneratedAt(edition?.generated_at);

  return (
    <div className="min-h-screen bg-paper text-ink font-sans flex flex-col">
      {/* Solid Sticky Top Masthead */}
      <header className="sticky top-0 z-20 bg-paper border-b border-line safe-top">
        <div className="max-w-xl mx-auto px-4 pb-3 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="font-serif text-2xl font-bold tracking-tight text-ink leading-none">
                  Parallax<span className="text-accent">.</span>
                </h1>
                {isOffline && (
                  <span className="text-[10px] font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded bg-chip text-muted">
                    Offline
                  </span>
                )}
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {/* 2-Way Mode Switch: Briefing | Learn */}
              <div
                className="inline-flex p-1 rounded-xl border border-line bg-chip"
                role="tablist"
                aria-label="Parallax mode"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === 'briefing'}
                  onClick={() => {
                    switchMode('briefing');
                  }}
                  className={`min-h-[34px] px-3 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                    mode === 'briefing'
                      ? 'bg-card text-ink shadow-sm'
                      : 'text-muted hover:text-ink'
                  }`}
                >
                  Briefing
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === 'learn'}
                  onClick={() => {
                    switchMode('learn');
                  }}
                  className={`min-h-[34px] px-3 py-1 rounded-lg text-xs font-semibold transition-all flex items-center gap-1.5 cursor-pointer ${
                    mode === 'learn'
                      ? 'bg-card text-ink shadow-sm'
                      : 'text-muted hover:text-ink'
                  }`}
                >
                  <span>Learn</span>
                  {dueSummary.totalDueCount > 0 && (
                    <span
                      aria-label={`${String(dueSummary.totalDueCount)} recall cards due`}
                      className="px-1.5 py-0.5 rounded-full bg-accent-solid text-accent-ink text-[10px] font-bold leading-none"
                    >
                      {String(dueSummary.totalDueCount)}
                    </span>
                  )}
                </button>
              </div>

              <button
                type="button"
                onClick={() => {
                  setIsSettingsOpen(true);
                }}
                className="w-[42px] h-[42px] rounded-xl border border-line bg-card text-ink flex items-center justify-center hover:border-accent transition-colors cursor-pointer"
                aria-label="Open settings"
                title="Settings"
              >
                <svg
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <circle cx="12" cy="12" r="3" />
                  <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z" />
                </svg>
              </button>
            </div>
          </div>

          {/* Sub-row: Edition Switcher + Core Progress (Briefing) OR Calm Library Status (Learn) */}
          {mode === 'briefing' ? (
            <div className="flex items-center justify-between gap-2">
              {editionIndex && editionIndex.editions.length > 0 ? (
                <button
                  type="button"
                  onClick={() => {
                    setIsSwitcherOpen(true);
                  }}
                  className="inline-flex items-center gap-1 text-xs font-medium text-muted hover:text-accent transition-colors cursor-pointer"
                  aria-label="Switch daily edition"
                >
                  <span>
                    {activeDate
                      ? formatEditionDateLong(activeDate)
                      : formatEditionDateShort(
                          editionIndex.editions[0]?.date ?? '',
                        )}
                  </span>
                  <span aria-hidden="true">▾</span>
                </button>
              ) : (
                <span />
              )}

              {edition && coreStats.total > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setActiveTrackId('core-geopolitics');
                  }}
                  className={`px-2.5 py-1 rounded-lg border text-xs font-semibold transition-colors cursor-pointer ${
                    coreStats.isAllDone
                      ? 'border-success bg-chip text-success'
                      : 'border-line bg-card text-ink hover:border-accent'
                  }`}
                  aria-label={`Core briefing progress: ${String(coreStats.completed)} of ${String(coreStats.total)} Core Read`}
                >
                  {coreStats.isAllDone
                    ? '✓ Core Done'
                    : `${String(coreStats.completed)} of ${String(coreStats.total)} Core Read`}
                </button>
              )}
            </div>
          ) : (
            <div className="flex items-center justify-between gap-2 text-xs text-muted">
              <span>Personal Microlearning · 5 Pillars</span>
              <span>
                {String(Object.keys(learningStore.completedModules).length)}{' '}
                learned
              </span>
            </div>
          )}
        </div>
      </header>

      {/* Spacious Editorial Reading Canvas */}
      <main className="flex-1 max-w-xl w-full mx-auto px-4 pt-5 pb-6 flex flex-col">
        {learningNotice && (
          <div
            role="alert"
            className="mb-4 rounded-xl border border-accent bg-card p-3.5 flex items-start justify-between gap-3"
          >
            <p className="text-xs leading-relaxed text-ink">{learningNotice}</p>
            <button
              type="button"
              onClick={() => {
                setLearningNotice(null);
              }}
              className="shrink-0 min-h-[36px] px-2 text-xs font-semibold underline text-accent cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}
        {mode === 'learn' ? (
          <LearnView
            manifest={modulesManifest}
            loading={modulesLoading}
            error={modulesError}
            openingModuleId={openingModuleId}
            learningStore={learningStore}
            dueSummary={dueSummary}
            onStartReview={() => {
              if (dueSummary.sessionQueue.length > 0) {
                setReviewSessionQueue(dueSummary.sessionQueue);
              }
            }}
            onOpenModule={handleOpenModuleEntry}
          />
        ) : (
          <>
            {loading && (
              <div className="my-auto py-16 text-center text-sm text-muted">
                Loading briefing…
              </div>
            )}

            {!loading && error && (
              <div
                role="alert"
                className="my-auto rounded-2xl border border-accent bg-card p-5 text-sm text-ink"
              >
                <div className="font-serif font-bold text-base mb-1">
                  Briefing Unavailable
                </div>
                <p className="text-muted">{error}</p>
              </div>
            )}

            {!loading && !error && !edition && (
              <div className="my-auto rounded-2xl border border-line bg-card p-6 text-center">
                <h2 className="font-serif text-lg font-bold mb-1">
                  No Editions Published Yet
                </h2>
                <p className="text-sm text-muted">
                  Each edition is made the evening before and will appear here.
                </p>
              </div>
            )}

            {!loading && !error && edition && activeTrack && (
              <>
                {/* Calm Track Heading */}
                <div className="mb-4">
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <span className="text-xs font-semibold text-accent">
                      {activeTrack.layer === 'push'
                        ? 'Daily Core Briefing'
                        : 'Topic Pull Briefing'}
                    </span>
                    <span className="text-xs text-muted">
                      {activeTrack.decks.length === 0
                        ? 'Quiet day'
                        : `${String(activeTrack.decks.length)} ${
                            activeTrack.decks.length === 1 ? 'story' : 'stories'
                          }`}
                    </span>
                  </div>

                  <h2 className="font-serif text-2xl font-bold text-ink tracking-tight">
                    {activeTrack.title}
                  </h2>
                  {generatedAt && (
                    <p className="mt-1 text-xs text-muted">
                      Made {generatedAt} UK time
                    </p>
                  )}

                  {activeTrack.id === 'core-geopolitics' &&
                    coreStats.total > 0 && (
                      <div className="mt-3">
                        <div className="w-full h-1 bg-chip rounded-full overflow-hidden">
                          <div
                            className="h-full bg-accent-solid transition-all duration-300"
                            style={{
                              width: `${String(
                                Math.round(
                                  (coreStats.completed / coreStats.total) * 100,
                                ),
                              )}%`,
                            }}
                          />
                        </div>
                        {coreStats.isAllDone && (
                          <p className="mt-2 text-xs font-medium text-success">
                            ✓ Core briefing complete — explore optional tracks
                            below whenever useful.
                          </p>
                        )}
                      </div>
                    )}
                </div>

                {/* Track Story Cards */}
                {activeTrack.decks.length === 0 ? (
                  <div className="my-auto rounded-2xl border border-line bg-card p-7 text-center">
                    <div className="font-serif font-bold text-lg text-ink mb-1.5">
                      Quiet Signal Day
                    </div>
                    <p className="text-sm text-muted leading-relaxed max-w-sm mx-auto">
                      No developments cleared today’s editorial threshold in{' '}
                      <span className="font-medium text-ink">
                        {activeTrack.title}
                      </span>
                      . Pick another track from the dock below.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-3.5">
                    {activeTrack.decks.map((deck, index) => {
                      const isRead = Boolean(
                        localState.completedDecks[deck.id],
                      );
                      const leadPreview = stripInlineTokens(deck.cards[0].body);
                      const indexLabel = String(index + 1).padStart(2, '0');

                      return (
                        <article
                          key={deck.id}
                          className={`group rounded-2xl border p-5 transition-all ${
                            isRead
                              ? 'bg-paper border-line opacity-80 hover:opacity-100'
                              : 'bg-card border-line hover:border-accent shadow-sm'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => {
                              openDeck(deck);
                            }}
                            aria-label={`Open 4-card brief: ${deck.headline}`}
                            className="w-full text-left cursor-pointer"
                          >
                            <div className="flex items-center justify-between gap-2 mb-2">
                              <span className="text-xs font-semibold uppercase tracking-wider text-accent">
                                {indexLabel} · {deck.kicker}
                              </span>
                              {isRead && (
                                <span
                                  className="text-xs font-semibold text-success shrink-0"
                                  aria-label="Completed"
                                >
                                  ✓ Read
                                </span>
                              )}
                            </div>

                            <h3 className="font-serif story-headline font-bold text-ink leading-snug group-hover:text-accent transition-colors">
                              {deck.headline}
                            </h3>
                            {isSingleSource(deck) && (
                              <div className="mt-2">
                                <SingleSourceLabel />
                              </div>
                            )}

                            {leadPreview && (
                              <p className="mt-2 story-preview text-muted leading-relaxed line-clamp-2">
                                {leadPreview}
                              </p>
                            )}
                          </button>

                          {deck.thread && (
                            <div className="mt-3.5 pt-3 border-t border-line flex items-center">
                              <button
                                type="button"
                                onClick={() => {
                                  if (deck.thread) {
                                    setActiveThread({
                                      thread: deck.thread,
                                      headline: deck.headline,
                                      date: edition.edition_date,
                                    });
                                  }
                                }}
                                className="min-h-[38px] inline-flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-full bg-chip text-ink hover:bg-accent-soft hover:text-accent transition-colors cursor-pointer"
                              >
                                <span>
                                  ↺ Previously on (
                                  {deck.thread.prior_beats.length})
                                </span>
                              </button>
                            </div>
                          )}
                        </article>
                      );
                    })}
                  </div>
                )}
              </>
            )}
          </>
        )}
      </main>

      {/* Solid Bottom 6-Track Thumb Dock (Briefing Mode Only) */}
      {mode === 'briefing' && edition && (
        <nav
          aria-label="Intelligence tracks"
          className="sticky bottom-0 z-20 bg-paper border-t border-line pt-2 safe-bottom"
        >
          <div className="max-w-xl mx-auto px-3 grid grid-cols-3 gap-1.5">
            {edition.tracks.map((track) => {
              const isSelected = track.id === activeTrack?.id;
              const totalInTrack = track.decks.length;
              const readInTrack = track.decks.filter((d) =>
                Boolean(localState.completedDecks[d.id]),
              ).length;
              const isTrackComplete =
                totalInTrack > 0 && readInTrack === totalInTrack;
              const isQuiet = totalInTrack === 0;

              return (
                <button
                  key={track.id}
                  type="button"
                  onClick={() => {
                    setActiveTrackId(track.id);
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  className={`min-h-[44px] px-2.5 py-2 rounded-xl border text-xs font-medium transition-all flex items-center justify-between gap-1.5 cursor-pointer ${
                    isSelected
                      ? 'bg-accent-solid border-accent-solid text-accent-ink shadow-sm font-semibold'
                      : isQuiet
                        ? 'bg-paper border-line text-muted opacity-65 hover:opacity-100'
                        : 'bg-card border-line text-ink hover:border-accent'
                  }`}
                >
                  <span className="truncate">
                    {DOCK_TRACK_LABELS[track.id]}
                  </span>
                  {isTrackComplete ? (
                    <span
                      className={`text-[11px] font-bold shrink-0 ${
                        isSelected ? 'text-accent-ink' : 'text-success'
                      }`}
                      aria-label="All read"
                    >
                      ✓
                    </span>
                  ) : totalInTrack > 0 ? (
                    <span
                      className={`w-2 h-2 rounded-full shrink-0 ${
                        isSelected ? 'bg-accent-ink' : 'bg-accent'
                      }`}
                      aria-label={`${String(totalInTrack - readInTrack)} unread`}
                    />
                  ) : null}
                </button>
              );
            })}
          </div>
        </nav>
      )}

      {/* Distraction-Free 4-Card News Swipe Reader */}
      {activeDeck && edition && (
        <DeckReaderModal
          deck={activeDeck}
          editionDate={edition.edition_date}
          isCompleted={Boolean(localState.completedDecks[activeDeck.id])}
          onCompleteDeck={markDeckCompleted}
          onSelectExplainer={(_id, explainer) => {
            setActiveExplainer(explainer);
          }}
          onOpenThread={(thread, headline, date) => {
            setActiveThread({ thread, headline, date });
          }}
          onClose={() => {
            setActiveDeck(null);
          }}
        />
      )}

      {/* Evergreen Microlearning Module + Active Recall Reader */}
      {activeModule && (
        <ModuleReaderModal
          module={activeModule}
          storedCards={learningStore.cards}
          onSelectExplainer={(termId, explainer) => {
            setActiveExplainer(explainer);
            setLearningStore((prev) =>
              appendActivityEvent(prev, {
                type: 'module_explainer_tapped',
                at: new Date().toISOString(),
                moduleId: activeModule.id,
                termId,
              }),
            );
          }}
          onRateRecall={handleRateModuleRecall}
          onCompleteModule={handleCompleteModule}
          onClose={() => {
            setActiveModule(null);
          }}
        />
      )}

      {/* Standalone 30-Second FSRS Due Recall Session */}
      {reviewSessionQueue && reviewSessionQueue.length > 0 && (
        <RecallReviewModal
          queue={reviewSessionQueue}
          storedCards={learningStore.cards}
          onRateRecall={handleRateQueueRecall}
          onArchiveCard={handleArchiveCard}
          onJumpToModule={handleJumpToModuleFromReview}
          onClose={() => {
            setReviewSessionQueue(null);
          }}
        />
      )}

      {/* Instant Pre-Baked Tap-to-Explain Bottom Sheet */}
      <ExplainerSheet
        explainer={activeExplainer}
        onClose={() => {
          setActiveExplainer(null);
        }}
      />

      {/* "Previously on..." Story Thread Timeline Drawer */}
      <ThreadSheet
        thread={activeThread?.thread ?? null}
        currentHeadline={activeThread?.headline}
        currentDate={activeThread?.date}
        onClose={() => {
          setActiveThread(null);
        }}
      />

      {/* Grouped Settings Sheet */}
      <SettingsSheet
        isOpen={isSettingsOpen}
        surface={localState.theme}
        accent={localState.accent}
        textSize={localState.textSize}
        defaultTrack={localState.defaultTrack}
        activeDate={activeDate}
        coreCompleted={coreStats.completed}
        coreTotal={coreStats.total}
        totalCompleted={totalCompletedCount}
        learningStore={learningStore}
        learningStatus={learningStatus}
        isRefreshing={isRefreshingIndex}
        onSelectSurface={setSurface}
        onSelectAccent={setAccent}
        onSelectTextSize={setTextSize}
        onSelectDefaultTrack={setDefaultTrack}
        onReplaceLearningStore={handleReplaceLearningStore}
        onRefresh={handleRefreshIndex}
        onResetTodayProgress={resetTodayProgress}
        onResetAllProgress={resetAllProgress}
        onClose={() => {
          setIsSettingsOpen(false);
        }}
      />

      {/* 7-Day Edition Switcher Bottom Sheet */}
      {editionIndex && (
        <EditionSwitcherSheet
          isOpen={isSwitcherOpen}
          editions={editionIndex.editions}
          activeDate={activeDate}
          latestDate={pickEditionDate(editionIndex, new Date())}
          isRefreshing={isRefreshingIndex}
          onRefresh={handleRefreshIndex}
          onSelectDate={(date) => {
            setActiveDate(date);
            setActiveDeck(null);
          }}
          onClose={() => {
            setIsSwitcherOpen(false);
          }}
        />
      )}
    </div>
  );
}
