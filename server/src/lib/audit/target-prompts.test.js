import { describe, expect, it } from 'vitest';
import { auditContextOf } from './context.js';
import { pageOutline, readOutline } from './page-outline.js';
import {
  MAX_AIMED,
  aimedPrompts,
  otherPrompts,
  pageAnswer,
  promptWords,
  siteTypeOf,
  suggestedPrompts,
  suggestionLabels,
  textKey,
  visibilityByPrompt,
} from './target-prompts.js';

/**
 * A page's Target prompts (Action Center plan, PR 6): which tracked prompts
 * are aimed at the page and whether it answers them, and which suggested
 * prompts fit it, on every kind of site, from words alone (nothing waits for
 * AI answers).
 */

/** The outline an audit of this page keeps, as the route reads it back. */
function outlineOf(url, title, body) {
  const ctx = auditContextOf({
    url,
    statusCode: 200,
    html: `<html lang="en"><head><title>${title}</title></head><body>${body}</body></html>`,
    robotsTxt: null,
    llmsTxt: null,
  });
  return readOutline(JSON.parse(JSON.stringify(pageOutline(ctx))));
}

// One page for each kind of site, and one for a brand with none set.
const SITES = {
  ecommerce: {
    url: 'https://shop.example/running-shoes',
    title: 'Running shoes',
    body: `<nav><a>Gift cards</a></nav><main><article>
      <h1>Running shoes</h1>
      <p>Light and cushioned running shoes for road and trail, picked by runners.</p>
      <h2>Running shoe brands</h2>
      <p>We stock the brands runners ask for most, from racing flats to daily trainers.</p>
      <h2>Trail running shoes</h2>
      <p>Grippy outsoles and waterproof uppers for muddy paths and rocky climbs.</p>
    </article></main><footer><p>Free returns within 30 days.</p></footer>`,
    aimed: 'best running shoe brands',
    heading: 'Running shoe brands',
  },
  b2b: {
    url: 'https://saas.example/features/crm-integrations',
    title: 'CRM integrations',
    body: `<main><article>
      <h1>CRM integrations</h1>
      <p>Connect your invoicing to the CRM your sales team already uses.</p>
      <h2>Salesforce integration</h2>
      <p>Invoices sync to Salesforce accounts and opportunities both ways.</p>
      <h2>HubSpot integration</h2>
      <p>Deals in HubSpot turn into draft invoices automatically.</p>
    </article></main><footer><p>Pricing. Security. Status.</p></footer>`,
    aimed: 'Salesforce integration for invoices',
    heading: 'Salesforce integration',
  },
  b2c: {
    url: 'https://clinic.example/teeth-whitening',
    title: 'Teeth whitening',
    body: `<main><article>
      <h1>Teeth whitening</h1>
      <p>Professional whitening in one visit, by our dentists.</p>
      <h2>How much does teeth whitening cost?</h2>
      <p>One session costs less than you think, and the results last for years.</p>
      <h2>Is teeth whitening safe?</h2>
      <p>Done by a dentist, whitening is safe for healthy teeth and gums.</p>
    </article></main><footer><p>Book an appointment. Opening hours.</p></footer>`,
    aimed: 'teeth whitening cost',
    heading: 'How much does teeth whitening cost?',
  },
  app: {
    url: 'https://notes.example/features/offline-mode',
    title: 'Offline mode',
    body: `<main><article>
      <h1>Offline mode</h1>
      <p>Write notes anywhere, even with no connection.</p>
      <h2>Notes app that works without internet</h2>
      <p>Every note is saved on your phone first and synced when you are back online.</p>
      <h2>Sync across devices</h2>
      <p>Your notes follow you from phone to laptop.</p>
    </article></main><footer><p>Download on the App Store.</p></footer>`,
    aimed: 'notes app that works offline without internet',
    heading: 'Notes app that works without internet',
  },
  none: {
    url: 'https://garden.example/guides/composting',
    title: 'Composting at home',
    body: `<main><article>
      <h1>Composting at home</h1>
      <p>Turn kitchen scraps into rich soil for your garden.</p>
      <h2>What can you compost?</h2>
      <p>Fruit peels, coffee grounds and dry leaves all compost well.</p>
      <h2>How long does compost take?</h2>
      <p>A well turned compost heap is ready in about three months.</p>
    </article></main><footer><p>Newsletter. Contact.</p></footer>`,
    aimed: 'how long does compost take to be ready',
    heading: 'How long does compost take?',
  },
};

