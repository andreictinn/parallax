/**
 * TypeScript contract matching `schemas/modules.v1.json` (Single Source of Truth).
 */

import type { InlineExplainer } from './edition';

export type PillarId =
  | 'history-power'
  | 'human-nature-eq'
  | 'mental-models'
  | 'plain-english-tech'
  | 'science-craft-wonder';

export type ModuleDepth = '101' | 'practitioner';
export type ModuleStatus = 'available' | 'queued';

export interface ModuleCard {
  label: string;
  title: string;
  body: string;
  bullets: string[];
}

export interface RecallQuestion {
  id: string;
  question: string;
  answer: string;
}

export interface MicrolearningModule {
  schema_version: '1.0';
  id: string;
  pillar_id: PillarId;
  pillar_title: string;
  title: string;
  learning_goal: string;
  depth: ModuleDepth;
  estimated_minutes: number;
  generated_at: string;
  cards: ModuleCard[];
  explainers: Record<string, InlineExplainer>;
  recall_questions: RecallQuestion[];
}

export interface ModuleManifestEntry {
  id: string;
  pillar_id: PillarId;
  pillar_title: string;
  title: string;
  learning_goal: string;
  depth: ModuleDepth;
  estimated_minutes: number;
  status: ModuleStatus;
  card_count: number;
  recall_count: number;
}

export interface ModulesManifest {
  schema_version: '1.0';
  updated_at: string;
  modules: ModuleManifestEntry[];
}

export const PILLAR_SHORT_LABELS: Record<PillarId, string> = {
  'history-power': 'History & Power',
  'human-nature-eq': 'EQ & Presence',
  'mental-models': 'Mental Models',
  'plain-english-tech': 'How Tech Works',
  'science-craft-wonder': 'Science & Craft',
};

export const ALL_PILLAR_IDS: readonly PillarId[] = [
  'history-power',
  'human-nature-eq',
  'mental-models',
  'plain-english-tech',
  'science-craft-wonder',
] as const;

const VALID_PILLARS = new Set<string>(ALL_PILLAR_IDS);
const VALID_DEPTHS = new Set<string>(['101', 'practitioner']);
const VALID_STATUSES = new Set<string>(['available', 'queued']);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function isPillarId(value: unknown): value is PillarId {
  return typeof value === 'string' && VALID_PILLARS.has(value);
}

export function isValidModulesManifest(
  data: unknown,
): data is ModulesManifest {
  if (!isRecord(data)) return false;
  if (data['schema_version'] !== '1.0') return false;
  if (typeof data['updated_at'] !== 'string') return false;
  if (!Array.isArray(data['modules'])) return false;

  return data['modules'].every(
    (item) =>
      isRecord(item) &&
      typeof item['id'] === 'string' &&
      isPillarId(item['pillar_id']) &&
      typeof item['pillar_title'] === 'string' &&
      typeof item['title'] === 'string' &&
      typeof item['learning_goal'] === 'string' &&
      typeof item['depth'] === 'string' &&
      VALID_DEPTHS.has(item['depth']) &&
      typeof item['estimated_minutes'] === 'number' &&
      typeof item['status'] === 'string' &&
      VALID_STATUSES.has(item['status']) &&
      typeof item['card_count'] === 'number' &&
      typeof item['recall_count'] === 'number',
  );
}

export function isValidMicrolearningModule(
  data: unknown,
): data is MicrolearningModule {
  if (!isRecord(data)) return false;
  if (data['schema_version'] !== '1.0') return false;
  if (typeof data['id'] !== 'string' || data['id'].length === 0) return false;
  if (!isPillarId(data['pillar_id'])) return false;
  if (typeof data['pillar_title'] !== 'string') return false;
  if (typeof data['title'] !== 'string') return false;
  if (typeof data['learning_goal'] !== 'string') return false;
  if (typeof data['depth'] !== 'string' || !VALID_DEPTHS.has(data['depth'])) {
    return false;
  }
  if (typeof data['estimated_minutes'] !== 'number') return false;
  if (
    !Array.isArray(data['cards']) ||
    data['cards'].length < 4 ||
    data['cards'].length > 6
  ) {
    return false;
  }
  if (!isRecord(data['explainers'])) return false;
  if (
    !Array.isArray(data['recall_questions']) ||
    data['recall_questions'].length < 1 ||
    data['recall_questions'].length > 2
  ) {
    return false;
  }

  const cardsOk = data['cards'].every(
    (card) =>
      isRecord(card) &&
      typeof card['label'] === 'string' &&
      typeof card['title'] === 'string' &&
      typeof card['body'] === 'string' &&
      Array.isArray(card['bullets']),
  );

  const recallOk = data['recall_questions'].every(
    (q) =>
      isRecord(q) &&
      typeof q['id'] === 'string' &&
      typeof q['question'] === 'string' &&
      typeof q['answer'] === 'string',
  );

  return cardsOk && recallOk;
}
