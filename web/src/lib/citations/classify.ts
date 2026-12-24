/**
 * Source category classification for citation domains.
 *
 * Pure, synchronous heuristic. No network I/O. Order matters: the first
 * matching rule wins — `you` and `competitor` always take precedence over
 * content-type categories like `editorial` or `review`.
 */

export type SourceCategory =
  | 'you'
  | 'competitor'
  | 'forum'
  | 'social'
  | 'review'
  | 'institutional'
  | 'editorial'
  | 'other';

export const SOURCE_CATEGORIES: SourceCategory[] = [
  'you',
  'competitor',
  'editorial',
  'forum',
  'social',
  'review',
  'institutional',
  'other',
];

// Suffix-based matching (matches the domain or any subdomain of it).
const FORUM_DOMAINS = [
  'reddit.com',
  'quora.com',
  'stackexchange.com',
  'stackoverflow.com',
  'ycombinator.com',
  'discourse.org',
  'mumsnet.com',
  'mbworld.org',
  'bimmerpost.com',
  'rennlist.com',
  'teslamotorsclub.com',
  'serverfault.com',
  'superuser.com',
  'askubuntu.com',
  // Every market's own (05 · each market's forums, 8 Dec 2026). A portal that
  // also runs news or a blog on its domain (Naver, Daum, Yahoo Japan, Baidu,
  // Yomiuri, Gazeta, Tweakers) is listed by the forum's own subdomain.
  // Turkish
  'eksisozluk.com',
  'uludagsozluk.com',
  'kizlarsoruyor.com',
  'forum.donanimhaber.com',
  // German
  'gutefrage.net',
  'motor-talk.de',
  'hifi-forum.de',
  'urbia.de',
  // French
  'forum.doctissimo.fr',
  'forum.hardware.fr',
  'forum.aufeminin.com',
  'commentcamarche.net',
  // Spanish
  'forocoches.com',
  'mediavida.com',
  'burbuja.info',
  // Italian
  'forumcommunity.net',
  'forumfree.it',
  // Dutch
  'forum.fok.nl',
  'gathering.tweakers.net',
  'forum.viva.nl',
  // Polish
  'forum.gazeta.pl',
  'elektroda.pl',
  // Japanese
  'chiebukuro.yahoo.co.jp',
  'oshiete.goo.ne.jp',
  'okwave.jp',
  '5ch.net',
  'komachi.yomiuri.co.jp',
  // Korean
  'cafe.naver.com',
  'kin.naver.com',
  'cafe.daum.net',
  'dcinside.com',
  'clien.net',
  'theqoo.net',
  'fmkorea.com',
  'ppomppu.co.kr',
  // Chinese
  'zhihu.com',
  'tieba.baidu.com',
  'zhidao.baidu.com',
  'douban.com',
  'v2ex.com',
  // Q&A in many markets
  'brainly.com',
  'brainly.com.br',
  'brainly.pl',
  'brainly.lat',
];

const SOCIAL_DOMAINS = [
  'youtube.com',
  'youtu.be',
  'twitter.com',
  'x.com',
  'facebook.com',
  'linkedin.com',
  'instagram.com',
  'tiktok.com',
  'pinterest.com',
  'threads.net',
  'medium.com',
  'substack.com',
  'discord.com',
  // Every market's own: networks, video and blog platforms.
  'wykop.pl',
  'note.com',
  'ameblo.jp',
  'blog.naver.com',
  'tistory.com',
  'weibo.com',
  'xiaohongshu.com',
  'bilibili.com',
  'douyin.com',
];

const REVIEW_DOMAINS = [
  'trustpilot.com',
  'tripadvisor.com',
  'g2.com',
  'capterra.com',
  'consumerreports.org',
  'yelp.com',
  'sitejabber.com',
  'bbb.org',
  'glassdoor.com',
  'softwareadvice.com',
  'resellerratings.com',
  // Every market's own: complaint and review sites, price comparisons with
  // reviews, and consumer testers (as consumerreports.org).
  'tripadvisor.co.uk',
  'tripadvisor.de',
  'tripadvisor.fr',
  'tripadvisor.es',
  'tripadvisor.it',
  'tripadvisor.com.br',
  'tripadvisor.nl',
  'tripadvisor.jp',
  'tripadvisor.com.tr',
  'yelp.co.uk',
  'yelp.de',
  'yelp.fr',
  'yelp.es',
  'yelp.it',
  'glassdoor.co.uk',
  'glassdoor.de',
  'glassdoor.fr',
  'which.co.uk',
  // Turkish
  'sikayetvar.com',
  // German
  'trustedshops.de',
  'testberichte.de',
  'test.de',
  'kununu.com',
  // French
  'avis-verifies.com',
  'quechoisir.org',
  '60millions-mag.com',
  // Spanish
  'ocu.org',
  // Italian
  'altroconsumo.it',
  // Portuguese
  'reclameaqui.com.br',
  'proteste.org.br',
  // Dutch
  'kiyoh.com',
  'kieskeurig.nl',
  'klantenvertellen.nl',
  'consumentenbond.nl',
  // Polish
  'ceneo.pl',
  'opineo.pl',
  // Japanese
  'kakaku.com',
  'cosme.net',
  'tabelog.com',
  // Korean
  'danawa.com',
  // Chinese
  'dianping.com',
  'smzdm.com',
];