const sitePageOf = (site) => ({
  url: site.url,
  title: site.title,
  h1: site.title,
  description: null,
});

describe('siteTypeOf', () => {
  it('reads the four kinds of site, and none for anything else', () => {
    for (const type of ['ecommerce', 'b2b', 'b2c', 'app']) expect(siteTypeOf(type)).toBe(type);
    expect(siteTypeOf(null)).toBeNull();
    expect(siteTypeOf('blog')).toBeNull();
  });
});

describe('promptWords', () => {
  it('keeps each word worth matching once, as written and as its stem', () => {
    expect(promptWords('Best running shoes for running')).toEqual([
      { word: 'running', stem: 'running' },
      { word: 'shoes', stem: 'shoe' },
    ]);
  });

  it('reads Turkish words as the matcher does', () => {
    expect(promptWords('Koşu ayakkabısı markaları').map((w) => w.stem)).toEqual([
      'kosu',
      'ayakkab',
      'markala',
    ]);
  });
});

describe.each(Object.entries(SITES))('a %s page', (siteType, site) => {
  const outline = outlineOf(site.url, site.title, site.body);
  const otherPage = {
    url: `${new URL(site.url).origin}/about`,
    title: 'About us',
    h1: 'About us',
    description: null,
  };

  it('lists a tracked prompt it is the closest page to, answered under its heading', () => {
    const { rows } = aimedPrompts({
      pageUrl: site.url,
      prompts: [{ id: 'p1', text: site.aimed }],
      sitePages: [sitePageOf(site), otherPage],
      outline,
    });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      promptId: 'p1',
      source: 'matched',
      answer: 'yes',
      spot: { kind: 'heading', level: 2, heading: site.heading },
    });
  });

  it('suggests an untracked prompt that shares its words with a heading', () => {
    const { rows } = suggestedPrompts({
      pageUrl: site.url,
      suggestions: [
        { id: 's1', suggested_text: site.aimed, est_volume: 880 },
        { id: 's2', suggested_text: 'quarterly tax filing deadlines', est_volume: 5000 },
      ],
      sitePages: [sitePageOf(site)],
      outline,
      siteType: siteTypeOf(siteType),
    });
    expect(rows.map((r) => r.suggestionId)).toEqual(['s1']);
    expect(rows[0]).toMatchObject({
      reason: { kind: 'heading', heading: site.heading },
      estVolume: 880,
    });
  });
});

