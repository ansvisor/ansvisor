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
  | 'news'
  | 'forum'
  | 'social'
  | 'review'
  | 'institutional'
  | 'editorial'
  | 'corporate'
  | 'other';

export const SOURCE_CATEGORIES: SourceCategory[] = [
  'you',
  'competitor',
  'news',
  'editorial',
  'forum',
  'social',
  'review',
  'institutional',
  'corporate',
  'other',
];

// Suffix-based matching (matches the domain or any subdomain of it).
const FORUM_DOMAINS = new Set([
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
]);

const SOCIAL_DOMAINS = new Set([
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
]);

const REVIEW_DOMAINS = new Set([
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
]);

const INSTITUTIONAL_DOMAINS = new Set([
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
]);

// Newspapers, broadcasters, news agencies and news portals, the main ones of
// every market Ansvisor serves. A portal that also runs other services is
// listed by its news subdomain. Not every news. subdomain: a company's
// (news.microsoft.com) is its newsroom, so corporate.
const NEWS_DOMAINS = new Set([
  'nytimes.com',
  'wsj.com',
  'ft.com',
  'bloomberg.com',
  'reuters.com',
  'apnews.com',
  'afp.com',
  'bbc.com',
  'bbc.co.uk',
  'cnn.com',
  'theguardian.com',
  'washingtonpost.com',
  'usatoday.com',
  'latimes.com',
  'independent.co.uk',
  'telegraph.co.uk',
  'sky.com',
  'cnbc.com',
  'axios.com',
  'politico.com',
  'npr.org',
  'cbsnews.com',
  'nbcnews.com',
  'abcnews.go.com',
  'foxnews.com',
  'aljazeera.com',
  'dw.com',
  'euronews.com',
  'news.google.com',
  // Turkish
  'hurriyet.com.tr',
  'milliyet.com.tr',
  'sozcu.com.tr',
  'sabah.com.tr',
  'haberturk.com',
  'ntv.com.tr',
  'cnnturk.com',
  'aa.com.tr',
  'trthaber.com',
  'trt.net.tr',
  'cumhuriyet.com.tr',
  'posta.com.tr',
  'star.com.tr',
  'takvim.com.tr',
  'yenisafak.com',
  'karar.com',
  't24.com.tr',
  'gazeteduvar.com.tr',
  'dunya.com',
  'bloomberght.com',
  'ekonomim.com',
  'haberler.com',
  'ensonhaber.com',
  'internethaber.com',
  'mynet.com',
  'iha.com.tr',
  'dha.com.tr',
  'tv100.com',
  'ahaber.com.tr',
  'showtv.com.tr',
  'halktv.com.tr',
  'sondakika.com',
  // German
  'spiegel.de',
  'zeit.de',
  'faz.net',
  'sueddeutsche.de',
  'welt.de',
  'bild.de',
  'tagesschau.de',
  'handelsblatt.com',
  'n-tv.de',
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
  // Portuguese
  'globo.com',
  'uol.com.br',
  'estadao.com.br',
  'terra.com.br',
  'cnnbrasil.com.br',
  // Dutch
  'nos.nl',
  'nu.nl',
  'telegraaf.nl',
  'volkskrant.nl',
  'nrc.nl',
  'ad.nl',
  'rtl.nl',
  'fd.nl',
  // Polish
  'onet.pl',
  'wp.pl',
  'interia.pl',
  'gazeta.pl',
  'tvn24.pl',
  'rp.pl',
  // Japanese
  'news.yahoo.co.jp',
  'asahi.com',
  'yomiuri.co.jp',
  'mainichi.jp',
  'nikkei.com',
  'nhk.or.jp',
  'sankei.com',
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
]);

