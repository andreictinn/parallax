import { parseInlineTokens } from '../lib/tokens';
import type { InlineExplainer } from '../types/edition';

interface RichTextWithExplainersProps {
  text: string;
  explainers: Record<string, InlineExplainer>;
  onSelectExplainer: (termId: string, explainer: InlineExplainer) => void;
}

export function RichTextWithExplainers({
  text,
  explainers,
  onSelectExplainer,
}: RichTextWithExplainersProps) {
  const segments = parseInlineTokens(text);

  return (
    <>
      {segments.map((segment, index) => {
        if (segment.type === 'text') {
          return <span key={index}>{segment.value}</span>;
        }

        const explainer = explainers[segment.termId];
        if (!explainer) {
          return <span key={index}>{segment.label}</span>;
        }

        return (
          <button
            key={`${segment.termId}-${String(index)}`}
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onSelectExplainer(segment.termId, explainer);
            }}
            className="explainer-pill inline font-medium text-accent hover:opacity-80 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent rounded-sm px-0.5 -mx-0.5 transition-opacity cursor-pointer"
            aria-label={`Explain ${explainer.term}`}
          >
            {segment.label}
          </button>
        );
      })}
    </>
  );
}
