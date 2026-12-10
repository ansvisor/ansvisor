import { describe, expect, it, vi } from 'vitest';

// loadDefinitions reaches sources.js, which imports the admin client.
vi.mock('../../../config/supabase.js', () => ({ default: { from: vi.fn(), rpc: vi.fn() } }));

import { actionFacts, concreteTask, PROOF_SITE_TYPES, STRUCTURE_PLAYS } from './concrete.js';
import { COPY } from './concrete-copy/index.js';
import { planTasks } from './plan.js';
import { loadDefinitions } from '../definitions/index.js';

/**
 * A topic action's tasks name its prompts, a new page's address and the
 * proof its kind of site needs (AC maturity plan, PR 2), read as the action
 * opens (work-context.js). Every kind of site: a store, a B2B or B2C
 * service, an app, and one nothing says, which reads neutral.
 */

const ALL = new Set(['tracking', 'topics', 'site_audits', 'content', 'cms']);
const byId = async (id) => (await loadDefinitions()).find((d) => d.id === id);
const specs = (plan) => Object.fromEntries(plan.map((item) => [item.taskKey, item]));

const TOPIC = 'Waterproof hiking boots';
const PROMPTS = [
  'best waterproof hiking boots',
  'are leather hiking boots waterproof',
  'hiking boots for wet weather',
  'how to waterproof hiking boots',
  'gore-tex vs leather boots',
];
const topicPayload = (over = {}) => ({
  targetEntity: 'topics',
  targetCount: 1,
  targets: [{ id: 't1', label: TOPIC }],
  topicName: TOPIC,
  contentExists: false,
  play: { assetType: 'guide' },
  ...over,
});
const work = (over = {}) => ({
  prompts: PROMPTS.map((text, i) => ({ id: `p${i}`, text })),
  siteType: null,
  pages: [
    { url: 'https://site.example/blog/trail-tips', title: 'Trail tips' },
    { url: 'https://site.example/hiking-boots', title: 'Hiking boots', h1: 'Hiking boots' },
  ],
  ...over,
});
const plan = async (payload, w, language) =>
  specs(
    planTasks(await byId('create_content_for_topics'), {
      sources: ALL,
      payload,
      signals: [],
      language,
      work: w,
    }),
  );

describe('a topic action names its prompts', () => {
  it('lists the first three by name, and how many more', async () => {
    const tasks = await plan(topicPayload(), work());
    expect(tasks.cluster_prompts.details.how[0]).toBe(
      'Put together the prompts one answer covers: “best waterproof hiking boots”, “are leather hiking boots waterproof”, “hiking boots for wet weather” and 2 more',
    );
    expect(tasks.cluster_prompts.details.doneWhen).toBe(
      'Each of the 5 prompts sits under one heading.',
    );
    expect(tasks.create_content_brief.details.how).toContain(
      'Make each prompt a heading: “best waterproof hiking boots”, “are leather hiking boots waterproof”, “hiking boots for wet weather” and 2 more',
    );
    expect(tasks.publish_content.details.how).toContain('Keep its 5 prompts tracked');
  });

  it('joins two or three as the language does', async () => {
    const tasks = await plan(
      topicPayload(),
      work({ prompts: PROMPTS.slice(0, 2).map((text, i) => ({ id: `p${i}`, text })) }),
    );
    expect(tasks.create_content_draft.details.doneWhen).toBe(
      'The draft for /blog/waterproof-hiking-boots answers “best waterproof hiking boots” and “are leather hiking boots waterproof”, each under its own heading.',
    );
  });

  it('reads the topic as before without them', async () => {
    const tasks = await plan(topicPayload(), null);
    expect(tasks.create_content_brief.details.where).not.toContain('suggested address');
    expect(tasks.create_content_brief.details.why).toBeUndefined();
    // No prompts by name to group: the library's own words.
    expect(tasks.cluster_prompts.title).toBeNull();
  });
});

