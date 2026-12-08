import fs from 'node:fs';
import path from 'node:path';
import Ajv2020 from 'ajv/dist/2020';
import addFormats from 'ajv-formats';
import { describe, expect, it } from 'vitest';
import { parseInlineTokens, stripInlineTokens } from '../lib/tokens';
import { sanitizeExternalUrl } from '../lib/url';
import {
  isValidDailyEdition,
  isValidEditionIndex,
  type DailyEdition,
} from '../types/edition';

const REPO_ROOT = path.resolve(__dirname, '../../..');
const SCHEMA_PATH = path.join(REPO_ROOT, 'schemas/edition.v1.json');
const EDITIONS_DIR = path.join(REPO_ROOT, 'data/editions');

describe('Contract-First JSON Schema & Poka-Yoke Gates', () => {
  const rawSchema: unknown = JSON.parse(fs.readFileSync(SCHEMA_PATH, 'utf-8'));
  const ajv = new Ajv2020({ allErrors: true, strict: false });
  addFormats(ajv);
  const validateSchema = ajv.compile(rawSchema as object);

  it('validates data/editions/index.json structure', () => {
    const indexRaw: unknown = JSON.parse(
      fs.readFileSync(path.join(EDITIONS_DIR, 'index.json'), 'utf-8'),
    );
    expect(isValidEditionIndex(indexRaw)).toBe(true);
  });

  const editionFiles = fs
    .readdirSync(EDITIONS_DIR)
    .filter((f) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f));

  it('has at least one seeded daily edition file', () => {
    expect(editionFiles.length).toBeGreaterThanOrEqual(2);
  });

  for (const filename of editionFiles) {
    it(`enforces schema v1.0, card word caps, explainer integrity, and URL safety on ${filename}`, () => {
      const payload: unknown = JSON.parse(
        fs.readFileSync(path.join(EDITIONS_DIR, filename), 'utf-8'),
      );

      const schemaOk = validateSchema(payload);
      if (!schemaOk) {
        throw new Error(
          `Schema validation failed for ${filename}: ${JSON.stringify(validateSchema.errors)}`,
        );
      }

      expect(isValidDailyEdition(payload)).toBe(true);
      const edition = payload as DailyEdition;

      for (const track of edition.tracks) {
        expect(track.decks.length).toBeLessThanOrEqual(track.daily_cap);

        for (const deck of track.decks) {
          // 1. Exact 4-card sequence
          expect(deck.cards.map((c) => c.slot)).toEqual([
            'signal',
            'context',
            'ripples',
            'watch_next',
          ]);

          const referencedTerms = new Set<string>();

          // 2. Mobile microlearning word budget + token discovery
          for (const card of deck.cards) {
            const allTexts = [card.body, ...card.bullets];
            for (const text of allTexts) {
              for (const seg of parseInlineTokens(text)) {
                if (seg.type === 'explainer') {
                  referencedTerms.add(seg.termId);
                }
              }
            }

            const plainWords = stripInlineTokens(
              [card.body, ...card.bullets].join(' '),
            )
              .trim()
              .split(/\s+/)
              .filter(Boolean);

            expect(plainWords.length).toBeLessThanOrEqual(65);
          }

          // 3. 100% 1-to-1 referential integrity between inline tokens and explainers map
          const definedTerms = new Set(Object.keys(deck.explainers));
          expect(referencedTerms).toEqual(definedTerms);

          // 4. 100% HTTPS URL allowlist compliance
          for (const source of deck.sources) {
            expect(sanitizeExternalUrl(source.url)).not.toBeNull();
          }
        }
      }
    });
  }
});