const INSTITUTIONAL_DOMAINS = [
  'wikipedia.org',
  'who.int',
  'europa.eu',
  'un.org',
  'worldbank.org',
  'imf.org',
  'oecd.org',
  'nih.gov',
  'cdc.gov',
  'iihs.org',
  'nhtsa.gov',
  'epa.gov',
  // Encyclopedias, as wikipedia.org.
  'baike.baidu.com',
  'namu.wiki',
  // Governments whose domains the patterns below don't read.
  'gouv.fr',
  'bund.de',
  'rijksoverheid.nl',
  'overheid.nl',
  'gob.es',
  'gob.mx',
  'go.jp',
  'go.kr',
];

// Curated list of well-known editorial / news / magazine sites, the main ones
// of every market Ansvisor serves. Anything unknown falls into `other`.
const EDITORIAL_DOMAINS = [
  'nytimes.com',
  'wsj.com',
  'ft.com',
  'bloomberg.com',
  'reuters.com',
  'bbc.com',
  'bbc.co.uk',
  'cnn.com',
  'theguardian.com',
  'washingtonpost.com',
  'forbes.com',
  'businessinsider.com',
  'fortune.com',
  'economist.com',
  'time.com',
  'newyorker.com',
  'theatlantic.com',
  'theverge.com',
  'wired.com',
  'techcrunch.com',
  'engadget.com',
  'arstechnica.com',
  'cnet.com',
  'zdnet.com',
  'gizmodo.com',
  'mashable.com',
  'vox.com',
  'axios.com',
  'politico.com',
  'npr.org',
  'cbsnews.com',
  'nbcnews.com',
  'abcnews.go.com',
  'foxnews.com',
  'aljazeera.com',
  'dw.com',
  'reviewgeek.com',
  'motortrend.com',
  'caranddriver.com',
  'roadandtrack.com',
  'autoblog.com',
  'autocar.co.uk',
  'top10.com',
  'thedrive.com',
  'hemmings.com',
  'digitaltrends.com',
  'tomsguide.com',
  'pcmag.com',
  'lifewire.com',
  'topgear.com',
  'jalopnik.com',
  'insideevs.com',
  'electrek.co',
  // Every market's main news, business and technology sites. A portal is
  // listed by its news subdomain.
  // Turkish
  'hurriyet.com.tr',
  'milliyet.com.tr',
  'sozcu.com.tr',
  'sabah.com.tr',
  'haberturk.com',
  'ntv.com.tr',
  'cnnturk.com',
  'donanimhaber.com',
  'webtekno.com',
  'shiftdelete.net',
  'chip.com.tr',
  // German
  'spiegel.de',
  'zeit.de',
  'faz.net',
  'sueddeutsche.de',
  'welt.de',
  'bild.de',
  'tagesschau.de',
  'handelsblatt.com',
  'focus.de',
  'stern.de',
  'n-tv.de',
  'heise.de',
  'golem.de',
  'chip.de',
  'computerbild.de',
  't3n.de',
  // French
  'lemonde.fr',
  'lefigaro.fr',
  'liberation.fr',
  'leparisien.fr',
  'francetvinfo.fr',
  'bfmtv.com',
  '20minutes.fr',
  'lesechos.fr',
  'ouest-france.fr',
  'numerama.com',
  '01net.com',
  'lesnumeriques.com',
  'frandroid.com',
  // Spanish
  'elpais.com',
  'elmundo.es',
  'abc.es',
  'lavanguardia.com',
  '20minutos.es',
  'rtve.es',
  'eldiario.es',
  'elconfidencial.com',
  'expansion.com',
  'xataka.com',
  'clarin.com',
  'infobae.com',
  'eluniversal.com.mx',
  'milenio.com',
  // Italian
  'corriere.it',
  'repubblica.it',
  'lastampa.it',
  'ilsole24ore.com',
  'ansa.it',
  'ilfattoquotidiano.it',
  'wired.it',
  'hwupgrade.it',
  'tomshw.it',
  'punto-informatico.it',
  // Portuguese
  'globo.com',
  'uol.com.br',
  'estadao.com.br',
  'terra.com.br',
  'cnnbrasil.com.br',
  'exame.com',
  'tecmundo.com.br',
  'tecnoblog.net',
  'olhardigital.com.br',
  // Dutch
  'nos.nl',
  'nu.nl',
  'telegraaf.nl',
  'volkskrant.nl',
  'nrc.nl',
  'ad.nl',
  'rtl.nl',
  'fd.nl',
  'tweakers.net',
  // Polish
  'onet.pl',
  'wp.pl',
  'interia.pl',
  'gazeta.pl',
  'tvn24.pl',
  'rp.pl',
  'money.pl',
  'bankier.pl',
  'spidersweb.pl',
  'benchmark.pl',
  'komputerswiat.pl',
  // Japanese
  'news.yahoo.co.jp',
  'asahi.com',
  'yomiuri.co.jp',
  'mainichi.jp',
  'nikkei.com',
  'nhk.or.jp',
  'sankei.com',
  'toyokeizai.net',
  'diamond.jp',
  'itmedia.co.jp',
  'impress.co.jp',
  'gizmodo.jp',
  // Korean
  'news.naver.com',
  'news.daum.net',
  'chosun.com',
  'joongang.co.kr',
  'donga.com',
  'hani.co.kr',
  'yna.co.kr',
  'kbs.co.kr',
  'mk.co.kr',
  'hankyung.com',
  'zdnet.co.kr',
  'etnews.com',
  'bloter.net',
  // Chinese
  'people.com.cn',
  'xinhuanet.com',
  'chinadaily.com.cn',
  'thepaper.cn',
  'caixin.com',
  'sina.com.cn',
  'news.163.com',
  'news.qq.com',
  'sohu.com',
  'ifeng.com',
  '36kr.com',
  'huxiu.com',
  // Arabic
  'aljazeera.net',
  'alarabiya.net',
  'skynewsarabia.com',
  'cnnarabic.com',
  'independentarabia.com',
  'aawsat.com',
  'youm7.com',
  'masrawy.com',
  'alkhaleej.ae',
];

