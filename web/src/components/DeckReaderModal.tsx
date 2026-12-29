import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Browser } from '@capacitor/browser';
import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics';
import { isNativeCapacitorRuntime } from '../lib/api';
import { parseInlineTokens } from '../lib/tokens';
import { sanitizeExternalUrl } from '../lib/url';
import {
  isSingleSource,
  type CardSlot,
  type InlineExplainer,
  type StoryDeck,
  type StoryThread,
} from '../types/edition';
import { RichTextWithExplainers } from './RichTextWithExplainers';
import { SingleSourceLabel } from './SingleSourceLabel';

interface DeckReaderModalProps {
  deck: StoryDeck;
  editionDate: string;
  isCompleted: boolean;
  onCompleteDeck: (deckId: string) => void;
  onSelectExplainer: (termId: string, explainer: InlineExplainer) => void;
  onOpenThread: (thread: StoryThread, headline: string, date: string) => void;
  onClose: () => void;
}

const SWIPE_THRESHOLD_PX = 45;

const SLOT_SHORT_LABELS: Record<CardSlot, string> = {
  signal: 'Signal',
  context: 'Context',
  ripples: 'Ripples',
  watch_next: 'Watch',
};

export function DeckReaderModal({
  deck,
  editionDate,
  isCompleted,
  onCompleteDeck,
  onSelectExplainer,
  onOpenThread,
  onClose,
}: DeckReaderModalProps) {
  const [cardIndex, setCardIndex] = useState(0);
  const [dragX, setDragX] = useState(0);
  const [isSwiping, setIsSwiping] = useState(false);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const swipeAxisLockedRef = useRef<'x' | 'y' | null>(null);
  const mainScrollRef = useRef<HTMLElement | null>(null);

  const triggerCardHaptic = useCallback(() => {
    if (!isNativeCapacitorRuntime()) return;
    void Haptics.impact({ style: ImpactStyle.Light }).catch(() => {});
  }, []);

  const totalCards = deck.cards.length;
  const activeCard = deck.cards[cardIndex] ?? deck.cards[0];

  // Extract unique explainers referenced on the currently active card
  const activeCardExplainers = useMemo(() => {
    const seen = new Set<string>();
    const items: Array<{ termId: string; explainer: InlineExplainer }> = [];

    for (const text of [activeCard.body, ...activeCard.bullets]) {
      for (const segment of parseInlineTokens(text)) {
        if (segment.type === 'explainer' && !seen.has(segment.termId)) {
          const explainer = deck.explainers[segment.termId];
          if (explainer) {
            seen.add(segment.termId);
            items.push({ termId: segment.termId, explainer });
          }
        }
      }
    }
    return items;
  }, [activeCard, deck.explainers]);

  useEffect(() => {
    setCardIndex(0);
  }, [deck.id]);

  useEffect(() => {
    if (mainScrollRef.current) {
      mainScrollRef.current.scrollTop = 0;
    }
  }, [cardIndex, deck.id]);

  useEffect(() => {
    if (cardIndex === totalCards - 1 && !isCompleted) {
      onCompleteDeck(deck.id);
    }
  }, [cardIndex, deck.id, isCompleted, onCompleteDeck, totalCards]);

  const goPrev = useCallback(() => {
    setCardIndex((idx) => {
      if (idx === 0) return idx;
      triggerCardHaptic();
      return idx - 1;
    });
  }, [triggerCardHaptic]);

  const goNext = useCallback(() => {
    setCardIndex((idx) => {
      if (idx >= totalCards - 1) return idx;
      triggerCardHaptic();
      return idx + 1;
    });
  }, [totalCards, triggerCardHaptic]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'ArrowLeft') {
        goPrev();
      } else if (event.key === 'ArrowRight') {
        goNext();
      } else if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [goNext, goPrev, onClose]);

  const handleTouchStart = (event: React.TouchEvent<HTMLDivElement>) => {
    const firstTouch = event.touches[0];
    if (!firstTouch) return;
    touchStartRef.current = { x: firstTouch.clientX, y: firstTouch.clientY };
    swipeAxisLockedRef.current = null;
    setIsSwiping(true);
  };

  const handleTouchMove = (event: React.TouchEvent<HTMLDivElement>) => {
    const start = touchStartRef.current;
    const currentTouch = event.touches[0];
    if (!start || !currentTouch) return;

    const deltaX = currentTouch.clientX - start.x;
    const deltaY = currentTouch.clientY - start.y;

    if (!swipeAxisLockedRef.current) {
      if (Math.abs(deltaX) < 8 && Math.abs(deltaY) < 8) return;
      swipeAxisLockedRef.current =
        Math.abs(deltaX) > Math.abs(deltaY) ? 'x' : 'y';
    }

    if (swipeAxisLockedRef.current !== 'x') return;

    const atStartEdge = cardIndex === 0 && deltaX > 0;
    const atEndEdge = cardIndex === totalCards - 1 && deltaX < 0;
    const dampedX = atStartEdge || atEndEdge ? deltaX * 0.25 : deltaX * 0.7;
    setDragX(Math.max(-140, Math.min(140, dampedX)));
  };

  const handleTouchEnd = (event: React.TouchEvent<HTMLDivElement>) => {
    const start = touchStartRef.current;
    touchStartRef.current = null;
    swipeAxisLockedRef.current = null;
    setIsSwiping(false);
    setDragX(0);

    const endTouch = event.changedTouches[0];
    if (!start || !endTouch) return;

    const deltaX = endTouch.clientX - start.x;
    const deltaY = endTouch.clientY - start.y;

    if (
      Math.abs(deltaX) < SWIPE_THRESHOLD_PX ||
      Math.abs(deltaY) > Math.abs(deltaX)
    ) {
      return;
    }

    if (deltaX < 0) {
      goNext();
    } else {
      goPrev();
    }
  };

  return (
    <div
      className="fixed inset-0 z-40 bg-paper flex flex-col"
      role="dialog"
      aria-modal="true"
      aria-label={deck.headline}
    >
      {/* Compact Top Reader Chrome */}
      <header className="max-w-xl w-full mx-auto px-4 pb-1.5 safe-top border-b border-line bg-paper">
        <div className="flex items-center justify-between gap-2 mb-1">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[42px] text-xs font-medium px-3.5 py-2 rounded-xl bg-chip text-ink hover:opacity-85 transition-opacity cursor-pointer"
          >
            ← Briefs
          </button>

          <div className="flex items-center gap-2">
            {deck.thread && (
              <button
                type="button"
                onClick={() => {
                  if (deck.thread) {
                    onOpenThread(deck.thread, deck.headline, editionDate);
                  }
                }}
                className="min-h-[42px] text-xs font-medium px-3 py-2 rounded-full bg-accent-soft text-accent hover:opacity-85 cursor-pointer"
              >
                ↺ Previously on
              </button>
            )}
            <span className="text-xs font-semibold tabular-nums text-muted px-1">
              {String(cardIndex + 1)} / {String(totalCards)}
            </span>
          </div>
        </div>

        {/* 4-Step Labeled Progress Tabs */}
        <div
          className="grid grid-cols-4 gap-1.5"
          role="tablist"
          aria-label="Story cards"
        >
          {deck.cards.map((card, idx) => {
            const isCurrent = idx === cardIndex;
            const isReached = idx <= cardIndex;
            return (
              <button
                key={card.slot}
                type="button"
                role="tab"
                aria-selected={isCurrent}
                aria-label={`Card ${String(idx + 1)}: ${card.label}`}
                onClick={() => {
                  if (idx !== cardIndex) {
                    triggerCardHaptic();
                    setCardIndex(idx);
                  }
                }}
                className="min-h-[40px] py-1.5 flex flex-col gap-1 cursor-pointer text-left"
              >
                <span
                  className={`h-1.5 w-full rounded-full transition-colors ${
                    isReached ? 'bg-accent-solid' : 'bg-line'
                  }`}
                />
                <span
                  className={`text-[10px] font-medium truncate ${
                    isCurrent ? 'text-accent font-semibold' : 'text-muted'
                  }`}
                >
                  {SLOT_SHORT_LABELS[card.slot]}
                </span>
              </button>
            );
          })}
        </div>
      </header>

      {/* Main Swipeable Card Surface */}
      <main
        ref={mainScrollRef}
        className="flex-1 max-w-xl w-full mx-auto px-4 py-3.5 flex flex-col overflow-y-auto overflow-x-hidden"
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
      >
        {cardIndex === 0 ? (
          <div className="mb-3.5">
            <div className="text-xs font-semibold uppercase tracking-wider text-accent mb-1">
              {deck.kicker}
            </div>
            <h2 className="font-serif text-lg sm:text-xl font-bold text-ink leading-snug">
              {deck.headline}
            </h2>
            {isSingleSource(deck) && (
              <div className="mt-2">
                <SingleSourceLabel />
              </div>
            )}
          </div>
        ) : (
          <div className="text-xs text-muted truncate mb-2.5">
            {deck.kicker} · {deck.headline}
          </div>
        )}

        <article
          className={`flex-1 bg-card border border-line rounded-2xl p-5 sm:p-6 shadow-sm flex flex-col justify-between gap-6 ${
            isSwiping ? '' : 'transition-transform duration-200 ease-out'
          }`}
          style={{
            transform: dragX !== 0 ? `translateX(${String(dragX)}px)` : undefined,
          }}
        >
          <div>
            <div className="inline-block text-xs font-semibold uppercase tracking-wider px-2.5 py-1 rounded-lg bg-accent-soft text-accent mb-3.5">
              {activeCard.label}
            </div>

            <h3 className="font-serif reader-title font-bold text-ink leading-snug mb-4">
              {activeCard.title}
            </h3>

            <p className="reader-body text-ink leading-[1.7] mb-5">
              <RichTextWithExplainers
                text={activeCard.body}
                explainers={deck.explainers}
                onSelectExplainer={onSelectExplainer}
              />
            </p>

            {activeCard.bullets.length > 0 && (
              <ul className="space-y-3 border-t border-line pt-4">
                {activeCard.bullets.map((bullet, bIdx) => (
                  <li
                    key={bIdx}
                    className="flex items-start gap-2.5 reader-bullet text-ink leading-relaxed"
                  >
                    <span className="mt-2 w-1.5 h-1.5 rounded-full bg-accent shrink-0" />
                    <span>
                      <RichTextWithExplainers
                        text={bullet}
                        explainers={deck.explainers}
                        onSelectExplainer={onSelectExplainer}
                      />
                    </span>
                  </li>
                ))}
              </ul>
            )}

            {/* Card 4: Sources */}
            {activeCard.slot === 'watch_next' && deck.sources.length > 0 && (
              <div className="mt-5 pt-4 border-t border-line">
                <div className="text-xs font-semibold uppercase tracking-wider text-muted mb-2.5">
                  Sources ({String(deck.sources.length)})
                </div>
                {isSingleSource(deck) && (
                  <p className="mb-2.5 text-xs text-muted leading-relaxed">
                    This story relies on one publisher. No second one confirms
                    it here.
                  </p>
                )}
                <ul className="space-y-2">
                  {deck.sources.map((src, sIdx) => {
                    const safeUrl = sanitizeExternalUrl(src.url);
                    return (
                      <li key={sIdx} className="text-xs">
                        {safeUrl ? (
                          <a
                            href={safeUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={(e) => {
                              if (isNativeCapacitorRuntime()) {
                                e.preventDefault();
                                void Browser.open({ url: safeUrl });
                              }
                            }}
                            className="group flex items-start justify-between gap-2 p-3 rounded-xl bg-paper border border-line hover:border-accent transition-colors"
                          >
                            <div>
                              <span className="font-semibold text-accent">
                                {src.outlet}
                              </span>
                              <span className="block text-ink mt-0.5 leading-snug">
                                {src.title}
                              </span>
                            </div>
                            <span
                              className="text-muted group-hover:text-accent shrink-0"
                              aria-hidden="true"
                            >
                              ↗
                            </span>
                          </a>
                        ) : (
                          <div className="p-3 rounded-xl bg-paper border border-line">
                            <span className="font-semibold text-muted">
                              {src.outlet}
                            </span>
                            <span className="block text-ink mt-0.5">
                              {src.title}
                            </span>
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}
          </div>

          {/* Lower Card Zone: Thumb-Reachable Concept Quick-Chips */}
          {activeCardExplainers.length > 0 && (
            <div className="pt-3.5 border-t border-line">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-muted mb-2">
                Concepts on this card · Tap to explain
              </div>
              <div className="flex flex-wrap gap-2">
                {activeCardExplainers.map(({ termId, explainer }) => (
                  <button
                    key={termId}
                    type="button"
                    onClick={() => {
                      onSelectExplainer(termId, explainer);
                    }}
                    aria-label={`Definition: ${explainer.term}`}
                    className="min-h-[36px] px-3 py-1.5 rounded-full bg-accent-soft text-accent text-xs font-medium hover:opacity-85 transition-opacity cursor-pointer"
                  >
                    ✦ {explainer.term}
                  </button>
                ))}
              </div>
            </div>
          )}
        </article>
      </main>

      {/* Bottom Thumb Navigation Bar */}
      <footer className="max-w-xl w-full mx-auto px-4 pt-2 border-t border-line bg-paper safe-bottom">
        <div className="flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={goPrev}
            disabled={cardIndex === 0}
            className="min-h-[48px] px-4 py-3 rounded-xl border border-line bg-card text-sm font-medium text-ink disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
          >
            ← Prev
          </button>

          {cardIndex < totalCards - 1 ? (
            <button
              type="button"
              onClick={goNext}
              className="min-h-[48px] flex-1 py-3 px-5 rounded-xl bg-accent-solid text-accent-ink text-sm font-semibold hover:opacity-95 transition-opacity cursor-pointer"
            >
              Next Card ({String(cardIndex + 2)}/{String(totalCards)}) →
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                if (isNativeCapacitorRuntime()) {
                  void Haptics.notification({
                    type: NotificationType.Success,
                  }).catch(() => {});
                }
                onCompleteDeck(deck.id);
                onClose();
              }}
              className="min-h-[48px] flex-1 py-3 px-5 rounded-xl bg-accent-solid text-accent-ink text-sm font-semibold hover:opacity-95 transition-opacity cursor-pointer"
            >
              ✓ Brief Complete · Done
            </button>
          )}
        </div>
      </footer>
    </div>
  );
}
