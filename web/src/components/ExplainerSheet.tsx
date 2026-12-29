import type { InlineExplainer } from '../types/edition';
import { BottomSheet } from './BottomSheet';

interface ExplainerSheetProps {
  explainer: InlineExplainer | null;
  onClose: () => void;
}

export function ExplainerSheet({ explainer, onClose }: ExplainerSheetProps) {
  return (
    <BottomSheet
      isOpen={Boolean(explainer)}
      onClose={onClose}
      labelledBy="explainer-sheet-title"
    >
      {explainer && (
        <>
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
              className="min-h-[44px] text-xs font-medium px-3.5 py-2 rounded-lg bg-chip text-muted hover:text-ink transition-colors cursor-pointer"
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

          <p className="mt-3 text-xs text-muted leading-relaxed">
            Background written by AI, not checked against sources.
          </p>
        </>
      )}
    </BottomSheet>
  );
}
