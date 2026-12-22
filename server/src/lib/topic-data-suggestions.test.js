import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Topics from the brand's Search Console and GA4 data (the owner's topic
 * plan, item 4, 2026-12-11): what is left out before the model names them,
 * and that the evidence kept is measured, never the model's. The data and
 * the model are stubs.
 */

const db = vi.hoisted(() => ({
  queries: [],
  pages: [],
  prompts: [],
  rpcError: null,
  pagesError: null,
}));
const generateObject = vi.hoisted(() => vi.fn());
const readPage = vi.hoisted(() => vi.fn());

vi.mock('../config/supabase.js', () => {
  const chain = (result) => {
    const c = {
      then: (resolve, reject) => Promise.resolve(result()).then(resolve, reject),
    };
    for (const method of ['select', 'eq', 'gte', 'order', 'limit']) c[method] = () => c;
    return c;
  };
  return {
    default: {
      rpc: async () =>
        db.rpcError ? { data: null, error: db.rpcError } : { data: db.queries, error: null },
      from: (table) =>
        chain(() => {
          if (table === 'ga_page_stats')
            return db.pagesError
              ? { data: null, error: db.pagesError }
              : { data: db.pages, error: null };
          if (table === 'prompts') return { data: db.prompts, error: null };
          return { data: [], error: null };
        }),
    },
  };
});
vi.mock('ai', () => ({ generateObject }));
vi.mock('./ai-provider.js', () => ({ resolveModel: vi.fn() }));
vi.mock('./ga-suggestions.js', async (importOriginal) => ({
  ...(await importOriginal()),
  readPage,
}));
vi.mock('./logger.js', () => {
  const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
  return { default: logger, logger };
});

const {
  brandTerms,
  cleanTitle,
  coverageOf,
  getDataTopicCandidates,
  isTopicPage,
  namesBrand,
  pathWords,
  pickNamed,
} = await import('./topic-data-suggestions.js');

beforeEach(() => {
  vi.clearAllMocks();
  Object.assign(db, { queries: [], pages: [], prompts: [], rpcError: null, pagesError: null });
  readPage.mockResolvedValue(null);
});

describe('coverageOf', () => {
  const covered = coverageOf({
    names: ['Çocuk giyim'],
    prompts: ['Kız çocukları için en dayanıklı okul pantolonu hangisi?'],
  });

  it('covers a search a topic of the brand holds, endings and accents aside', () => {
    expect(covered('cocuk giyim markalari')).toBe(true);
  });

  it('covers a search one of its prompts holds most of', () => {
    expect(covered('okul pantolonu')).toBe(true);
  });

  it('leaves a search nothing covers, and counts an empty one as covered', () => {
    expect(covered('çocuk mayo')).toBe(false);
    expect(covered('   ')).toBe(true);
  });
});

describe('the brand itself', () => {
  const terms = brandTerms('Acme Coffee', 'www.acme.com');

  it("reads the brand's name and its domain's", () => {
    expect(terms).toEqual(['acmecoffee', 'acme']);
  });

  it('finds the brand in a search, written together or apart', () => {
    expect(namesBrand('acme coffee login', terms)).toBe(true);
    expect(namesBrand('AcmeCoffee beans', terms)).toBe(true);
    expect(namesBrand('cold brew coffee', terms)).toBe(false);
  });

  it('drops the site name from a page title, not the subject', () => {
    expect(cleanTitle('Cold brew kits | Acme', terms)).toBe('Cold brew kits');
    expect(cleanTitle('Acme Coffee - Home', terms)).toBe('Home');
    expect(cleanTitle('Acme', terms)).toBeNull();
  });
});

describe('pages', () => {
  it("reads a page's subject from its address", () => {
    expect(pathWords('/kategori/cocuk-pantolon?sort=new')).toBe('cocuk pantolon');
    expect(pathWords('/blog/cold_brew-guide.html')).toBe('cold brew guide');
    expect(pathWords('/p/12345')).toBe('');
  });

  it('never takes the home page, the brand’s own pages or a checkout', () => {
    expect(isTopicPage('/')).toBe(false);
    expect(isTopicPage('/about-us')).toBe(false);
    expect(isTopicPage('/checkout/step-1')).toBe(false);
    expect(isTopicPage('/guides/cold-brew')).toBe(true);
  });
});

describe('pickNamed', () => {
  const items = [
    { query: 'cold brew kit', impressions: 400 },
    { query: 'cold brew ratio', impressions: 900 },
    { query: 'espresso grinder', impressions: 300 },
  ];
  const pick = (named, extra = {}) =>
    pickNamed({
      named,
      refs: 'searches',
      items,
      weight: 'impressions',
      limit: 3,
      terms: ['acme'],
      takenNames: ['Espresso'],
      ...extra,
    });

  it('stands each topic on its strongest search, the strongest topic first', () => {
    expect(
      pick([
        { name: 'Grinders', searches: [3] },
        { name: 'Cold brew', searches: [1, 2] },
      ]),
    ).toEqual([
      { name: 'Cold brew', best: items[1] },
      { name: 'Grinders', best: items[2] },
    ]);
  });

  it('drops numbers it was never given, and a search an earlier topic took', () => {
    expect(
      pick([
        { name: 'Cold brew', searches: [2, 9, 0] },
        { name: 'Iced coffee', searches: [2] },
      ]),
    ).toEqual([{ name: 'Cold brew', best: items[1] }]);
  });

  it("drops the brand's name, a topic the brand has, and a repeat", () => {
    expect(
      pick([
        { name: 'Acme kits', searches: [1] },
        { name: 'espresso', searches: [3] },
        { name: 'Cold brew', searches: [2] },
        { name: 'Cold brews', searches: [1] },
        { name: '  ', searches: [1] },
      ]),
    ).toEqual([{ name: 'Cold brew', best: items[1] }]);
  });

  it('keeps the limit', () => {
    const named = items.map((_, i) => ({ name: `Topic ${i}`, searches: [i + 1] }));
    expect(pick(named, { limit: 2, takenNames: [] })).toHaveLength(2);
  });
});

