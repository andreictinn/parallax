import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import type { DailyEdition } from '../types/edition';

const HEADLINE = /Romania and Littoral Allies Link Coastal Radar/i;

function showEdition(change: (edition: DailyEdition) => void) {
  const edition = JSON.parse(
    fs.readFileSync(
      path.resolve(__dirname, './fixtures/2026-12-08.json'),
      'utf-8',
    ).replace(/^\uFEFF/, ''),
  ) as DailyEdition;
  // Keep one Core story so the label can only belong to it
  edition.tracks[0]?.decks.splice(1);
  change(edition);
  const index = {
    schema_version: '1.0',
    updated_at: edition.generated_at,
    latest_date: edition.edition_date,
    editions: [
      {
        date: edition.edition_date,
        summary: 'x',
        deck_count: 1,
        core_count: 1,
      },
    ],
  };
  vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
    const url = input instanceof Request ? input.url : input.toString();
    if (url.endsWith('index.json')) {
      return Promise.resolve(new Response(JSON.stringify(index)));
    }
    if (url.endsWith(`${edition.edition_date}.json`)) {
      return Promise.resolve(new Response(JSON.stringify(edition)));
    }
    return Promise.resolve(new Response('Not found', { status: 404 }));
  });
  render(<App />);
}

function firstDeck(edition: DailyEdition) {
  const deck = edition.tracks[0]?.decks[0];
  if (!deck) throw new Error('fixture has no Core story');
  return deck;
}

describe('Single-source label', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('shows the label in the story list and in the reader', async () => {
    showEdition((edition) => {
      firstDeck(edition).single_source = true;
    });
    fireEvent.click(await screen.findByText(HEADLINE));
    await waitFor(() => {
      expect(screen.getAllByText('Single source')).toHaveLength(2);
    });
    fireEvent.click(screen.getByRole('tab', { name: /Card 4/i }));
    expect(
      screen.getByText(/relies on one publisher/i),
    ).toBeInTheDocument();
  });

  it('shows no label when separate publishers are cited', async () => {
    showEdition((edition) => {
      firstDeck(edition).single_source = false;
    });
    fireEvent.click(await screen.findByText(HEADLINE));
    expect(screen.queryByText('Single source')).not.toBeInTheDocument();
  });

  it('labels older editions that cite one link', async () => {
    showEdition((edition) => {
      const deck = firstDeck(edition);
      delete deck.single_source;
      deck.sources.splice(1);
    });
    await screen.findByText(HEADLINE);
    expect(screen.getByText('Single source')).toBeInTheDocument();
  });
});
