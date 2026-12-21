import { describe, expect, it } from 'vitest';
import { ALL_COUNTRY_CODES, ALL_LANGUAGE_CODES } from '@/config/markets';
import { countryOptions, languageOptions } from './market-options';

describe('countryOptions', () => {
  it('offers every country, the common ones first, then A to Z', () => {
    const options = countryOptions('en');
    expect(options).toHaveLength(ALL_COUNTRY_CODES.length);
    expect(options.length).toBeGreaterThan(200);
    expect(options.slice(0, 3).map((o) => o.value)).toEqual(['US', 'GB', 'DE']);
    const rest = options.slice(18).map((o) => o.label);
    expect(rest).toEqual([...rest].sort((a, b) => a.localeCompare(b, 'en')));
  });

  it('names countries in the reader’s language and finds them by other names', () => {
    const tr = countryOptions('tr').find((o) => o.value === 'DE');
    expect(tr?.label).toBe('Almanya');
    const turkiye = countryOptions('en').find((o) => o.value === 'TR');
    expect(turkiye?.search.toLowerCase()).toContain('turkey');
  });

  it('offers only countries tracking can ask answers from', () => {
    const values = countryOptions('en').map((o) => o.value);
    expect(values).toHaveLength(206);
    expect(values).toContain('XK');
    // Not tracked from: Antarctica, Sudan.
    expect(values).not.toContain('AQ');
    expect(values).not.toContain('SD');
  });

  it('keeps a saved code the list lacks, so it still shows', () => {
    expect(countryOptions('en', 'UK').some((o) => o.value === 'UK')).toBe(true);
  });
});

describe('languageOptions', () => {
  it('offers every language, the app’s first, as "Name (code)"', () => {
    const options = languageOptions('en');
    expect(options).toHaveLength(ALL_LANGUAGE_CODES.length);
    expect(options[0]).toMatchObject({ value: 'en', label: 'English (en)' });
    expect(options.find((o) => o.value === 'pl')?.label).toBe('Polish (pl)');
  });

  it('is found by its English name in another language', () => {
    const polish = languageOptions('tr').find((o) => o.value === 'pl');
    expect(polish?.label).toBe('Lehçe (pl)');
    expect(polish?.search).toContain('Polish');
  });
});
