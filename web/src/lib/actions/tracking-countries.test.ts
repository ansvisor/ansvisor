import { describe, expect, it, vi } from 'vitest';

/** The engines' countries, as the API last read them (PROMPT-015e). */

const rows = [
  { country: 'KE', model: 'aimode' },
  { country: 'KE', model: 'chatgpt' },
  { country: 'US', model: 'aimode' },
  { country: 'US', model: 'copilot' },
];

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(async () => {
    const q = {
      select: () => q,
      order: () => q,
      range: async () => ({ data: rows, error: null }),
    };
    return { from: () => q };
  }),
}));

const { getTrackingCountries } = await import('./tracking-countries');

describe('getTrackingCountries', () => {
  it('lists each country with the engines that answer from it, no longer Copilot', async () => {
    expect(await getTrackingCountries()).toEqual([
      { code: 'KE', models: ['aimode', 'chatgpt'] },
      { code: 'US', models: ['aimode'] },
    ]);
  });

  it("offers the second answer provider's countries when it answers", async () => {
    vi.stubEnv('PLATFORM_PROVIDER', ' Anakin ');
    try {
      const countries = await getTrackingCountries();
      // Its list adds countries the first one's lists don't name.
      expect(countries.length).toBeGreaterThan(200);
      const pl = countries.find((c) => c.code === 'PL');
      // Every engine but Gemini, which answers only where its list says.
      expect(pl?.models).toEqual(['chatgpt', 'aimode', 'aioverview', 'bing_aimode', 'meta_ai']);
      expect(countries.find((c) => c.code === 'KE')?.models).toContain('aimode');
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