describe('a new page has a suggested address and a reason', () => {
  it("names the address, the closest page and the site's own folder", async () => {
    const tasks = await plan(topicPayload(), work({ siteType: 'ecommerce' }));
    const brief = tasks.create_content_brief;
    expect(brief.title).toBe(
      'Brief the new page /blog/waterproof-hiking-boots for “best waterproof hiking boots” and 4 related prompts',
    );
    expect(brief.details.where).toBe('New page · suggested address /blog/waterproof-hiking-boots');
    expect(brief.details.why).toBe(
      'None of your pages answers these prompts yet. The closest is /hiking-boots: check it first. Your site keeps pages like this under /blog.',
    );
    expect(tasks.add_internal_links.title).toBe(
      'Link /hiking-boots to the new page /blog/waterproof-hiking-boots',
    );
    expect(tasks.add_internal_links.details.where).toBe('https://site.example/hiking-boots');
    expect(tasks.publish_content.title).toBe('Publish /blog/waterproof-hiking-boots');
    expect(tasks.identify_new_content_need.details.how[0]).toBe(
      'Open https://site.example/hiking-boots, the closest page you have, and check whether it answers “best waterproof hiking boots”',
    );
  });

  it('follows the kind of site for the folder when the site has none', async () => {
    const pages = [{ url: 'https://site.example/pricing', title: 'Pricing' }];
    const where = async (siteType, assetType = 'guide') =>
      (await plan(topicPayload({ play: { assetType } }), work({ siteType, pages })))
        .create_content_brief.details.where;
    expect(await where('ecommerce')).toBe(
      'New page · suggested address /guides/waterproof-hiking-boots',
    );
    expect(await where('b2b')).toBe(
      'New page · suggested address /resources/waterproof-hiking-boots',
    );
    expect(await where('app')).toBe('New page · suggested address /help/waterproof-hiking-boots');
    expect(await where(null)).toBe('New page · suggested address /guides/waterproof-hiking-boots');
    expect(await where('b2c', 'comparison')).toBe(
      'New page · suggested address /compare/waterproof-hiking-boots',
    );
  });

  it("says why without a closest page, and writes the folder in the brand's language", async () => {
    const tasks = await plan(topicPayload(), work({ siteType: 'b2c', pages: [] }), 'tr');
    expect(tasks.create_content_brief.details.where).toContain('/rehber/waterproof-hiking-boots');
    expect(tasks.create_content_brief.details.why).toBe(
      "Sayfalarınızın hiçbiri henüz bu Prompt'lara yanıt vermiyor.",
    );
    // No page close enough to link from: the link task keeps the library's words.
    expect(tasks.add_internal_links.title).toBeNull();
  });

  it('joins its reasons as the language writes sentences', async () => {
    const pages = [
      { url: 'https://site.example/blog/trail-tips', title: 'Trail tips' },
      { url: 'https://site.example/hiking-boots', title: 'Hiking boots', h1: 'Hiking boots' },
    ];
    const why = async (language) =>
      (await plan(topicPayload(), work({ pages }), language)).create_content_brief.details.why;
    for (const language of ['ja', 'zh-CN']) {
      const text = await why(language);
      expect(text).toContain('/blog');
      expect(text).not.toMatch(/。\s/);
    }
    expect(await why('de')).toMatch(/\. \S/);
  });

  it('suggests none when the action updates a page it has', async () => {
    const tasks = await plan(
      topicPayload({ contentExists: true, pages: ['https://site.example/hiking-boots'] }),
      work({ siteType: 'ecommerce' }),
    );
    expect(JSON.stringify(tasks)).not.toContain('suggested address');
  });
});

describe('every kind of site gets the proof it needs', () => {
  const proof = async (siteType) => {
    const tasks = await plan(topicPayload(), work({ siteType }));
    return tasks.create_content_draft.details.how;
  };

  it.each([
    [
      'ecommerce',
      'Show the products that fit each prompt, with price and the feature that decides it',
    ],
    ['b2b', 'Say who each answer is for, what it costs and one customer example'],
    ['b2c', 'Say what it costs, where it’s available and how to book or sign up'],
    ['app', 'Show each step in your app, with a screenshot'],
    [null, 'Back each answer with a fact, a number or an example'],
  ])('%s', async (siteType, step) => {
    const how = await proof(siteType);
    expect(how).toContain(step);
    expect(how).toContain('Under each heading, answer its prompt in the first 40–60 words');
    expect(how.length).toBeLessThanOrEqual(4);
  });

  it('only a store is told about products', async () => {
    for (const siteType of ['b2b', 'b2c', 'app', null]) {
      const tasks = await plan(topicPayload(), work({ siteType }));
      expect(JSON.stringify(tasks).toLowerCase()).not.toMatch(/\bproducts?\b/);
    }
  });
});

describe('the page takes the shape of its play', () => {
  it.each([
    ['comparison', 'Plan a table comparing the options these prompts ask about'],
    ['best_of', 'Plan a ranked list, with a one-line reason for each pick'],
    ['guide', 'Plan the steps in order, one heading each'],
    ['definition', 'Open with a two-sentence definition, then the details'],
    ['buying_guide', 'Plan how to choose, criterion by criterion, with the products that fit each'],
  ])('%s', async (assetType, step) => {
    const tasks = await plan(topicPayload({ play: { assetType } }), work());
    expect(tasks.create_content_brief.details.how[0]).toBe(step);
    expect(tasks.create_content_brief.details.how.length).toBeLessThanOrEqual(4);
  });

  it('has no shape step for a play without one', async () => {
    const tasks = await plan(topicPayload({ play: { assetType: 'category_page' } }), work());
    expect(tasks.create_content_brief.details.how[0]).toMatch(/^Make each prompt a heading/);
  });
});

describe('the new steps', () => {
  const facts = (w = work()) => actionFacts(topicPayload(), [], w);

  it('reads the topic gap and checks it again after the change', () => {
    expect(concreteTask('analyze_topic_gap', facts())).toMatchObject({
      title: 'See which prompts in “Waterproof hiking boots” leave you out',
      where: 'This action’s Affected tab, under “Waterproof hiking boots”',
    });
    expect(concreteTask('validate_topic_sov', facts()).doneWhen).toBe(
      'You’re seen more often on the prompts in “Waterproof hiking boots” than when the action opened.',
    );
  });

  it('groups prompts only when there are two or more', () => {
    const one = work({ prompts: [{ id: 'p0', text: PROMPTS[0] }] });
    expect(concreteTask('cluster_prompts', facts(one))).toBeNull();
    expect(concreteTask('cluster_prompts', facts())).not.toBeNull();
  });

  it('asks to search the site when no page is close', () => {
    const task = concreteTask('identify_new_content_need', facts(work({ pages: [] })));
    expect(task.how[0]).toBe(
      'Search your site for a page that answers “best waterproof hiking boots”',
    );
    expect(task.doneWhen).toBe(
      'A new page at /guides/waterproof-hiking-boots is confirmed, or an existing page chosen instead.',
    );
  });

  it('every shape and proof step has copy', () => {
    for (const play of STRUCTURE_PLAYS) {
      expect(COPY.en[`create_content_brief.how.structure.${play}`]).toBeTruthy();
    }
    for (const type of [...PROOF_SITE_TYPES, 'none']) {
      expect(COPY.en[`create_content_draft.how.proof.${type}`]).toBeTruthy();
    }
  });
});
