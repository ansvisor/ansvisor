import { describe, expect, it, vi } from 'vitest';
import { faqDb } from './__fixtures__/faq-db.js';

vi.mock('../../config/supabase.js', () => ({ default: {} }));
const { keywordVolumes } = await import('./volumes.js');

const where = { locationCode: 2840, languageCode: 'en' };

describe('keywordVolumes', () => {
  it('asks once for a whole run, and never again within 30 days', async () => {
    const { db, rows } = faqDb();
    const fetchVolumes = vi.fn().mockResolvedValue({ 'quiet machine': { volume: 90 }, rare: {} });
    const words = ['quiet machine', 'rare', null, 'quiet machine'];
    const first = await keywordVolumes(words, { ...where, db, fetchVolumes });
    expect(fetchVolumes).toHaveBeenCalledTimes(1);
    expect(fetchVolumes.mock.calls[0][0]).toEqual(['quiet machine', 'rare']);
    expect([...first]).toEqual([['quiet machine', 90]]);

    fetchVolumes.mockResolvedValue({});
    await keywordVolumes(['quiet machine'], { ...where, db, fetchVolumes });
    expect(fetchVolumes).toHaveBeenCalledTimes(1);

    rows('faq_keyword_volumes')[0].fetched_at = '2020-01-01T00:00:00Z';
    await keywordVolumes(['quiet machine'], { ...where, db, fetchVolumes });
    expect(fetchVolumes).toHaveBeenCalledTimes(2);
  });

  it('goes on without volumes when they can’t be read', async () => {
    const { db } = faqDb();
    const fetchVolumes = vi.fn().mockRejectedValue(new Error('down'));
    expect((await keywordVolumes(['a b'], { ...where, db, fetchVolumes })).size).toBe(0);
  });
});
