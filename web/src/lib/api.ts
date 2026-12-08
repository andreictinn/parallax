import {
  isValidDailyEdition,
  isValidEditionIndex,
  type DailyEdition,
  type EditionIndex,
} from '../types/edition';

export async function fetchEditionIndex(): Promise<EditionIndex> {
  const response = await fetch('./data/editions/index.json', {
    headers: { Accept: 'application/json' },
  });
  if (!response.ok) {
    throw new Error(`Unable to load edition index (HTTP ${String(response.status)})`);
  }
  const json: unknown = await response.json();
  if (!isValidEditionIndex(json)) {
    throw new Error('Edition index failed schema v1.0 contract check.');
  }
  return json;
}

export async function fetchDailyEdition(date: string): Promise<DailyEdition> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    throw new Error(`Invalid edition date format: ${date}`);
  }
  const response = await fetch(`./data/editions/${date}.json`, {
    headers: { Accept: 'application/json' },
  });
  if (!response.ok) {
    throw new Error(`Unable to load edition ${date} (HTTP ${String(response.status)})`);
  }
  const json: unknown = await response.json();
  if (!isValidDailyEdition(json)) {
    throw new Error(`Edition ${date} failed schema v1.0 contract check.`);
  }
  return json;
}

const SHORT_FORMATTER = new Intl.DateTimeFormat('en-GB', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
});

const LONG_FORMATTER = new Intl.DateTimeFormat('en-GB', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});

export function formatEditionDateShort(isoDate: string): string {
  const ms = Date.parse(`${isoDate}T12:00:00Z`);
  if (Number.isNaN(ms)) return isoDate;
  return SHORT_FORMATTER.format(new Date(ms));
}

export function formatEditionDateLong(isoDate: string): string {
  const ms = Date.parse(`${isoDate}T12:00:00Z`);
  if (Number.isNaN(ms)) return isoDate;
  return LONG_FORMATTER.format(new Date(ms));
}
