/**
 * OWASP LLM05 Safe Inline Explainer Tokenizer.
 *
 * Deterministically converts `{{term_id|Display Text}}` markers into plain data
 * segments so React renders interactive buttons without `dangerouslySetInnerHTML`.
 */

export type InlineSegment =
  | { type: 'text'; value: string }
  | { type: 'explainer'; termId: string; label: string };

const TOKEN_PATTERN = /\{\{([a-z0-9_]+)\|([^{}|]+)\}\}/g;

export function parseInlineTokens(input: string): InlineSegment[] {
  if (!input) return [];

  const segments: InlineSegment[] = [];
  let cursor = 0;

  for (const match of input.matchAll(TOKEN_PATTERN)) {
    const matchIndex = match.index;
    const fullMatch = match[0];
    const termId = match[1];
    const label = match[2];

    if (termId === undefined || label === undefined) {
      continue;
    }

    if (matchIndex > cursor) {
      segments.push({
        type: 'text',
        value: input.slice(cursor, matchIndex),
      });
    }

    const trimmedLabel = label.trim();
    if (trimmedLabel.length > 0) {
      segments.push({
        type: 'explainer',
        termId,
        label: trimmedLabel,
      });
    } else {
      segments.push({
        type: 'text',
        value: fullMatch,
      });
    }

    cursor = matchIndex + fullMatch.length;
  }

  if (cursor < input.length) {
    segments.push({
      type: 'text',
      value: input.slice(cursor),
    });
  }

  return segments;
}

export function stripInlineTokens(input: string): string {
  return parseInlineTokens(input)
    .map((seg) => (seg.type === 'text' ? seg.value : seg.label))
    .join('');
}
