import { beforeEach, describe, expect, it } from 'vitest';
import { pruneNativeEditionCache } from '../lib/api';
import {
  loadLocalState,
  pruneCompletedDecks,
  saveLocalState,
  STORAGE_KEY,
} from '../lib/storage';
import { parseInlineTokens, stripInlineTokens } from '../lib/tokens';
import { sanitizeExternalUrl } from '../lib/url';

describe('OWASP LLM05 Inline Token Parser', () => {
  it('parses valid snake_case explainer tokens mixed with prose', () => {
    const segments = parseInlineTokens(
      'Allies linked {{maritime_domain_awareness|MDA sensors}} under {{montreux_1936|Montreux}}.',
    );
    expect(segments).toEqual([
      { type: 'text', value: 'Allies linked ' },
      {
        type: 'explainer',
        termId: 'maritime_domain_awareness',
        label: 'MDA sensors',
      },
      { type: 'text', value: ' under ' },
      { type: 'explainer', termId: 'montreux_1936', label: 'Montreux' },
      { type: 'text', value: '.' },
    ]);
  });

  it('treats HTML/XSS payloads as inert text without executing or breaking', () => {
    const malicious =
      'Safe {{term_a|<img src=x onerror=alert(1)>}} and <script>evil()</script>';
    const segments = parseInlineTokens(malicious);
    expect(segments[1]).toEqual({
      type: 'explainer',
      termId: 'term_a',
      label: '<img src=x onerror=alert(1)>',
    });
    expect(stripInlineTokens(malicious)).toBe(
      'Safe <img src=x onerror=alert(1)> and <script>evil()</script>',
    );
  });

  it('leaves malformed tokens untouched as plain text', () => {
    const malformed = 'Broken {{Invalid-Upper|Text}} and {{missing_pipe}}';
    expect(parseInlineTokens(malformed)).toEqual([
      { type: 'text', value: malformed },
    ]);
  });
});

describe('OWASP LLM05 External URL Allowlist', () => {
  it('allows valid https URLs', () => {
    expect(
      sanitizeExternalUrl('https://www.rusi.org/explore-our-research'),
    ).toBe('https://www.rusi.org/explore-our-research');
  });

  it('blocks javascript:, data:, http:, relative URLs, and credential URLs', () => {
    expect(sanitizeExternalUrl('javascript:alert(1)')).toBeNull();
    expect(
      sanitizeExternalUrl('data:text/html,<script>alert(1)</script>'),
    ).toBeNull();
    expect(sanitizeExternalUrl('http://insecure.example.com/news')).toBeNull();
    expect(sanitizeExternalUrl('/relative/path')).toBeNull();
    expect(
      sanitizeExternalUrl('https://user:secret@example.com/article'),
    ).toBeNull();
    expect(sanitizeExternalUrl('   ')).toBeNull();
  });
});

describe('Local Device Storage (parallax.state.v1)', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('persists theme and prunes completed decks older than 14 days', () => {
    const pruned = pruneCompletedDecks(
      {
        'old-deck': '2026-11-15',
        'recent-deck': '2026-12-05',
      },
      '2026-12-08',
    );
    expect(pruned).toEqual({ 'recent-deck': '2026-12-05' });

    saveLocalState({
      version: 1,
      theme: 'slate',
      accent: 'forest',
      textSize: 'large',
      defaultTrack: 'enterprise-ai',
      completedDecks: {
        'old-deck': '2026-11-15',
        'recent-deck': '2026-12-08',
      },
    });

    const loaded = loadLocalState('2026-12-08');
    expect(loaded.theme).toBe('slate');
    expect(loaded.accent).toBe('forest');
    expect(loaded.textSize).toBe('large');
    expect(loaded.defaultTrack).toBe('enterprise-ai');
    expect(loaded.completedDecks).toEqual({ 'recent-deck': '2026-12-08' });
  });

  it('defaults accent, textSize, and defaultTrack when loading legacy v1 state', () => {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        version: 1,
        theme: 'oled',
        completedDecks: { 'recent-deck': '2026-12-08' },
      }),
    );

    const loaded = loadLocalState('2026-12-08');
    expect(loaded.theme).toBe('oled');
    expect(loaded.accent).toBe('burgundy');
    expect(loaded.textSize).toBe('standard');
    expect(loaded.defaultTrack).toBe('core-geopolitics');
  });

  it('recovers safely when localStorage contains corrupted JSON', () => {
    window.localStorage.setItem(STORAGE_KEY, '{not-valid-json');
    const state = loadLocalState('2026-12-08');
    expect(state.version).toBe(1);
    expect(state.completedDecks).toEqual({});
  });

  it('prunes cached native editions older than 14 days', () => {
    window.localStorage.setItem(
      'parallax.native_cache.v1.edition.2026-11-15',
      '{}',
    );
    window.localStorage.setItem(
      'parallax.native_cache.v1.edition.2026-12-08',
      '{}',
    );
    window.localStorage.setItem('parallax.native_cache.v1.index', '{}');

    pruneNativeEditionCache('2026-12-11');

    expect(
      window.localStorage.getItem('parallax.native_cache.v1.edition.2026-11-15'),
    ).toBeNull();
    expect(
      window.localStorage.getItem('parallax.native_cache.v1.edition.2026-12-08'),
    ).toBe('{}');
    expect(
      window.localStorage.getItem('parallax.native_cache.v1.index'),
    ).toBe('{}');
  });
});
