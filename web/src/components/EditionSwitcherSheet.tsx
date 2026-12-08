import { useEffect } from 'react';
import { formatEditionDateShort } from '../lib/api';
import type { EditionIndexEntry } from '../types/edition';

interface EditionSwitcherSheetProps {
  isOpen: boolean;
  editions: EditionIndexEntry[];
  activeDate: string;
  latestDate: string | undefined;
  onSelectDate: (date: string) => void;
  onClose: () => void;
}

export function EditionSwitcherSheet({
  isOpen,
  editions,
  activeDate,
  latestDate,
  onSelectDate,
  onClose,
}: EditionSwitcherSheetProps) {
  useEffect(() => {
    if (!isOpen) return;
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
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center"
      style={{ backgroundColor: 'var(--backdrop-overlay)' }}
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="edition-switcher-title"
    >
      <div
        className="w-full max-w-lg bg-card border-t border-line rounded-t-2xl p-5 sm:p-6 shadow-2xl max-h-[80vh] overflow-y-auto safe-bottom"
        onClick={(e) => {
          e.stopPropagation();
        }}
      >
        <div className="w-10 h-1 bg-line rounded-full mx-auto mb-4" />

        <div className="flex items-center justify-between mb-4">
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-wider text-muted">
              Rolling 7-Day Archive
            </div>
            <h3
              id="edition-switcher-title"
              className="font-serif text-lg font-bold text-ink"
            >
              Switch Daily Edition
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-xs font-medium px-2.5 py-1.5 rounded-lg bg-chip text-muted hover:text-ink cursor-pointer"
          >
            Close
          </button>
        </div>

        <div className="space-y-2.5">
          {editions.map((entry) => {
            const isSelected = entry.date === activeDate;
            const isLatest = entry.date === (latestDate ?? editions[0]?.date);

            return (
              <button
                key={entry.date}
                type="button"
                onClick={() => {
                  onSelectDate(entry.date);
                  onClose();
                }}
                className={`w-full text-left rounded-xl p-3.5 border transition-colors cursor-pointer ${
                  isSelected
                    ? 'border-accent bg-accent-soft'
                    : 'border-line bg-paper hover:bg-chip'
                }`}
              >
                <div className="flex items-center justify-between gap-2 mb-1">
                  <div className="flex items-center gap-2">
                    <span className="font-serif font-bold text-sm text-ink">
                      {formatEditionDateShort(entry.date)}
                    </span>
                    {isLatest && (
                      <span className="text-[10px] font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded bg-accent text-white">
                        Latest
                      </span>
                    )}
                  </div>
                  <span className="text-xs text-muted">
                    {entry.deck_count} briefs
                  </span>
                </div>
                <p className="text-xs text-muted line-clamp-2 leading-relaxed">
                  {entry.summary}
                </p>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
