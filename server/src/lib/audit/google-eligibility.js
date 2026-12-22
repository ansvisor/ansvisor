/**
 * Google AI Overviews & AI Mode eligibility (the owner's spec, 2026-12-01):
 * a group of checks on each audited page, shown as its own section of the
 * report. Google's guidance is that a page is eligible for AI Overviews and
 * AI Mode when it is indexed and may show in Search with a snippet: there
 * are no other requirements and no special markup. So the checks are
 * Google's own basics, and their fixes never name llms.txt or special
 * markup (google-eligibility.json).
 *
 *  - google-indexable: the page answers 200; no noindex in a robots or
 *    googlebot meta tag (before or after JavaScript) or in an X-Robots-Tag
 *    header (googlebot's own lines included); its canonical tag points to
 *    the page itself or to a valid page (canonical.js, read once already).
 *  - google-snippet: no nosnippet; max-snippet of 0 fails, under
 *    GOOGLE.minMaxSnippet warns (-1 is no limit); data-nosnippet (on span,
 *    div and section, where Google reads it) over GOOGLE.dataNosnippetShare
 *    of the main text warns.
 *  - google-googlebot-access: robots.txt lets Googlebot read this address
 *    (its own groups, else the * groups, by Google's longest-match rule);
 *    the page asked as Googlebot (bot-access.js probeGooglebot) answers
 *    with the page. A refusal, a challenge page or no answer there is "Can't
 *    verify", a warning, never a fail: firewalls such as Cloudflare's turn
 *    away a request that only claims to be Googlebot and let the real one
 *    in. Its fix is Search Console's URL Inspection.
 *  - google-main-text: the main text is in the HTML before JavaScript
 *    (Googlebot's answer, else the first AI bot's), no more than
 *    NO_JS.warnUpTo of it added later; a page with almost no text and
 *    images is read as content inside images.
 *  - google-date-consistency: the date shown on the page, JSON-LD
 *    datePublished / dateModified and the sitemap's lastmod agree, within
 *    GOOGLE.dateToleranceDays; dateModified that moved since the page's last
 *    audit while its main text didn't warns.
 *
 * And a line that isn't a check (`info`): the site must be included in
 * Search Console's generative AI features setting, which no request can
 * read. None of it is part of the page's score or the rubric's signals: it is
 * stored beside them (site_audits.google_eligibility) and runs on what the
 * audit already read, plus Googlebot's one request, robots.txt and the
 * sitemap, each read once a run (site-files.js).
 *
 * A check's findings say what it saw, each a code and its values (the web
 * app words them, web messages auditGoogle.findings); its status is the
 * worst of theirs. Its fixes are keys of google-eligibility.json's copy,
 * with code to paste where there is one.
 */

import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import * as cheerio from 'cheerio';
import { NO_JS, botProtectionPage, compareNoJs } from './no-js.js';
import { canonicalHref, canonicalKey } from './canonical.js';
import { pageProse } from './signals/readability.js';
import { allNodes, jsonLd, typesOf } from './signals/helpers.js';

const require = createRequire(import.meta.url);
const copy = require('./google-eligibility.json');

export const GOOGLE_ELIGIBILITY_VERSION = copy.version;

/** The group's checks, in the report's order. */
export const GOOGLE_CHECK_KEYS = Object.freeze(Object.keys(copy.checks));

/** What a finding may say, by code (the web app words them: messages auditGoogle.findings). */
export const GOOGLE_FINDING_CODES = Object.freeze(Object.keys(copy.findings));

/** Each fix's English copy, by key (the web app shows its messages' copy). */
export const GOOGLE_FIXES = Object.freeze({ ...copy.fixes });

export const GOOGLE = Object.freeze({
  /** max-snippet under this many characters warns; 0 fails, -1 is no limit. */
  minMaxSnippet: 50,
  /** data-nosnippet over this share of the main text covers it. */
  dataNosnippetShare: 0.5,
  /** Days two dates may be apart and still agree (a time zone). */
  dateToleranceDays: 1,
});

