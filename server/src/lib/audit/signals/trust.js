/**
 * Trust-category signal evaluators (10 signals). See structure.js for the
 * evaluator shape.
 */

import { canonicalKey } from '../canonical-key.js';
import { allNodes, jsonLd, metaContent } from './helpers.js';
import { countWords, pageProse } from './readability.js';

const AI_BOTS = [
  'gptbot',
  'oai-searchbot',
  'chatgpt-user',
  'claudebot',
  'anthropic-ai',
  'perplexitybot',
  'google-extended',
];

export const https = {
  key: 'https',
  evaluate(ctx) {
    const isHttps = ctx.protocol === 'https';
    let mixedContentRefs = 0;
    if (isHttps) {
      ctx.$('script[src], link[href], img[src], iframe[src], source[src]').each((_, el) => {
        const ref = ctx.$(el).attr('src') || ctx.$(el).attr('href') || '';
        if (/^http:\/\//i.test(ref)) mixedContentRefs += 1;
      });
    }
    let status = 'fail';
    let score = 0;
    if (isHttps && mixedContentRefs === 0) {
      status = 'pass';
      score = 1;
    } else if (isHttps) {
      status = 'warn';
      score = 0.5;
    }
    return { status, score, evidence: { https: isHttps, mixedContentRefs } };
  },
};

/**
 * robots.txt as its groups: the user agents a group names and whether its
 * rules disallow or allow the whole site. Consecutive user-agent lines share
 * a group; comments and blank lines are skipped. An agent is kept as the
 * crawler matches it: its name in lower case, up to a version ("GPTBot/1.1").
 */
export function robotsGroups(robotsTxt) {
  const groups = [];
  let current = null;
  let agentLine = false;
  for (const raw of String(robotsTxt ?? '').split(/\r?\n/)) {
    const line = raw.replace(/#.*/, '').trim();
    if (!line || !line.includes(':')) continue;
    const at = line.indexOf(':');
    const field = line.slice(0, at).trim().toLowerCase();
    const value = line.slice(at + 1).trim();
    if (field === 'user-agent') {
      if (!current || !agentLine) {
        current = { agents: [], disallowAll: false, allowAll: false };
        groups.push(current);
      }
      const agent = value.toLowerCase();
      current.agents.push(agent.match(/^[a-z_-]+/)?.[0] ?? agent);
      agentLine = true;
    } else {
      agentLine = false;
      if (current && value === '/') {
        if (field === 'disallow') current.disallowAll = true;
        if (field === 'allow') current.allowAll = true;
      }
    }
  }
  return groups;
}

/**
 * Whether robots.txt keeps a crawler out of the whole site, as crawlers read
 * it: the crawler's own groups when it has any, else the `*` groups. Its
 * groups disallow the whole site and none allows it back ("Allow: /" wins a
 * tie).
 */
export function robotsBlocks(groups, agent) {
  const own = groups.filter((g) => g.agents.includes(agent));
  const rules = own.length > 0 ? own : groups.filter((g) => g.agents.includes('*'));
  return rules.some((g) => g.disallowAll) && !rules.some((g) => g.allowAll);
}

/**
 * The AI bots the report lists one by one (Site Audit spec §6.3): the five
 * the live test asks the page as (audit/bot-access.js), and Google-Extended,
 * which only robots.txt lets in or keeps out.
 */
export const REPORTED_BOTS = [
  { key: 'gptbot', name: 'GPTBot' },
  { key: 'oai-searchbot', name: 'OAI-SearchBot' },
  { key: 'chatgpt-user', name: 'ChatGPT-User' },
  { key: 'perplexitybot', name: 'PerplexityBot' },
  { key: 'claudebot', name: 'ClaudeBot' },
  { key: 'google-extended', name: 'Google-Extended' },
];

/** The live test ran and let every bot it reached in (nothing refused). */
function allLetIn(live) {
  return (
    Boolean(live?.tested) &&
    live.bots.some((b) => b.live === 'ok') &&
    !live.bots.some((b) => b.live === 'blocked')
  );
}

export const aiBotAccess = {
  key: 'ai-bot-access',
  evaluate(ctx) {
    const groups = ctx.robotsTxt ? robotsGroups(ctx.robotsTxt) : [];
    const lower = (ctx.robotsTxt ?? '').toLowerCase();
    const mentioned = AI_BOTS.filter((b) => lower.includes(b));
    // An explicit block, read group by group as crawlers do; scanning the
    // text after a bot's name also caught the next group's rules, and blocked
    // a bot that robots.txt allows. A bot with no group of its own follows
    // "User-agent: *" (SA-008). The Action Center names the crawlers a block
    // affects.
    const blockedBots = AI_BOTS.filter((b) => robotsBlocks(groups, b));
    const blocked = blockedBots.length > 0;

    // The live test (SA-008): a bot the CDN or firewall refused while
    // robots.txt lets it in. A page read without the test (the demo brand,
    // a draft's estimate) is judged on robots.txt alone; a crawler task's
    // re-check asks the bots itself (action-center/task-checks.js).
    const live = ctx.botAccess ?? null;
    const liveByKey = new Map((live?.bots ?? []).map((b) => [b.key, b]));
    const wafBlockedBots = live?.tested
      ? live.bots
          .filter((b) => b.live === 'blocked' && !robotsBlocks(groups, b.key))
          .map((b) => b.key)
      : [];
    const bots = REPORTED_BOTS.map(({ key, name }) => ({
      key,
      name,
      robots: robotsBlocks(groups, key) ? 'blocked' : 'allowed',
      http: liveByKey.get(key)?.http ?? null,
      live: liveByKey.get(key)?.live ?? null,
    }));

    // A refusal seen only in the live test can't tell: a CDN that checks a
    // crawler's published addresses turns away a request that only names the
    // bot, as ours does, and may still let the real crawler in. It warns,
    // never fails or scores 0; robots.txt's own block still fails.
    let status = 'warn';
    let score = 0.5;
    if (blocked) {
      status = 'fail';
      score = 0;
    } else if (wafBlockedBots.length === 0 && (mentioned.length > 0 || allLetIn(live))) {
      // Named in robots.txt, or let in when asked as each bot: either way
      // they get in. A robots.txt with only "User-agent: *" lets them in
      // too, so naming them is a nicety, not a point lost; an audit whose
      // live test didn't run can't tell, and warns that they aren't named.
      status = 'pass';
      score = 1;
    }
    return {
      status,
      score,
      evidence: {
        // No robots.txt: still crawlable by default, but no explicit signal.
        ...(ctx.robotsTxt ? {} : { robotsTxt: false }),
        aiBotsMentioned: mentioned,
        blocked,
        blockedBots,
        bots,
        ...(live ? { liveTest: live.tested ? 'done' : 'inconclusive', control: live.control } : {}),
        ...(wafBlockedBots.length > 0 ? { wafBlockedBots } : {}),
      },
    };
  },
};

export const llmsTxtPresence = {
  key: 'llms-txt-presence',
  evaluate(ctx) {
    const present = Boolean(ctx.llmsTxt && ctx.llmsTxt.trim().length > 0);
    return {
      status: present ? 'pass' : 'fail',
      score: present ? 1 : 0,
      evidence: { llmsTxt: present },
    };
  },
};

export const canonical = {
  key: 'canonical',
  evaluate(ctx) {
    const href = ctx.$('link[rel="canonical"]').first().attr('href');
    const present = Boolean(href && href.trim());
    // The score is the tag's presence (rubric); where it points is evidence
    // for the Action Center (AC plan P-11, canonical.js), read at fetch time.
    return {
      status: present ? 'pass' : 'fail',
      score: present ? 1 : 0,
      evidence: {
        canonical: href || null,
        ...(ctx.canonicalTarget ? { target: ctx.canonicalTarget } : {}),
      },
    };
  },
};

const INVALID_HREFLANG_REGIONS = new Set(['uk']);
const HREFLANG_CODE_RE = /^([a-z]{2,3})(?:-([a-z]{4}))?(?:-([a-z]{2}|\d{3}))?$/i;

function isValidHreflangCode(code) {
  const lower = code.trim().toLowerCase();
  if (lower === 'x-default') return true;
  const match = HREFLANG_CODE_RE.exec(lower);
  if (!match) return false;
  const region = match[3];
  if (region && INVALID_HREFLANG_REGIONS.has(region)) return false;
  return true;
}

export const hreflang = {
  key: 'hreflang',
  evaluate(ctx) {
    const links = [];
    ctx.$('link[rel][hreflang]').each((_, el) => {
      const relTokens = (ctx.$(el).attr('rel') || '').trim().toLowerCase().split(/\s+/);
      if (!relTokens.includes('alternate')) return;
      const lang = (ctx.$(el).attr('hreflang') || '').trim();
      const rawHref = (ctx.$(el).attr('href') || '').trim();
      if (!lang) return;
      let resolvedKey = null;
      if (rawHref) {
        try {
          const resolved = new URL(rawHref, ctx.url || undefined).href;
          resolvedKey = canonicalKey(resolved);
        } catch {
          resolvedKey = null;
        }
      }
      links.push({ lang, href: rawHref || null, key: resolvedKey });
    });

    // Single-language sites without hreflang tags are not applicable, never a failure.
    if (links.length === 0) {
      return { status: 'na', score: null, evidence: { count: 0 } };
    }

    const invalidCodes = [];
    const seenInvalid = new Set();
    let missingHrefCount = 0;
    let hasXDefault = false;

    for (const link of links) {
      if (link.lang.toLowerCase() === 'x-default') hasXDefault = true;
      if (!isValidHreflangCode(link.lang) && !seenInvalid.has(link.lang)) {
        seenInvalid.add(link.lang);
        invalidCodes.push(link.lang);
      }
      if (!link.href) missingHrefCount += 1;
    }

    const pageKey = ctx.url ? canonicalKey(ctx.url) : null;
    const hasSelfReference = pageKey ? links.some((l) => l.key === pageKey) : false;

    const issues = [];
    if (invalidCodes.length > 0) {
      issues.push(`invalid hreflang codes (${invalidCodes.join(', ')})`);
    }
    if (missingHrefCount > 0) {
      issues.push(`${missingHrefCount} alternate link(s) missing href`);
    }
    if (pageKey && !hasSelfReference) {
      issues.push('missing self-referencing hreflang link');
    }
    if (!hasXDefault) {
      issues.push('missing x-default hreflang link');
    }

    let status = 'pass';
    let score = 1;
    if (invalidCodes.length > 0 || missingHrefCount > 0) {
      status = 'fail';
      score = 0;
    } else if ((pageKey && !hasSelfReference) || !hasXDefault) {
      status = 'warn';
      score = 0.5;
    }

    const recommendation = issues.length > 0 ? `Fix hreflang tags: ${issues.join('; ')}.` : null;

    return {
      status,
      score,
      evidence: {
        count: links.length,
        codes: links.map((l) => l.lang),
        invalidCodes,
        missingHrefCount,
        hasSelfReference: pageKey ? hasSelfReference : null,
        hasXDefault,
        // Remote return links require extra requests beyond this single-page fetch.
        returnLinks: 'not_checked',
        ...(recommendation ? { recommendation } : {}),
      },
    };
  },
};

/** Directives that carry a value after a colon and are never a crawler name. */
const VALUED_ROBOTS_DIRECTIVES = new Set([
  'max-snippet',
  'max-image-preview',
  'max-video-preview',
  'unavailable_after',
]);

const BING_MIN_MAX_SNIPPET = 50;

/**
 * Parse robots directives for Bingbot from meta content values or X-Robots-Tag
 * header lines. Case-insensitive, comma-separated. Header lines may prefix a
 * bot name ("googlebot: noarchive"); only unprefixed and bingbot directives
 * apply to Bingbot.
 */
function parseBingDirectives(values, { header = false } = {}) {
  const tokens = [];
  for (const raw of values ?? []) {
    let agent = null;
    for (const part of String(raw).split(',')) {
      let token = part.trim().toLowerCase();
      if (!token) continue;
      const named = header ? token.match(/^([a-z][\w-]*)\s*:\s*(.*)$/) : null;
      if (named && !VALUED_ROBOTS_DIRECTIVES.has(named[1])) {
        agent = named[1];
        token = named[2].trim();
        if (!token) continue;
      }
      if (agent && agent !== 'bingbot') continue;
      tokens.push(token.replace(/\s*:\s*/, ':'));
    }
  }
  return tokens;
}

/** Match the directives that keep a page out of or limited in Bing / Copilot answers. */
function collectBingFindings(tokens, source) {
  const found = [];
  for (const token of tokens) {
    if (token === 'noarchive' || token === 'nocache' || token === 'nosnippet') {
      found.push({ directive: token, source });
      continue;
    }
    const maxSnippetMatch = token.match(/^max-snippet:(-?\d+)$/);
    if (!maxSnippetMatch) continue;
    const value = Number(maxSnippetMatch[1]);
    // -1 means no limit; only non-negative values below 50 restrict snippets.
    if (Number.isFinite(value) && value >= 0 && value < BING_MIN_MAX_SNIPPET) {
      found.push({ directive: `max-snippet:${value}`, name: 'max-snippet', value, source });
    }
  }
  return found;
}

export const bingContentControls = {
  key: 'bing-content-controls',
  evaluate(ctx) {
    const metaValues = { robots: [], bingbot: [] };
    ctx.$('meta[name]').each((_, el) => {
      const name = String(ctx.$(el).attr('name') ?? '')
        .trim()
        .toLowerCase();
      if (name === 'robots' || name === 'bingbot') {
        metaValues[name].push(String(ctx.$(el).attr('content') ?? ''));
      }
    });

    const findings = [
      ...collectBingFindings(parseBingDirectives(metaValues.robots), 'meta[name="robots"]'),
      ...collectBingFindings(parseBingDirectives(metaValues.bingbot), 'meta[name="bingbot"]'),
    ];

    const g = ctx.googlebot ?? null;
    const headerLines = g?.controlRobotsTag?.length
      ? g.controlRobotsTag
      : g?.answer === 'ok' && g?.robotsTag?.length
        ? g.robotsTag
        : [];
    if (headerLines.length > 0) {
      findings.push(
        ...collectBingFindings(
          parseBingDirectives(headerLines, { header: true }),
          'X-Robots-Tag header',
        ),
      );
    }

    const hasNoarchive = findings.some((f) => f.directive === 'noarchive');
    const hasNocache = findings.some((f) => f.directive === 'nocache');
    const hasNosnippet = findings.some((f) => f.directive === 'nosnippet');
    const hasLowMaxSnippet = findings.some((f) => f.name === 'max-snippet');

    let status = 'pass';
    let score = 1;
    if (hasNosnippet || (hasNoarchive && !hasNocache)) {
      status = 'fail';
      score = 0;
    } else if (hasNocache || hasLowMaxSnippet) {
      status = 'warn';
      score = 0.5;
    }

    const normalized = findings.map(({ directive, source, value }) => ({
      directive,
      source,
      ...(value !== undefined ? { value } : {}),
    }));
    const directives = [...new Set(normalized.map((f) => f.directive))];
    const sources = [...new Set(normalized.map((f) => f.source))];
    const summary = normalized.map((f) => `${f.directive} (${f.source})`).join(', ');
    const recommendation =
      status === 'fail'
        ? `Remove ${summary} so Bing and Copilot can archive and quote this page.`
        : status === 'warn'
          ? `Review ${summary}: it limits how Bing and Copilot can cache or quote this page.`
          : null;

    return {
      status,
      score,
      evidence: {
        findings: normalized,
        directives,
        sources,
        ...(recommendation ? { recommendation } : {}),
      },
    };
  },
};

export const viewport = {
  key: 'viewport',
  evaluate(ctx) {
    const present = Boolean(metaContent(ctx, 'viewport'));
    return {
      status: present ? 'pass' : 'fail',
      score: present ? 1 : 0,
      evidence: { viewport: present },
    };
  },
};

export const twitterCard = {
  key: 'twitter-card',
  evaluate(ctx) {
    const card = metaContent(ctx, 'twitter:card');
    const image = metaContent(ctx, 'twitter:image');
    let status = 'fail';
    let score = 0;
    if (card && image) {
      status = 'pass';
      score = 1;
    } else if (card) {
      status = 'warn';
      score = 0.5;
    }
    return { status, score, evidence: { card: card || null, hasImage: Boolean(image) } };
  },
};

export const metaDescription = {
  key: 'meta-description',
  evaluate(ctx) {
    const desc = metaContent(ctx, 'description');
    const len = desc ? desc.length : 0;
    let status = 'fail';
    let score = 0;
    if (len >= 80 && len <= 160) {
      status = 'pass';
      score = 1;
    } else if (len > 0) {
      status = 'warn';
      score = 0.5;
    }
    return { status, score, evidence: { length: len } };
  },
};

/**
 * Phrases of a paywall or login wall, by language, as a reader sees them
 * where the text stops. A newsletter box ("subscribe to our newsletter")
 * is none.
 */
export const WALL_PHRASES = {
  en: [
    'subscribe to continue',
    'subscribe to read',
    'subscribe to keep reading',
    'subscribe to unlock',
    'sign in to read',
    'sign in to continue',
    'log in to read',
    'log in to continue',
    'login to continue',
    'register to continue',
    'create a free account to continue',
    'to continue reading',
    'to keep reading',
    'to read the full article',
    'to read this article',
    'for subscribers only',
    'subscribers only',
    'subscriber-only',
    'members only',
    'for members only',
    'become a member to read',
    'unlock this article',
    'already a subscriber',
    'this content is for paid',
  ],
  tr: [
    'devamını okumak için',
    'okumaya devam etmek için',
    'tamamını okumak için',
    'haberin tamamını okumak için',
    'abonelere özel',
    'abonelere özeldir',
    'sadece abonelere',
    'yalnızca abonelere',
    'üyelere özel',
    'üyelere özeldir',
    'zaten abone misiniz',
    'giriş yapın ve okumaya devam',
  ],
};

/** A readable lead has at least this many words of main text. */
export const GATED_LEAD_WORDS = 150;

const wallText = (text) =>
  String(text ?? '')
    .replace(/[İı]/g, 'i')
    .toLowerCase()
    .replace(/\s+/g, ' ');
const WALLS = Object.values(WALL_PHRASES)
  .flat()
  .map((phrase) => wallText(phrase));

const notFree = (v) => v === false || /^false$/i.test(String(v ?? '').trim());

/** The page's main area without the site's header, menus, sidebars and footer. */
function mainArea($) {
  for (const selector of ['main', '[role="main"]', 'article']) {
    const found = $(selector).first();
    if (found.length) return found;
  }
  return $('body');
}
const FRAME_TAGS = new Set(['header', 'nav', 'footer', 'aside', 'dialog']);
const FRAME_ROLES = new Set(['navigation', 'banner', 'contentinfo']);
const isFrame = (el) => FRAME_TAGS.has(el.name) || FRAME_ROLES.has(el.attribs?.role);
const NOT_TEXT = new Set(['script', 'style', 'noscript', 'template']);

/**
 * The main area's text, without the site's frame. It goes down the tree once:
 * cheerio's `addBack()`, `find()` on an element and `parentsUntil()` sort what
 * they find by its place in the page, which takes many seconds when one
 * element holds tens of thousands of others.
 */
function mainText(root) {
  const parts = [];
  const stack = [root];
  while (stack.length) {
    const el = stack.pop();
    const below = [];
    for (const node of el.children ?? []) {
      if (node.type === 'text') {
        if (!NOT_TEXT.has(el.name)) parts.push(node.data);
      } else if (node.attribs && !isFrame(node)) {
        below.push(node);
      }
    }
    while (below.length) stack.push(below.pop());
  }
  return parts.join(' ');
}

/**
 * Whether the element is in the main area, and in none of the site's frame
 * there. What a <template> holds isn't on the page: its root has no `attribs`.
 */
function inMainArea(el, root) {
  for (let node = el; node?.attribs && !isFrame(node); node = node.parent) {
    if (node === root) return true;
  }
  return false;
}

export const gatedContent = {
  key: 'gated-content',
  evaluate(ctx) {
    const $ = ctx.$;
    const nodes = allNodes(jsonLd(ctx).nodes);
    const markup = nodes.some(
      (n) =>
        notFree(n.isAccessibleForFree) ||
        [n.hasPart]
          .flat()
          .some((part) => part && notFree(part.isAccessibleForFree) && part.cssSelector),
    );

    const root = mainArea($)[0];
    const password = $('input[type="password" i]')
      .toArray()
      .some((el) => inMainArea(el, root));
    const text = wallText(root ? mainText(root) : '');
    const phrase = WALLS.find((wall) => text.includes(wall)) ?? null;

    const mainWords = pageProse(ctx).blocks.reduce((sum, b) => sum + countWords(b.text), 0);
    const lead = mainWords >= GATED_LEAD_WORDS;
    const gated = markup || phrase !== null || (password && !lead);
    const evidence = {
      markup,
      wall: phrase ? 'phrase' : password ? 'password' : null,
      phrase,
      mainWords,
    };
    if (!gated) return { status: 'pass', score: 1, evidence };

    if (!lead) {
      const reason = `The main text is gated: only ${mainWords} words are readable without signing in or subscribing.`;
      return { status: 'fail', score: 0, evidence: { ...evidence, reason } };
    }
    const reason = markup
      ? `The page is gated and marked up as not free, with a readable lead of ${mainWords} words. AI engines can quote only the lead.`
      : `The page shows a wall ("${phrase ?? 'password field'}") with a readable lead of ${mainWords} words, but its structured data doesn't mark the gated part (isAccessibleForFree).`;
    return { status: 'warn', score: 0.5, evidence: { ...evidence, reason } };
  },
};

export const trustSignals = [
  https,
  aiBotAccess,
  llmsTxtPresence,
  canonical,
  hreflang,
  bingContentControls,
  gatedContent,
  viewport,
  twitterCard,
  metaDescription,
];
