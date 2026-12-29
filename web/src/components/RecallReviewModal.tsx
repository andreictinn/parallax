import { useEffect, useMemo, useRef, useState } from 'react';
import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics';
import { isNativeCapacitorRuntime } from '../lib/api';
import {
  previewRecallRatings,
  RECALL_RATINGS,
  type RecallCardMeta,
  type RecallRatingLabel,
  type StoredRecallCard,
} from '../lib/learning';
import { PILLAR_SHORT_LABELS } from '../types/modules';

interface RecallReviewModalProps {
  queue: StoredRecallCard[];
  storedCards: Record<string, StoredRecallCard>;
  onRateRecall: (
    meta: RecallCardMeta,
    rating: RecallRatingLabel,
    thinkingMs: number,
  ) => void;
  onArchiveCard: (cardId: string) => void;
  onJumpToModule: (cardId: string, moduleId: string) => void;
  onClose: () => void;
}

export function RecallReviewModal({
  queue,
  storedCards,
  onRateRecall,
  onArchiveCard,
  onJumpToModule,
  onClose,
}: RecallReviewModalProps) {
  const [index, setIndex] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const questionShownAtMsRef = useRef<number>(Date.now());
  const revealedAfterMsRef = useRef<number>(0);

  const activeCard = queue[index];

  useEffect(() => {
    setRevealed(false);
    questionShownAtMsRef.current = Date.now();
    revealedAfterMsRef.current = 0;
  }, [index]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [onClose]);

  const ratingPreviews = useMemo(() => {
    if (!activeCard) return null;
    const latest = storedCards[activeCard.cardId] ?? activeCard;
    return previewRecallRatings(latest);
  }, [activeCard, storedCards]);

  if (!activeCard) {
    return null;
  }

  const advanceOrFinish = () => {
    if (index < queue.length - 1) {
      if (isNativeCapacitorRuntime()) {
        void Haptics.impact({ style: ImpactStyle.Light }).catch(() => {});
      }
      setIndex((i) => i + 1);
    } else {
      if (isNativeCapacitorRuntime()) {
        void Haptics.notification({
          type: NotificationType.Success,
        }).catch(() => {});
      }
      onClose();
    }
  };

  return (
    <div
      className="fixed inset-0 z-40 bg-paper flex flex-col"
      role="dialog"
      aria-modal="true"
      aria-label="Spaced recall review"
    >
      <header className="max-w-xl w-full mx-auto px-4 pb-2.5 safe-top border-b border-line bg-paper">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[42px] text-xs font-medium px-3.5 py-2 rounded-xl bg-chip text-ink hover:opacity-85 transition-opacity cursor-pointer"
          >
            ← Learn
          </button>

          <span className="text-xs font-semibold tabular-nums text-muted">
            Review {String(index + 1)} / {String(queue.length)}
          </span>
        </div>
      </header>

      <main className="flex-1 max-w-xl w-full mx-auto px-4 py-4 flex flex-col overflow-y-auto">
        <div className="flex items-center justify-between gap-2 text-xs mb-3">
          <span className="font-semibold text-accent truncate">
            {PILLAR_SHORT_LABELS[activeCard.pillarId]} ·{' '}
            {activeCard.moduleTitle}
          </span>
          <button
            type="button"
            onClick={() => {
              onJumpToModule(activeCard.cardId, activeCard.moduleId);
            }}
            className="shrink-0 underline text-muted hover:text-accent cursor-pointer"
          >
            Re-read module
          </button>
        </div>

        <article className="flex-1 bg-card border border-line rounded-2xl p-5 sm:p-6 shadow-sm flex flex-col justify-between gap-5">
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-block text-xs font-semibold uppercase tracking-wider px-2.5 py-1 rounded-lg bg-accent-soft text-accent">
                Due Recall Check
              </span>
              <span className="text-xs text-muted">
                Rep #{String(activeCard.fsrs.reps + 1)}
              </span>
            </div>

            <h2 className="font-serif reader-title font-bold text-ink leading-snug">
              {activeCard.question}
            </h2>

            {revealed ? (
              <div className="rounded-xl border border-line bg-paper p-4">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-muted mb-1.5">
                  Answer
                </div>
                <p className="reader-body text-ink leading-relaxed">
                  {activeCard.answer}
                </p>
              </div>
            ) : (
              <div className="rounded-xl border border-dashed border-line p-5 text-center text-xs text-muted leading-relaxed">
                Pause for a few seconds to retrieve the idea, then tap{' '}
                <strong className="text-ink">Reveal Answer</strong>.
              </div>
            )}
          </div>

          <div className="pt-3 border-t border-line flex items-center justify-between gap-2 text-xs text-muted">
            <span>Know this cold forever?</span>
            <button
              type="button"
              onClick={() => {
                onArchiveCard(activeCard.cardId);
                advanceOrFinish();
              }}
              className="font-medium underline hover:text-accent cursor-pointer"
            >
              Archive card
            </button>
          </div>
        </article>
      </main>

      <footer className="max-w-xl w-full mx-auto px-4 pt-2.5 border-t border-line bg-paper safe-bottom">
        {!revealed ? (
          <button
            type="button"
            onClick={() => {
              revealedAfterMsRef.current = Math.max(
                0,
                Date.now() - questionShownAtMsRef.current,
              );
              setRevealed(true);
            }}
            className="min-h-[48px] w-full py-3 px-5 rounded-xl bg-accent-solid text-accent-ink text-sm font-semibold hover:opacity-95 transition-opacity cursor-pointer"
          >
            Reveal Answer
          </button>
        ) : (
          ratingPreviews && (
            <div className="space-y-1.5">
              <div className="text-xs text-center text-muted">
                Rate recall to schedule next check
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
                      onRateRecall(
                        {
                          cardId: activeCard.cardId,
                          moduleId: activeCard.moduleId,
                          moduleTitle: activeCard.moduleTitle,
                          pillarId: activeCard.pillarId,
                          question: activeCard.question,
                          answer: activeCard.answer,
                        },
                        rating,
                        thinkingMs,
                      );
                      advanceOrFinish();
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
          )
        )}
      </footer>
    </div>
  );
}
