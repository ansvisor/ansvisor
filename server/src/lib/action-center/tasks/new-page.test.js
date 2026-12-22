import { describe, expect, it } from 'vitest';
import { folderKind, slugOf, suggestNewPage, writesNewPage } from './new-page.js';

/**
 * A new page's suggested address (AC maturity plan, PR 2): the site's own
 * folder first, else one that fits the kind of site and the page; the
 * closest page the site has, to check first. For any kind of site.
 */

const FOLDERS = {
  guides: 'guides',
  compare: 'compare',
  glossary: 'glossary',
  help: 'help',
  resources: 'resources',
};
const page = (path, extra = {}) => ({ url: `https://site.example${path}`, ...extra });

describe('slugOf', () => {
  it('writes a name as an address does: lower case, accents off, words joined', () => {
    expect(slugOf('Düz taban koşu ayakkabısı')).toBe('duz-taban-kosu-ayakkabisi');
    expect(slugOf('Straße & Größe: ÇĞİÖŞÜ')).toBe('strasse-grosse-cgiosu');
    expect(slugOf('  What is a CRM?  ')).toBe('what-is-a-crm');
  });

  it('keeps an address short, and gives none for a name with no Latin letters', () => {
    expect(slugOf(`${'a'.repeat(70)} b`)).toHaveLength(60);
    expect(slugOf('ランニングシューズ')).toBe('');
  });
});

describe('folderKind', () => {
  it('follows the page to write, then the kind of site', () => {
    expect(folderKind('ecommerce', 'comparison')).toBe('compare');
    expect(folderKind('b2b', 'definition')).toBe('glossary');
    expect(folderKind('app', 'definition')).toBe('help');
    expect(folderKind('app', 'guide')).toBe('help');
    expect(folderKind('b2b', 'guide')).toBe('resources');
    expect(folderKind('b2c', 'best_of')).toBe('guides');
    expect(folderKind('ecommerce', 'buying_guide')).toBe('guides');
  });

  it('is guides with nothing to go on: the neutral choice', () => {
    expect(folderKind(null, null)).toBe('guides');
  });
});

describe('suggestNewPage', () => {
  it('uses the folder the site already keeps such pages in, the most used first', () => {
    const out = suggestNewPage({
      siteType: 'b2b',
      topic: 'CRM for agencies',
      prompts: ['best crm for agencies'],
      pages: [page('/kaynaklar/a'), page('/kaynaklar/b'), page('/resources/c'), page('/pricing')],
      folders: FOLDERS,
    });
    expect(out).toMatchObject({
      path: '/kaynaklar/crm-for-agencies',
      folder: 'kaynaklar',
      fromSite: true,
    });
  });

  it("takes the language's folder for the kind of site when the site has none", () => {
    const folders = { ...FOLDERS, guides: 'rehber', help: 'yardim' };
    expect(
      suggestNewPage({ siteType: 'ecommerce', topic: 'Koşu ayakkabısı', pages: [], folders }),
    ).toEqual({
      path: '/rehber/kosu-ayakkabisi',
      folder: 'rehber',
      fromSite: false,
      closest: null,
    });
    expect(
      suggestNewPage({ siteType: 'app', topic: 'Export a report', pages: [], folders }).path,
    ).toBe('/yardim/export-a-report');
  });

  it('names the page by its first prompt without a topic', () => {
    expect(
      suggestNewPage({ prompts: ['Is a heat pump worth it?'], pages: [], folders: FOLDERS }).path,
    ).toBe('/guides/is-a-heat-pump-worth-it');
  });

  it('names the closest page the site has, so it is checked first', () => {
    const out = suggestNewPage({
      siteType: 'ecommerce',
      topic: 'Running shoes for flat feet',
      prompts: ['best running shoes for flat feet'],
      pages: [
        page('/blog/marathon-tips', { title: 'Marathon tips' }),
        page('/category/running-shoes', { title: 'Running shoes', h1: 'Running shoes' }),
      ],
      folders: FOLDERS,
    });
    expect(out.closest).toBe('https://site.example/category/running-shoes');
    expect(out.path).toBe('/blog/running-shoes-for-flat-feet');
  });

  it('suggests no address the site already has, nor one it cannot write', () => {
    expect(
      suggestNewPage({
        topic: 'Size guide',
        pages: [page('/guides/size-guide/')],
        folders: FOLDERS,
      }).path,
    ).toBeNull();
    expect(suggestNewPage({ topic: 'ランニング', pages: [], folders: FOLDERS }).path).toBeNull();
  });

  it('is null with no topic or prompt to name the page by', () => {
    expect(suggestNewPage({ prompts: [], pages: [], folders: FOLDERS })).toBeNull();
  });
});

describe('writesNewPage', () => {
  it("is the planner's create branch, or an asset to create", () => {
    expect(writesNewPage({ contentExists: false })).toBe(true);
    expect(writesNewPage({ assets: [{ decision: 'create' }] })).toBe(true);
    expect(writesNewPage({ contentExists: true })).toBe(false);
    expect(writesNewPage({ pages: ['https://site.example/a', 'https://site.example/b'] })).toBe(
      false,
    );
    expect(writesNewPage({})).toBe(false);
  });
});
