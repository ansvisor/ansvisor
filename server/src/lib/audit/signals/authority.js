/**
 * Authority-category signal evaluators (10 signals; technical-terms is deferred
 * to a later LLM phase). See structure.js for the evaluator shape.
 */

import { authorityKind } from '../authority-sources.js';
import { allNodes, jsonLd, classifyLinks, metaContent, typesOf } from './helpers.js';
import { dateText, findDates, markupDay } from './dates.js';
import { guessLanguage, langAttribute } from './language.js';

/** Collect candidate dates (ms) from JSON-LD, <time datetime>, and OG meta. */
function collectDates(ctx) {
  const out = [];
  const push = (v) => {
    if (!v || typeof v !== 'string') return;
    const t = Date.parse(v);
    if (!Number.isNaN(t)) out.push(t);
  };

  const { nodes } = jsonLd(ctx);
  for (const n of nodes) {
    push(n.datePublished);
    push(n.dateModified);
  }
  ctx.$('time[datetime]').each((_, el) => push(ctx.$(el).attr('datetime')));
  push(metaContent(ctx, 'article:published_time'));
  push(metaContent(ctx, 'article:modified_time'));

  return out;
}

/** Other sites the report names beside what counted, for "why doesn't mine count". */
const OTHER_HOSTS_SHOWN = 5;

export const outboundAuthorityLinks = {
  key: 'outbound-authority-links',
  evaluate(ctx) {
    const { external } = classifyLinks(ctx);
    const hosts = [...new Set(external.map((u) => u.hostname.toLowerCase().replace(/^www\./, '')))];
    // The brand's own trusted sources (00449), read with the brand for its run.
    const trusted = Array.isArray(ctx.trustedSources) ? ctx.trustedSources : [];
    const kinds = Object.fromEntries(
      hosts.flatMap((host) => {
        const kind = authorityKind(host, trusted);
        return kind ? [[host, kind]] : [];
      }),
    );
    const authority = Object.keys(kinds);
    const others = hosts.filter((host) => !kinds[host]).slice(0, OTHER_HOSTS_SHOWN);
    const count = authority.length;
    let status = 'fail';
    let score = 0;
    if (count >= 2) {
      status = 'pass';
      score = 1;
    } else if (count === 1) {
      status = 'warn';
      score = 0.5;
    }
    return {
      status,
      score,
      evidence: {
        authorityHosts: authority.slice(0, 8),
        count,
        // What each counted as (authority-sources.js), and sites that didn't count.
        authorityKinds: Object.fromEntries(authority.slice(0, 8).map((h) => [h, kinds[h]])),
        otherHosts: others,
        // The brand's trusted sources this run counted, as the report lists them.
        trustedSources: trusted,
      },
    };
  },
};

export const citationDensity = {
  key: 'citation-density',
  evaluate(ctx) {
    const { external } = classifyLinks(ctx);
    const per1000 = ctx.wordCount > 0 ? (external.length / ctx.wordCount) * 1000 : 0;
    let status = 'fail';
    let score = 0;
    if (per1000 >= 2) {
      status = 'pass';
      score = 1;
    } else if (per1000 >= 1) {
      status = 'warn';
      score = 0.5;
    }
    return {
      status,
      score,
      evidence: {
        outboundLinks: external.length,
        words: ctx.wordCount,
        per1000Words: Number(per1000.toFixed(1)),
      },
    };
  },
};

export const statisticDensity = {
  key: 'statistic-density',
  evaluate(ctx) {
    // Quantitative tokens: percentages, currency, or standalone numbers.
    const matches =
      ctx.text.match(/(\$|€|£|₺|%)?\s?\d[\d.,]*\s?(%|percent|million|billion|k\b)?/gi) || [];
    const numeric = matches.filter((m) => /\d/.test(m)).length;
    const per1000 = ctx.wordCount > 0 ? (numeric / ctx.wordCount) * 1000 : 0;
    let status = 'fail';
    let score = 0;
    if (per1000 >= 3) {
      status = 'pass';
      score = 1;
    } else if (per1000 >= 1.5) {
      status = 'warn';
      score = 0.5;
    }
    return {
      status,
      score,
      evidence: { numericClaims: numeric, per1000Words: Number(per1000.toFixed(1)) },
    };
  },
};

export const quotations = {
  key: 'quotations',
  evaluate(ctx) {
    const count = ctx.$('blockquote, q').length;
    return {
      status: count >= 1 ? 'pass' : 'fail',
      score: count >= 1 ? 1 : 0,
      evidence: { quotations: count },
    };
  },
};