// Companies' own sites that aren't yours or a tracked competitor's: large
// companies AI often cites for their products, reports and press releases.
// A company's investor, press or careers site is corporate too, whoever the
// company: CORPORATE_HOST_PATTERN. Nothing is fetched or asked of a model, so
// a company not on the list stays `other`.
const CORPORATE_DOMAINS = new Set([
  // Technology
  'apple.com',
  'microsoft.com',
  'google.com',
  'blog.google',
  'about.google',
  'meta.com',
  'about.fb.com',
  'amazon.com',
  'aboutamazon.com',
  'aws.amazon.com',
  'samsung.com',
  'sony.com',
  'ibm.com',
  'oracle.com',
  'sap.com',
  'salesforce.com',
  'adobe.com',
  'intel.com',
  'nvidia.com',
  'amd.com',
  'qualcomm.com',
  'cisco.com',
  'dell.com',
  'hp.com',
  'lenovo.com',
  'huawei.com',
  'xiaomi.com',
  'openai.com',
  'anthropic.com',
  // Cars
  'toyota.com',
  'volkswagen.com',
  'vw.com',
  'bmw.com',
  'mercedes-benz.com',
  'tesla.com',
  'ford.com',
  'gm.com',
  'hyundai.com',
  'renault.com',
  'stellantis.com',
  // Consumer goods, finance and other large companies
  'nike.com',
  'adidas.com',
  'unilever.com',
  'pg.com',
  'nestle.com',
  'coca-colacompany.com',
  'pepsico.com',
  'loreal.com',
  'siemens.com',
  'bosch.com',
  'philips.com',
  'visa.com',
  'mastercard.com',
  'paypal.com',
  'hsbc.com',
  'jpmorganchase.com',
  'shell.com',
  // Turkish
  'turkcell.com.tr',
  'turktelekom.com.tr',
  'vodafone.com.tr',
  'garantibbva.com.tr',
  'isbank.com.tr',
  'akbank.com',
  'ziraatbank.com.tr',
  'yapikredi.com.tr',
  'qnb.com.tr',
  'denizbank.com',
  'turkishairlines.com',
  'thy.com',
  'pegasus.com.tr',
  'koc.com.tr',
  'sabanci.com',
  'arcelik.com.tr',
  'arcelikglobal.com',
  'vestel.com.tr',
  'beko.com.tr',
  'ford.com.tr',
  'tofas.com.tr',
  'ulker.com.tr',
  'eczacibasi.com.tr',
  'tupras.com.tr',
  'aselsan.com',
  'baykartech.com',
]);

const CORPORATE_HOST_PATTERN =
  /^(investors?|ir|newsroom|press|pressroom|corporate|careers|kurumsal|yatirimci|basin)\./i;

// Curated list of well-known magazines and business, technology and car
// publications, the main ones of every market Ansvisor serves. Newspapers,
// broadcasters and news agencies are `news` (NEWS_DOMAINS).
const EDITORIAL_DOMAINS = new Set([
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
  // Every market's main business and technology sites.
  // Turkish
  'donanimhaber.com',
  'webtekno.com',
  'shiftdelete.net',
  'chip.com.tr',
  // German
  'focus.de',
  'stern.de',
  'heise.de',
  'golem.de',
  'chip.de',
  'computerbild.de',
  't3n.de',
  // French
  'numerama.com',
  '01net.com',
  'lesnumeriques.com',
  'frandroid.com',
  // Spanish
  'xataka.com',
  // Italian
  'wired.it',
  'hwupgrade.it',
  'tomshw.it',
  'punto-informatico.it',
  // Portuguese
  'exame.com',
  'tecmundo.com.br',
  'tecnoblog.net',
  'olhardigital.com.br',
  // Dutch
  'tweakers.net',
  // Polish
  'money.pl',
  'bankier.pl',
  'spidersweb.pl',
  'benchmark.pl',
  'komputerswiat.pl',
  // Japanese
  'toyokeizai.net',
  'diamond.jp',
  'itmedia.co.jp',
  'impress.co.jp',
  'gizmodo.jp',
  // Korean
  'zdnet.co.kr',
  'etnews.com',
  'bloter.net',
  // Chinese
  '36kr.com',
  'huxiu.com',
]);

const INSTITUTIONAL_TLD_PATTERN = /\.(edu|gov|mil)(\.[a-z]{2,3})?$/i;
const INSTITUTIONAL_GENERIC_PATTERN = /\.(ac|edu|gov)\.[a-z]{2}$/i;

function matchesSuffix(domain: string, list: string[]): boolean {
  const d = domain.toLowerCase();
  return list.some((entry) => d === entry || d.endsWith(`.${entry}`));
}

/**
 * matchesSuffix for the lists above: the domain, then what follows each of its
 * dots, looked up. A range has up to 20,000 cited domains, and the lists hold
 * hundreds of entries.
 */
function onList(domain: string, list: Set<string>): boolean {
  for (let at = 0; ; ) {
    if (list.has(domain.slice(at))) return true;
    const dot = domain.indexOf('.', at);
    if (dot === -1) return false;
    at = dot + 1;
  }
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
  if (onList(d, FORUM_DOMAINS)) return 'forum';
  if (onList(d, SOCIAL_DOMAINS)) return 'social';
  if (onList(d, REVIEW_DOMAINS)) return 'review';
  if (onList(d, INSTITUTIONAL_DOMAINS)) return 'institutional';
  if (INSTITUTIONAL_TLD_PATTERN.test(d)) return 'institutional';
  if (INSTITUTIONAL_GENERIC_PATTERN.test(d)) return 'institutional';
  if (onList(d, NEWS_DOMAINS)) return 'news';
  if (onList(d, EDITORIAL_DOMAINS)) return 'editorial';
  if (onList(d, CORPORATE_DOMAINS) || CORPORATE_HOST_PATTERN.test(d)) return 'corporate';

  return 'other';
}