const INSTITUTIONAL_TLD_PATTERN = /\.(edu|gov|mil)(\.[a-z]{2,3})?$/i;
const INSTITUTIONAL_GENERIC_PATTERN = /\.(ac|edu|gov)\.[a-z]{2}$/i;

function matchesSuffix(domain: string, list: string[]): boolean {
  const d = domain.toLowerCase();
  return list.some((entry) => d === entry || d.endsWith(`.${entry}`));
}

export interface ClassifyContext {
  brandDomains: string[];
  competitorDomains: string[];
}

/**
 * Extract a normalized hostname ("www.FOO.com/bar" → "foo.com") from a raw
 * URL string. Returns null for inputs that can't be parsed.
 */
export function extractHostname(rawUrl: string): string | null {
  if (!rawUrl) return null;
  try {
    const url = new URL(rawUrl.trim());
    let host = url.hostname.toLowerCase();
    if (host.startsWith('www.')) host = host.slice(4);
    return host || null;
  } catch {
    // Some citations come in as bare hostnames or stripped strings. Try to
    // recover a hostname-like token.
    const match = rawUrl.match(/^(?:https?:\/\/)?(?:www\.)?([^/\s?#]+)/i);
    return match ? match[1].toLowerCase() : null;
  }
}

/**
 * Normalize a user-entered domain ("https://www.Foo.com/x" or "foo.COM/") to
 * its bare hostname ("foo.com"). Useful when loading brand / competitor
 * domains from the database.
 */
export function normalizeDomain(raw: string | null | undefined): string {
  if (!raw) return '';
  const host = extractHostname(raw) ?? raw.trim().toLowerCase();
  return host.replace(/\/+$/, '');
}

export function classifyDomain(domain: string, ctx: ClassifyContext): SourceCategory {
  const d = domain.toLowerCase();

  if (ctx.brandDomains.length > 0 && matchesSuffix(d, ctx.brandDomains)) {
    return 'you';
  }
  if (ctx.competitorDomains.length > 0 && matchesSuffix(d, ctx.competitorDomains)) {
    return 'competitor';
  }
  if (matchesSuffix(d, FORUM_DOMAINS)) return 'forum';
  if (matchesSuffix(d, SOCIAL_DOMAINS)) return 'social';
  if (matchesSuffix(d, REVIEW_DOMAINS)) return 'review';
  if (matchesSuffix(d, INSTITUTIONAL_DOMAINS)) return 'institutional';
  if (INSTITUTIONAL_TLD_PATTERN.test(d)) return 'institutional';
  if (INSTITUTIONAL_GENERIC_PATTERN.test(d)) return 'institutional';
  if (matchesSuffix(d, EDITORIAL_DOMAINS)) return 'editorial';

  return 'other';
}
