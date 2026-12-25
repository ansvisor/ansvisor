import { describe, expect, it, vi } from 'vitest';
import { BRAND, OTHER_BRAND, faqDb } from './__fixtures__/faq-db.js';

vi.mock('../../config/supabase.js', () => ({ default: {} }));
const { storedSearches } = await import('./volumes.js');

const row = (id, google_volumes, over = {}) => ({
  id,
  google_volumes,
  location_code: 2840,
  language_code: 'en',
  prompts: { prompt_sets: { brand_id: BRAND } },
  ...over,
});

describe('storedSearches', () => {
  it('gives the brand’s measured searches of its market, the most searched first', async () => {
    const { db } = faqDb({
      prompt_volumes: [
        row('1', { 'quiet machine': 90, unknown: 0 }),
        row('2', { 'descale machine': 400, 'quiet machine': 90 }),
        row('3', { 'leise maschine': 900 }, { location_code: 2276, language_code: 'de' }),
        row('4', { 'other brand': 70 }, { prompts: { prompt_sets: { brand_id: OTHER_BRAND } } }),
      ],
    });
    expect(await storedSearches(BRAND, { locationCode: 2840, languageCode: 'en', db })).toEqual([
      { query: 'descale machine', volume: 400 },
      { query: 'quiet machine', volume: 90 },
    ]);
  });
});
