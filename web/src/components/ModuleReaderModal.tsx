import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics';
import { isNativeCapacitorRuntime } from '../lib/api';
import {
  previewRecallRatings,
  RECALL_RATINGS,
  type RecallCardMeta,
  type RecallRatingLabel,
  type StoredRecallCard,
} from '../lib/learning';
import { parseInlineTokens } from '../lib/tokens';
import type { InlineExplainer } from '../types/edition';
import {
  PILLAR_SHORT_LABELS,
  type MicrolearningModule,
} from '../types/modules';
import { RichTextWithExplainers } from './RichTextWithExplainers';

interface ModuleReaderModalProps {
  module: MicrolearningModule;
  storedCards: Record<string, StoredRecallCard>;
  onSelectExplainer: (termId: string, explainer: InlineExplainer) => void;
  onRateRecall: (
    meta: RecallCardMeta,
    rating: RecallRatingLabel,
    thinkingMs: number,
  ) => { scheduledLabel: string };
  onCompleteModule: (
    module: MicrolearningModule,
    durationSec: number,
    explainersTapped: number,
  ) => void;
  onClose: () => void;
}

const SWIPE_THRESHOLD_PX = 45;

export function ModuleReaderModal({
  module,
  storedCards,
  onSelectExplainer,
  onRateRecall,
  onCompleteModule,
  onClose,
}: ModuleReaderModalProps) {
  const [stepIndex, setStepIndex] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [ratedThisSession, setRatedThisSession] = useState<
    Record<string, string>
  >({});
  const [dragX, setDragX] = useState(0);
  const [isSwiping, setIsSwiping] = useState(false);

  const openedAtMsRef = useRef<number>(Date.now());
  const questionShownAtMsRef = useRef<number>(Date.now());
  const revealedAfterMsRef = useRef<number>(0);
  const explainersTappedCountRef = useRef<number>(0);
  const completedEmittedRef = useRef<boolean>(false);

  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const swipeAxisLockedRef = useRef<'x' | 'y' | null>(null);
  const mainScrollRef = useRef<HTMLElement | null>(null);

  const teachingCount = module.cards.length;
  const recallCount = module.recall_questions.length;
  const totalSteps = teachingCount + recallCount;
  const isRecallStep = stepIndex >= teachingCount;
  const recallIndex = isRecallStep ? stepIndex - teachingCount : -1;

  const activeTeachingCard = !isRecallStep
    ? (module.cards[stepIndex] ?? module.cards[0])
    : null;
  const activeRecallQuestion = isRecallStep
    ? (module.recall_questions[recallIndex] ?? module.recall_questions[0])
    : null;

  const triggerCardHaptic = useCallback(() => {
    if (!isNativeCapacitorRuntime()) return;
    void Haptics.impact({ style: ImpactStyle.Light }).catch(() => {});
  }, []);

  useEffect(() => {
    setStepIndex(0);
    setRevealed(false);
    setRatedThisSession({});
    openedAtMsRef.current = Date.now();
    explainersTappedCountRef.current = 0;
    completedEmittedRef.current = false;
  }, [module.id]);

  useEffect(() => {
    if (mainScrollRef.current) {
      mainScrollRef.current.scrollTop = 0;
    }
    setRevealed(false);
    questionShownAtMsRef.current = Date.now();
    revealedAfterMsRef.current = 0;
  }, [stepIndex, module.id]);

  const activeCardExplainers = useMemo(() => {
    if (!activeTeachingCard) return [];
    const seen = new Set<string>();
    const items: Array<{ termId: string; explainer: InlineExplainer }> = [];

    for (const text of [
      activeTeachingCard.body,
      ...activeTeachingCard.bullets,
    ]) {
      for (const segment of parseInlineTokens(text)) {
        if (segment.type === 'explainer' && !seen.has(segment.termId)) {
          const explainer = module.explainers[segment.termId];
          if (explainer) {
            seen.add(segment.termId);
            items.push({ termId: segment.termId, explainer });
          }
        }
      }
    }
    return items;
  }, [activeTeachingCard, module.explainers]);

  const ratingPreviews = useMemo(() => {
    if (!activeRecallQuestion) return null;
    return previewRecallRatings(storedCards[activeRecallQuestion.id]);
  }, [activeRecallQuestion, storedCards]);

  const handleExplainerTap = useCallback(
    (termId: string, explainer: InlineExplainer) => {
      explainersTappedCountRef.current += 1;
      onSelectExplainer(termId, explainer);
    },
    [onSelectExplainer],
  );

  const emitCompletionOnce = useCallback(() => {
    if (completedEmittedRef.current) return;
    completedEmittedRef.current = true;
    const durationSec = Math.max(
      1,
      Math.round((Date.now() - openedAtMsRef.current) / 1000),
    );
    onCompleteModule(module, durationSec, explainersTappedCountRef.current);
  }, [module, onCompleteModule]);

  const goPrev = useCallback(() => {
    setStepIndex((idx) => {
      if (idx === 0) return idx;
      triggerCardHaptic();
      return idx - 1;
    });
  }, [triggerCardHaptic]);

  const goNext = useCallback(() => {
    setStepIndex((idx) => {
      if (idx >= totalSteps - 1) return idx;
      triggerCardHaptic();
      return idx + 1;
    });
  }, [totalSteps, triggerCardHaptic]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'ArrowLeft') {
        goPrev();
      } else if (event.key === 'ArrowRight' && !isRecallStep) {
        goNext();
      } else if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [goNext, goPrev, isRecallStep, onClose]);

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

    const atStartEdge = stepIndex === 0 && deltaX > 0;
    const atEndEdge = stepIndex === totalSteps - 1 && deltaX < 0;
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
      // Do not swipe forward past an unrated recall card
      if (
        isRecallStep &&
        activeRecallQuestion &&
        !ratedThisSession[activeRecallQuestion.id]
      ) {
        return;
      }
      goNext();
    } else {
      goPrev();
    }
  };

  const scheduledForActiveRecall = activeRecallQuestion
    ? ratedThisSession[activeRecallQuestion.id]
    : undefined;

  return (
    <div
      className="fixed inset-0 z-40 bg-paper flex flex-col"
      role="dialog"
      aria-modal="true"
      aria-label={module.title}
    >
      {/* Compact Top Reader Chrome */}
      <header className="max-w-xl w-full mx-auto px-4 pb-2 safe-top border-b border-line bg-paper">
        <div className="flex items-center justify-between gap-2 mb-1.5">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[42px] text-xs font-medium px-3.5 py-2 rounded-xl bg-chip text-ink hover:opacity-85 transition-opacity cursor-pointer"
          >
            ← Learn
          </button>

          <span className="text-xs font-semibold tabular-nums text-muted px-1">
            {isRecallStep
              ? `Recall ${String(recallIndex + 1)} / ${String(recallCount)}`
              : `Card ${String(stepIndex + 1)} / ${String(teachingCount)}`}
          </span>
        </div>

        {/* Segmented Progress Bar (Accent for Teaching Cards, Green for Recall Checks) */}
        <div
          className="flex gap-1.5"
          role="tablist"
          aria-label="Module progress"
        >
          {Array.from({ length: totalSteps }, (_, idx) => {
            const isRecallSeg = idx >= teachingCount;
            const isReached = idx <= stepIndex;
            const isCurrent = idx === stepIndex;
            return (
              <button
                key={idx}
                type="button"
                role="tab"
                aria-selected={isCurrent}
                aria-label={
                  isRecallSeg
                    ? `Recall question ${String(idx - teachingCount + 1)}`
                    : `Teaching card ${String(idx + 1)}`
                }
                onClick={() => {
                  if (idx <= stepIndex) {
                    triggerCardHaptic();
                    setStepIndex(idx);
                  }
                }}
                className="flex-1 py-1.5 cursor-pointer"
              >
                <span
                  className={`block h-1.5 w-full rounded-full transition-colors ${
                    isReached
                      ? isRecallSeg
                        ? 'bg-success'
                        : 'bg-accent-solid'
                      : 'bg-line'
                  }`}
                />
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
        {stepIndex === 0 ? (
          <div className="mb-3.5">
            <div className="text-xs font-semibold uppercase tracking-wider text-accent mb-1">
              {PILLAR_SHORT_LABELS[module.pillar_id]} ·{' '}
              {String(module.estimated_minutes)} min
            </div>
            <h2 className="font-serif text-lg sm:text-xl font-bold text-ink leading-snug">
              {module.title}
            </h2>
          </div>
        ) : (
          <div className="text-xs text-muted truncate mb-2.5">
            {PILLAR_SHORT_LABELS[module.pillar_id]} · {module.title}
          </div>
        )}

        {!isRecallStep && activeTeachingCard && (
          <article
            className={`flex-1 bg-card border border-line rounded-2xl p-5 sm:p-6 shadow-sm flex flex-col justify-between gap-6 ${
              isSwiping ? '' : 'transition-transform duration-200 ease-out'
            }`}
            style={{
              transform:
                dragX !== 0 ? `translateX(${String(dragX)}px)` : undefined,
            }}
          >
            <div>
              <div className="inline-block text-xs font-semibold uppercase tracking-wider px-2.5 py-1 rounded-lg bg-accent-soft text-accent mb-3.5">
                {activeTeachingCard.label}
              </div>

              <h3 className="font-serif reader-title font-bold text-ink leading-snug mb-4">
                {activeTeachingCard.title}
              </h3>

              <p className="reader-body text-ink leading-[1.7] mb-5">
                <RichTextWithExplainers
                  text={activeTeachingCard.body}
                  explainers={module.explainers}
                  onSelectExplainer={handleExplainerTap}
                />
              </p>

              {activeTeachingCard.bullets.length > 0 && (
                <ul className="space-y-3 border-t border-line pt-4">
                  {activeTeachingCard.bullets.map((bullet, bIdx) => (
                    <li
                      key={bIdx}
                      className="flex items-start gap-2.5 reader-bullet text-ink leading-relaxed"
                    >
                      <span className="mt-2 w-1.5 h-1.5 rounded-full bg-accent shrink-0" />
                      <span>
                        <RichTextWithExplainers
                          text={bullet}
                          explainers={module.explainers}
                          onSelectExplainer={handleExplainerTap}
                        />
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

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
                        handleExplainerTap(termId, explainer);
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
        )}

        {isRecallStep && activeRecallQuestion && (
          <article className="flex-1 bg-card border border-line rounded-2xl p-5 sm:p-6 shadow-sm flex flex-col justify-between gap-5">
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-block text-xs font-semibold uppercase tracking-wider px-2.5 py-1 rounded-lg bg-chip text-success">
                  Active Recall · {String(recallIndex + 1)} of{' '}
                  {String(recallCount)}
                </span>
                <span className="text-xs text-muted">Schedules FSRS</span>
              </div>

              <h3 className="font-serif reader-title font-bold text-ink leading-snug">
                {activeRecallQuestion.question}
              </h3>

              {revealed || scheduledForActiveRecall ? (
                <div className="rounded-xl border border-line bg-paper p-4">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-muted mb-1.5">
                    Key Takeaway
                  </div>
                  <p className="reader-body text-ink leading-relaxed">
                    {activeRecallQuestion.answer}
                  </p>
                </div>
              ) : (
                <div className="rounded-xl border border-dashed border-line p-5 text-center text-xs text-muted leading-relaxed">
                  Pause for a moment to recall the answer in your own words,
                  then tap <strong className="text-ink">Reveal Answer</strong>{' '}
                  below.
                </div>
              )}

              {scheduledForActiveRecall && (
                <div className="rounded-xl bg-chip px-3.5 py-2.5 text-xs font-semibold text-success">
                  ✓ Scheduled on-device · Next check in{' '}
                  {scheduledForActiveRecall}
                </div>
              )}
            </div>
          </article>
        )}
      </main>

      {/* Bottom Thumb Navigation & FSRS Rating Footer */}
      <footer className="max-w-xl w-full mx-auto px-4 pt-2.5 border-t border-line bg-paper safe-bottom">
        {!isRecallStep && (
          <div className="flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={goPrev}
              disabled={stepIndex === 0}
              className="min-h-[48px] px-4 py-3 rounded-xl border border-line bg-card text-sm font-medium text-ink disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
            >
              ← Prev
            </button>

            <button
              type="button"
              onClick={goNext}
              className="min-h-[48px] flex-1 py-3 px-5 rounded-xl bg-accent-solid text-accent-ink text-sm font-semibold hover:opacity-95 transition-opacity cursor-pointer"
            >
              {stepIndex < teachingCount - 1
                ? `Next Card (${String(stepIndex + 2)}/${String(teachingCount)}) →`
                : 'Start Recall Check →'}
            </button>
          </div>
        )}

        {isRecallStep &&
          activeRecallQuestion &&
          !revealed &&
          !scheduledForActiveRecall && (
            <div className="flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={goPrev}
                className="min-h-[48px] px-4 py-3 rounded-xl border border-line bg-card text-sm font-medium text-ink cursor-pointer"
              >
                ← Back
              </button>
              <button
                type="button"
                onClick={() => {
                  revealedAfterMsRef.current = Math.max(
                    0,
                    Date.now() - questionShownAtMsRef.current,
                  );
                  setRevealed(true);
                }}
                className="min-h-[48px] flex-1 py-3 px-5 rounded-xl bg-accent-solid text-accent-ink text-sm font-semibold hover:opacity-95 transition-opacity cursor-pointer"
              >
                Reveal Answer
              </button>
            </div>
          )}

        {isRecallStep &&
          activeRecallQuestion &&
          revealed &&
          !scheduledForActiveRecall &&
          ratingPreviews && (
            <div className="space-y-1.5">
              <div className="text-xs text-center text-muted">
                How easily did this come to mind?
              </div>
              <div
                className="grid grid-cols-4 gap-1.5"
                role="group"
                aria-label="Rate recall difficulty"
              >
                {RECALL_RATINGS.map((rating) => (
                  <button
                    key={rating}
                    type="button"
                    onClick={() => {
                      const thinkingMs =
                        revealedAfterMsRef.current ||
                        Math.max(0, Date.now() - questionShownAtMsRef.current);
                      const res = onRateRecall(
                        {
                          cardId: activeRecallQuestion.id,
                          moduleId: module.id,
                          moduleTitle: module.title,
                          pillarId: module.pillar_id,
                          question: activeRecallQuestion.question,
                          answer: activeRecallQuestion.answer,
                        },
                        rating,
                        thinkingMs,
                      );
                      triggerCardHaptic();
                      setRatedThisSession((prev) => ({
                        ...prev,
                        [activeRecallQuestion.id]: res.scheduledLabel,
                      }));
                    }}
                    className="min-h-[52px] py-2 px-1 rounded-xl border border-line bg-card hover:border-accent text-xs font-semibold text-ink flex flex-col items-center justify-center cursor-pointer transition-colors"
                  >
                    <span>{rating}</span>
                    <span className="text-[11px] font-normal text-muted">
                      {ratingPreviews[rating].label}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}

        {isRecallStep &&
          activeRecallQuestion &&
          Boolean(scheduledForActiveRecall) && (
            <button
              type="button"
              onClick={() => {
                if (stepIndex < totalSteps - 1) {
                  goNext();
                } else {
                  if (isNativeCapacitorRuntime()) {
                    void Haptics.notification({
                      type: NotificationType.Success,
                    }).catch(() => {});
                  }
                  emitCompletionOnce();
                  onClose();
                }
              }}
              className="min-h-[48px] w-full py-3 px-5 rounded-xl bg-accent-solid text-accent-ink text-sm font-semibold hover:opacity-95 transition-opacity cursor-pointer"
            >
              {stepIndex < totalSteps - 1
                ? 'Next Recall Question →'
                : '✓ Module Complete · Done'}
            </button>
          )}
      </footer>
    </div>
  );
}