/** The line shown with the checks that no request can check. */
export const GOOGLE_INFO = Object.freeze(['search_console']);

/** Whether a check key is one of the group's. */
export function isGoogleCheck(key) {
  return GOOGLE_CHECK_KEYS.includes(key);
}

/** A check's English name, as the Action Center lists it. */
export function googleCheckLabel(key) {
  return copy.checks[key]?.label ?? key;
}

const RANK = { na: 0, pass: 1, warn: 2, fail: 3 };

/** A check's status: its worst finding's; n/a when none says anything. */
function worst(findings) {
  return findings.reduce((acc, f) => (RANK[f.status] > RANK[acc] ? f.status : acc), 'na');
}

const finding = (code, status, params) => ({ code, status, ...(params ? { params } : {}) });

// ─── Robots directives ───────────────────────────────────────────────────────

/** Directives that carry a value after a colon: never a user agent's name. */
const VALUED = new Set([
  'max-snippet',
  'max-image-preview',
  'max-video-preview',
  'unavailable_after',
]);

/**
 * The directives Googlebot reads in robots meta contents or X-Robots-Tag
 * lines, lower case. A header line may name the crawler it is for
 * ("googlebot: noindex", "otherbot: nofollow, noindex"): a name holds until
 * the next one, and only lines for no crawler or for googlebot count.
 *
 * @param {string[]} values
 * @param {{ header?: boolean }} [opts]
 */
export function robotsDirectives(values, { header = false } = {}) {
  const out = [];
  for (const value of values ?? []) {
    let agent = null;
    for (const part of String(value).split(',')) {
      let token = part.trim().toLowerCase();
      if (!token) continue;
      const named = header ? token.match(/^([a-z][\w-]*)\s*:\s*(.*)$/) : null;
      if (named && !VALUED.has(named[1])) {
        agent = named[1];
        token = named[2].trim();
        if (!token) continue;
      }
      if (agent && agent !== 'googlebot') continue;
      out.push(token.replace(/\s*:\s*/, ':'));
    }
  }
  return out;
}

/** What a list of directives says: noindex (its word), nosnippet, and the tightest max-snippet. */
function readDirectives(tokens) {
  const noindex = tokens.find((t) => t === 'noindex' || t === 'none') ?? null;
  let maxSnippet = null;
  for (const t of tokens) {
    const m = t.match(/^max-snippet:(-?\d+)$/);
    if (!m) continue;
    const value = Number(m[1]);
    // -1 is no limit, as is a value Google can't read.
    if (value < 0 || !Number.isFinite(value)) continue;
    maxSnippet = maxSnippet === null ? value : Math.min(maxSnippet, value);
  }
  return { noindex, nosnippet: tokens.includes('nosnippet'), maxSnippet };
}

/** The robots and googlebot meta tags' contents in one document, by tag. */
function metaRobots($) {
  const byTag = { robots: [], googlebot: [] };
  $('meta[name]').each((_, el) => {
    const name = String($(el).attr('name') ?? '')
      .trim()
      .toLowerCase();
    if (name in byTag) byTag[name].push(String($(el).attr('content') ?? ''));
  });
  return byTag;
}

/**
 * Where Googlebot is told what not to do, each as a source ('robots' and
 * 'googlebot' meta tags, before or after JavaScript, and 'header') with
 * what it says. The header is Googlebot's answer's, else the control's;
 * `headersRead` is false when neither was read.
 */
