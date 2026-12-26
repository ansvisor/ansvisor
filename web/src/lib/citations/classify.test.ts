import { describe, expect, it } from 'vitest';
import { classifyDomain, extractHostname, normalizeDomain } from './classify.js';

const emptyContext = { brandDomains: [], competitorDomains: [] };

describe('classifyDomain', () => {
  it('lets brand domains win over competitor domains', () => {
    expect(
      classifyDomain('mybrand.com', {
        brandDomains: ['mybrand.com'],
        competitorDomains: ['mybrand.com'],
      }),
    ).toBe('you');
  });

  it('lets competitor domains win over content-type lists', () => {
    expect(
      classifyDomain('old.reddit.com', {
        brandDomains: [],
        competitorDomains: ['reddit.com'],
      }),
    ).toBe('competitor');

    expect(
      classifyDomain('youtube.com', {
        brandDomains: [],
        competitorDomains: ['youtube.com'],
      }),
    ).toBe('competitor');
  });

  it('matches brand domains by suffix', () => {
    expect(
      classifyDomain('blog.mybrand.com', {
        brandDomains: ['mybrand.com'],
        competitorDomains: [],
      }),
    ).toBe('you');
  });

  it('matches competitor domains by suffix', () => {
    expect(
      classifyDomain('news.competitor.example', {
        brandDomains: [],
        competitorDomains: ['competitor.example'],
      }),
    ).toBe('competitor');
  });

  it('classifies forum, social, review, and institutional list domains', () => {
    expect(classifyDomain('reddit.com', emptyContext)).toBe('forum');
    expect(classifyDomain('old.reddit.com', emptyContext)).toBe('forum');
    expect(classifyDomain('youtube.com', emptyContext)).toBe('social');
    expect(classifyDomain('trustpilot.com', emptyContext)).toBe('review');
    expect(classifyDomain('nih.gov', emptyContext)).toBe('institutional');
  });

  it('classifies institutional TLD patterns', () => {
    expect(classifyDomain('school.edu', emptyContext)).toBe('institutional');
    expect(classifyDomain('agency.gov', emptyContext)).toBe('institutional');
    expect(classifyDomain('base.mil', emptyContext)).toBe('institutional');
    expect(classifyDomain('oxford.ac.uk', emptyContext)).toBe('institutional');
    expect(classifyDomain('school.edu.tr', emptyContext)).toBe('institutional');
    expect(classifyDomain('agency.gov.xx', emptyContext)).toBe('institutional');
  });

  it('classifies news and editorial list domains apart', () => {
    expect(classifyDomain('nytimes.com', emptyContext)).toBe('news');
    expect(classifyDomain('www.reuters.com', emptyContext)).toBe('news');
    expect(classifyDomain('techcrunch.com', emptyContext)).toBe('editorial');
    expect(classifyDomain('forbes.com', emptyContext)).toBe('editorial');
  });

  it('reads a company’s news subdomain as corporate, a news portal’s as news', () => {
    expect(classifyDomain('news.google.com', emptyContext)).toBe('news');
    expect(classifyDomain('news.microsoft.com', emptyContext)).toBe('corporate');
    expect(classifyDomain('news.example.com', emptyContext)).toBe('other');
  });

  it('classifies companies’ own sites as corporate', () => {
    for (const domain of [
      'apple.com',
      'support.apple.com',
      'www.turkcell.com.tr',
      'garantibbva.com.tr',
      'investor.example.com',
      'ir.example.com',
      'newsroom.example.com',
      'kurumsal.example.com.tr',
    ]) {
      expect([domain, classifyDomain(domain, emptyContext)]).toEqual([domain, 'corporate']);
    }
  });

  it('lets yours and competitors win over corporate and news', () => {
    expect(
      classifyDomain('www.turkcell.com.tr', {
        brandDomains: ['turkcell.com.tr'],
        competitorDomains: [],
      }),
    ).toBe('you');
    expect(
      classifyDomain('newsroom.rival.com', { brandDomains: [], competitorDomains: ['rival.com'] }),
    ).toBe('competitor');
    expect(
      classifyDomain('hurriyet.com.tr', {
        brandDomains: [],
        competitorDomains: ['hurriyet.com.tr'],
      }),
    ).toBe('competitor');
  });

  it('falls through to other for unknown domains and empty context lists', () => {
    expect(classifyDomain('example.com', emptyContext)).toBe('other');
    expect(
      classifyDomain('unknown-competitor.com', {
        brandDomains: ['mybrand.com'],
        competitorDomains: [],
      }),
    ).toBe('other');
  });
});