export const authorByline = {
  key: 'author-byline',
  evaluate(ctx) {
    const { nodes } = jsonLd(ctx);
    const schemaAuthor = nodes.some((n) => {
      const a = n.author;
      if (!a) return false;
      const list = Array.isArray(a) ? a : [a];
      return list.some((x) => (typeof x === 'string' ? x.trim() : x?.name));
    });
    const metaAuthor = Boolean(metaContent(ctx, 'author'));
    const relAuthor = ctx.$('a[rel="author"], [class*="byline" i], [class*="author" i]').length > 0;
    const textByline = /\bby\s+[A-Z][a-z]+(?:\s+[A-Z][a-z]+)?/.test(ctx.text.slice(0, 2000));

    const found = schemaAuthor || metaAuthor || relAuthor || textByline;
    return {
      status: found ? 'pass' : 'fail',
      score: found ? 1 : 0,
      evidence: { schemaAuthor, metaAuthor, relAuthor, textByline },
    };
  },
};

export const dateMarkup = {
  key: 'date-markup',
  evaluate(ctx) {
    const dates = collectDates(ctx);
    const found = dates.length > 0;
    return {
      status: found ? 'pass' : 'fail',
      score: found ? 1 : 0,
      evidence: { dateSignals: dates.length },
    };
  },
};

export const freshness = {
  key: 'freshness',
  evaluate(ctx) {
    const dates = collectDates(ctx);
    if (dates.length === 0) {
      return { status: 'fail', score: 0, evidence: { reason: 'no date markup' } };
    }
    const newest = Math.max(...dates);
    const ageDays = Math.floor((ctx.now - newest) / (1000 * 60 * 60 * 24));
    let status = 'fail';
    let score = 0;
    if (ageDays <= 365) {
      status = 'pass';
      score = 1;
    } else if (ageDays <= 730) {
      status = 'warn';
      score = 0.5;
    }
    return {
      status,
      score,
      evidence: { ageDays, newest: new Date(newest).toISOString().slice(0, 10) },
    };
  },
};

const OLDEST_YEAR_READ = 1990;
const YEAR = String.raw`(?:19|20)\d{2}`;
const YEAR_START = String.raw`(?<![\p{Script=Latin}\d#$€£¥₺]|[$€£¥₺]\s|[$€£¥₺]\d+\s?[-–—]\s?|\d:)`;
const QUANTITY = String.raw`(?:[.,]\d+)?\s?(?:[€₺%](?!\d)|(?:TL|watts?|mAh|mg|ml|kcal|calories?|kalori|psi|rpm|nits|lumens?|words?)(?!\p{L}))`;
const YEAR_END = String.raw`(?!\p{Script=Latin}|[\d+]|['’]?l[ae]r|${QUANTITY})`;
const MONTH = String.raw`(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)\p{L}*\.?`;

const ORIGIN_YEARS = [
  String.raw`(?<!\p{L})(?:since|founded|established|est\.?|launched|born)\s(?:in\s)?(?:(?:early|mid|late|${MONTH})[\s-])?${YEAR}(?!\d)`,
  String.raw`(?<!\d)${YEAR}(?:['’]?[dt][ae]n|\s(?:yilindan|senesinden))\s(?:beri|bu\syana|itibaren|günümüze|bugüne)`,
  String.raw`(?<!\d)${YEAR}(?:['’]?[dt][ae]|\s(?:yilinda|senesinde))\skurul`,
  String.raw`(?<!\p{L})kuruluş(?:\syili)?:?\s${YEAR}(?!\d)`,
].map((source) => new RegExp(source, 'giu'));
const YEAR_RANGE = new RegExp(
  String.raw`${YEAR_START}(${YEAR})\s?[-–—/]\s?(${YEAR}(?!\d)|\d{2}(?!\d)|present|today|now|günümüz|bugün)`,
  'giu',
);
const LONE_YEAR = new RegExp(`${YEAR_START}${YEAR}${YEAR_END}`, 'giu');

function rangeEnd(start, end, currentYear) {
  if (!/^\d+$/.test(end)) return currentYear;
  const year = Number(end.length === 2 ? start.slice(0, 2) + end : end);
  return Math.max(Number(start), year);
}

