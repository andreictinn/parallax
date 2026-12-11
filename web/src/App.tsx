import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { App as CapApp } from '@capacitor/app';
import { StatusBar, Style } from '@capacitor/status-bar';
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
  type ParallaxLocalState,
  type ThemeMode,
} from './lib/storage';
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
import { ThreadSheet } from './components/ThreadSheet';

const SHORT_TRACK_LABELS: Record<TrackId, string> = {
  'core-geopolitics': 'Core: Geopolitics',
  'enterprise-ai': 'Enterprise AI',
  'uk-northwest-money': 'UK & North West',
  'macro-energy-climate': 'Macro & Energy',
  'frontier-science': 'Science 101',
  'pc-film-sff': 'PC, Film & SFF',
};

interface ActiveThreadState {
  thread: StoryThread;
  headline: string;
  date: string;
}

export function App() {
  const [localState, setLocalState] = useState<ParallaxLocalState>(() =>
    loadLocalState(),
  );
  const [editionIndex, setEditionIndex] = useState<EditionIndex | null>(null);
  const [activeDate, setActiveDate] = useState<string>('');
  const [edition, setEdition] = useState<DailyEdition | null>(null);
  const [activeTrackId, setActiveTrackId] =
    useState<TrackId>('core-geopolitics');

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
  const [isRefreshingIndex, setIsRefreshingIndex] = useState<boolean>(false);
  const lastIndexFetchMsRef = useRef<number>(0);

  // Sync theme attribute + Android native status bar
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', localState.theme);
    const metaTheme = document.getElementById('meta-theme-color');
    const themeColor = localState.theme === 'oled' ? '#12100E' : '#FAF6F0';
    if (metaTheme) {
      metaTheme.setAttribute('content', themeColor);
    }
    if (isNativeCapacitorRuntime()) {
      void StatusBar.setStyle({
        style: localState.theme === 'oled' ? Style.Dark : Style.Light,
      }).catch(() => {});
      void StatusBar.setBackgroundColor({ color: themeColor }).catch(() => {});
    }
    saveLocalState(localState);
  }, [localState]);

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
  }, [activeDeck, activeExplainer, activeThread, isSwitcherOpen]);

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
          ...prev,
          ...loadLocalState(initialDate),
          theme: prev.theme,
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

  const toggleTheme = useCallback(() => {
    setLocalState((prev) => {
      const nextTheme: ThemeMode = prev.theme === 'paper' ? 'oled' : 'paper';
      return { ...prev, theme: nextTheme };
    });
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

  return (
    <div className="min-h-screen bg-paper text-ink font-sans flex flex-col">
      {/* Sticky Top Masthead */}
      <header className="sticky top-0 z-20 bg-paper/95 backdrop-blur border-b border-line safe-top">
        <div className="max-w-xl mx-auto px-4 pb-3 flex items-center justify-between gap-2">
          <div className="flex items-baseline gap-2">
            <h1 className="font-serif text-2xl font-bold tracking-tight text-ink">
              Parallax<span className="text-accent">.</span>
            </h1>
            {isOffline && (
              <span className="text-[10px] font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded bg-chip text-muted">
                Offline
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            {editionIndex && editionIndex.editions.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setIsSwitcherOpen(true);
                }}
                className="min-h-[44px] text-xs font-medium px-3 py-2 rounded-lg border border-line bg-card text-ink hover:border-accent transition-colors cursor-pointer"
                aria-label="Switch daily edition"
              >
                {activeDate ? formatEditionDateShort(activeDate) : 'Editions'} ▾
              </button>
            )}

            <button
              type="button"
              onClick={toggleTheme}
              className="w-11 h-11 rounded-lg border border-line bg-card text-ink flex items-center justify-center hover:border-accent transition-colors cursor-pointer"
              aria-label={
                localState.theme === 'paper'
                  ? 'Switch to Espresso OLED night mode'
                  : 'Switch to Warm Paper day mode'
              }
              title={
                localState.theme === 'paper'
                  ? 'Espresso OLED Night'
                  : 'Warm Paper Day'
              }
            >
              {localState.theme === 'paper' ? '☾' : '☀'}
            </button>
          </div>
        </div>

        {/* 6-Track Horizontal Funnel */}
        {edition && (
          <nav
            aria-label="Intelligence tracks"
            className="max-w-xl mx-auto px-4 pb-2.5 flex items-center gap-2 overflow-x-auto no-scrollbar"
          >
            {edition.tracks.map((track) => {
              const isSelected = track.id === activeTrack?.id;
              const readInTrack = track.decks.filter((d) =>
                Boolean(localState.completedDecks[d.id]),
              ).length;

              return (
                <button
                  key={track.id}
                  type="button"
                  onClick={() => {
                    setActiveTrackId(track.id);
                  }}
                  className={`shrink-0 min-h-[40px] text-xs font-medium px-3.5 py-2 rounded-full border transition-colors flex items-center gap-1.5 cursor-pointer ${
                    isSelected
                      ? 'bg-accent border-accent text-white'
                      : 'bg-card border-line text-ink hover:bg-chip'
                  }`}
                >
                  <span>{SHORT_TRACK_LABELS[track.id]}</span>
                  <span
                    className={`text-[10px] tabular-nums px-1.5 py-0.2 rounded-full ${
                      isSelected
                        ? 'bg-white/20 text-white'
                        : 'bg-chip text-muted'
                    }`}
                  >
                    {readInTrack}/{track.decks.length}
                  </span>
                </button>
              );
            })}
          </nav>
        )}
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-xl w-full mx-auto px-4 py-4 safe-bottom">
        {loading && (
          <div className="py-16 text-center text-sm text-muted">
            Loading briefing…
          </div>
        )}

        {!loading && error && (
          <div
            role="alert"
            className="rounded-2xl border border-accent bg-card p-5 text-sm text-ink"
          >
            <div className="font-serif font-bold text-base mb-1">
              Briefing Unavailable
            </div>
            <p className="text-muted">{error}</p>
          </div>
        )}

        {!loading && !error && !edition && (
          <div className="rounded-2xl border border-line bg-card p-6 text-center">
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
            {/* Edition Orientation & Core Progress Banner */}
            <section className="mb-5 bg-card border border-line rounded-2xl p-4">
              <div className="flex items-center justify-between gap-2 text-[11px] font-semibold uppercase tracking-wider text-muted mb-1">
                <span>{formatEditionDateLong(edition.edition_date)}</span>
                <span>
                  {coreStats.completed} of {coreStats.total} Core Read
                </span>
              </div>
              <p className="text-sm text-ink leading-relaxed mb-3">
                {edition.edition_summary}
              </p>

              {/* Progress bar */}
              <div className="w-full h-1.5 bg-chip rounded-full overflow-hidden">
                <div
                  className="h-full bg-accent transition-all duration-300"
                  style={{
                    width:
                      coreStats.total > 0
                        ? `${String(Math.round((coreStats.completed / coreStats.total) * 100))}%`
                        : '0%',
                  }}
                />
              </div>

              {coreStats.isAllDone && (
                <div className="mt-3 pt-2.5 border-t border-line flex items-center justify-between text-xs">
                  <span className="font-medium text-success">
                    ✓ Core Briefing Complete — You’re oriented for the day.
                  </span>
                  <span className="text-muted">Pull tabs optional</span>
                </div>
              )}
            </section>

            {/* Active Track Header */}
            <div className="flex items-center justify-between mb-3 px-0.5">
              <div>
                <span className="text-[10px] font-bold uppercase tracking-widest text-accent">
                  {activeTrack.layer === 'push'
                    ? 'Layer 1 · Daily Core Push'
                    : 'Layer 2 · Intentional Pull'}
                </span>
                <h2 className="font-serif text-xl font-bold text-ink">
                  {activeTrack.title}
                </h2>
              </div>
              <span className="text-xs text-muted">
                {activeTrack.decks.length}{' '}
                {activeTrack.decks.length === 1 ? 'deck' : 'decks'}
              </span>
            </div>

            {/* Track Story List (Flow A) */}
            {activeTrack.decks.length === 0 ? (
              <div className="rounded-2xl border border-line bg-card p-6 text-center">
                <div className="font-serif font-bold text-base text-ink mb-1">
                  Quiet Signal Day
                </div>
                <p className="text-xs text-muted leading-relaxed">
                  No developments cleared today’s editorial threshold in this
                  track. Switch tracks or check an earlier edition.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {activeTrack.decks.map((deck) => {
                  const isRead = Boolean(localState.completedDecks[deck.id]);
                  const termCount = Object.keys(deck.explainers).length;

                  return (
                    <article
                      key={deck.id}
                      className={`group rounded-2xl border p-4 sm:p-5 transition-shadow ${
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
                        <div className="flex items-center justify-between gap-2 mb-1.5">
                          <span className="text-[11px] font-semibold uppercase tracking-wider text-accent">
                            {deck.kicker}
                          </span>
                          <div className="flex items-center gap-2 text-xs">
                            <span className="text-muted">
                              ~{deck.reading_seconds}s · 4 cards
                            </span>
                            {isRead && (
                              <span
                                className="font-semibold text-success"
                                aria-label="Completed"
                              >
                                ✓ Read
                              </span>
                            )}
                          </div>
                        </div>

                        <h3 className="font-serif text-lg font-bold text-ink leading-snug group-hover:text-accent mb-2.5">
                          {deck.headline}
                        </h3>
                      </button>

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-line text-xs text-muted">
                        <div className="flex flex-wrap items-center gap-2">
                          {deck.thread && (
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
                              className="min-h-[44px] inline-flex items-center text-xs font-medium px-3 py-2 rounded-full bg-chip text-ink hover:bg-accent-soft hover:text-accent cursor-pointer"
                            >
                              ↺ Previously on ({deck.thread.prior_beats.length})
                            </button>
                          )}
                          {termCount > 0 && (
                            <span className="text-[11px] px-2.5 py-1 rounded-full bg-chip">
                              {termCount}{' '}
                              {termCount === 1 ? 'explainer' : 'explainers'}
                            </span>
                          )}
                        </div>

                        <button
                          type="button"
                          onClick={() => {
                            openDeck(deck);
                          }}
                          className="min-h-[44px] inline-flex items-center px-2 font-medium text-accent hover:underline cursor-pointer"
                        >
                          Read deck →
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </>
        )}
      </main>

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