describe('extractHostname', () => {
  it('strips www and lowercases full URLs', () => {
    expect(extractHostname('https://www.FOO.com/bar')).toBe('foo.com');
  });

  it('recovers hostnames from bare or stripped inputs', () => {
    expect(extractHostname('www.FOO.com/bar')).toBe('foo.com');
    expect(extractHostname('FOO.com/path?x=1#hash')).toBe('foo.com');
  });

  it('returns null for empty or unparseable inputs', () => {
    expect(extractHostname('')).toBeNull();
    expect(extractHostname('   ')).toBeNull();
    expect(extractHostname('mailto:foo@example.com')).toBeNull();
  });
});

describe('normalizeDomain', () => {
  it('normalizes full URLs and bare domains', () => {
    expect(normalizeDomain('https://www.Foo.com/x')).toBe('foo.com');
    expect(normalizeDomain('foo.COM/')).toBe('foo.com');
  });

  it('returns an empty string for nullish values', () => {
    expect(normalizeDomain(null)).toBe('');
    expect(normalizeDomain(undefined)).toBe('');
  });
});

describe('every market’s own sources (05 · each market’s forums)', () => {
  const kind = (domain: string) => classifyDomain(domain, emptyContext);

  it('knows each market’s forums and Q&A sites', () => {
    for (const domain of [
      'eksisozluk.com',
      'gutefrage.net',
      'forum.doctissimo.fr',
      'forocoches.com',
      'forumcommunity.net',
      'brainly.com.br',
      'forum.fok.nl',
      'elektroda.pl',
      'detail.chiebukuro.yahoo.co.jp',
      'm.cafe.naver.com',
      'www.zhihu.com',
    ]) {
      expect([domain, kind(domain)]).toEqual([domain, 'forum']);
    }
  });

  it('knows each market’s complaint and review sites', () => {
    for (const domain of [
      'www.sikayetvar.com',
      'trustedshops.de',
      'quechoisir.org',
      'ocu.org',
      'reclameaqui.com.br',
      'kiyoh.com',
      'ceneo.pl',
      'kakaku.com',
      'danawa.com',
      'dianping.com',
      'tripadvisor.com.tr',
    ]) {
      expect([domain, kind(domain)]).toEqual([domain, 'review']);
    }
  });

  it('knows each market’s news sites', () => {
    for (const domain of [
      'www.hurriyet.com.tr',
      'sozcu.com.tr',
      'ntv.com.tr',
      'haberturk.com',
      'milliyet.com.tr',
      'sabah.com.tr',
      'cnnturk.com',
      'www.aa.com.tr',
      'bbc.com',
      'spiegel.de',
      'lemonde.fr',
      'elpais.com',
      'corriere.it',
      'g1.globo.com',
      'nos.nl',
      'wiadomosci.onet.pl',
      'www.nikkei.com',
      'chosun.com',
      'thepaper.cn',
      'aljazeera.net',
    ]) {
      expect([domain, kind(domain)]).toEqual([domain, 'news']);
    }
  });

  it('reads a portal by its subdomain: forum, blog and news apart, the portal itself other', () => {
    expect(kind('cafe.naver.com')).toBe('forum');
    expect(kind('blog.naver.com')).toBe('social');
    expect(kind('news.naver.com')).toBe('news');
    expect(kind('naver.com')).toBe('other');
    expect(kind('chiebukuro.yahoo.co.jp')).toBe('forum');
    expect(kind('news.yahoo.co.jp')).toBe('news');
    expect(kind('yahoo.co.jp')).toBe('other');
    expect(kind('tieba.baidu.com')).toBe('forum');
    expect(kind('baike.baidu.com')).toBe('institutional');
  });

  it('keeps a news site’s own forum a forum', () => {
    expect(kind('gathering.tweakers.net')).toBe('forum');
    expect(kind('tweakers.net')).toBe('editorial');
    expect(kind('forum.donanimhaber.com')).toBe('forum');
    expect(kind('donanimhaber.com')).toBe('editorial');
    expect(kind('komachi.yomiuri.co.jp')).toBe('forum');
    expect(kind('yomiuri.co.jp')).toBe('news');
  });

  it('knows the governments the domain patterns miss', () => {
    for (const domain of ['www.mhlw.go.jp', 'www.korea.go.kr', 'www.economie.gouv.fr', 'bund.de']) {
      expect([domain, kind(domain)]).toEqual([domain, 'institutional']);
    }
  });

  it('still lets the brand and its competitors win', () => {
    expect(
      classifyDomain('sikayetvar.com', { brandDomains: [], competitorDomains: ['sikayetvar.com'] }),
    ).toBe('competitor');
  });
});
