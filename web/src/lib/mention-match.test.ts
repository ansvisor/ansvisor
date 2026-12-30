import { describe, expect, it } from 'vitest';
import { answerProse, highlightSegments, mentionExcerpt } from './mention-match';

describe('answerProse', () => {
  it('reads the answer as prose: link labels, no URLs, no markdown marks', () => {
    expect(
      answerProse(
        '## Best picks\n\n- **[Acme](https://acme.com/x)** is great, see https://acme.com\n> `quoted`\n1. #1 pick',
      ),
    ).toBe('Best picks Acme is great, see quoted 1. #1 pick');
  });

  it('reads a table as rows of words, without its pipes or rule lines', () => {
    expect(
      answerProse(
        'Top tools:\n\n| # | Tool | License |\n| :--- | :---: | ---: |\n| 6 | Oneglanse | MIT |\n|7|**Acme**|MIT|\n\nAll free.',
      ),
    ).toBe('Top tools: # · Tool · License. 6 · Oneglanse · MIT. 7 · Acme · MIT. All free.');
  });

  it('drops numbered source marks, linked or not', () => {
    expect(
      answerProse(
        'Audit toolkits [[1]](https://a.com/x). Acme leads [2](https://b.com) and Brewline [3].',
      ),
    ).toBe('Audit toolkits. Acme leads and Brewline.');
  });

  it('keeps a pipe inside a sentence', () => {
    expect(answerProse('Use A | B when needed.')).toBe('Use A | B when needed.');
  });
});

describe('mentionExcerpt', () => {
  const long = (n: number) => Array.from({ length: n }, (_, i) => `word${i}`).join(' ');

  it('quotes around the first mention, cut on whole words', () => {
    const text = `${long(40)} and then Acme Coffee roasts well. ${long(40)}`;
    const excerpt = mentionExcerpt(text, ['Acme Coffee', 'acme.com']);
    expect(excerpt.startsWith('…word')).toBe(true);
    expect(excerpt.endsWith('…')).toBe(true);
    expect(excerpt).toContain('and then Acme Coffee roasts well.');
    // Whole words only at both ends.
    expect(excerpt).toMatch(/^…word\d+ /);
    expect(excerpt).toMatch(/ word\d+…$/);
  });

  it('matches a whole word only, ignoring case, and not inside a URL', () => {
    expect(mentionExcerpt('Acmeville is not it. Then ACME COFFEE.', ['Acme Coffee'])).toBe(
      'Acmeville is not it. Then ACME COFFEE.',
    );
    const text = `See https://acme.com/acme-coffee for ${long(60)} later acme.com appears`;
    expect(mentionExcerpt(text, ['acme.com'])).toMatch(/later acme\.com appears$/);
  });

  it("quotes the prose, not Google AI Mode's sources", () => {
    const text = [
      'Globex is quick.\u2060Acme.com +2',
      '- Acme.com\n\nUsed cars and prices - acme.com\n\nThousands of cars...',
      'The widest choice is on acme.com today.\u2060Acme.com',
      '## Sources\n\n- [Used cars and prices - acme.com](https://www.acme.com)',
    ].join('\n\n');
    expect(mentionExcerpt(text, ['acme.com'])).toBe(
      'Globex is quick. The widest choice is on acme.com today.',
    );
  });

  it('quotes a site named by its first part', () => {
    const text = `${'Words come first. '.repeat(20)}Compare Acme, Globex and Initech.`;
    expect(mentionExcerpt(text, ['acme.com'])).toContain('Compare Acme, Globex');
    // Written small, it is only a word.
    expect(mentionExcerpt(`Start. ${'x '.repeat(300)}acme`, ['acme.com'])).toMatch(/^Start\./);
  });

  it("opens with the answer's start when no name matches", () => {
    const excerpt = mentionExcerpt(long(80), ['Acme']);
    expect(excerpt.startsWith('word0 word1')).toBe(true);
    expect(excerpt.endsWith('…')).toBe(true);
  });
});

describe('highlightSegments', () => {
  it('marks the brand and competitors, the longer name first', () => {
    expect(
      highlightSegments('Acme Coffee beats Acme Roasters and crema club.', {
        brand: ['Acme Coffee'],
        competitors: ['Crema Club', 'Acme Roasters'],
      }),
    ).toEqual([
      { text: 'Acme Coffee', kind: 'brand' },
      { text: ' beats ' },
      { text: 'Acme Roasters', kind: 'competitor' },
      { text: ' and ' },
      { text: 'crema club', kind: 'competitor' },
      { text: '.' },
    ]);
  });

  it('marks a site’s first part where the brand is named no other way', () => {
    const names = { brand: ['acme.com'], competitors: ['Globex'] };
    expect(highlightSegments('Look at Acme and Globex; an acme of its kind.', names)).toEqual([
      { text: 'Look at ' },
      { text: 'Acme', kind: 'brand' },
      { text: ' and ' },
      { text: 'Globex', kind: 'competitor' },
      { text: '; an acme of its kind.' },
    ]);
    // Named in full, the everyday word stays a word.
    expect(highlightSegments('Acme of all: acme.com.', names)).toEqual([
      { text: 'Acme of all: ' },
      { text: 'acme.com', kind: 'brand' },
      { text: '.' },
    ]);
  });

  it('marks a name in underscore emphasis, never inside an identifier', () => {
    const names = { brand: ['Acme'], competitors: ['Globex'] };
    expect(highlightSegments('_Acme_ or **_Globex_**', names)).toEqual([
      { text: '_' },
      { text: 'Acme', kind: 'brand' },
      { text: '_ or **_' },
      { text: 'Globex', kind: 'competitor' },
      { text: '_**' },
    ]);
    const code = 'acme_tools my_acme _acme_tools_ use__globex globex_2';
    expect(highlightSegments(code, names)).toEqual([{ text: code }]);
  });

  it('leaves text without names whole', () => {
    expect(highlightSegments('Nothing here', { brand: ['Acme'], competitors: [] })).toEqual([
      { text: 'Nothing here' },
    ]);
    expect(highlightSegments('Text', { brand: [], competitors: [] })).toEqual([{ text: 'Text' }]);
  });
});
