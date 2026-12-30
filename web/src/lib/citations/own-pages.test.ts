import { describe, expect, it } from 'vitest';
import { dependentPage, ownPageName, readOwnCitedPages, type OwnCitedPages } from './own-pages';

const read = (over: Partial<OwnCitedPages> = {}): OwnCitedPages => ({
  answers: 100,
  pageCount: 4,
  pages: [{ url: 'https://acme.example/guide', answers: 40, prompts: 9 }],
  topThree: null,
  pairCount: 0,
  promptCount: 0,
  pairs: [],
  ...over,
});

describe('dependentPage', () => {
  it('names a page in 40% of the answers or more', () => {
    expect(dependentPage(read())?.url).toBe('https://acme.example/guide');
    expect(dependentPage(read({ answers: 101 }))).toBeNull();
  });

  it('says nothing with few answers or few pages', () => {
    const pages = [{ url: 'https://acme.example/guide', answers: 45, prompts: 9 }];
    expect(dependentPage(read({ answers: 49, pages }))).toBeNull();
    expect(dependentPage(read({ answers: 50, pages }))).not.toBeNull();
    expect(dependentPage(read({ pageCount: 2 }))).toBeNull();
    expect(dependentPage(read({ pages: [] }))).toBeNull();
  });
});

describe('readOwnCitedPages', () => {
  it('puts the page cited more first, on the pair and on its prompts', () => {
    const pair = readOwnCitedPages({
      answers: 60,
      pageCount: 5,
      pages: [],
      pairCount: 1,
      promptCount: 1,
      pairs: [
        {
          urlA: 'https://acme.example/a',
          urlB: 'https://acme.example/b',
          citedA: 4,
          citedB: 9,
          answers: 12,
          together: 1,
          promptCount: 1,
          prompts: [{ id: 'p1', text: 'best boots', answers: 12, citedA: 4, citedB: 9 }],
        },
      ],
    })!.pairs[0];
    expect(pair.main).toEqual({ url: 'https://acme.example/b', answers: 9 });
    expect(pair.other).toEqual({ url: 'https://acme.example/a', answers: 4 });
    expect(pair.prompts[0]).toMatchObject({ main: 9, other: 4 });
  });

  it('is null when nothing was read', () => {
    expect(readOwnCitedPages(null)).toBeNull();
  });
});

describe('ownPageName', () => {
  it('reads a path as people do, and a bare site as the home page', () => {
    expect(ownPageName('https://www.acme.example/g%C3%B6mlek?id=2')).toEqual({
      site: 'acme.example',
      path: '/gömlek?id=2',
    });
    expect(ownPageName('https://acme.example/')).toEqual({ site: 'acme.example', path: null });
    expect(ownPageName('https://acme.example/%E0%A4%A').path).toBe('/%E0%A4%A');
  });
});
