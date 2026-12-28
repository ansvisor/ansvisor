import { describe, expect, it } from 'vitest';
import {
  brandMentionRanges,
  countBrandMentions,
  namedCompetitors,
  parseResponse,
} from './response-parser.js';
import { siteStem } from './site-names.js';

// "owner" is a word of its own in these answers, as some sites' names are.
const brand = { brandName: 'owner.com', domains: ['owner.com'] };
const rivals = [
  { id: 'g', name: 'Globex', domain: 'globex.example' },
  { id: 'c', name: 'mycar.com', domain: 'mycar.com' },
];
const count = (text) => countBrandMentions(text, brand, rivals);

describe('siteStem', () => {
  it('reads the first part of a site name only', () => {
    expect(siteStem('owner.com')).toBe('owner');
    expect(siteStem('shop.com.tr')).toBe('shop');
    expect(siteStem('Acme Inc.')).toBeNull();
    expect(siteStem('Globex')).toBeNull();
    expect(siteStem(null)).toBeNull();
  });
});

describe('a brand called by the first part of its site name', () => {
  it.each([
    ['in a list with a tracked name', 'Look on portals such as Owner, Globex and others.'],
    ['last in a list', 'Compare Globex and Owner before you buy.'],
    ['in a list with another site', 'On Owner, cars.com or a forum you can filter by city.'],
    ['opening a list line', '- **Owner** (cars): the widest choice'],
    ['opening a list line with a colon', '1. **Owner:** the widest choice'],
    ['as a heading', '### 2. Owner\n\nThe widest choice.'],
    ['in a list whose links stand on lines of their own', 'Sites (\nOwner\n,\ncars.com\n) help.'],
    ['in a table', '| Site | Ads |\n| --- | --- |\n| Owner | 20 |'],
    [
      'opening a page name beside another site',
      'Filter by price on Owner Ankara Flats or Globex Ankara Flats.',
    ],
    ['closing a list of page names', 'Open\nGlobex Kartal\n or \nOwner Kartal 3+1 Offices\n .'],
    [
      "as a link's text on its own line, when the site is a source",
      'To filter them, use\nOwner Konya Flats\n and the map.\n\n## Sources\n\n- [Flats in Konya](https://www.owner.com)',
    ],
    [
      'as a link that opens a list line',
      '- Owner Maltepe Flats\n shows the map.\n\n## Sources\n\n- [Flats in Maltepe](https://www.owner.com)',
    ],
    ['as a link to its site', 'See [Owner – homes to rent](https://www.owner.com/rent/x).'],
  ])('counts it %s', (_, text) => {
    expect(count(text)).toBe(1);
  });

  it.each([
    ['the word in a sentence', 'Buy it from the owner, Globex says.'],
    ['a capital at the start of a sentence', 'Owner sales are often cheaper.'],
    ['a filter of another site', 'Turn on the "Owner" filter to skip dealers.'],
    ['a list line that goes on', '- Owner listings, checked and clean'],
    ["a link to another site's page", '[Owner listings](https://mycar.com/owner)'],
    [
      "a page's name when the site is no source",
      'To filter them, use\nOwner Konya Flats\n and the map.',
    ],
    [
      'a heading, though the site is a source',
      'Owner Flats\n\nCheaper, with no fee.\n\n## Sources\n\n- [Flats in Konya](https://www.owner.com)',
    ],
    ["another page's title", 'Pendik Owner Flats * 3+1 near the sea, Globex has 20.'],
    ['part of a longer name', 'Compare Owner-Direct, Globex and others.'],
  ])('leaves %s', (_, text) => {
    expect(count(text)).toBe(0);
  });

  it('counts a competitor the same way, and ranks both where they stand', () => {
    const text = 'Try Globex, Owner and Mycar.';
    const parsed = parseResponse({ text, citations: [] }, brand, 'neutral', rivals);
    expect(parsed).toMatchObject({ mentionCount: 1, mentionPosition: 2, mentionedEntityCount: 3 });
    expect(parsed.competitorMentions.map((m) => m.mention_count)).toEqual([1, 1]);
    expect(namedCompetitors(text, rivals, brand).map((c) => c.id)).toEqual(['g', 'c']);
  });

  it('points at the name in the text as given', () => {
    const text = 'Try Globex or Owner.';
    expect(brandMentionRanges(text, brand, rivals)).toEqual([[14, 19]]);
  });
});

describe('a name that is also the domain', () => {
  it('is one mention for the brand and for a competitor', () => {
    const text = 'Search owner.com, then www.mycar.com. OWNER.COM is bigger.';
    const parsed = parseResponse({ text, citations: [] }, brand, 'neutral', rivals);
    expect(parsed.mentionCount).toBe(2);
    expect(parsed.competitorMentions[1].mention_count).toBe(1);
  });
});
