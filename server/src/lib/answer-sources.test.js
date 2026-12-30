import { describe, expect, it } from 'vitest';
import { withoutAnswerSources } from './answer-sources.js';
import { countBrandMentions, parseResponse } from './response-parser.js';

const J = '\u2060';
const LIST = [
  '## Sources',
  '',
  '- [Used cars and prices - acme.com](https://www.acme.com)',
  '- [Best quad bikes compared by riders](https://quads.example)',
  '',
].join('\n');

const words = (n) => Array.from({ length: n }, (_, i) => `word${i}`).join(' ');
/** A run of source cards, as Google AI Mode writes them between paragraphs. */
const CARDS = Array.from({ length: 6 }, () =>
  [
    '- Acme.com',
    'Acme.com',
    'Used cars and prices - acme.com',
    'Thousands of used cars of every make and model from acme.com, updated every day...',
  ].join('\n\n'),
).join('\n\n');

const answer = (body) => `${body}\n\n${LIST}`;

describe('withoutAnswerSources', () => {
  it('leaves an answer without sources in its text as it is', () => {
    const text = 'Acme is the best.\n\n- acme.com\n\nUsed cars and prices - acme.com';
    expect(withoutAnswerSources(text)).toBe(text);
    // A section of the answer's own, not a list of links.
    const own = 'Intro.\n\n## Sources\n\nAcme asks its readers.';
    expect(withoutAnswerSources(own)).toBe(own);
  });

  it('drops chips, cards and the closing list, and keeps the prose', () => {
    const text = answer(
      [
        `Globex makes the stronger quad.${J}Acme.com +2`,
        '- Acme.com\n\nAcme.com\n\nUsed cars and prices - acme.com\n\nThousands of cars from acme.com, updated...',
        '- **Globex** has the widest range.',
      ].join('\n\n'),
    );
    const clean = withoutAnswerSources(text);
    expect(clean).not.toMatch(/acme/i);
    expect(clean).toContain('Globex makes the stronger quad.');
    expect(clean).toContain('- **Globex** has the widest range.');
  });

  it('knows a card by its form when the list words its title differently', () => {
    const text = answer(
      [
        'Quad bikes differ a lot.',
        '- Acme.com\n\nVehicles > Quads - Acme.com\n\nThousands of quads near you',
        '- Globex\n\nGlobex\n\nQuad prices\n\nThe cheapest quads of the ye...',
        '- Read the papers before you pay',
      ].join('\n\n'),
    );
    const clean = withoutAnswerSources(text);
    expect(clean).not.toMatch(/acme|globex/i);
    expect(clean).toContain('- Read the papers before you pay');
  });

  it('counts a link once, not again where the page repeats it under the paragraph', () => {
    const text = answer(
      `Compare them on\nacme.com\nbefore you buy.${J}Acme.com\n\nacme.com\n\nThen call.`,
    );
    expect(countBrandMentions(text, { brandName: 'acme.com', domains: ['acme.com'] })).toBe(1);
  });

  it('knows a title cut short, and never takes a sentence for a site name', () => {
    const text = answer(
      `Look at acme.com first.\n\nBest quad bikes compared by...\n\nThen compare.${J}Acme.com`,
    );
    const clean = withoutAnswerSources(text);
    expect(clean).toContain('Look at acme.com first.');
    expect(clean).toContain('Then compare.');
    expect(clean).not.toContain('Best quad bikes');
  });
});

describe('a brand Google AI Mode only cites', () => {
  const brand = { brandName: 'acme.com', domains: ['acme.com'] };

  it('is cited, not mentioned', () => {
    const text = answer(`Globex makes the stronger quad.${J}Acme.com +2`);
    expect(countBrandMentions(text, brand)).toBe(0);
    const parsed = parseResponse(
      { text, citations: [{ url: 'https://www.acme.com', title: 'Used cars' }] },
      brand,
    );
    expect(parsed).toMatchObject({ mentionCount: 0, mentionPosition: null, citationCount: 1 });
  });

  it('is mentioned where the prose names it', () => {
    const text = answer(`The widest choice is on acme.com.${J}Acme.com +2`);
    expect(countBrandMentions(text, brand)).toBe(1);
  });
});

describe('where a name appears in an answer with source cards', () => {
  const rival = [{ id: 'c1', name: 'Globex', domain: '' }];
  const placeOf = (body, name = 'Initech') =>
    parseResponse({ text: answer(body), citations: [] }, { brandName: name, domains: [] })
      .mentionPlace;

  it('measures the prose alone, not the cards or the closing list', () => {
    expect(placeOf(`${words(90)} Initech\n\n${CARDS}`)).toBe('end');
    expect(placeOf(`${words(45)} Initech ${words(45)}\n\n${CARDS}`)).toBe('middle');
    expect(placeOf(`Initech ${words(90)}\n\n${CARDS}`)).toBe('beginning');
  });

  it('keeps a short answer short, however many cards follow it', () => {
    expect(placeOf(`Initech ${words(29)}\n\n${CARDS}`)).toBe('short');
  });

  it('places a competitor by the same prose', () => {
    const { competitorMentions } = parseResponse(
      { text: answer(`Initech ${words(90)} Globex\n\n${CARDS}`), citations: [] },
      { brandName: 'Initech', domains: [] },
      'neutral',
      rival,
    );
    expect(competitorMentions[0].mention_place).toBe('end');
  });
});
