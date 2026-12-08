import { useEffect } from 'react';
import { formatEditionDateShort } from '../lib/api';
import type { StoryThread } from '../types/edition';

interface ThreadSheetProps {
  thread: StoryThread | null;
  currentHeadline?: string;
  currentDate?: string;
  onClose: () => void;
}

export function ThreadSheet({
  thread,
  currentHeadline,
  currentDate,
  onClose,
}: ThreadSheetProps) {
  useEffect(() => {
    if (!thread) return;
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKey, true);
    return () => {
      window.removeEventListener('keydown', handleKey, true);
    };
  }, [thread, onClose]);

  if (!thread) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center"
      style={{ backgroundColor: 'var(--backdrop-overlay)' }}
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="thread-sheet-title"
    >
      <div
        className="w-full max-w-lg bg-card border-t border-line rounded-t-2xl p-5 sm:p-6 shadow-2xl max-h-[82vh] overflow-y-auto safe-bottom"
        onClick={(e) => {
          e.stopPropagation();
        }}
      >
        <div className="w-10 h-1 bg-line rounded-full mx-auto mb-4" />

        <div className="flex items-start justify-between gap-3 mb-4">
          <div>
            <span className="inline-block text-[11px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded bg-chip text-muted mb-1.5">
              ↺ Previously On · Story Thread
            </span>
            <h3
              id="thread-sheet-title"
              className="font-serif text-lg font-bold text-ink leading-snug"
            >
              {thread.thread_title}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-xs font-medium px-2.5 py-1.5 rounded-lg bg-chip text-muted hover:text-ink transition-colors cursor-pointer"
            aria-label="Close story timeline"
          >
            Close
          </button>
        </div>

        <ol className="relative border-l-2 border-line ml-2.5 space-y-4 pl-5 py-1">
          {thread.prior_beats.map((beat, idx) => (
            <li key={`${beat.date}-${String(idx)}`} className="relative">
              <span className="absolute -left-[25px] top-1.5 w-2.5 h-2.5 rounded-full bg-muted ring-4 ring-card" />
              <div className="text-xs font-semibold uppercase tracking-wide text-muted mb-0.5">
                {formatEditionDateShort(beat.date)}
              </div>
              <p className="text-sm text-ink leading-relaxed">{beat.summary}</p>
            </li>
          ))}

          {currentHeadline && (
            <li className="relative">
              <span className="absolute -left-[26px] top-1.5 w-3 h-3 rounded-full bg-accent ring-4 ring-card" />
              <div className="text-xs font-semibold uppercase tracking-wide text-accent mb-0.5">
                {currentDate ? `${formatEditionDateShort(currentDate)} · Today` : 'Today'}
              </div>
              <p className="text-sm font-medium text-ink leading-relaxed">
                {currentHeadline}
              </p>
            </li>
          )}
        </ol>
      </div>
    </div>
  );
}
