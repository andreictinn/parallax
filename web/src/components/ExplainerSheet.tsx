import { useEffect } from 'react';
import type { InlineExplainer } from '../types/edition';

interface ExplainerSheetProps {
  explainer: InlineExplainer | null;
  onClose: () => void;
}

export function ExplainerSheet({ explainer, onClose }: ExplainerSheetProps) {
  useEffect(() => {
    if (!explainer) return;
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
  }, [explainer, onClose]);

  if (!explainer) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center"
      style={{ backgroundColor: 'var(--backdrop-overlay)' }}
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="explainer-sheet-title"
    >
      <div
        className="w-full max-w-lg bg-card border-t border-line rounded-t-2xl p-5 sm:p-6 shadow-2xl safe-bottom"
        onClick={(e) => {
          e.stopPropagation();
        }}
      >
        <div className="w-10 h-1 bg-line rounded-full mx-auto mb-4" />

        <div className="flex items-start justify-between gap-3 mb-3">
          <div>
            <span className="inline-block text-[11px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded bg-accent-soft text-accent mb-1.5">
              {explainer.category}
            </span>
            <h3
              id="explainer-sheet-title"
              className="font-serif text-xl font-bold text-ink leading-snug"
            >
              {explainer.term}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-xs font-medium px-2.5 py-1.5 rounded-lg bg-chip text-muted hover:text-ink transition-colors cursor-pointer"
            aria-label="Close explainer"
          >
            Done
          </button>
        </div>

        <p className="text-sm text-ink leading-relaxed mb-4">
          {explainer.definition}
        </p>

        <div className="rounded-xl bg-chip border-l-4 border-accent p-3.5">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-accent mb-1">
            Why It Matters Here
          </div>
          <p className="text-sm text-ink leading-relaxed">
            {explainer.why_it_matters}
          </p>
        </div>
      </div>
    </div>
  );
}
