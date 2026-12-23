import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { App as CapApp } from '@capacitor/app';
import { SystemBars, SystemBarsStyle } from '@capacitor/core';
import {
  fetchDailyEdition,
  fetchEditionIndex,
  formatEditionDateLong,
  formatEditionDateShort,
  isNativeCapacitorRuntime,
} from './lib/api';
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
import { DeckReaderModal } from './components/DeckReaderModal';
import { EditionSwitcherSheet } from './components/EditionSwitcherSheet';
import { ExplainerSheet } from './components/ExplainerSheet';
import { SettingsSheet } from './components/SettingsSheet';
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

export function App() {
  const [localState, setLocalState] = useState<Required<ParallaxLocalState>>(
    () => loadLocalState(),
  );
  const [editionIndex, setEditionIndex] = useState<EditionIndex | null>(null);
  const [activeDate, setActiveDate] = useState<string>('');
  const [edition, setEdition] = useState<DailyEdition | null>(null);
  const [activeTrackId, setActiveTrackId] = useState<TrackId>(
    () => localState.defaultTrack,
  );

  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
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
    activeThread,
    isSettingsOpen,
    isSwitcherOpen,
  ]);

  const openDeck = useCallback((deck: StoryDeck) => {
    setActiveDeck(deck);
  }, []);

  // Initial index load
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

        const initialDate = idx.latest_date ?? idx.editions[0]?.date ?? '';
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
    return () => {
      cancelled = true;
    };
  }, []);

  // Foreground resume sync for 05:30 UK daily editions
  useEffect(() => {
    if (!isNativeCapacitorRuntime()) return;
    const REFRESH_INTERVAL_MS = 15 * 60 * 1000;
    let listenerHandle: { remove: () => Promise<void> } | null = null;
    let disposed = false;

    void CapApp.addListener('appStateChange', ({ isActive }) => {
      if (!isActive) return;
      if (Date.now() - lastIndexFetchMsRef.current < REFRESH_INTERVAL_MS) {
        return;
      }
      void fetchEditionIndex()
        .then((idx) => {
          lastIndexFetchMsRef.current = Date.now();
          setEditionIndex(idx);
          const nextLatest = idx.latest_date ?? idx.editions[0]?.date;
          if (nextLatest && nextLatest > activeDate) {
            setActiveDate(nextLatest);
          }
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
  }, [activeDate]);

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
    void fetchEditionIndex()
      .then((idx) => {
        lastIndexFetchMsRef.current = Date.now();
        setEditionIndex(idx);
        const nextLatest = idx.latest_date ?? idx.editions[0]?.date;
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
      setLocalState((prev) => {
        if (prev.completedDecks[deckId]) return prev;
        return {
          ...prev,
          completedDecks: {
            ...prev.completedDecks,
            [deckId]: activeDate || new Date().toISOString().slice(0, 10),
          },
        };
      });
    },
    [activeDate],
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

  return (
    <div className="min-h-screen bg-paper text-ink font-sans flex flex-col">
      {/* Solid Sticky Top Masthead */}
      <header className="sticky top-0 z-20 bg-paper border-b border-line safe-top">
        <div className="max-w-xl mx-auto px-4 pb-3 flex items-center justify-between gap-3">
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

            {editionIndex && editionIndex.editions.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setIsSwitcherOpen(true);
                }}
                className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-muted hover:text-accent transition-colors cursor-pointer"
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
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {edition && coreStats.total > 0 && (
              <button
                type="button"
                onClick={() => {
                  setActiveTrackId('core-geopolitics');
                }}
                className={`min-h-[42px] px-3 py-1.5 rounded-xl border text-xs font-semibold transition-colors cursor-pointer ${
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
      </header>

      {/* Spacious Editorial Reading Canvas */}
      <main className="flex-1 max-w-xl w-full mx-auto px-4 pt-5 pb-6 flex flex-col">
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
              The daily 05:30 UK pipeline will populate editions here.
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

              {activeTrack.id === 'core-geopolitics' && coreStats.total > 0 && (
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
                      ✓ Core briefing complete — explore optional tracks below
                      whenever useful.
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
                  const isRead = Boolean(localState.completedDecks[deck.id]);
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
                              ↺ Previously on ({deck.thread.prior_beats.length})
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
      </main>

      {/* Solid Bottom 6-Track Thumb Dock */}
      {edition && (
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
                  <span className="truncate">{DOCK_TRACK_LABELS[track.id]}</span>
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

      {/* Distraction-Free 4-Card Swipe Reader */}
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
        isRefreshing={isRefreshingIndex}
        onSelectSurface={setSurface}
        onSelectAccent={setAccent}
        onSelectTextSize={setTextSize}
        onSelectDefaultTrack={setDefaultTrack}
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
          latestDate={editionIndex.latest_date}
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