function newestYear(raw, currentYear) {
  let text = raw.normalize('NFKC').replace(/[İı]/g, 'i').replace(/\s+/g, ' ');
  for (const origin of ORIGIN_YEARS) text = text.replace(origin, ' ');

  const years = [];
  text = text.replace(YEAR_RANGE, (_, start, end) => {
    years.push(rangeEnd(start, end, currentYear));
    return ' ';
  });
  for (const [match] of text.matchAll(LONE_YEAR)) {
    if (Number(match) <= currentYear + 1) years.push(Number(match));
  }
  const newest = Math.max(...years);
  return newest >= OLDEST_YEAR_READ ? newest : null;
}

export const staleYear = {
  key: 'stale-year',
  evaluate(ctx) {
    const currentYear = new Date(ctx.now).getUTCFullYear();
    const named = [
      ['title', ctx.$('head title').first().text()],
      ['H1', ctx.$('h1').first().text()],
      ['og:title', metaContent(ctx, 'og:title') ?? ''],
    ]
      .map(([field, text]) => ({ field, year: newestYear(text, currentYear) }))
      .filter(({ year }) => year !== null);
    if (named.length === 0) return { status: 'pass', score: 1, evidence: {} };

    const year = Math.max(...named.map((n) => n.year));
    const fields = named.filter((n) => n.year === year).map((n) => n.field);
    const age = currentYear - year;
    if (age <= 0) return { status: 'pass', score: 1, evidence: { year, fields } };

    const where = new Intl.ListFormat('en').format(fields);
    const reason = `The newest year named is ${year}, in the ${where}. The audit ran in ${currentYear}.`;
    return {
      status: age === 1 ? 'warn' : 'fail',
      score: age === 1 ? 0.5 : 0,
      evidence: { year, fields, reason },
    };
  },
};

/**
 * Where a visible date passes: in the first quarter of the page's text, and
 * at most two years old. A line this short is a byline, so a date in it is
 * the page's own; in a longer one only a label ("Updated", "Güncellendi")
 * makes it so.
 */
export const VISIBLE_DATE = { topShare: 0.25, maxAgeDays: 730, bylineChars: 120 };

/** JSON-LD types of an article: a page dated by when it was written. */
const ARTICLE_TYPES = new Set([
  'article',
  'blogposting',
  'newsarticle',
  'techarticle',
  'scholarlyarticle',
  'liveblogposting',
  'report',
]);

/** Words that say a date is the page's own, in the text as dateText gives it. */
const DATE_LABEL =
  /(?:published|posted|updated|modified|reviewed|yayinlan\p{L}*|yayin tarihi|güncel\p{L}*|tarih\p{L}*|veröffentlicht|aktualisiert|publié|mis à jour|publicado|actualizado)[^\p{N}]{0,20}$/u;

/** What a reader doesn't see as the page's text: its menus, and the site's header. */
const UNREAD = new Set(['script', 'style', 'noscript', 'template', 'svg', 'nav', 'aside']);

function unread(node) {
  const tag = node.name.toLowerCase();
  if (UNREAD.has(tag)) return true;
  const { role, hidden } = node.attribs ?? {};
  if (role === 'navigation' || role === 'banner' || hidden !== undefined) return true;
  if (node.attribs?.['aria-hidden'] === 'true') return true;
  if (tag !== 'header') return false;
  // An article's own header holds its byline; the site's holds its menu.
  for (let up = node.parent; up && up.type === 'tag'; up = up.parent) {
    if (['article', 'main'].includes(up.name.toLowerCase())) return false;
  }
  return true;
}

/** Elements whose words stay on the line around them. */
const INLINE = new Set(
  'a abbr b bdi bdo cite code data em i kbd mark q s small span strong sub sup time u var'.split(
    ' ',
  ),
);

/**
 * The body's text as lines, a block a line, each with where it starts in
 * the text; and its <time> elements that show text, with the line they're on.
 */
function pageLines($) {
  const lines = [];
  const times = [];
  let line = '';
  let total = 0;
  const endLine = () => {
    const text = line.replace(/\s+/g, ' ').trim();
    if (text) {
      lines.push({ text, start: total });
      total += text.length + 1;
    }
    line = '';
  };
  const stack = [...($('body')[0]?.children ?? [])].reverse();
  while (stack.length) {
    const node = stack.pop();
    if (node === null) {
      endLine();
      continue;
    }
    if (node.type === 'text') {
      line += node.data;
      continue;
    }
    if (node.type !== 'tag' || unread(node)) continue;
    const tag = node.name.toLowerCase();
    if (tag === 'br') line += ' ';
    if (tag === 'time') {
      const text = $(node).text().replace(/\s+/g, ' ').trim();
      if (text) times.push({ el: node, text, line: lines.length });
    }
    if (!INLINE.has(tag)) {
      endLine();
      stack.push(null);
    }
    for (let i = node.children.length - 1; i >= 0; i--) stack.push(node.children[i]);
  }
  endLine();
  return { lines, times, total: Math.max(total, 1) };
}