describe('getDataTopicCandidates', () => {
  const brand = {
    brandName: 'Acme Coffee',
    language: 'en',
    domain: 'acme.com',
    takenNames: ['Espresso machines'],
    alsoSuggested: ['Tea'],
  };
  const named = (object) => generateObject.mockResolvedValue({ object });
  const asked = () => generateObject.mock.calls[0][0].prompt;

  it('asks nothing for a brand without Search Console or GA4 data', async () => {
    expect(await getDataTopicCandidates('b1', brand)).toEqual([]);
    expect(generateObject).not.toHaveBeenCalled();
  });

  it("names topics from the searches no topic covers, with the strongest one's impressions", async () => {
    db.queries = [
      { query: 'acme coffee login', impressions: 5000 },
      { query: 'espresso machines for home', impressions: 3000 },
      { query: 'green tea', impressions: 2000 },
      { query: 'cold brew ratio', impressions: '1240' },
      { query: 'cold brew kit', impressions: 300 },
      { query: 'too few', impressions: 12 },
    ];
    named({
      searchTopics: [{ name: 'Cold brew', searches: [1, 2] }],
      pageTopics: [],
    });

    expect(await getDataTopicCandidates('b1', brand)).toEqual([
      { name: 'Cold brew', source: 'gsc', query: 'cold brew ratio', impressions: 1240 },
    ]);
    const prompt = asked();
    expect(prompt).toContain('1. "cold brew ratio" (1240 impressions)');
    expect(prompt).toContain('2. "cold brew kit" (300 impressions)');
    // The brand's own search, the covered ones and a quiet one aren't asked about.
    for (const left of ['acme coffee login', 'espresso machines', 'green tea', 'too few']) {
      expect(prompt).not.toContain(left);
    }
    expect(prompt).toContain('a short category or area of 1-3 words');
    expect(prompt).toContain('• Espresso machines');
    expect(prompt).toContain('Write every topic name in English');
  });

  it("names topics from the busiest pages no topic covers, with the page's title and sessions", async () => {
    db.pages = [
      { landing_page: '/', sessions: 900 },
      { landing_page: '/checkout', sessions: 800 },
      { landing_page: '/guides/cold-brew', sessions: 120 },
      { landing_page: '/guides/cold-brew', sessions: 30 },
      { landing_page: '/shop/espresso-machines', sessions: 400 },
      { landing_page: '/guides/latte-art', sessions: 4 },
    ];
    readPage.mockResolvedValue({ title: 'How to make cold brew | Acme Coffee', h1: null });
    named({ searchTopics: [], pageTopics: [{ name: 'Cold brew', pages: [1] }] });

    expect(await getDataTopicCandidates('b1', brand)).toEqual([
      {
        name: 'Cold brew',
        source: 'ga',
        page: '/guides/cold-brew',
        title: 'How to make cold brew',
        sessions: 150,
      },
    ]);
    // One page read: the only one left uncovered and busy enough.
    expect(readPage).toHaveBeenCalledExactlyOnceWith('https://acme.com/guides/cold-brew');
    expect(asked()).toContain('1. "/guides/cold-brew" titled "How to make cold brew" (150 visits)');
  });

  it('keeps a page without its title when it cannot be read', async () => {
    db.pages = [{ landing_page: '/guides/cold-brew', sessions: 50 }];
    named({ searchTopics: [], pageTopics: [{ name: 'Cold brew', pages: [1] }] });

    expect(await getDataTopicCandidates('b1', brand)).toEqual([
      { name: 'Cold brew', source: 'ga', page: '/guides/cold-brew', sessions: 50 },
    ]);
  });

  it("still names Search Console's topics when GA4 can't be read", async () => {
    db.pagesError = { message: 'relation "ga_page_stats" does not exist' };
    db.queries = [{ query: 'cold brew ratio', impressions: 900 }];
    named({ searchTopics: [{ name: 'Cold brew', searches: [1] }], pageTopics: [] });

    const topics = await getDataTopicCandidates('b1', brand);
    expect(topics.map((t) => t.source)).toEqual(['gsc']);
  });

  it('gives no topics when the model fails', async () => {
    db.queries = [{ query: 'cold brew ratio', impressions: 900 }];
    generateObject.mockRejectedValue(new Error('model down'));

    expect(await getDataTopicCandidates('b1', brand)).toEqual([]);
  });

  it('asks nothing when every search is covered', async () => {
    db.queries = [{ query: 'cold brew ratio', impressions: 900 }];
    db.prompts = [{ text: 'What is the best cold brew ratio?' }];

    expect(await getDataTopicCandidates('b1', brand)).toEqual([]);
    expect(generateObject).not.toHaveBeenCalled();
  });
});
