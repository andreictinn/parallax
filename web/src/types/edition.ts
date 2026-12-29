/**
 * TypeScript contract matching `schemas/edition.v1.json` (Single Source of Truth).
 */

export type TrackId =
  | 'core-geopolitics'
  | 'enterprise-ai'
  | 'uk-northwest-money'
  | 'macro-energy-climate'
  | 'frontier-science'
  | 'pc-film-sff';

export type TrackLayer = 'push' | 'pull';

export type CardSlot = 'signal' | 'context' | 'ripples' | 'watch_next';

export interface SourceCitation {
  outlet: string;
  title: string;
  url: string;
  published_at?: string | null;
}

export interface StoryThreadBeat {
  date: string;
  summary: string;
}

export interface StoryThread {
  thread_id: string;
  thread_title: string;
  prior_beats: StoryThreadBeat[];
}

export interface InlineExplainer {
  term: string;
  category: string;
  definition: string;
  why_it_matters: string;
}

export interface DeckCard {
  slot: CardSlot;
  label: string;
  title: string;
  body: string;
  bullets: string[];
}

export interface StoryDeck {
  id: string;
  kicker: string;
  headline: string;
  reading_seconds: number;
  thread?: StoryThread | null;
  cards: [DeckCard, DeckCard, DeckCard, DeckCard];
  explainers: Record<string, InlineExplainer>;
  sources: SourceCitation[];
  /** True if every cited source belongs to one publisher. Absent in older editions. */
  single_source?: boolean | null;
}

export function isSingleSource(deck: StoryDeck): boolean {
  return deck.single_source ?? deck.sources.length === 1;
}

export interface Track {
  id: TrackId;
  title: string;
  layer: TrackLayer;
  daily_cap: number;
  decks: StoryDeck[];
}

export interface DailyEdition {
  schema_version: '1.0';
  edition_date: string;
  generated_at: string;
  edition_summary: string;
  tracks: Track[];
}

export interface EditionIndexEntry {
  date: string;
  summary: string;
  deck_count: number;
  core_count: number;
}

export interface EditionIndex {
  schema_version: '1.0';
  updated_at: string;
  latest_date?: string;
  editions: EditionIndexEntry[];
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function isValidEditionIndex(data: unknown): data is EditionIndex {
  if (!isRecord(data)) return false;
  if (data['schema_version'] !== '1.0') return false;
  if (!Array.isArray(data['editions'])) return false;
  return data['editions'].every(
    (item) =>
      isRecord(item) &&
      typeof item['date'] === 'string' &&
      ISO_DATE_RE.test(item['date']) &&
      typeof item['summary'] === 'string',
  );
}

export function isValidDailyEdition(data: unknown): data is DailyEdition {
  if (!isRecord(data)) return false;
  if (data['schema_version'] !== '1.0') return false;
  if (
    typeof data['edition_date'] !== 'string' ||
    !ISO_DATE_RE.test(data['edition_date'])
  ) {
    return false;
  }
  if (typeof data['edition_summary'] !== 'string') return false;
  if (!Array.isArray(data['tracks']) || data['tracks'].length === 0) {
    return false;
  }
  return data['tracks'].every(
    (track) =>
      isRecord(track) &&
      typeof track['id'] === 'string' &&
      typeof track['title'] === 'string' &&
      Array.isArray(track['decks']) &&
      track['decks'].every(
        (deck) =>
          isRecord(deck) &&
          typeof deck['id'] === 'string' &&
          typeof deck['headline'] === 'string' &&
          Array.isArray(deck['cards']) &&
          deck['cards'].length === 4 &&
          isRecord(deck['explainers']) &&
          Array.isArray(deck['sources']),
      ),
  );
}
