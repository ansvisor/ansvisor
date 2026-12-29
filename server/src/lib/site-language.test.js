import { describe, expect, it, vi } from 'vitest';

vi.mock('../config/supabase.js', () => ({ default: {} }));
vi.mock('./logger.js', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock('./ai-provider.js', () => ({ resolveModel: (id) => ({ id }) }));

const { declaredLanguage, siteLanguage } = await import('./site-language.js');

describe('declaredLanguage', () => {
  it('reads the html tag, then the Open Graph locale', () => {
    expect(declaredLanguage('<html lang="tr"><body></body></html>')).toBe('tr');
    expect(
      declaredLanguage('<html><head><meta property="og:locale" content="pt_BR"></head></html>'),
    ).toBe('pt-BR');
  });

  it('says nothing for a missing or odd one', () => {
    expect(declaredLanguage('<html><body>Merhaba</body></html>')).toBeNull();
    expect(declaredLanguage('<html lang="{{ lang }}"></html>')).toBeNull();
    expect(declaredLanguage(null)).toBeNull();
  });
});

describe('siteLanguage', () => {
  it("reads the site's home page, whatever was typed after its address", async () => {
    const fetcher = vi.fn().mockResolvedValue({ html: '<html lang="tr-TR"></html>' });
    expect(await siteLanguage('https://owner.com/fiyatlar?x=1', { fetcher })).toBe('tr-TR');
    expect(fetcher.mock.calls[0][0]).toBe('https://owner.com/');
  });

  it('says nothing when the site turns the read away, and asks nothing for half an address', async () => {
    const fetcher = vi.fn().mockRejectedValue(new Error('403'));
    expect(await siteLanguage('owner.com', { fetcher })).toBeNull();
    fetcher.mockClear();
    expect(await siteLanguage('owner', { fetcher })).toBeNull();
    expect(fetcher).not.toHaveBeenCalled();
  });
});
