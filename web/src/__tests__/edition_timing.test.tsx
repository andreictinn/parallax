import { Capacitor } from '@capacitor/core';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import {
  fetchDailyEdition,
  formatGeneratedAt,
  pickEditionDate,
  prefetchNextEdition,
} from '../lib/api';
import type { EditionIndex } from '../types/edition';

function indexOf(...dates: string[]): EditionIndex {
  return {
    schema_version: '1.0',
    updated_at: 'x',
    latest_date: dates[0],
    editions: dates.map((date) => ({
      date,
      summary: `Summary for ${date}`,
      deck_count: 1,
      core_count: 1,
    })),
  };
}

describe('Which edition opens', () => {
  const index = indexOf('2026-12-08', '2026-12-07', '2026-12-06');

  it('keeps today open in the evening, then moves on after midnight', () => {
    expect(pickEditionDate(index, new Date(2026, 11, 7, 21, 0))).toBe(
      '2026-12-07',
    );
    expect(pickEditionDate(index, new Date(2026, 11, 8, 0, 1))).toBe(
      '2026-12-08',
    );
  });

  it('opens the newest one available when today is missing', () => {
    expect(pickEditionDate(index, new Date(2026, 11, 20))).toBe('2026-12-08');
    expect(pickEditionDate(index, new Date(2026, 10, 1))).toBe('2026-12-08');
    expect(pickEditionDate(indexOf(), new Date())).toBe('');
  });
});

describe('Generation time', () => {
  it('shows UK time in winter and summer', () => {
    expect(formatGeneratedAt('2026-12-28T17:26:03.123456Z')).toBe(
      'Mon 28 Dec, 17:26',
    );
    expect(formatGeneratedAt('2026-07-01T16:26:00Z')).toBe('Wed 1 Jul, 17:26');
  });

  it('shows nothing when the time is missing or broken', () => {
    expect(formatGeneratedAt('unknown')).toBeNull();
    expect(formatGeneratedAt(undefined)).toBeNull();
  });
});

describe('In the app', () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.useFakeTimers({
      toFake: ['Date'],
      now: new Date(2026, 11, 7, 21, 0),
    });
    vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
      const url = input instanceof Request ? input.url : input.toString();
      if (url.endsWith('index.json')) {
        return Promise.resolve(
          new Response(JSON.stringify(indexOf('2026-12-08', '2026-12-07'))),
        );
      }
      const file = /2026-12-0[78]\.json$/.exec(url)?.[0];
      return Promise.resolve(
        file
          ? new Response(
              fs.readFileSync(path.resolve(__dirname, 'fixtures', file)),
            )
          : new Response('Not found', { status: 404 }),
      );
    });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('opens today, shows when it was made, and offers tomorrow', async () => {
    render(<App />);
    expect(await screen.findByText(/^Made .+ UK time$/)).toBeInTheDocument();
    const switcher = screen.getByRole('button', {
      name: /Switch daily edition/i,
    });
    expect(switcher).toHaveTextContent('7 December');
    fireEvent.click(switcher);
    expect(
      screen.getByRole('button', { name: /8 Dec.*Tomorrow/i }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /7 Dec.*Latest/i }),
    ).toBeInTheDocument();
  });

  it("saves tomorrow's edition on the phone so it opens offline", async () => {
    vi.spyOn(Capacitor, 'isNativePlatform').mockReturnValue(true);
    prefetchNextEdition(indexOf('2026-12-08', '2026-12-07'), '2026-12-07');
    await waitFor(() => {
      expect(
        window.localStorage.getItem(
          'parallax.native_cache.v1.edition.2026-12-08',
        ),
      ).not.toBeNull();
    });
    vi.mocked(globalThis.fetch).mockRejectedValue(new Error('offline'));
    const saved = await fetchDailyEdition('2026-12-08');
    expect(saved.edition_date).toBe('2026-12-08');
  });
});