describe('aimedPrompts', () => {
  const site = SITES.ecommerce;
  const outline = outlineOf(site.url, site.title, site.body);
  const sitePages = [
    sitePageOf(site),
    {
      url: 'https://shop.example/yoga-mats',
      title: 'Yoga mats',
      h1: 'Yoga mats',
      description: 'Non-slip yoga mats for home and studio.',
    },
  ];

  it('lists a prompt linked to the page by its target URL, whatever its words', () => {
    const { rows } = aimedPrompts({
      pageUrl: 'https://www.shop.example/running-shoes/',
      prompts: [{ id: 'p1', text: 'gifts for marathon finishers' }],
      targetUrls: [{ prompt_id: 'p1', url: 'https://shop.example/running-shoes' }],
      sitePages,
      outline,
    });
    expect(rows).toEqual([
      expect.objectContaining({ promptId: 'p1', source: 'linked', answer: 'no' }),
    ]);
  });

  it('leaves out a prompt linked to another page, and one closer to another page', () => {
    const { rows, total } = aimedPrompts({
      pageUrl: site.url,
      prompts: [
        { id: 'p1', text: 'best running shoe brands' },
        { id: 'p2', text: 'non-slip yoga mats for home' },
      ],
      targetUrls: [{ prompt_id: 'p1', url: 'https://shop.example/brands' }],
      sitePages,
      outline,
    });
    expect(rows).toEqual([]);
    expect(total).toBe(0);
  });

  it('lists linked prompts first, then the ones the page answers least', () => {
    const { rows } = aimedPrompts({
      pageUrl: site.url,
      prompts: [
        { id: 'yes', text: 'best running shoe brands' },
        { id: 'partly', text: 'running shoes for wide feet' },
        { id: 'linked', text: 'trail running shoes' },
      ],
      targetUrls: [{ prompt_id: 'linked', url: site.url }],
      sitePages,
      outline,
    });
    expect(rows.map((r) => [r.promptId, r.answer])).toEqual([
      ['linked', 'yes'],
      ['partly', 'partly'],
      ['yes', 'yes'],
    ]);
  });

  it('gives no answer without an outline (an audit before 00604), and still lists the prompt', () => {
    const { rows } = aimedPrompts({
      pageUrl: site.url,
      prompts: [{ id: 'p1', text: 'best running shoe brands' }],
      sitePages,
      outline: null,
    });
    expect(rows).toEqual([
      expect.objectContaining({ promptId: 'p1', answer: null, spot: null, missing: [] }),
    ]);
  });

  it('finds the page open when the site’s pages don’t list it, by its outline', () => {
    const { rows } = aimedPrompts({
      pageUrl: site.url,
      prompts: [{ id: 'p1', text: 'best running shoe brands' }],
      sitePages: [sitePages[1]],
      outline,
    });
    expect(rows.map((r) => r.promptId)).toEqual(['p1']);
  });

  it('lists at most MAX_AIMED and counts them all', () => {
    const prompts = Array.from({ length: MAX_AIMED + 5 }, (_, i) => ({
      id: `p${i}`,
      text: `running shoe brands ${i}`,
    }));
    const { rows, total, ids } = aimedPrompts({
      pageUrl: site.url,
      prompts,
      targetUrls: prompts.map((p) => ({ prompt_id: p.id, url: site.url })),
      sitePages,
      outline,
    });
    expect(rows).toHaveLength(MAX_AIMED);
    expect(total).toBe(MAX_AIMED + 5);
    expect(ids).toHaveLength(MAX_AIMED + 5);
  });
});

describe('pageAnswer', () => {
  const site = SITES.ecommerce;
  const outline = outlineOf(site.url, site.title, site.body);

  it('says partly, with the words the page lacks, when the main text holds half of them', () => {
    expect(pageAnswer('running shoes for wide feet', outline)).toMatchObject({
      answer: 'partly',
      missing: ['wide', 'feet'],
    });
  });

  it('says partly, only in the menus or footer, when that is where the words are', () => {
    expect(pageAnswer('free returns policy days', outline)).toMatchObject({
      answer: 'partly',
      spot: { kind: 'rest' },
    });
  });

  it('says no, with the words missing, when the page doesn’t have them', () => {
    expect(pageAnswer('how to clean suede boots', outline)).toEqual({
      answer: 'no',
      spot: null,
      missing: ['clean', 'suede', 'boots'],
    });
  });

  it('names the page’s title when the answer comes before its first heading', () => {
    // The page's content is read as the Content Editor imports it: its title as its first heading.
    const intro = outlineOf(
      'https://shop.example/x',
      'Road shoes',
      '<main><article><p>Cushioned running shoes for road racing and daily training runs.</p><h2>More</h2><p>Other things here.</p></article></main>',
    );
    expect(pageAnswer('cushioned road racing shoes', intro)).toMatchObject({
      answer: 'yes',
      spot: { kind: 'heading', level: 1, heading: 'Road shoes' },
    });
  });
});