/** The dates a reader sees as the page's own, each with where it is, as a share of the page's text. */
function visibleDates(ctx, language) {
  const { lines, times, total } = pageLines(ctx.$);
  const found = [];
  for (const time of times) {
    const day =
      markupDay(ctx.$(time.el).attr('datetime')) ?? findDates(time.text, language)[0]?.day;
    const at = lines[time.line];
    if (day && at) found.push({ day, text: time.text, kind: 'time', share: at.start / total });
  }
  for (const line of lines) {
    const lower = dateText(line.text);
    for (const date of findDates(line.text, language)) {
      const labelled = DATE_LABEL.test(lower.slice(Math.max(0, date.index - 40), date.index));
      if (!labelled && line.text.length > VISIBLE_DATE.bylineChars) continue;
      const kind = labelled ? 'label' : 'byline';
      found.push({
        day: date.day,
        text: date.text,
        kind,
        share: (line.start + date.index) / total,
      });
    }
  }
  return found;
}

/** Whether a page is an article: dated by when it was written, not a home, product or category page. */
function isArticlePage(ctx) {
  try {
    if (new URL(ctx.url).pathname.replace(/\/+$/, '') === '') return false;
  } catch {
    return false;
  }
  const types = allNodes(jsonLd(ctx).nodes).flatMap(typesOf);
  const ogType = (metaContent(ctx, 'og:type') ?? '').toLowerCase();
  if (types.includes('product') || ogType.startsWith('product')) return false;
  return types.some((t) => ARTICLE_TYPES.has(t)) || ogType === 'article';
}

const DAY_MS = 86_400_000;

export const visibleDate = {
  key: 'visible-date',
  evaluate(ctx) {
    if (!isArticlePage(ctx)) {
      return { status: 'na', score: null, evidence: { reason: 'not an article page' } };
    }
    const language = langAttribute(ctx.$('html').attr('lang')) ?? guessLanguage(ctx.text);
    const today = Math.floor(ctx.now / DAY_MS) * DAY_MS;
    const dates = visibleDates(ctx, language).map((d) => ({
      ...d,
      ageDays: Math.round((today - Date.parse(`${d.day}T00:00:00Z`)) / DAY_MS),
    }));
    if (dates.length === 0) {
      return {
        status: 'fail',
        score: 0,
        evidence: { reason: 'No published or updated date is visible on the page.' },
      };
    }

    // A day ahead is a time zone, not the future.
    const past = dates.filter((d) => d.ageDays >= -1);
    const top = past.filter((d) => d.share <= VISIBLE_DATE.topShare);
    const newest = (list) => list.reduce((a, b) => (b.ageDays < a.ageDays ? b : a));
    const describe = (d) => ({
      date: d.day,
      text: d.text,
      where: d.kind,
      atPercent: Math.round(d.share * 100),
      ageDays: Math.max(0, d.ageDays),
    });

    if (top.length) {
      const date = newest(top);
      if (date.ageDays <= VISIBLE_DATE.maxAgeDays) {
        return { status: 'pass', score: 1, evidence: describe(date) };
      }
      const reason = `The newest date near the top, ${date.text}, is more than two years old.`;
      return { status: 'warn', score: 0.5, evidence: { ...describe(date), reason } };
    }
    if (past.length) {
      const date = newest(past);
      const reason = `The only visible date, ${date.text}, is ${Math.round(date.share * 100)}% of the way down the page.`;
      return { status: 'warn', score: 0.5, evidence: { ...describe(date), reason } };
    }
    const date = dates[0];
    const reason = `The visible date, ${date.text}, is in the future.`;
    return { status: 'warn', score: 0.5, evidence: { ...describe(date), reason } };
  },
};

export const authoritySignals = [
  outboundAuthorityLinks,
  citationDensity,
  statisticDensity,
  quotations,
  authorByline,
  dateMarkup,
  freshness,
  staleYear,
  visibleDate,
];
