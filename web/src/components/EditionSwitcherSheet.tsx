import { formatEditionDateShort, localIsoDate } from '../lib/api';
import type { EditionIndexEntry } from '../types/edition';
import { BottomSheet } from './BottomSheet';

interface EditionSwitcherSheetProps {
  isOpen: boolean;
  editions: EditionIndexEntry[];
  activeDate: string;
  latestDate: string | undefined;
  isRefreshing?: boolean;
  onRefresh?: () => void;
  onSelectDate: (date: string) => void;
  onClose: () => void;
}

export function EditionSwitcherSheet({
  isOpen,
  editions,
  activeDate,
  latestDate,
  isRefreshing = false,
  onRefresh,
  onSelectDate,
  onClose,
}: EditionSwitcherSheetProps) {
  const today = localIsoDate(new Date());

  return (
    <BottomSheet
      isOpen={isOpen}
      onClose={onClose}
      labelledBy="edition-switcher-title"
      maxHeightClass="max-h-[80vh]"
    >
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
        <div className="flex items-center gap-2">
          {onRefresh && (
            <button
              type="button"
              onClick={onRefresh}
              disabled={isRefreshing}
              className="min-h-[44px] text-xs font-medium px-3 py-2 rounded-lg bg-chip text-ink hover:text-accent disabled:opacity-50 cursor-pointer disabled:cursor-wait"
              aria-label="Check for latest edition"
            >
              {isRefreshing ? 'Checking…' : '↻ Refresh'}
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] text-xs font-medium px-3.5 py-2 rounded-lg bg-chip text-muted hover:text-ink cursor-pointer"
          >
            Close
          </button>
        </div>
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
                    <span className="text-[10px] font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded bg-accent-solid text-accent-ink">
                      Latest
                    </span>
                  )}
                  {entry.date > today && (
                    <span className="text-[10px] font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded bg-chip text-ink">
                      Tomorrow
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
    </BottomSheet>
  );
}
