import { formatEditionDateShort } from '../lib/api';
import type { StoryThread } from '../types/edition';
import { BottomSheet } from './BottomSheet';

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
  return (
    <BottomSheet
      isOpen={Boolean(thread)}
      onClose={onClose}
      labelledBy="thread-sheet-title"
    >
      {thread && (
        <>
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
              className="min-h-[44px] text-xs font-medium px-3.5 py-2 rounded-lg bg-chip text-muted hover:text-ink transition-colors cursor-pointer"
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
                <p className="text-sm text-ink leading-relaxed">
                  {beat.summary}
                </p>
              </li>
            ))}

            {currentHeadline && (
              <li className="relative">
                <span className="absolute -left-[26px] top-1.5 w-3 h-3 rounded-full bg-accent ring-4 ring-card" />
                <div className="text-xs font-semibold uppercase tracking-wide text-accent mb-0.5">
                  {currentDate
                    ? `${formatEditionDateShort(currentDate)} · Today`
                    : 'Today'}
                </div>
                <p className="text-sm font-medium text-ink leading-relaxed">
                  {currentHeadline}
                </p>
              </li>
            )}
          </ol>
        </>
      )}
    </BottomSheet>
  );
}
