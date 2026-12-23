import fs from 'node:fs';
import path from 'node:path';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';

const FIXTURES_DIR = path.resolve(__dirname, './fixtures');
const INDEX_JSON = JSON.stringify({
  schema_version: '1.0',
  updated_at: '2026-12-08T05:30:00Z',
  latest_date: '2026-12-08',
  editions: [
    {
      date: '2026-12-08',
      summary:
        'Black Sea maritime deterrence shifts, enterprise AI agent FinOps guardrails, and North West rail devolution.',
      deck_count: 9,
      core_count: 3,
    },
    {
      date: '2026-12-07',
      summary:
        'EU defence industrial procurement rules, sovereign cloud compliance, and European grid storage economics.',
      deck_count: 6,
      core_count: 2,
    },
  ],
});
const EDITION_DEC_08 = fs.readFileSync(
  path.join(FIXTURES_DIR, '2026-12-08.json'),
  'utf-8',
);
const EDITION_DEC_07 = fs.readFileSync(
  path.join(FIXTURES_DIR, '2026-12-07.json'),
  'utf-8',
);

describe('Parallax Android Editorial UI (Flow A)', () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
      let url = '';
      if (typeof input === 'string') {
        url = input;
      } else if (input instanceof URL) {
        url = input.toString();
      } else {
        url = input.url;
      }
      if (url.endsWith('index.json')) {
        return Promise.resolve(new Response(INDEX_JSON, { status: 200 }));
      }
      if (url.endsWith('2026-12-08.json')) {
        return Promise.resolve(new Response(EDITION_DEC_08, { status: 200 }));
      }
      if (url.endsWith('2026-12-07.json')) {
        return Promise.resolve(new Response(EDITION_DEC_07, { status: 200 }));
      }
      return Promise.resolve(new Response('Not found', { status: 404 }));
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('loads latest edition, opens 4-card reader, triggers Tap-to-Explain, and marks deck read', async () => {
    render(<App />);

    // 1. Headline list loads
    const headline = await screen.findByText(
      /Romania and Littoral Allies Link Coastal Radar/i,
    );
    expect(headline).toBeInTheDocument();

    // 2. Open 4-card swipe reader
    fireEvent.click(headline);
    expect(screen.getByText('01 · The Signal')).toBeInTheDocument();

    // 3. Tap inline explainer pill
    const mdaButton = screen.getByRole('button', {
      name: /Explain Maritime Domain Awareness/i,
    });
    fireEvent.click(mdaButton);
    expect(
      screen.getByText('Maritime Domain Awareness (MDA)'),
    ).toBeInTheDocument();
    expect(screen.getByText('Why It Matters Here')).toBeInTheDocument();

    // Close explainer sheet
    fireEvent.click(screen.getByRole('button', { name: /Close explainer/i }));

    // 4. Advance through Cards 2 -> 3 -> 4
    fireEvent.click(screen.getByRole('button', { name: /Next Card \(2\/4\)/i }));
    expect(screen.getByText('02 · Structural Context')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Next Card \(3\/4\)/i }));
    expect(screen.getByText('03 · Ripple Effects')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Next Card \(4\/4\)/i }));
    expect(screen.getByText('04 · Watch Next')).toBeInTheDocument();
    expect(screen.getByText(/Grounded Sources/i)).toBeInTheDocument();

    // 5. Complete & return to list — verify read progress updated to 1 of 3 Core Read
    fireEvent.click(screen.getByRole('button', { name: /Brief Complete/i }));
    expect(await screen.findByText(/1 of 3 Core Read/i)).toBeInTheDocument();
  });

  it('opens Previously On timeline, customises surface & accent colours, switches tracks, and switches 7-day editions', async () => {
    render(<App />);

    await screen.findByText(/Romania and Littoral Allies Link Coastal Radar/i);

    // Open "Previously on" story thread timeline from story list
    const threadButtons = screen.getAllByRole('button', {
      name: /Previously on/i,
    });
    const firstThreadBtn = threadButtons[0];
    expect(firstThreadBtn).toBeDefined();
    if (firstThreadBtn) {
      fireEvent.click(firstThreadBtn);
    }
    expect(
      screen.getByText(/Black Sea Maritime Security & NATO Eastern Flank/i),
    ).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole('button', { name: /Close story timeline/i }),
    );

    // Open Settings sheet and mix-and-match Pure OLED + Navy accent + Large text
    fireEvent.click(
      screen.getByRole('button', {
        name: /Open settings/i,
      }),
    );
    fireEvent.click(screen.getByRole('radio', { name: /Pure OLED/i }));
    fireEvent.click(screen.getByRole('radio', { name: /Navy/i }));
    fireEvent.click(screen.getByRole('radio', { name: /^Large$/i }));
    expect(document.documentElement.getAttribute('data-theme')).toBe('oled');
    expect(document.documentElement.getAttribute('data-accent')).toBe('navy');
    expect(document.documentElement.getAttribute('data-text-size')).toBe(
      'large',
    );
    expect(document.documentElement.getAttribute('data-color-scheme')).toBe(
      'dark',
    );
    fireEvent.click(screen.getByRole('button', { name: /^Done$/i }));

    // Switch intelligence track via bottom thumb dock
    fireEvent.click(screen.getByRole('button', { name: /Enterprise AI/i }));
    expect(
      await screen.findByText('Enterprise AI & Cloud'),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Core · IR/i }));

    // Switch edition to 7 Dec via 7-day edition switcher in masthead
    fireEvent.click(
      screen.getByRole('button', { name: /Switch daily edition/i }),
    );
    fireEvent.click(screen.getByText(/Mon,? 7 Dec/i));

    await waitFor(() => {
      expect(
        screen.getByText(
          /EU Negotiators Converge on 65% European Value-Chain Rule/i,
        ),
      ).toBeInTheDocument();
    });
  });
});
