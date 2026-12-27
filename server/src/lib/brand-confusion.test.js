import { describe, expect, it } from 'vitest';
import { nameConfusion } from './brand-confusion.js';

const brand = { brandName: 'Tarnwick', domains: ['https://www.tarnwick.example/'], aliases: [] };
const entity = (over = {}) => ({ name: 'Tarnwick', type: 'company', website_url: null, ...over });
const judge = (entities, over = {}) =>
  nameConfusion({
    entities,
    citations: [],
    text: 'Tarnwick is a good pick.',
    mentionCount: 1,
    brand,
    ...over,
  });

describe('nameConfusion', () => {
  it('flags another company: the name with a word of its own in the address', () => {
    expect(judge([entity({ website_url: 'https://www.tarnwickplumbing.example/about' })])).toEqual({
      reason: 'site',
      host: 'tarnwickplumbing.example',
    });
    expect(judge([entity({ website_url: 'yoga-tarnwick.example' })])?.reason).toBe('site');
  });

  it('never flags the brand’s own domain or a subdomain of it', () => {
    expect(judge([entity({ website_url: 'https://tarnwick.example' })])).toBeNull();
    expect(
      judge([entity({ website_url: 'https://shop.tarnwick.example/x', type: 'city' })]),
    ).toBeNull();
  });

  it.each([
    'tarnwick.de',
    'tarnwick.co.uk',
    'tarnwick-shop.com',
    'tarnwickusa.com',
    'gettarnwick.com',
    'tarnwickgroup.com',
    'tarnwickonlinestore.com',
    'tarnwick.myshopify.com',
  ])('does not flag %s: it may be the brand’s own', (website_url) => {
    expect(judge([entity({ website_url })])).toBeNull();
    // Not even when the type doesn't fit.
    expect(judge([entity({ website_url, type: 'city' })])).toBeNull();
  });

  it.each(['https://en.wikipedia.org/wiki/Tarnwick', 'https://parent-holding.example'])(
    'does not flag a site without the name: %s',
    (website_url) => {
      expect(judge([entity({ website_url })])).toBeNull();
    },
  );

  it('flags a town or a country, but not a "place", which a shop is too', () => {
    expect(judge([entity({ type: 'City' })])).toEqual({ reason: 'place', host: null });
    expect(judge([entity({ type: 'geographic_location' })])?.reason).toBe('place');
    expect(
      judge([entity({ type: 'city', website_url: 'https://en.wikipedia.org/x' })])?.reason,
    ).toBe('place');
    for (const type of ['place', 'location', 'landmark', 'restaurant']) {
      expect(judge([entity({ type })])).toBeNull();
    }
  });

  it('flags a person for a one-word brand, not for a longer name, maybe its founder’s', () => {
    expect(judge([entity({ type: 'person' })])).toEqual({ reason: 'person', host: null });
    const founder = { brandName: 'Mira Tarnwick', domains: ['mira.example'] };
    expect(
      judge([entity({ name: 'Mira Tarnwick', type: 'person' })], { brand: founder }),
    ).toBeNull();
    const noted = { brandName: 'Tarnwick (EU)', domains: ['tarnwick.example'] };
    expect(judge([entity({ type: 'person' })], { brand: noted })?.reason).toBe('person');
  });

  it('flags nothing without entities, a type, a mention or a saved domain', () => {
    expect(judge(null)).toBeNull();
    expect(judge(undefined)).toBeNull();
    expect(judge([])).toBeNull();
    expect(judge([entity({ type: null })])).toBeNull();
    expect(
      judge([null, { type: 'person' }, entity({ name: 'Another', type: 'person' })]),
    ).toBeNull();
    expect(judge([entity({ type: 'person' })], { mentionCount: 0 })).toBeNull();
    expect(
      judge([entity({ type: 'person' })], { brand: { brandName: 'Tarnwick', domains: [] } }),
    ).toBeNull();
  });

  it('is cleared by the brand’s own site cited or named in the answer', () => {
    const other = [entity({ website_url: 'https://tarnwickplumbing.example' })];
    expect(
      judge(other, { citations: [{ url: 'https://www.tarnwick.example/tables' }] }),
    ).toBeNull();
    expect(judge(other, { text: 'Tarnwick (Tarnwick.example) makes tables.' })).toBeNull();
    expect(judge(other, { citations: [{ url: 'https://guide.example' }, null] })).not.toBeNull();
  });

  it('reads the brand’s other names, and one entry that may be the brand clears the answer', () => {
    const named = { ...brand, aliases: ['Tarnwyck'] };
    expect(judge([entity({ name: 'tarnwyck', type: 'person' })], { brand: named })?.reason).toBe(
      'person',
    );
    expect(
      judge([entity({ type: 'person' }), entity({ name: 'Tarnwyck', type: 'company' })], {
        brand: named,
      }),
    ).toBeNull();
  });

  it('does not look for a very short name inside an address', () => {
    const short = { brandName: 'Ace', domains: ['ace.example'] };
    expect(
      judge([entity({ name: 'Ace', website_url: 'https://facebook.example' })], { brand: short }),
    ).toBeNull();
  });
});