describe('suggestedPrompts', () => {
  const site = SITES.ecommerce;
  const outline = outlineOf(site.url, site.title, site.body);
  const base = { pageUrl: site.url, sitePages: [sitePageOf(site)], outline };

  it('on a store, fits a suggestion whose catalog category the page is', () => {
    const suggestion = {
      id: 's1',
      suggested_text: 'waterproof shoes for muddy hikes',
      source_data: { category: 'Trail running shoes', products: 14 },
    };
    const { rows } = suggestedPrompts({
      ...base,
      suggestions: [suggestion],
      siteType: 'ecommerce',
    });
    expect(rows[0]).toMatchObject({
      suggestionId: 's1',
      reason: { kind: 'category', label: 'Trail running shoes' },
    });
  });

  it('on other sites, never reads catalog labels', () => {
    const suggestion = {
      id: 's1',
      topic_name: 'Hiking',
      source_data: { category: 'Trail running shoes', product: 'Trail Runner 2' },
    };
    for (const siteType of ['b2b', 'b2c', 'app', null]) {
      expect(suggestionLabels(suggestion, siteType)).toEqual([{ kind: 'topic', label: 'Hiking' }]);
    }
    expect(suggestionLabels(suggestion, 'ecommerce').map((l) => l.kind)).toEqual([
      'topic',
      'category',
      'product',
    ]);
  });

  it('fits an Analytics suggestion whose landing page this is, first', () => {
    const { rows } = suggestedPrompts({
      ...base,
      primaryHost: 'shop.example',
      suggestions: [
        { id: 's1', suggested_text: 'best running shoe brands', est_volume: 9000 },
        {
          id: 's2',
          suggested_text: 'lightweight sneakers for summer',
          est_volume: 100,
          source_data: { landingPage: '/running-shoes/', kind: 'ai_momentum' },
        },
      ],
    });
    expect(rows.map((r) => [r.suggestionId, r.reason.kind])).toEqual([
      ['s2', 'analytics'],
      ['s1', 'heading'],
    ]);
  });

  it('leaves out a suggestion already tracked, in any case or spacing', () => {
    const { rows } = suggestedPrompts({
      ...base,
      suggestions: [{ id: 's1', suggested_text: 'Best  Running shoe brands' }],
      trackedTexts: new Set([textKey('best running shoe brands')]),
    });
    expect(rows).toEqual([]);
  });

  it('ranks equal fits by monthly demand', () => {
    const { rows } = suggestedPrompts({
      ...base,
      suggestions: [
        { id: 'low', suggested_text: 'running shoe brands for kids', est_volume: 50 },
        { id: 'high', suggested_text: 'running shoe brands for women', est_volume: 700 },
      ],
    });
    expect(rows.map((r) => r.suggestionId)).toEqual(['high', 'low']);
  });
});

describe('visibilityByPrompt', () => {
  it('counts each prompt’s answers and those naming the brand', () => {
    const byPrompt = visibilityByPrompt([
      { prompt_id: 'p1', mention_count: 2 },
      { prompt_id: 'p1', mention_count: 0 },
      { prompt_id: 'p2', mention_count: 0 },
    ]);
    expect(byPrompt.get('p1')).toEqual({ mentioned: 1, answers: 2 });
    expect(byPrompt.get('p2')).toEqual({ mentioned: 0, answers: 1 });
  });
});

describe('otherPrompts', () => {
  it('offers the tracked prompts not aimed at the page, by text', () => {
    expect(
      otherPrompts(
        [
          { id: 'b', text: 'beta' },
          { id: 'a', text: 'alpha' },
          { id: 'c', text: 'gamma' },
        ],
        new Set(['c']),
      ),
    ).toEqual([
      { id: 'a', text: 'alpha' },
      { id: 'b', text: 'beta' },
    ]);
  });
});
