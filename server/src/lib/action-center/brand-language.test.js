import { beforeEach, describe, expect, it, vi } from 'vitest';

const maybeSingle = vi.fn();
const from = vi.fn(() => ({
  select: () => ({ eq: () => ({ maybeSingle }) }),
}));
vi.mock('../../config/supabase.js', () => ({ default: { from: (...a) => from(...a) } }));

const { brandLanguage } = await import('./brand-language.js');

beforeEach(() => {
  from.mockClear();
  maybeSingle.mockReset();
});

describe("brandLanguage: the language a brand's tasks are written in", () => {
  it("reads the brand's language", async () => {
    maybeSingle.mockResolvedValue({ data: { language: 'tr' }, error: null });
    await expect(brandLanguage('b1')).resolves.toBe('tr');
    expect(from).toHaveBeenCalledWith('brands');
  });

  it('is null, for English, when it cannot be read', async () => {
    maybeSingle.mockResolvedValue({ data: null, error: null });
    await expect(brandLanguage('b1')).resolves.toBeNull();
    maybeSingle.mockResolvedValue({ data: null, error: { message: 'down' } });
    await expect(brandLanguage('b1')).resolves.toBeNull();
    maybeSingle.mockRejectedValue(new Error('timeout'));
    await expect(brandLanguage('b1')).resolves.toBeNull();
  });
});
