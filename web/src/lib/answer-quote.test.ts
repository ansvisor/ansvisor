import { describe, expect, it } from 'vitest';
import {
  QUOTE_MAX_CHARS,
  answerQuote,
  brandQuoteNames,
  competitorQuoteNames,
  type QuoteNames,
} from './answer-quote';
import type { TextSegment } from './mention-match';

const words = (n: number, prefix = 'word') =>
  Array.from({ length: n }, (_, i) => `${prefix}${i}`).join(' ');

const names: QuoteNames = {
  brand: ['Acme Coffee', 'acme.com'],
  competitors: ['Bean Co', 'Roastly'],
};

const text = (segments: TextSegment[] | null) => (segments ?? []).map((s) => s.text).join('');
const marked = (segments: TextSegment[] | null) =>
  (segments ?? []).filter((s) => s.kind).map((s) => [s.kind, s.text]);

describe('answerQuote', () => {
  it('quotes a table as words, without its pipes or rule lines', () => {
    const quote = answerQuote(
      '| # | Tool | License |\n| :--- | :--- | :--- |\n| 6 | Brewline | MIT |\n| 7 | Acme Coffee | MIT |',
      names,
    );
    expect(text(quote)).toBe('# · Tool · License. 6 · Brewline · MIT. 7 · Acme Coffee · MIT.');
    expect(text(quote)).not.toContain('|');
  });

  it('quotes the start of the answer when the brand comes first', () => {
    const quote = answerQuote(`Acme Coffee leads the list. ${words(80)}`, names);
    expect(text(quote).startsWith('Acme Coffee leads the list.')).toBe(true);
    expect(text(quote).endsWith('…')).toBe(true);
    expect(marked(quote)).toEqual([['brand', 'Acme Coffee']]);
  });

  it('quotes around a mention in the middle, cut on whole words at both ends', () => {
    const quote = answerQuote(`${words(60)} then Acme Coffee roasts well. ${words(60)}`, names);
    const t = text(quote);
    expect(t).toMatch(/^…word\d+ /);
    expect(t).toMatch(/ word\d+…$/);
    expect(t).toContain('then Acme Coffee roasts well.');
    expect(t.length).toBeLessThanOrEqual(QUOTE_MAX_CHARS);
  });

  it('quotes the end of the answer when the brand comes last', () => {
    const quote = answerQuote(`${words(60)} and finally Acme Coffee.`, names);
    expect(text(quote).startsWith('…')).toBe(true);
    expect(text(quote).endsWith('and finally Acme Coffee.')).toBe(true);
  });

  it("quotes the answer's opening when the brand isn't named", () => {
    const quote = answerQuote(`Roastly is the pick. ${words(80)}`, names);
    expect(text(quote).startsWith('Roastly is the pick.')).toBe(true);
    expect(text(quote).endsWith('…')).toBe(true);
    expect(marked(quote)).toEqual([['competitor', 'Roastly']]);
  });

  it('marks every competitor, and the brand by its domain too, ignoring case', () => {
    const quote = answerQuote(
      'Try ROASTLY, bean co or acme coffee (see ACME.COM); Bean Co ships fastest.',
      names,
    );
    expect(marked(quote)).toEqual([
      ['competitor', 'ROASTLY'],
      ['competitor', 'bean co'],
      ['brand', 'acme coffee'],
      ['brand', 'ACME.COM'],
      ['competitor', 'Bean Co'],
    ]);
    expect(text(quote)).toBe(
      'Try ROASTLY, bean co or acme coffee (see ACME.COM); Bean Co ships fastest.',
    );
  });

  it('marks the longer of two overlapping names, and a whole word only', () => {
    const quote = answerQuote('Acme Pro beats Acme Coffee; Acmeville is neither.', {
      brand: ['Acme Coffee', 'Acme'],
      competitors: ['Acme Pro'],
    });
    expect(marked(quote)).toEqual([
      ['competitor', 'Acme Pro'],
      ['brand', 'Acme Coffee'],
    ]);
  });

  it('counts a name on both lists as the brand', () => {
    const quote = answerQuote('Acme is good.', { brand: ['Acme'], competitors: ['acme'] });
    expect(marked(quote)).toEqual([['brand', 'Acme']]);
  });

  it('shows nothing for an answer with no text', () => {
    expect(answerQuote('', names)).toBeNull();
    expect(answerQuote('   \n', names)).toBeNull();
    expect(answerQuote(null, names)).toBeNull();
    expect(answerQuote(undefined, names)).toBeNull();
  });

  it('quotes the answer as prose: no markdown marks, links read as their labels', () => {
    const quote = answerQuote(
      '## Best picks\n\n- **[Acme Coffee](https://acme.com/beans)** is great\n- `Roastly` too',
      names,
    );
    expect(text(quote)).toBe('Best picks Acme Coffee is great Roastly too');
    expect(marked(quote)).toEqual([
      ['brand', 'Acme Coffee'],
      ['competitor', 'Roastly'],
    ]);
  });

  it('stays within the limit with a long name', () => {
    const long = 'Acme Coffee Roasters and Brewing Company of the Pacific Northwest United';
    const quote = answerQuote(`${words(60)} ${long} ${words(60)}`, {
      brand: [long],
      competitors: [],
    });
    expect(text(quote).length).toBeLessThanOrEqual(QUOTE_MAX_CHARS);
    expect(text(quote)).toContain(long);
    expect(text(quote).endsWith('…')).toBe(true);
  });
});

describe('brandQuoteNames', () => {
  it('takes the name, the name without its note, the other names and the domains, each once', () => {
    expect(
      brandQuoteNames({
        name: 'Lacoste (Eren)',
        aliases: ['Lacoste TR', 'lacoste', 'x', 42],
        domains: ['lacoste.com', 'LACOSTE.COM'],
      }),
    ).toEqual(['Lacoste (Eren)', 'Lacoste', 'Lacoste TR', 'lacoste.com']);
  });

  it('copes with a brand with no other names', () => {
    expect(brandQuoteNames({ name: 'Acme', aliases: null, domains: [] })).toEqual(['Acme']);
  });
});

describe('competitorQuoteNames', () => {
  it("takes each competitor's name and domain, merged ones too, each once", () => {
    expect(
      competitorQuoteNames([
        { name: 'Bean Co', domain: 'beanco.com' },
        { name: 'Roastly', domain: null },
        { name: 'bean co', domain: 'beanco.com' },
      ]),
    ).toEqual(['Bean Co', 'beanco.com', 'Roastly']);
  });
});