function directiveSources(ctx, raw$) {
  const sources = [];
  for (const $ of [raw$, ctx.$].filter(Boolean)) {
    const byTag = metaRobots($);
    for (const tag of ['robots', 'googlebot']) {
      if (byTag[tag].length)
        sources.push({ source: tag, ...readDirectives(robotsDirectives(byTag[tag])) });
    }
  }
  const g = ctx.googlebot ?? null;
  const fromGooglebot = g?.answer === 'ok';
  const fromControl = !fromGooglebot && ctx.botAccess?.tested === true;
  const lines = fromGooglebot ? g.robotsTag : fromControl ? (g?.controlRobotsTag ?? []) : [];
  if (lines?.length) {
    sources.push({
      source: 'header',
      ...readDirectives(robotsDirectives(lines, { header: true })),
    });
  }
  return { sources, headersRead: Boolean(g) && (fromGooglebot || fromControl) };
}

/** One finding per source and value: a tag read before and after JavaScript is said once. */
function once(findings) {
  const seen = new Set();
  return findings.filter((f) => {
    const key = `${f.code}|${JSON.stringify(f.params ?? {})}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

// ─── HTML before JavaScript ──────────────────────────────────────────────────

/**
 * The page's HTML before JavaScript, as Google's crawler first gets it:
 * the Googlebot test's answer, else the first AI bot's (no-js.js); never
 * bot protection's own page served with a 200.
 */
function preJsHtml(ctx) {
  const g = ctx.googlebot;
  if (g?.answer === 'ok' && g.html && !botProtectionPage(g.html, ctx.html)) return g.html;
  const raw = ctx.rawPage?.html;
  if (raw && !botProtectionPage(raw, ctx.html)) return raw;
  return null;
}

/** Whether Googlebot's test got bot protection's page with a 200. */
function googlebotChallenged(ctx) {
  const g = ctx.googlebot;
  return g?.answer === 'ok' && Boolean(g.html) && botProtectionPage(g.html, ctx.html);
}

// ─── Indexable ───────────────────────────────────────────────────────────────

/** Canonical states that are an issue for indexing, and the finding each is. */
const CANONICAL_WARN = new Set([
  'invalid',
  'other_host',
  'redirect',
  'noindex',
  'not_found',
  'error_status',
]);

function canonicalFinding(ctx) {
  const href = canonicalHref(ctx.$);
  if (!href) return finding('canonical_missing', 'pass');
  let target = ctx.canonicalTarget;
  // A page read without the canonical probe (a re-check reads it itself): itself, or unread.
  if (target === undefined) {
    let address = null;
    try {
      address = new URL(href, ctx.url).href;
    } catch {
      target = { state: 'invalid' };
    }
    if (address) {
      target =
        canonicalKey(address) === canonicalKey(ctx.url)
          ? { state: 'self', target: address }
          : { state: 'unreadable', target: address };
    }
  }
  const state = target?.state ?? 'unreadable';
  const params = {
    target: target?.target ?? href,
    ...(target?.status ? { status: target.status } : {}),
  };
  if (state === 'self') return finding('canonical_self', 'pass');
  if (state === 'ok') return finding('canonical_other_page', 'pass', params);
  if (CANONICAL_WARN.has(state)) return finding(`canonical_${state}`, 'warn', params);
  return finding('canonical_unreadable', 'na', params);
}

function indexable(ctx, { sources, headersRead }) {
  const findings = [];
  const fixes = new Set();
  const status = Number(ctx.statusCode) || 0;
  if (status === 200) findings.push(finding('http_ok', 'pass', { status }));
  else {
    findings.push(finding('http_not_ok', 'fail', { status }));
    fixes.add('serve_ok');
  }
  const noindex = sources.filter((s) => s.noindex);
  for (const s of noindex) {
    const header = s.source === 'header';
    findings.push(
      finding(header ? 'header_noindex' : 'meta_noindex', 'fail', {
        source: s.source,
        directive: s.noindex,
      }),
    );
    fixes.add(header ? 'remove_noindex_header' : 'remove_noindex_meta');
  }
  if (!noindex.length) findings.push(finding('no_noindex', 'pass'));
  if (!headersRead) findings.push(finding('header_unread', 'na'));
  const canonical = canonicalFinding(ctx);
  findings.push(canonical);
  if (canonical.status === 'warn') fixes.add('fix_canonical');
  return { findings: once(findings), fixes: [...fixes].map((key) => ({ key })) };
}

// ─── Snippet ─────────────────────────────────────────────────────────────────

/** Where Google reads data-nosnippet. */
const NOSNIPPET_ELEMENTS = 'span[data-nosnippet], div[data-nosnippet], section[data-nosnippet]';

/**
 * How much of the main text data-nosnippet covers: the main text's blocks
 * (pageProse) found in the marked elements, as the no-JS check finds them
 * in HTML. `count`: the marked elements.
 */
export function dataNosnippetCoverage(ctx) {
  const $ = ctx.$;
  const marked = $(NOSNIPPET_ELEMENTS).toArray();
  if (!marked.length) return { count: 0, share: 0 };
  // The outermost only: a marked block inside another is read with it.
  const outer = marked.filter((el) => !$(el).parents(NOSNIPPET_ELEMENTS).length);
  const { blocks } = pageProse(ctx);
  const { words, hiddenShare } = compareNoJs(blocks, outer.map((el) => $.html(el)).join('\n'));
  return { count: marked.length, share: words ? Number((1 - hiddenShare).toFixed(2)) : 0 };
}

/** max-snippet's code to paste: no limit. */
const NO_SNIPPET_LIMIT = '<meta name="robots" content="max-snippet:-1">';

function snippet(ctx, { sources }) {
  const findings = [];
  const fixes = new Map();
  for (const s of sources) {
    if (s.nosnippet) {
      findings.push(finding('nosnippet', 'fail', { source: s.source }));
      fixes.set('remove_nosnippet', { key: 'remove_nosnippet' });
    }
    if (s.maxSnippet === 0) {
      findings.push(finding('max_snippet_zero', 'fail', { source: s.source }));
      fixes.set('raise_max_snippet', { key: 'raise_max_snippet', code: NO_SNIPPET_LIMIT });
    } else if (s.maxSnippet !== null && s.maxSnippet < GOOGLE.minMaxSnippet) {
      findings.push(finding('max_snippet_low', 'warn', { source: s.source, value: s.maxSnippet }));
      fixes.set('raise_max_snippet', { key: 'raise_max_snippet', code: NO_SNIPPET_LIMIT });
    }
  }
  if (!findings.length) findings.push(finding('snippet_ok', 'pass'));
  const covered = dataNosnippetCoverage(ctx);
  if (covered.count && covered.share > GOOGLE.dataNosnippetShare) {
    findings.push(
      finding('data_nosnippet_main', 'warn', { percent: Math.round(covered.share * 100) }),
    );
    fixes.set('remove_data_nosnippet', { key: 'remove_data_nosnippet' });
  } else if (covered.count) {
    findings.push(finding('data_nosnippet_side', 'pass', { count: covered.count }));
  }
  return { findings: once(findings), fixes: [...fixes.values()] };
}

// ─── Googlebot access ────────────────────────────────────────────────────────

/** robots.txt as Google reads it: its groups, each with its agents and its path rules. */
export function robotsRules(robotsTxt) {
  const groups = [];
  let current = null;
  let agentLine = false;
  for (const raw of String(robotsTxt ?? '').split(/\r?\n/)) {
    const line = raw.replace(/#.*/, '').trim();
    const at = line.indexOf(':');
    if (at < 1) continue;
    const field = line.slice(0, at).trim().toLowerCase();
    const value = line.slice(at + 1).trim();
    if (field === 'user-agent') {
      if (!current || !agentLine) {
        current = { agents: [], rules: [] };
        groups.push(current);
      }
      current.agents.push(value.toLowerCase());
      agentLine = true;
    } else if (field === 'allow' || field === 'disallow') {
      agentLine = false;
      // An empty Disallow allows everything: no rule.
      if (current && value) current.rules.push({ allow: field === 'allow', path: value });
    } else {
      agentLine = false;
    }
  }
  return groups;
}

/** Whether a robots.txt path pattern (* and a closing $) matches a path. */
function patternMatches(pattern, path) {
  const anchored = pattern.endsWith('$');
  const body = anchored ? pattern.slice(0, -1) : pattern;
  const source = body
    .split('*')
    .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
    .join('.*');
  return new RegExp(`^${source}${anchored ? '$' : ''}`).test(path);
}

/**
 * Whether robots.txt lets a crawler read a path, as Google decides: the
 * crawler's own groups when it has any (all of them together), else the
 * `*` groups; the longest matching rule wins, and Allow wins a tie.
 *
 * @returns {{ allowed: boolean, group: 'own'|'*'|null, rule: string|null }}
 */
export function robotsAllows(robotsTxt, agent, path) {
  const groups = robotsRules(robotsTxt);
  const own = groups.filter((g) => g.agents.includes(agent));
  const star = groups.filter((g) => g.agents.includes('*'));
  const used = own.length ? own : star;
  if (!used.length) return { allowed: true, group: null, rule: null };
  let best = null;
  for (const rule of used.flatMap((g) => g.rules)) {
    if (!patternMatches(rule.path, path)) continue;
    const longer = !best || rule.path.length > best.path.length;
    const tieAllows = best && rule.path.length === best.path.length && rule.allow && !best.allow;
    if (longer || tieAllows) best = rule;
  }
  return {
    allowed: !best || best.allow,
    group: own.length ? 'own' : '*',
    rule: best ? `${best.allow ? 'Allow' : 'Disallow'}: ${best.path}` : null,
  };
}

/** A page's path and query, as robots.txt rules match them. */
function pathOf(url) {
  try {
    const u = new URL(url);
    return `${u.pathname || '/'}${u.search}`;
  } catch {
    return '/';
  }
}

function googlebotAccess(ctx) {
  const findings = [];
  const fixes = [];
  const path = pathOf(ctx.url);
  if (!ctx.robotsTxt) findings.push(finding('robots_none', 'pass'));
  else {
    const verdict = robotsAllows(ctx.robotsTxt, 'googlebot', path);
    const group = verdict.group === 'own' ? 'googlebot' : verdict.group === '*' ? 'star' : 'none';
    if (verdict.allowed) findings.push(finding('robots_allowed', 'pass', { group }));
    else {
      findings.push(finding('robots_blocked', 'fail', { group, rule: verdict.rule }));
      // The line alone: a new Googlebot group would drop the * rules for it.
      fixes.push({ key: 'allow_googlebot', code: `Allow: ${path}` });
    }
  }

  const g = ctx.googlebot ?? null;
  if (!g || g.answer === 'not_tested') {
    findings.push(finding('live_not_tested', 'na'));
  } else if (g.answer === 'ok' && !googlebotChallenged(ctx)) {
    findings.push(finding('live_ok', 'pass', { status: g.http }));
  } else {
    // Can't verify (the owner, 2026-12-01): a firewall that checks Google's
    // own addresses refuses a request that only names Googlebot.
    const controlIn =
      ctx.botAccess?.tested === true || (ctx.botAccess?.bots ?? []).some((b) => b.live === 'ok');
    let code = 'cant_verify_all';
    if (controlIn) {
      if (g.answer === 'ok') code = 'cant_verify_challenge';
      else if (g.answer === 'refused') code = 'cant_verify_refused';
      else code = 'cant_verify_no_answer';
    }
    findings.push(finding(code, 'warn', g.http ? { status: g.http } : undefined));
    fixes.push({ key: 'verify_in_search_console' });
  }
  return { findings, fixes };
}

// ─── Main text ───────────────────────────────────────────────────────────────

/** Images on the page that can hold content: not a tracking pixel. */
function imageCount($) {
  return $('body img')
    .toArray()
    .filter((el) => {
      const w = Number($(el).attr('width'));
      const h = Number($(el).attr('height'));
      return !(w > 0 && w <= 2 && h > 0 && h <= 2);
    }).length;
}

/** The main text as one line, for its hash and its words. */
function mainLine(blocks) {
  return blocks
    .map((b) => b.text)
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function mainText(ctx, { recheck, previous }) {
  const { blocks } = pageProse(ctx);
  const raw = preJsHtml(ctx);
  const { words, hiddenShare } = compareNoJs(blocks, raw ?? '');
  const findings = [];
  const fixes = [];
  const thin = words < NO_JS.minWords;
  if (thin && imageCount(ctx.$) > 0) {
    findings.push(finding('main_images_only', 'warn', { words, images: imageCount(ctx.$) }));
    fixes.push({ key: 'text_not_images' });
  } else if (recheck) {
    // Read again without a browser: the main text before JavaScript, against the audit's.
    const before = Number(previous?.mainWords) || 0;
    const share = before > 0 ? Math.min(1, words / before) : thin ? 0 : 1;
    if (thin && !before) findings.push(finding('main_too_short', 'na', { words }));
    else if (share >= 1 - NO_JS.warnUpTo && !thin) {
      findings.push(finding('main_in_html', 'pass', { percent: Math.round(share * 100) }));
    } else {
      findings.push(finding('main_js_only', 'warn', { percent: Math.round((1 - share) * 100) }));
      fixes.push({ key: 'server_render_main' });
    }
  } else if (thin) {
    findings.push(finding('main_too_short', 'na', { words }));
  } else if (!raw) {
    findings.push(finding('main_not_compared', 'na'));
  } else if (hiddenShare > NO_JS.warnUpTo) {
    findings.push(finding('main_js_only', 'warn', { percent: Math.round(hiddenShare * 100) }));
    fixes.push({ key: 'server_render_main' });
  } else {
    findings.push(
      finding('main_in_html', 'pass', { percent: Math.round((1 - hiddenShare) * 100) }),
    );
  }
  return { findings, fixes, words, line: mainLine(blocks) };
}

// ─── Dates ───────────────────────────────────────────────────────────────────

/** A date as its calendar day (YYYY-MM-DD): an ISO date's own, else as parsed. Null for none. */
export function dayOf(value) {
  if (typeof value !== 'string' || !value.trim()) return null;
  const text = value.trim();
  const iso = text.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return Number(iso[2]) >= 1 && Number(iso[2]) <= 12 ? iso.slice(1).join('-') : null;
  const parsed = new Date(text.replace(/(\d)(st|nd|rd|th)\b/gi, '$1').replace(/\./g, ''));
  if (Number.isNaN(parsed.getTime())) return null;
  const pad = (n) => String(n).padStart(2, '0');
  return `${parsed.getFullYear()}-${pad(parsed.getMonth() + 1)}-${pad(parsed.getDate())}`;
}

/** Whole days between two calendar days. */
function daysApart(a, b) {
  return Math.abs(Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86_400_000;
}

/** Node types whose dates are the page's own, in the order they're preferred. */
const DATED_TYPES = [
  [
    'article',
    'blogposting',
    'newsarticle',
    'techarticle',
    'report',
    'scholarlyarticle',
    'liveblogposting',
  ],
  ['webpage', 'aboutpage', 'faqpage', 'qapage', 'collectionpage', 'itempage', 'profilepage'],
];

/** The page's JSON-LD dates: its article's, else its web page's, else any node's. */
function jsonLdDates(ctx) {
  const nodes = allNodes(jsonLd(ctx).nodes).filter(
    (n) => typeof n.datePublished === 'string' || typeof n.dateModified === 'string',
  );
  const node =
    DATED_TYPES.map((types) => nodes.find((n) => typesOf(n).some((t) => types.includes(t)))).find(
      Boolean,
    ) ?? nodes[0];
  return {
    published: typeof node?.datePublished === 'string' ? node.datePublished : null,
    modified: typeof node?.dateModified === 'string' ? node.dateModified : null,
  };
}

const MONTHS =
  'jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?';
const DATE_TEXT = `\\d{4}-\\d{2}-\\d{2}|(?:${MONTHS})\\.?\\s+\\d{1,2}(?:st|nd|rd|th)?,?\\s+\\d{4}|\\d{1,2}(?:st|nd|rd|th)?\\s+(?:${MONTHS})\\.?,?\\s+\\d{4}`;
const DATED_LINE = new RegExp(
  `\\b(last updated|updated|last modified|modified|published|posted)(?:\\s+on)?\\s*:?\\s*(${DATE_TEXT})`,
  'i',
);

/** Which date a label names: the last change, the first publish, or either. */
function kindOf(label) {
  if (/updat|modif/i.test(label)) return 'modified';
  if (/publish|post/i.test(label)) return 'published';
  return null;
}

/**
 * The date the page shows: a <time> in its body (outside its menus and
 * footer), else an "Updated / Published …" line in its text; with which it
 * names, when it says. Null for none.
 */
function visibleDate(ctx) {
  const $ = ctx.$;
  const times = $('body time')
    .toArray()
    .filter((el) => !$(el).closest('nav, footer, aside, header').length);
  for (const el of times) {
    const day = dayOf($(el).attr('datetime')) ?? dayOf($(el).text());
    if (!day) continue;
    const itemprop = String($(el).attr('itemprop') ?? '');
    const around = `${itemprop} ${$(el).parent().text().slice(0, 120)}`;
    return { day, kind: kindOf(around) };
  }
  const line = String(ctx.text ?? '').match(DATED_LINE);
  if (line) {
    const day = dayOf(line[2]);
    if (day) return { day, kind: kindOf(line[1]) };
  }
  return null;
}

/** Two dates as the same instant: equal when both parse to it, else as written. */
function sameDate(a, b) {
  const ta = Date.parse(a);
  const tb = Date.parse(b);
  return Number.isNaN(ta) || Number.isNaN(tb) ? a === b : ta === tb;
}

function dateConsistency(ctx, { recheck, previous, mainHash }) {
  const { published: publishedRaw, modified: modifiedRaw } = jsonLdDates(ctx);
  const published = dayOf(publishedRaw);
  const modified = dayOf(modifiedRaw);
  const visible = visibleDate(ctx);
  const entry = ctx.sitemapEntry ?? null;
  const lastmod = entry?.listed ? dayOf(entry.lastmod) : null;
  const apart = (a, b) => daysApart(a, b) > GOOGLE.dateToleranceDays;
  const findings = [];
  const fixes = new Set();
  let compared = 0;

  if (published && modified && modified < published && apart(modified, published)) {
    findings.push(finding('modified_before_published', 'warn', { published, modified }));
    fixes.add('align_dates');
  }
  if (visible && (published || modified)) {
    compared += 1;
    const against =
      visible.kind === 'modified'
        ? [modified ?? published]
        : visible.kind === 'published'
          ? [published ?? modified]
          : [published, modified];
    if (!against.filter(Boolean).some((day) => !apart(day, visible.day))) {
      findings.push(
        finding('visible_vs_jsonld', 'warn', {
          visible: visible.day,
          published: published ?? '—',
          modified: modified ?? '—',
        }),
      );
      fixes.add('align_dates');
    }
  }
  const latest = modified ?? published;
  if (lastmod && latest) {
    compared += 1;
    if (apart(lastmod, latest)) {
      findings.push(finding('lastmod_vs_modified', 'warn', { lastmod, modified: latest }));
      fixes.add('align_dates');
    }
  } else if (lastmod && visible) {
    compared += 1;
    if (apart(lastmod, visible.day)) {
      findings.push(finding('lastmod_vs_visible', 'warn', { lastmod, visible: visible.day }));
      fixes.add('align_dates');
    }
  }
  // dateModified moved since the page's last audit, its main text the same:
  // a date bumped with no change. A re-check reads no rendered page, so it
  // doesn't compare (the audit's hash is of the rendered main text).
  if (
    !recheck &&
    modifiedRaw &&
    mainHash &&
    previous?.dateModified &&
    previous?.mainHash === mainHash &&
    !sameDate(previous.dateModified, modifiedRaw)
  ) {
    findings.push(
      finding('modified_without_change', 'warn', {
        previous: dayOf(previous.dateModified) ?? previous.dateModified,
        modified: modified ?? modifiedRaw,
      }),
    );
    fixes.add('modified_only_on_change');
  }
  if (entry && entry.listed === false) findings.push(finding('not_in_sitemap', 'na'));
  if (!findings.some((f) => f.status === 'warn')) {
    const day = latest ?? visible?.day ?? lastmod;
    if (compared > 0) findings.unshift(finding('dates_match', 'pass', { date: day }));
    else if (day) findings.unshift(finding('one_date', 'na', { date: day }));
    else findings.unshift(finding('no_dates', 'na'));
  }
  return { findings, fixes: [...fixes].map((key) => ({ key })), modifiedRaw };
}

// ─── The group ───────────────────────────────────────────────────────────────

/** A check that threw: n/a, so one bad read never sinks the group. */
function safely(key, run) {
  try {
    const { findings, fixes } = run();
    return { key, status: worst(findings), findings, fixes };
  } catch (err) {
    return {
      key,
      status: 'na',
      findings: [finding('check_error', 'na')],
      fixes: [],
      error: err.message,
    };
  }
}

/**
 * The group's checks on an audited page.
 *
 * @param {import('./context.js').AuditContext & {
 *   googlebot?: object|null, sitemapEntry?: { listed: boolean, lastmod?: string|null }|null
 * }} ctx the audit's context: the rendered page, the bot test's answers
 *   (Googlebot's among them), robots.txt, the canonical read and the page's
 *   sitemap entry
 * @param {{ previous?: object|null, recheck?: boolean, now?: number }} [opts]
 *   `previous`: the page's last audit's group, for the date check's hash
 *   rule; `recheck`: read again without a browser (google-recheck.js), its
 *   `previous` the group re-checked
 * @returns {{ version: number, checkedAt: string, checks: object[], info: string[],
 *   mainHash: string|null, mainWords: number, dateModified: string|null }}
 */
export function evaluateGoogleEligibility(
  ctx,
  { previous = null, recheck = false, now = Date.now() } = {},
) {
  const raw = preJsHtml(ctx);
  const raw$ = raw && raw !== ctx.html ? cheerio.load(raw) : null;
  const directives = directiveSources(ctx, raw$);
  let main = null;
  const mainCheck = safely('google-main-text', () => {
    main = mainText(ctx, { recheck, previous });
    return main;
  });
  const mainHash = main?.line ? createHash('sha256').update(main.line).digest('hex') : null;
  let dateModified = null;
  const dates = safely('google-date-consistency', () => {
    const read = dateConsistency(ctx, { recheck, previous, mainHash });
    dateModified = read.modifiedRaw;
    return read;
  });
  return {
    version: GOOGLE_ELIGIBILITY_VERSION,
    checkedAt: new Date(now).toISOString(),
    checks: [
      safely('google-indexable', () => indexable(ctx, directives)),
      safely('google-snippet', () => snippet(ctx, directives)),
      safely('google-googlebot-access', () => googlebotAccess(ctx)),
      mainCheck,
      dates,
    ],
    info: [...GOOGLE_INFO],
    mainHash,
    mainWords: main?.words ?? 0,
    dateModified,
  };
}

/** A stored group's check, or null. */
export function googleCheckOf(group, key) {
  return (Array.isArray(group?.checks) ? group.checks : []).find((c) => c?.key === key) ?? null;
}

/** The group's checks that fail, as the Action Center sends a page's failing checks. */
export function failingGoogleChecks(group) {
  return (Array.isArray(group?.checks) ? group.checks : []).filter(
    (c) => c?.status === 'fail' && isGoogleCheck(c.key),
  );
}
