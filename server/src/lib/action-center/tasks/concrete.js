/**
 * Concrete library tasks: a title that names what the task is about, and a
 * spec (Where, How, Done when), written from what the action already carries.
 *
 * A library task's message names a count ("Optimize content for 1
 * competitor"), and its details only say how it is checked. This reads the
 * action's payload and its signals' evidence (task-writer/evidence.js, the
 * same read the task writer gives its model) and fills in the prompt, page,
 * competitor and platform they name. Templated text only: no model call. A
 * task with nothing concrete to name gets null, and keeps its message.
 *
 * Written in the brand's language (tasks/language.js), as a written task's
 * title and details are stored: they are the action's own words, which a
 * person may then edit. The words are concrete-copy/, English the fallback
 * for any a locale lacks.
 */

import { buildEvidence, platformLabel } from '../task-writer/evidence.js';
import { onePage } from './templates.js';
import { taskLocale } from './language.js';
import { COPY } from './concrete-copy/index.js';
import { slugOf, suggestNewPage, writesNewPage } from './new-page.js';
import { pageFacts, robotsTxtOf } from './page-facts.js';
import { trafficFacts } from './traffic-facts.js';
import { competitorFacts } from './competitor-facts.js';
import { soldOutFacts } from './sold-out-facts.js';
import { paidFacts } from './paid-facts.js';
import { priceFacts } from './price-facts.js';
import { placeFacts, regionName } from './place-facts.js';
import { searchFacts } from './search-facts.js';
import { sourceFacts } from './source-facts.js';

const str = (value) => (typeof value === 'string' ? value.trim() : '');
const list = (value) => (Array.isArray(value) ? value : []);
const unique = (values) => {
  const seen = new Set();
  return values.filter((value) => {
    const key = value.toLowerCase();
    if (!value || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
};

/** A prompt as a title quotes it: its first 80 characters. */
const MAX_PROMPT = 80;
const clip = (text) =>
  text.length > MAX_PROMPT ? `${text.slice(0, MAX_PROMPT - 1).trimEnd()}…` : text;
export const quote = (text) => `“${clip(text)}”`;

/** "/subscriptions" for a page's full URL; the host for its home page. */
export function pageName(url) {
  try {
    const { hostname, pathname } = new URL(url);
    return pathname && pathname !== '/' ? pathname.replace(/\/$/, '') : hostname;
  } catch {
    return str(url);
  }
}

const targetLabel = (target) =>
  typeof target === 'string' ? str(target) : str(target?.label) || str(target?.text);

/** Prompts a step lists by name before "and N more". */
const LISTED_PROMPTS = 3;

/** Pages a step lists by path before "and N more" (AC queue 1). */
const LISTED_PAGES = 3;

/**
 * What an action's tasks can name: its prompts (the first, how many more,
 * and their texts), competitor, platforms, page, topic and the domains
 * cited, from its payload and its signals' evidence. With `work`
 * (work-context.js, read as a nightly action opens): its kept prompts'
 * texts, which a topic action names only by id, and `site`, the brand's
 * kind of site and pages, which a step's proof and a new page's address
 * follow (AC maturity plan, PR 2).
 */
export function actionFacts(payload = {}, signals = [], work = null) {
  const evidence = buildEvidence(list(signals));
  const entity = str(payload.targetEntity);
  // An AI traffic action's visits, platforms and prompts (traffic-facts.js).
  const traffic = trafficFacts(payload, signals);
  const labels = list(payload.targets).map(targetLabel).filter(Boolean);
  const named = (kind) => (entity === kind ? labels : []);

  const site = sourceFacts(payload, signals, work);
  const search = searchFacts(payload, signals, work);
  const prompts = unique([
    str(payload.leadPrompt?.text),
    ...evidence.prompts.map((p) => p.text),
    ...named('prompts'),
    str(payload.promptText),
    // The prompts a search action's Search Console queries match (AC queue 5).
    ...list(search?.prompts),
    // The prompts naming an AI traffic action's pages as their target URL.
    ...list(traffic?.citable).map((p) => p.text),
    // The prompts a product page group's products are asked in (G21).
    ...list(payload.products)
      .filter((product) => list(payload.pages).includes(product?.url))
      .flatMap((product) => list(product.askedIn).map(str)),
    // The prompts whose answers cite a third-party source's site (AC queue 4).
    ...list(site?.prompts).map((p) => p.text),
    ...list(work?.prompts).map((p) => str(p?.text)),
  ]);
  const promptCount = Math.max(
    prompts.length,
    entity === 'prompts' ? Number(payload.targetCount) || 0 : 0,
    traffic?.citableTotal ?? 0,
  );
  const ahead = competitorFacts(payload, signals);
  const competitors = unique([
    ...list(payload.competitorNames).map(str),
    str(payload.competitorName),
    ...named('competitors'),
    ...evidence.competitors.map((c) => c.name),
    str(ahead?.name),
    str(site?.rival?.name),
    str(search?.rival?.name),
  ]);
  const platforms = unique(
    [
      str(payload.platform),
      ...named('platforms'),
      ...evidence.prompts.flatMap((p) => [...p.platforms]),
    ]
      .filter(Boolean)
      .map(platformLabel),
  );
  const rival = evidence.competitors[0];
  const rivalPage = rival ? ([...rival.pageEvents.values()][0]?.url ?? null) : null;
  const creates = writesNewPage(payload);
  return {
    prompt: prompts[0] ?? null,
    more: Math.max(0, promptCount - 1),
    competitor: competitors[0] ?? null,
    rivalPage,
    platforms: platforms.slice(0, 3),
    page:
      onePage(payload) ??
      (evidence.pages.length === 1 ? evidence.pages[0].url : null) ??
      // A competitor action: the brand's page for its first prompt, as the
      // prompt's Target URLs name it (AC queue 3, work-context.js).
      (list(work?.targetPages).find((row) => row?.prompt === prompts[0])?.url || null),
    topic: str(payload.topicName) || named('topics')[0] || evidence.topics[0]?.name || null,
    domains: evidence.domains.map((d) => d.domain).slice(0, 3),
    creates,
    work: payload.source === 'content_opportunity' ? str(payload.title) || null : null,
    prompts,
    assetType: str(payload.play?.assetType) || null,
    // A page action's pages and what the audit found on them (page-facts.js).
    tech: pageFacts(payload, work),
    traffic,
    // A competitor action's figures, lead, sources and page events (competitor-facts.js).
    rival: ahead,
    // A third-party source action's site, role, figures, pages and prompts (source-facts.js).
    source: site,
    // A search action's queries and their figures (search-facts.js).
    search,
    // A country or platform action's rates (place-facts.js), and a paid
    // overlap action's Google Ads spend (paid-facts.js): AC queue 6.
    place: placeFacts(payload, signals),
    // The sold-out products AI recommends (sold-out-facts.js, #4233).
    soldOut: soldOutFacts(payload),
    paid: paidFacts(payload, signals),
    // The products AI shows at another price than the catalog's (price-facts.js, #4232).
    prices: priceFacts(payload),
    site: work
      ? {
          type: str(work.siteType) || null,
          pages: list(work.pages),
          writesPage: creates,
        }
      : null,
  };
}

/**
 * A locale's words (concrete-copy/): `t(key, values)` fills a template's
 * `{name}`s, English for a key the locale lacks; `quote` and `and` as the
 * language writes them.
 */
function wordsFor(locale) {
  const words = COPY[locale] ?? COPY.en;
  const plurals = new Intl.PluralRules(locale);
  const t = (key, values = {}) => {
    let template = words[key] ?? COPY.en[key];
    if (template && typeof template === 'object') {
      const forms = words[key] && typeof words[key] === 'object' ? words[key] : COPY.en[key];
      template = forms[plurals.select(values.n)] ?? forms.other;
    }
    return template.replace(/\{(\w+)\}/g, (match, name) => values[name] ?? match);
  };
  const quoteIn = (text) => `${t('quote.open')}${clip(text)}${t('quote.close')}`;
  /** "ChatGPT and Gemini", "ChatGPT, Gemini and Perplexity". */
  const and = (items) =>
    items.length <= 1
      ? (items[0] ?? '')
      : `${items.slice(0, -1).join(t('list.separator'))}${t('list.last')}${items.at(-1)}`;
  return { t, quote: quoteIn, and };
}

/** What a task is about: the first prompt (and how many more), else the topic. */
function subjectOf(f, words) {
  if (f.prompt) {
    const q = words.quote(f.prompt);
    return f.more ? words.t('subject.more', { q, n: f.more }) : q;
  }
  return f.topic ? words.quote(f.topic) : null;
}

/**
 * Each library task's title and spec, given the facts, their subject and
 * `ctx`: `t(key)` the task's words with the facts filled in (q the prompt or
 * topic quoted, page, url, competitor, platform, engines, on), `answers`
 * where the AI answers are. Null when there is nothing concrete to name: the
 * task keeps its message.
 */
const BUILDERS = {
  analyze_competitor_visibility: (f, s, ctx) => {
    if (!f.competitor) return null;
    const { t } = ctx;
    const { figure, lead } = ctx.rival;
    // The competitor alone (AC queue 3): where it is named and the brand isn't.
    if (!s) {
      return {
        title: t('title.rival'),
        where: t('where'),
        how: [figure, lead, t('how.prompts')],
        doneWhen: t('doneWhen.rival'),
      };
    }
    return {
      title: t('title'),
      where: ctx.answers,
      how: [figure, lead, t('how.open'), t('how.mark'), t('how.pages')],
      doneWhen: t('doneWhen'),
    };
  },
  analyze_ai_responses: (f, s, ctx) => {
    if (!f.prompt) return null;
    const { t } = ctx;
    return {
      title: t('title'),
      where: ctx.answers,
      how: [t('how.open'), t('how.brands'), t('how.pages')],
      doneWhen: t('doneWhen'),
    };
  },
  analyze_competitor_content: (f, s, ctx) => {
    if (!f.competitor) return null;
    const { t } = ctx;
    // A third-party source action (AC queue 4): what the site says about the competitor.
    if (f.source) {
      return {
        title: t('site.title'),
        where: f.source.pages[0]?.url ?? `https://${f.source.domain}`,
        how: [
          f.source.pages[0] ? t('site.how.openPage') : t('site.how.open'),
          t('site.how.list'),
          t('site.how.keep'),
        ],
        doneWhen: t('site.doneWhen'),
      };
    }
    const { cited, changed } = ctx.rival;
    const rivalPage = f.rivalPage ? pageName(f.rivalPage) : null;
    let title;
    if (s) title = rivalPage ? t('title.rivalPage', { rivalPage }) : t('title');
    else title = rivalPage ? t('title.rivalPageOnly', { rivalPage }) : t('title.rival');
    return {
      title,
      where: f.rivalPage ?? ctx.answers ?? t('where'),
      how: [
        f.rivalPage
          ? t('how.openRivalPage', { url: f.rivalPage })
          : s
            ? t('how.openCited')
            : t('how.openRival'),
        // What happened to its pages lately (AC queue 3).
        cited,
        changed,
        t('how.list'),
        t('how.keep'),
      ],
      doneWhen: t('doneWhen'),
    };
  },
  analyze_citations: (f, s, ctx) => {
    if (!s) return null;
    const { t } = ctx;
    const cited = f.domains.length ? ` (${ctx.and(f.domains)})` : '';
    return {
      title: t('title', { cited }),
      where: ctx.answers ?? s,
      how: [t('how.open'), t('how.whose'), t('how.top')],
      doneWhen: t('doneWhen'),
    };
  },
  identify_content_gaps: (f, s, ctx) => {
    const { t } = ctx;
    // Pages with no prompt mapped to them (AC queue 1b): what Site Audit
    // found they leave unanswered.
    if (!s && f.tech) {
      return {
        title: t('pages.title'),
        where: f.tech.pages[0],
        how: [
          f.tech.issues.length ? t('pages.how.checks') : t('pages.how.audit'),
          t('pages.how.list'),
        ],
        doneWhen: t('pages.doneWhen'),
      };
    }
    if (!s) return null;
    return {
      title: f.page ? t('title.page') : t('title'),
      where: f.page ?? s,
      how: [t('how.ask'), f.page ? t('how.check.page') : t('how.check'), t('how.list')],
      doneWhen: t('doneWhen'),
    };
  },
  optimize_content: (f, s, ctx) => {
    const { t } = ctx;
    // Several pages and no prompt to answer on them (AC queue 2).
    if (!s && !f.page && f.tech) {
      return {
        title: t('pages.title'),
        where: f.tech.pages[0],
        how: [t('pages.how.first'), t('pageOnly.how.faq'), t('pages.how.others')],
        doneWhen: t('pages.doneWhen'),
      };
    }
    if (!s && !f.page) return null;
    if (!s) {
      return {
        title: t('pageOnly.title'),
        where: f.page,
        how: [
          t('pageOnly.how.open'),
          t('pageOnly.how.answer'),
          t('pageOnly.how.faq'),
          t('pageOnly.how.publish'),
        ],
        doneWhen: t('pageOnly.doneWhen'),
      };
    }
    const vs = f.competitor ? [t('how.compare')] : [];
    return {
      title: f.page ? t('title.page') : t('title'),
      where: f.page ?? s,
      how: [
        ctx.count > 1 ? t('how.answerEach') : t('how.answer'),
        t('how.faq'),
        ...vs,
        t('how.publish'),
      ],
      doneWhen: f.page ? t('doneWhen.page') : t('doneWhen'),
    };
  },
  refresh_content: (f, s, ctx) => {
    if (!f.page) return null;
    const { t } = ctx;
    return {
      title: s ? t('title.subject') : t('title'),
      where: f.page,
      how: [
        t('how.open'),
        t('how.facts'),
        s ? t('how.answer') : t('how.changes'),
        t('how.publish'),
      ],
      doneWhen: t('doneWhen'),
    };
  },
  create_content_brief: (f, s, ctx) => {
    if (!s && !f.work) return null;
    const { t } = ctx;
    const q = ctx.quote(f.prompt ?? f.topic ?? f.work);
    const path = !f.work ? ctx.newPage?.path : null;
    // The page's shape follows the play its prompts picked (playbooks.js).
    const structure = STRUCTURE_PLAYS.includes(f.assetType)
      ? t(`how.structure.${f.assetType}`)
      : null;
    return {
      title: f.work ? t('title.work') : path ? t('title.newPage') : t('title'),
      where: path ? ctx.newPageWhere : (s ?? f.work),
      why: !f.work ? ctx.newPageWhy : null,
      how: [
        structure,
        ctx.count > 1 ? t('how.headings') : t('how.prompt', { q }),
        t('how.questions'),
        f.competitor ? t('how.competitor') : t('how.beat'),
      ],
      doneWhen: t('doneWhen'),
    };
  },
  create_content_draft: (f, s, ctx) => {
    if (!s && !f.work) return null;
    const { t } = ctx;
    const q = ctx.quote(f.prompt ?? f.topic ?? f.work);
    const path = !f.work ? ctx.newPage?.path : null;
    // The proof a page needs follows the kind of site; neutral without one.
    const proof = f.site
      ? t(`how.proof.${PROOF_SITE_TYPES.includes(f.site.type) ? f.site.type : 'none'}`)
      : null;
    return {
      title: f.work ? t('title.work') : t('title'),
      where: path ? ctx.newPageWhere : (s ?? f.work),
      how: [
        t('how.brief'),
        ctx.count > 1 ? t('how.answerEach') : t('how.answer', { q }),
        proof,
        t('how.faq'),
      ],
      doneWhen: path
        ? t('doneWhen.newPage')
        : ctx.count > 1
          ? t('doneWhen.list')
          : t('doneWhen', { q }),
    };
  },
  strengthen_entity_content: (f, s, ctx) => {
    if (!s) return null;
    const { t } = ctx;
    return {
      title: t('title'),
      where: f.page ?? t('where'),
      how: [t('how.check'), t('how.same'), t('how.facts')],
      doneWhen: t('doneWhen'),
    };
  },
  add_internal_links: (f, s, ctx) => {
    const { t } = ctx;
    // A new page: linked from the closest page the site has (new-page.js).
    if (!f.page && ctx.newPage?.path && ctx.newPage.closest) {
      return {
        title: t('newPage.title'),
        where: ctx.newPage.closest,
        how: [t('newPage.how.open'), t('newPage.how.link')],
        doneWhen: t('newPage.doneWhen'),
      };
    }
    // The pages on the same subject to link from (work-context.js, F10).
    const from = f.tech?.linkFrom.length ? t('how.from') : null;
    if (!f.page && f.tech) {
      return {
        title: t('pages.title'),
        where: f.tech.linkFrom[0] ?? f.tech.pages[0],
        how: [from ?? t('pages.how.find'), t('pages.how.each'), t('how.link')],
        doneWhen: t('pages.doneWhen'),
      };
    }
    if (!f.page) return null;
    return {
      title: t('title'),
      where: f.page,
      how: [from ?? (s ? t('how.find.subject') : t('how.find')), t('how.link')],
      doneWhen: t('doneWhen'),
    };
  },
  publish_content: (f, s, ctx) => {
    if (!f.page && !f.work && !s) return null;
    const { t } = ctx;
    if (!f.page && !f.work && ctx.newPage?.path) {
      return {
        title: t('title.newPage'),
        where: ctx.newPage.path,
        how: [
          t('how.publish'),
          t('how.check'),
          ctx.count ? t('how.track', { n: ctx.count }) : null,
        ],
        doneWhen: t('doneWhen.newPage'),
      };
    }
    return {
      title: f.page ? t('title.page') : f.work ? t('title.work') : t('title'),
      where: f.page ?? s ?? f.work,
      how: [t('how.publish'), t('how.check')],
      doneWhen: f.page ? t('doneWhen.page') : t('doneWhen'),
    };
  },
  validate_ai_visibility: (f, s, ctx) => {
    if (!f.prompt) return null;
    const { t } = ctx;
    return {
      title: t('title'),
      where: ctx.answers,
      how: [t('how.open'), t('how.note')],
      doneWhen: t('doneWhen'),
    };
  },
  validate_competitive_gap: (f, s, ctx) => {
    if (!f.competitor) return null;
    const { t } = ctx;
    const { figure } = ctx.rival;
    if (!s) {
      return {
        title: t('title.rival'),
        where: t('where'),
        how: [t('how.wait'), figure ? t('how.compare', { figure }) : null],
        doneWhen: t('doneWhen.rival'),
      };
    }
    return {
      title: t('title'),
      where: ctx.answers,
      how: [t('how.open'), t('how.count'), figure ? t('how.compare', { figure }) : null],
      doneWhen: t('doneWhen'),
    };
  },
  validate_platform_visibility: (f, s, ctx) => {
    const platform = f.platforms[0];
    if (!platform) return null;
    const { t } = ctx;
    return {
      title: s ? t('title.subject') : t('title'),
      where: s ? t('where.subject') : platform,
      how: [
        t('how.open'),
        t('how.note'),
        ctx.place.figure ? t('how.compare', { figure: ctx.place.figure }) : null,
      ],
      doneWhen: s ? t('doneWhen.subject') : t('doneWhen'),
    };
  },
  validate_citations: (f, s, ctx) => {
    if (!f.page || !s) return null;
    const { t } = ctx;
    return {
      title: t('title'),
      where: ctx.answers,
      how: [t('how.open'), t('how.look')],
      doneWhen: t('doneWhen'),
    };
  },
  validate_mentions: (f, s, ctx) => {
    if (!f.prompt) return null;
    const { t } = ctx;
    return {
      title: t('title'),
      where: ctx.answers,
      how: [t('how.open'), t('how.note')],
      doneWhen: t('doneWhen'),
    };
  },
  measure_action_outcome: (f, s, ctx) => {
    if (!s) return null;
    const { t } = ctx;
    return {
      title: t('title'),
      where: s,
      how: [t('how.wait'), t('how.compare')],
      doneWhen: t('doneWhen'),
    };
  },
  analyze_prompt_gap: (f, s, ctx) => {
    if (!f.prompt) return null;
    const { t } = ctx;
    return {
      title: t('title'),
      where: ctx.answers,
      how: [t('how.open'), t('how.note')],
      doneWhen: t('doneWhen'),
    };
  },
  map_prompts_to_content: (f, s, ctx) => {
    if (!s) return null;
    const { t } = ctx;
    return {
      title: t('title'),
      where: f.page ?? s,
      how: [t('how.search'), t('how.pick')],
      doneWhen: t('doneWhen'),
    };
  },
  analyze_visibility_change: (f, s, ctx) => {
    if (!f.prompt) return null;
    const { t } = ctx;
    return {
      title: t('title'),
      where: ctx.answers,
      how: [t('how.compare'), t('how.note')],
      doneWhen: t('doneWhen'),
    };
  },
  analyze_mention_context: (f, s, ctx) => {
    if (!f.prompt) return null;
    const { t } = ctx;
    return {
      title: t('title'),
      where: ctx.answers,
      how: [t('how.open'), t('how.note')],
      doneWhen: t('doneWhen'),
    };
  },
  analyze_platform_gap: (f, s, ctx) => {
    const platform = f.platforms[0];
    if (!platform) return null;
    const { t } = ctx;
    return {
      title: s ? t('title.subject') : t('title'),
      where: s ? t('where.subject') : platform,
      how: [
        // What the platform measured, against the best one or last week (AC queue 6).
        ctx.place.figure,
        s ? t('how.open.subject') : t('how.open'),
        t('how.compare'),
        t('how.pages'),
      ],
      doneWhen: t('doneWhen'),
    };
  },
  identify_target_pages: (f, s, ctx) => {
    const { t } = ctx;
    // A page action, with no prompt or topic or several pages: the pages it
    // names (AC queue 1, 2).
    if (f.tech && (!s || f.tech.total > 1)) {
      return {
        title: t('pages.title'),
        where: f.tech.pages[0],
        how: [
          t('pages.how.open'),
          f.tech.ageDays !== null ? t('pages.how.age', { n: f.tech.ageDays }) : null,
          t('pages.how.drop'),
        ],
        doneWhen: t('pages.doneWhen'),
      };
    }
    if (!s) return null;
    return {
      title: f.page ? t('title.page') : t('title'),
      where: f.page ?? s,
      how: [t('how.open'), t('how.find')],
      doneWhen: t('doneWhen'),
    };
  },
  analyze_topic_gap: (f, s, ctx) => {
    if (!f.topic) return null;
    const { t } = ctx;
    return {
      title: t('title'),
      where: t('where'),
      how: [t('how.open'), t('how.cited'), t('how.mark')],
      doneWhen: t('doneWhen'),
    };
  },
  cluster_prompts: (f, s, ctx) => {
    if (ctx.count < 2) return null;
    const { t } = ctx;
    return {
      title: t('title'),
      where: s,
      how: [t('how.group'), t('how.heading')],
      doneWhen: t('doneWhen', { n: ctx.count }),
    };
  },
  identify_new_content_need: (f, s, ctx) => {
    if (!s) return null;
    const { t } = ctx;
    const closest = ctx.newPage?.closest;
    return {
      title: t('title'),
      where: closest ?? s,
      how: [closest ? t('how.closest') : t('how.search'), t('how.instead')],
      doneWhen: ctx.newPage?.path ? t('doneWhen.path') : t('doneWhen'),
    };
  },
  validate_topic_sov: (f, s, ctx) => {
    if (!f.topic) return null;
    const { t } = ctx;
    return {
      title: t('title'),
      where: t('where'),
      how: [t('how.wait'), t('how.compare')],
      doneWhen: t('doneWhen'),
    };
  },
  analyze_winning_pages: (f, s, ctx) => {
    if (!s) return null;
    const { t } = ctx;
    return {
      title: t('title'),
      where: s,
      how: [t('how.open'), t('how.note')],
      doneWhen: t('doneWhen'),
    };
  },

  // The competitor tasks (AC queue 3, 12-10): the competitor, the sources
  // cited in the answers it wins, and the brand's page for its prompt.
  analyze_competitor_citations: (f, s, ctx) => {
    if (!f.competitor) return null;
    const { t } = ctx;
    const { figure, sources } = ctx.rival;
    return {
      title: t('title'),
      where: t('where'),
      how: [
        figure && f.rival?.figure?.kind === 'cited' ? figure : null,
        sources,
        f.prompt ? t('how.open') : t('how.openRival'),
        t('how.note'),
      ],
      doneWhen: t('doneWhen'),
    };
  },
  identify_citation_gaps: (f, s, ctx) => {
    const { t } = ctx;
    // A third-party source action (AC queue 4): its pages AI cites without naming you.
    if (f.source) {
      return {
        title: t('site.title'),
        where: f.source.pages[0]?.url ?? `https://${f.source.domain}`,
        how: [ctx.source.pages, t('site.how.each')],
        doneWhen: t('site.doneWhen'),
      };
    }
    if (!f.competitor) return null;
    const named = list(f.rival?.sources).length > 0;
    return {
      title: named ? t('title.sources') : t('title'),
      where: named ? `https://${f.rival.sources[0].domain}` : t('where'),
      how: [t('how.each'), t('how.missing')],
      doneWhen: t('doneWhen'),
    };
  },
  identify_target_sources: (f, s, ctx) => {
    const { t } = ctx;
    // A third-party source action's sites (AC queue 4): its first, then the others.
    if (f.source && f.source.others.length) {
      return {
        title: t('site.title'),
        where: `https://${f.source.domain}`,
        how: [ctx.source.figure, t('how.others', { others: ctx.and(f.source.others) })],
        doneWhen: t('doneWhen'),
      };
    }
    const sources = list(f.rival?.sources);
    if (!f.competitor || sources.length === 0) return null;
    const [top, ...others] = sources;
    return {
      title: t('title'),
      where: `https://${top.domain}`,
      how: [
        top.answers !== null && top.read !== null
          ? t('how.first', { n: top.answers, read: top.read })
          : t('how.firstAny'),
        others.length ? t('how.others', { others: ctx.and(others.map((o) => o.domain)) }) : null,
        t('how.kind'),
      ],
      doneWhen: t('doneWhen'),
    };
  },
  strengthen_reference_asset: (f, s, ctx) => {
    if (!s) return null;
    const { t } = ctx;
    const cite = f.competitor && list(f.rival?.sources).length > 0;
    let facts = t('how.facts');
    if (f.source) facts = t('how.site');
    else if (cite) facts = t('how.sources');
    return {
      title: f.page ? t('title.page') : t('title'),
      where: f.page ?? s,
      how: [facts, t('how.public')],
      doneWhen: f.page ? t('doneWhen.page') : t('doneWhen'),
    };
  },

  // The country and paid overlap tasks (AC queue 6, 12-10): the region
  // against the best one, and the costliest prompt's Google Ads spend.
  analyze_country_gap: (f, s, ctx) => {
    if (f.place?.kind !== 'country') return null;
    const { t } = ctx;
    return {
      title: t('title'),
      where: ctx.answers ?? t('where'),
      how: [
        ctx.place.figure,
        f.prompt ? t('how.prompts') : null,
        f.place.best ? t('how.compare') : t('how.cited'),
        t('how.local'),
      ],
      doneWhen: t('doneWhen'),
    };
  },
  validate_country_visibility: (f, s, ctx) => {
    if (f.place?.kind !== 'country') return null;
    const { t } = ctx;
    const { figure } = ctx.place;
    return {
      title: t('title'),
      where: ctx.answers ?? t('where'),
      how: [t('how.wait'), figure ? t('how.compare', { figure }) : null],
      doneWhen: f.place.now !== null ? t('doneWhen.more') : t('doneWhen'),
    };
  },
  // The sold-out products AI recommends, each with what to link to (#4233).
  link_in_stock_products: (f, s, ctx) => {
    if (!f.soldOut) return null;
    const { t } = ctx;
    return {
      title: t('title'),
      where: f.soldOut.first ?? t('where'),
      how: [...ctx.soldOut, t('how.back')],
      doneWhen: t('doneWhen'),
    };
  },
  review_paid_overlap: (f, s, ctx) => {
    if (!f.paid) return null;
    const { t } = ctx;
    const { figure, clicks, terms } = ctx.paid;
    return {
      title: t('title'),
      where: t('where'),
      how: [figure, clicks, terms, t('how.check'), t('how.decide')],
      doneWhen: t('doneWhen'),
    };
  },

  // The products AI shows at another price than the catalog's (#4232).
  check_product_prices: (f, s, ctx) => {
    if (!f.prices) return null;
    const { t } = ctx;
    return {
      title: t('title'),
      where: f.prices.first ?? t('where'),
      how: [...ctx.prices, t('how.page'), t('how.feed')],
      doneWhen: t('doneWhen'),
    };
  },

  // The search tasks (AC queue 5, 12-10): the queries by name, what Search
  // Console measured on them or how many prompts' answers ran them, and the
  // prompts they match.
  analyze_gsc_demand: (f, s, ctx) => {
    if (f.search?.origin !== 'gsc') return null;
    const { t } = ctx;
    const { figure, position, decline, prompt, others } = ctx.search;
    return {
      title: t('title'),
      where: t('where'),
      how: [figure, decline, position, prompt, others],
      doneWhen: t('doneWhen'),
    };
  },
  analyze_gsc_ctr: (f, s, ctx) => {
    if (f.search?.origin !== 'gsc') return null;
    const { t } = ctx;
    const { figure, ctr, position } = ctx.search;
    return {
      title: t('title'),
      where: t('where'),
      how: [ctr ?? figure, position, t('how.search'), t('how.compare')],
      doneWhen: t('doneWhen'),
    };
  },
  map_queries_to_prompts: (f, s, ctx) => {
    if (f.search?.origin !== 'gsc') return null;
    const { t } = ctx;
    const rest = f.search.total - f.search.queries.length;
    return {
      title: t('title'),
      where: t('where'),
      how: [
        ...f.search.queries.map((row) =>
          row.prompt
            ? t('how.match', { query: ctx.quote(row.query), prompt: ctx.quote(row.prompt) })
            : t('how.none', { query: ctx.quote(row.query) }),
        ),
        rest > 0 ? t('how.rest', { n: rest }) : null,
      ],
      doneWhen: t('doneWhen'),
    };
  },
  validate_gsc: (f, s, ctx) => {
    if (f.search?.origin !== 'gsc') return null;
    const { t } = ctx;
    const { figure } = ctx.search;
    const [first] = f.search.queries;
    let doneWhen = t('doneWhen');
    if (f.search.kind === 'gsc_decline' && first.prevClicks) {
      doneWhen = t('doneWhen.back', { n: first.prevClicks });
    } else if (f.search.kind === 'gsc_low_ctr' && first.ctr !== null) {
      doneWhen = t('doneWhen.ctr');
    }
    return {
      title: t('title'),
      where: t('where'),
      how: [t('how.wait'), figure ? t('how.compare', { figure }) : null],
      doneWhen,
    };
  },
  analyze_fanout_gap: (f, s, ctx) => {
    if (f.search?.origin !== 'fanout') return null;
    const { t } = ctx;
    const { figure, rival, others } = ctx.search;
    return {
      title: t('title'),
      where: ctx.answers ?? t('where'),
      how: [figure, rival, f.prompt ? t('how.prompts') : null, t('how.pages'), others],
      doneWhen: t('doneWhen'),
    };
  },

  // The third-party source tasks (AC queue 4, 12-10): the site, its role,
  // how many answers cite it and name the brand, and its cited pages. Never
  // a contact's details: requests go through the site's own pages.
  analyze_third_party_sources: (f, s, ctx) => {
    if (!f.source) return null;
    const { t } = ctx;
    const { figure, rival, pages } = ctx.source;
    return {
      title: t('title'),
      where: f.source.pages[0]?.url ?? `https://${f.source.domain}`,
      how: [
        figure,
        rival,
        pages,
        f.prompt ? t('how.prompts') : t('how.read'),
        f.source.total > 1 ? t('how.others', { n: f.source.total - 1 }) : null,
      ],
      doneWhen: t('doneWhen'),
    };
  },
  identify_inclusion_path: (f, s, ctx) => {
    if (!f.source) return null;
    const { t } = ctx;
    return {
      title: t('title'),
      where: `https://${f.source.domain}`,
      how: [t(`how.role.${f.source.role ?? 'any'}`), t('how.rules')],
      doneWhen: t('doneWhen'),
    };
  },
  prepare_contribution: (f, s, ctx) => {
    if (!f.source) return null;
    const { t } = ctx;
    return {
      title: t('title'),
      where: f.source.pages[0]?.url ?? `https://${f.source.domain}`,
      how: [
        t(`how.role.${f.source.role ?? 'any'}`),
        f.prompt ? t('how.prompt') : null,
        f.page ? t('how.page') : null,
      ],
      doneWhen: t('doneWhen'),
    };
  },
  prepare_outreach: (f, s, ctx) => {
    if (!f.source) return null;
    const { t } = ctx;
    return {
      title: t('title'),
      where: `https://${f.source.domain}`,
      how: [t('how.what'), f.source.pages[0] ? t('how.page') : null, t('how.channel')],
      doneWhen: t('doneWhen'),
    };
  },
  execute_outreach: (f, s, ctx) => {
    if (!f.source) return null;
    const { t } = ctx;
    return {
      title: t('title'),
      where: `https://${f.source.domain}`,
      how: [t('how.channel'), t('how.note')],
      doneWhen: t('doneWhen'),
    };
  },
  track_third_party_status: (f, s, ctx) => {
    if (!f.source) return null;
    const { t } = ctx;
    return {
      title: t('title'),
      where: `https://${f.source.domain}`,
      how: [t('how.wait'), t('how.note')],
      doneWhen: t('doneWhen'),
    };
  },
  validate_third_party_presence: (f, s, ctx) => {
    if (!f.source) return null;
    const { t } = ctx;
    const { figure } = ctx.source;
    return {
      title: t('title'),
      where: t('where'),
      how: [t('how.wait'), figure ? t('how.compare', { figure }) : null],
      doneWhen: t('doneWhen'),
    };
  },
  validate_third_party_citation: (f, s, ctx) => {
    if (!f.source) return null;
    const { t } = ctx;
    const { figure } = ctx.source;
    const before = f.source.withBrand;
    return {
      title: t('title'),
      where: t('where'),
      how: [t('how.wait'), figure ? t('how.compare', { figure }) : null],
      doneWhen: before ? t('doneWhen.more', { n: before }) : t('doneWhen'),
    };
  },

  // The technical and Site Audit tasks (AC queue 1, 12-10): the pages by
  // path, and what the audit or the nightly checks found on them.
  analyze_site_audit: (f, s, ctx) => {
    if (!f.tech) return null;
    const { t } = ctx;
    return {
      title: t('title'),
      where: t('where'),
      how: [t('how.open'), f.tech.issues.length ? t('how.checks') : t('how.list')],
      doneWhen: t('doneWhen'),
    };
  },
  prioritize_targets: (f, s, ctx) => {
    const { t } = ctx;
    // A search action's queries (AC queue 5): the first, then the others.
    if (!f.tech && f.search && f.search.total > 1) {
      return {
        title: t('search.title'),
        where:
          f.search.origin === 'gsc' ? t('search.where') : (ctx.answers ?? t('search.where.fanout')),
        how: [ctx.search.figure, ctx.search.others],
        doneWhen: t('search.doneWhen'),
      };
    }
    // A competitor's prompts (AC queue 3): the one it leads most on first.
    if (!f.tech && f.rival?.lead && f.rival.leads > 1) {
      return {
        title: t('rival.title'),
        where: t('rival.where'),
        how: [ctx.rival.lead, t('rival.how.others', { n: f.rival.leads - 1 })],
        doneWhen: t('rival.doneWhen'),
      };
    }
    if (!f.tech || f.tech.total < 2) return null;
    return {
      title: t('pages.title'),
      where: f.tech.pages[0],
      how: [t('pages.how.visits'), t('pages.how.checks')],
      doneWhen: t('pages.doneWhen'),
    };
  },
  fix_technical_issue: (f, s, ctx) => {
    if (!f.tech) return null;
    const { t } = ctx;
    return {
      title: t('title'),
      where: f.tech.pages[0],
      how: [f.tech.issues.length ? t('how.checks') : t('how.each'), t('how.live')],
      doneWhen: t('doneWhen'),
    };
  },
  fix_crawler_access: (f, s, ctx) => {
    if (!f.tech) return null;
    const { t } = ctx;
    const robots = robotsTxtOf(f.tech.pages[0]);
    const bots = f.tech.bots.length > 0;
    return {
      title: bots ? t('title.bots') : t('title'),
      where: robots ?? f.tech.pages[0],
      how: [
        bots && robots ? t('how.robots') : null,
        !bots && robots ? t('how.robotsAny') : null,
        f.tech.firewall.length ? t('how.firewall') : null,
        t('how.check'),
      ],
      doneWhen: bots ? t('doneWhen.bots') : t('doneWhen'),
    };
  },
  fix_structured_data: (f, s, ctx) => {
    if (!f.tech) return null;
    const { t } = ctx;
    return {
      title: t('title'),
      where: f.tech.pages[0],
      how: [
        f.tech.types.length ? t('how.types') : t('how.add'),
        f.tech.issues.length ? t('how.checks') : null,
        t('how.test'),
      ],
      doneWhen: t('doneWhen'),
    };
  },
  fix_canonical: (f, s, ctx) => {
    if (!f.tech) return null;
    const { t } = ctx;
    const found = f.tech.canonical;
    // The first page with a problem, by what its tag does wrong.
    const on = found ? { first: pageName(found.url), firstUrl: found.url } : {};
    const needs = { other_host: 'canonical', noindex: 'canonical', not_found: 'canonical' };
    let first = null;
    if (found?.issue === 'redirect') {
      first = found.to ? t('how.redirect.to', { ...on, to: found.to }) : t('how.redirect', on);
    } else if (found?.issue === 'error_status') {
      first = found.canonical ? t('how.error_status', { ...on, canonical: found.canonical }) : null;
    } else if (found && ['missing', 'invalid'].includes(found.issue)) {
      first = t(`how.${found.issue}`, on);
    } else if (found && needs[found.issue] && found.canonical) {
      first = t(`how.${found.issue}`, { ...on, canonical: found.canonical });
    }
    return {
      title: t('title'),
      where: found?.url ?? f.tech.pages[0],
      how: [first ?? t('how.point', on), f.tech.total > 1 ? t('how.others') : null],
      doneWhen: t('doneWhen'),
    };
  },
  fix_broken_target: (f, s, ctx) => {
    if (!f.tech) return null;
    const { t } = ctx;
    const found = f.tech.broken;
    const on = found ? { first: pageName(found.url) } : {};
    return {
      title: t('title'),
      where: found?.url ?? f.tech.pages[0],
      how: [
        found?.status ? t('how.status', { ...on, status: found.status }) : null,
        found?.redirectTo
          ? t('how.redirect', { ...on, redirect: found.redirectTo })
          : t('how.restore', on),
        f.tech.total > 1 ? t('how.others') : null,
      ],
      doneWhen: t('doneWhen'),
    };
  },
  analyze_entity_signals: (f, s, ctx) => {
    if (!f.tech) return null;
    const { t } = ctx;
    return {
      title: t('title'),
      where: f.tech.pages[0],
      how: [t('how.open'), t('how.compare'), t('how.note')],
      doneWhen: t('doneWhen'),
    };
  },
  analyze_internal_links: (f, s, ctx) => {
    if (!f.tech) return null;
    const { t } = ctx;
    return {
      title: t('title'),
      where: f.tech.pages[0],
      how: [
        f.tech.links !== null ? t('how.count', { n: f.tech.links }) : null,
        f.tech.linkFrom.length ? t('how.from') : t('how.find'),
      ],
      doneWhen: t('doneWhen'),
    };
  },
  validate_technical_fix: (f, s, ctx) => {
    if (!f.tech) return null;
    const { t } = ctx;
    return {
      title: t('title'),
      where: t('where'),
      how: [t('how.wait'), f.tech.issues.length ? t('how.checks') : null],
      doneWhen: t('doneWhen'),
    };
  },

  // The AI traffic tasks (AC queue 2, 12-10): the pages, their AI visits and
  // platforms, and what those visitors do, from the traffic signals.
  analyze_ai_traffic: (f, s, ctx) => {
    if (!f.tech || !f.traffic) return null;
    const { t } = ctx;
    const visits = f.traffic.visits;
    const trend =
      visits?.now === null || visits?.now === undefined
        ? null
        : visits.before !== null && visits.before > visits.now
          ? t('how.fell')
          : visits.before !== null && visits.before < visits.now
            ? t('how.rose')
            : t('how.visits', { n: visits.now });
    return {
      title: t('title'),
      where: t('where'),
      how: [
        trend,
        f.traffic.platforms.length ? t('how.sources') : null,
        f.tech.total > 1 ? t('how.others') : null,
      ],
      doneWhen: t('doneWhen'),
    };
  },
  analyze_ga4_outcomes: (f, s, ctx) => {
    if (!f.tech || !f.traffic) return null;
    const { t } = ctx;
    const { engaged, siteEngaged, keyEvents, keyRate, siteKeyRate } = f.traffic;
    return {
      title: t('title'),
      where: t('where'),
      how: [
        engaged !== null && siteEngaged !== null ? t('how.engaged') : null,
        keyEvents !== null && keyRate !== null && siteKeyRate !== null
          ? t('how.key', { n: keyEvents })
          : null,
        t('how.path'),
      ],
      doneWhen: t('doneWhen'),
    };
  },
  improve_cta_path: (f, s, ctx) => {
    if (!f.tech || !f.traffic) return null;
    const { t } = ctx;
    const { keyRate, siteKeyRate } = f.traffic;
    return {
      title: t('title'),
      where: f.tech.pages[0],
      how: [
        t('how.top'),
        keyRate !== null && siteKeyRate !== null && keyRate < siteKeyRate ? t('how.rate') : null,
        f.tech.total > 1 ? t('how.others') : null,
      ],
      doneWhen: t('doneWhen'),
    };
  },
  validate_ai_traffic: (f, s, ctx) => {
    if (!f.tech || !f.traffic) return null;
    const { t } = ctx;
    const now = f.traffic.visits?.now;
    return {
      title: t('title'),
      where: t('where'),
      how: [now !== null && now !== undefined ? t('how.compare', { n: now }) : null, t('how.wait')],
      doneWhen: t('doneWhen'),
    };
  },
  validate_ga4: (f, s, ctx) => {
    if (!f.tech || !f.traffic) return null;
    const { t } = ctx;
    const { keyEvents } = f.traffic;
    return {
      title: t('title'),
      where: t('where'),
      how: [keyEvents !== null ? t('how.compare', { n: keyEvents }) : null, t('how.wait')],
      doneWhen: t('doneWhen'),
    };
  },
  review_link_plan: (f, s, ctx) => {
    const link = f.traffic?.links[0];
    if (!link) return null;
    const { t } = ctx;
    const reasons = ['sells', 'converts', 'sales_page', 'new_page'];
    return {
      title: t('title'),
      where: link.from,
      how: [
        t('how.pair'),
        link.anchor ? t('how.anchor') : null,
        reasons.includes(link.reason) ? t(`how.reason.${link.reason}`) : null,
        f.traffic.links.length > 1 ? t('how.others', { n: f.traffic.links.length - 1 }) : null,
      ],
      doneWhen: t('doneWhen'),
    };
  },
};

/** The tasks this module can make concrete, for the tests. */
export const CONCRETE_TASKS = Object.freeze(Object.keys(BUILDERS));

/** The plays whose page has a shape of its own (playbooks.js), for a brief's first step. */
export const STRUCTURE_PLAYS = Object.freeze([
  'comparison',
  'best_of',
  'guide',
  'definition',
  'buying_guide',
]);

/** The kinds of site a draft's proof step follows; any other, or none, reads neutral. */
export const PROOF_SITE_TYPES = Object.freeze(['ecommerce', 'b2b', 'b2c', 'app']);

/** Sentences one after another: a space between them, none after a CJK full stop. */
function sentences(parts) {
  return parts
    .filter(Boolean)
    .reduce(
      (text, part) => (!text ? part : /[。！？]$/.test(text) ? text + part : `${text} ${part}`),
      '',
    );
}

/** Each action's new page, per language: worked out once for all its tasks. */
const NEW_PAGES = new WeakMap();

function newPageFor(facts, prompts, words, locale) {
  if (!facts.site?.writesPage) return null;
  const byLanguage = NEW_PAGES.get(facts) ?? new Map();
  NEW_PAGES.set(facts, byLanguage);
  if (!byLanguage.has(locale)) {
    byLanguage.set(
      locale,
      suggestNewPage({
        siteType: facts.site.type,
        assetType: facts.assetType,
        topic: facts.topic,
        prompts,
        pages: facts.site.pages,
        folders: foldersFor(words),
      }),
    );
  }
  return byLanguage.get(locale);
}

/** Each folder kind's name in the language, as an address writes it (new-page.js). */
function foldersFor(words) {
  const kinds = ['guides', 'compare', 'glossary', 'help', 'resources'];
  return Object.fromEntries(
    kinds.map((kind) => [kind, slugOf(words.t(`path.${kind}`)) || slugOf(COPY.en[`path.${kind}`])]),
  );
}

/**
 * A search action's lines, written once for every task that shows them: its
 * first query's figures (Search Console's impressions, clicks, position,
 * click rate and last week's clicks, or how many prompts' answers ran a
 * fan-out search), the competitor named there, and the prompts its queries
 * match. Fills `values` with the first query (`query`), the others
 * (`queries`, "“b”, “c” and 4 more"), its prompt (`queryPrompt`), its click
 * rate in percent (`ctr`) and last week's clicks (`clicksBefore`).
 */
function searchLines(search, values, words, locale) {
  const none = {
    figure: null,
    position: null,
    ctr: null,
    decline: null,
    prompt: null,
    rival: null,
    others: null,
  };
  if (!search) return none;
  const digits = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
  const [first, ...rest] = search.queries;
  values.query = words.quote(first.query);
  values.queryPrompt = first.prompt ? words.quote(first.prompt) : null;
  const restQuoted = rest.map((row) => words.quote(row.query));
  const restMore = search.total - search.queries.length;
  values.queries = null;
  if (restQuoted.length && restMore > 0) {
    values.queries = words.t('queries.more', {
      list: restQuoted.join(words.t('list.separator')),
      n: restMore,
    });
  } else if (restQuoted.length) values.queries = words.and(restQuoted);
  let others = null;
  if (values.queries) others = words.t('search.others', { queries: values.queries });
  else if (search.total > 1) others = words.t('search.others.count', { n: search.total - 1 });

  if (search.origin === 'fanout') {
    const rival = search.rival;
    return {
      ...none,
      figure:
        first.prompts !== null
          ? words.t('search.figure.fanout', { query: values.query, n: first.prompts })
          : null,
      rival:
        rival && rival.answers !== null && rival.read !== null
          ? words.t('search.rival', {
              query: values.query,
              competitor: rival.name,
              n: rival.answers,
              read: rival.read,
            })
          : null,
      others,
    };
  }
  const pct = (rate) => digits.format(Math.round(rate * 1000) / 10);
  values.ctr = first.ctr !== null ? pct(first.ctr) : null;
  values.clicksBefore = first.prevClicks !== null ? digits.format(first.prevClicks) : null;
  return {
    figure:
      first.impressions !== null && first.clicks !== null
        ? words.t('search.figure.gsc', {
            query: values.query,
            n: first.clicks,
            impressions: digits.format(first.impressions),
            clicks: digits.format(first.clicks),
          })
        : null,
    position:
      first.position !== null
        ? words.t('search.position', { position: digits.format(first.position) })
        : null,
    ctr:
      first.ctr !== null && first.expectedCtr !== null
        ? words.t('search.ctr', { ctr: pct(first.ctr), expected: pct(first.expectedCtr) })
        : null,
    decline:
      search.kind === 'gsc_decline' && first.prevClicks !== null && first.clicks !== null
        ? words.t('search.decline', {
            n: first.clicks,
            before: digits.format(first.prevClicks),
            now: digits.format(first.clicks),
          })
        : null,
    prompt: values.queryPrompt ? words.t('search.prompt', { prompt: values.queryPrompt }) : null,
    rival: null,
    others,
  };
}

/**
 * A country or platform action's figure, written once for every task that
 * shows it: "You're named in 12% of AI answers in Germany, against 48% in
 * France". Fills `values` with the region's and the best region's names
 * (`region`, `bestRegion`) or the best platform's (`bestPlatform`), and the
 * rate now (`rateNow`).
 */
function placeLines(place, values, words, locale) {
  if (!place) return { figure: null };
  const digits = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
  const now = place.now !== null ? digits.format(place.now) : null;
  const before = place.before !== null ? digits.format(place.before) : null;
  values.rateNow = now;
  let figure = null;
  if (place.kind === 'country') {
    values.region = regionName(place.place, locale);
    values.bestRegion = place.best ? regionName(place.best, locale) : null;
    if (now !== null && before !== null && values.bestRegion) {
      figure = words.t('place.country', {
        region: values.region,
        best: values.bestRegion,
        now,
        before,
      });
    }
  } else {
    const platform = platformLabel(place.place);
    values.bestPlatform = place.best ? platformLabel(place.best) : null;
    if (now !== null && before !== null) {
      if (place.kind === 'platformFall') {
        figure = words.t('place.platformFall', { platform, now, before });
      } else if (values.bestPlatform) {
        figure = words.t('place.platformGap', {
          platform,
          best: values.bestPlatform,
          now,
          before,
        });
      }
    }
  }
  return { figure };
}

/**
 * A sold-out products action's lines (#4233): each product, the AI answers
 * that showed it and the products in stock to link to. Fills `values` with
 * the products by name (`products`).
 */
function soldOutLines(soldOut, values, words, locale) {
  if (!soldOut) return [];
  const digits = new Intl.NumberFormat(locale);
  const names = soldOut.products.map((product) => words.quote(product.title));
  const rest = soldOut.total - names.length;
  values.products =
    rest > 0
      ? words.t('prompts.more', { list: names.join(words.t('list.separator')), n: rest })
      : words.and(names);
  return soldOut.products
    .filter((product) => product.answers !== null)
    .map((product) =>
      words.t(`link_in_stock_products.how.${product.links.length ? 'link' : 'product'}`, {
        product: words.quote(product.title),
        n: digits.format(product.answers),
        links: words.and(product.links.map(words.quote)),
      }),
    );
}

/**
 * A paid overlap action's lines: its costliest prompt's Google Ads spend in
 * the last 30 days against the 30 before, in its currency, its clicks and
 * its search terms. Fills `values` with the prompt (`paidPrompt`).
 */
function paidLines(paid, values, words, locale) {
  const none = { figure: null, clicks: null, terms: null };
  if (!paid) return none;
  values.paidPrompt = words.quote(paid.prompt);
  let money;
  try {
    money = new Intl.NumberFormat(
      locale,
      paid.currency
        ? { style: 'currency', currency: paid.currency, maximumFractionDigits: 0 }
        : { maximumFractionDigits: 0 },
    );
  } catch {
    money = new Intl.NumberFormat(locale, { maximumFractionDigits: 0 });
  }
  return {
    figure:
      paid.spend !== null
        ? words.t('paid.figure', {
            before: money.format(paid.before),
            now: money.format(paid.spend),
          })
        : null,
    clicks: paid.clicks !== null ? words.t('paid.clicks', { n: paid.clicks }) : null,
    terms: paid.terms.length
      ? words.t('paid.terms', { terms: words.and(paid.terms.map(words.quote)) })
      : null,
  };
}

/**
 * An answer price action's lines (#4232): each product's price in AI answers
 * beside the catalog's, in its currency. Fills `values` with the products by
 * name (`products`).
 */
function priceLines(prices, values, words, locale) {
  if (!prices) return [];
  const names = prices.products.map((product) => words.quote(product.title));
  const rest = prices.total - names.length;
  values.products =
    rest > 0
      ? words.t('prompts.more', { list: names.join(words.t('list.separator')), n: rest })
      : words.and(names);
  const priced = prices.products.filter((product) => product.shown !== null);
  return priced.map((product) => {
    const price = (amount) => {
      try {
        return new Intl.NumberFormat(locale, {
          style: 'currency',
          currency: product.currency,
        }).format(amount);
      } catch {
        return `${new Intl.NumberFormat(locale).format(amount)} ${product.currency}`.trim();
      }
    };
    return words.t('check_product_prices.how.product', {
      product: words.quote(product.title),
      shown: price(product.shown),
      price: price(product.catalog),
    });
  });
}

/** A third-party page as a step names it: its site and path, no scheme. */
const sitePageName = (url) =>
  str(url)
    .replace(/^https?:\/\/(www\.)?/i, '')
    .replace(/\/$/, '');

/**
 * A third-party source action's lines, written once for every task that
 * shows them: how many answers to the brand's prompts cite the site and how
 * many name the brand, the competitor named there most, and its cited pages.
 * Fills `values` with the site (`site`) and its first page (`sitePage`).
 */
function sourceLines(source, values, words) {
  const none = { figure: null, rival: null, pages: null };
  if (!source) return none;
  values.site = source.domain;
  values.sitePage = source.pages[0] ? sitePageName(source.pages[0].url) : null;
  let figure = null;
  if (source.answers !== null) {
    const n = source.answers;
    if (source.kind === 'absent') {
      figure = words.t('source.figure.absent', { site: source.domain, n });
    } else if (source.kind === 'rival') {
      figure =
        source.rivalOnly !== null
          ? words.t('source.figure.rival', { site: source.domain, n, rivalOnly: source.rivalOnly })
          : words.t('source.figure.absent', { site: source.domain, n });
    } else if (source.withBrand !== null) {
      figure = words.t('source.figure.rare', {
        site: source.domain,
        n,
        withBrand: source.withBrand,
      });
    }
  }
  const rival = source.rival;
  return {
    figure,
    rival:
      rival && rival.answers !== null && rival.read !== null
        ? words.t('source.rival', {
            site: source.domain,
            competitor: rival.name,
            n: rival.answers,
            read: rival.read,
          })
        : null,
    pages: source.pages.length
      ? words.t('source.pages', {
          n: source.pages.length,
          sitePages: words.and(source.pages.map((page) => sitePageName(page.url))),
        })
      : null,
  };
}

/**
 * A competitor action's lines, written once for every task that shows them:
 * how far ahead the competitor is, the prompt it leads most on, the sources
 * behind its wins and what happened to its pages. Each null without its
 * facts. Fills `values` with the competitor's lead prompt and sources.
 */
function rivalLines(rival, values, words, locale) {
  const none = { figure: null, lead: null, sources: null, cited: null, changed: null };
  if (!rival) return none;
  const digits = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
  const fmt = (n) => (n === null || n === undefined ? null : digits.format(n));
  const dayOf = (day) => {
    const date = new Date(`${day}T00:00:00Z`);
    return Number.isNaN(date.getTime())
      ? day
      : new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(
          date,
        );
  };
  const competitor = values.competitor ?? rival.name;
  const domains = rival.sources.map((source) => source.domain);
  values.source = domains[0] ?? null;
  values.sources = words.and(domains);

  const figure = rival.figure;
  let figureLine = null;
  if (figure?.kind === 'mentions' || figure?.kind === 'cited') {
    figureLine = words.t(`rival.figure.${figure.kind}`, {
      competitor,
      n: figure.them,
      them: fmt(figure.them),
      you: fmt(figure.you),
    });
  } else if (figure?.kind === 'rose' || figure?.kind === 'surge') {
    figureLine = words.t(`rival.figure.${figure.kind}`, {
      competitor,
      n: figure.now,
      before: fmt(figure.before),
      now: fmt(figure.now),
    });
  } else if (figure?.kind === 'crossed') {
    figureLine = words.t('rival.figure.crossed', {
      competitor,
      them: fmt(figure.them),
      you: fmt(figure.you),
    });
  }

  const lead = rival.lead;
  if (lead) values.leadQ = words.quote(lead.prompt);
  const leadLine =
    lead && lead.them !== null
      ? words.t(lead.you === null ? 'rival.lead.absent' : 'rival.lead', {
          competitor,
          leadQ: values.leadQ,
          leadOn: lead.platform ? words.t('on', { platforms: lead.platform }) : '',
          them: fmt(lead.them),
          you: fmt(lead.you),
        })
      : null;

  const changed = rival.changed;
  return {
    figure: figureLine,
    lead: leadLine,
    sources: domains.length
      ? words.t('rival.sources', { competitor, sources: values.sources, n: domains.length })
      : null,
    cited: rival.cited
      ? words.t('rival.cited', {
          competitor,
          rivalPage: pageName(rival.cited.url),
          day: dayOf(rival.cited.day),
        })
      : null,
    changed: changed
      ? words.t(changed.gained.length ? 'rival.changed.checks' : 'rival.changed', {
          competitor,
          rivalPage: pageName(changed.url),
          day: dayOf(changed.day),
          checks: words.and(changed.gained),
        })
      : null,
  };
}

/**
 * One library task, concrete: `{ title, where, how, doneWhen }`, or null
 * when the action names nothing it can be about. Written in `language`, the
 * brand's (`brands.language`); English for none or one the app lacks.
 */
export function concreteTask(taskKey, facts, language = 'en') {
  const build = BUILDERS[taskKey];
  if (!build || !facts) return null;
  const locale = taskLocale(language);
  const words = wordsFor(locale);
  const subject = subjectOf(facts, words);
  const platforms = facts.platforms.slice(0, 2);
  const on = platforms.length ? words.t('on', { platforms: words.and(platforms) }) : '';
  const q = facts.prompt || facts.topic ? words.quote(facts.prompt ?? facts.topic) : null;
  const values = {
    subject,
    q,
    on,
    engines: platforms.length ? words.and(platforms) : words.t('engines.any'),
    competitor: facts.competitor,
    platform: facts.platforms[0],
    page: facts.page ? pageName(facts.page) : null,
    url: facts.page,
    work: facts.work ? words.quote(facts.work) : null,
  };
  // The prompts by name, the first few, and how many more: "“a”, “b” and “c” and 4 more".
  const prompts = Array.isArray(facts.prompts) ? facts.prompts : facts.prompt ? [facts.prompt] : [];
  const quoted = prompts.slice(0, LISTED_PROMPTS).map(words.quote);
  const rest = prompts.length - LISTED_PROMPTS;
  values.list =
    rest > 0
      ? words.t('prompts.more', { list: quoted.join(words.t('list.separator')), n: rest })
      : words.and(quoted) || q;
  values.topic = facts.topic ? words.quote(facts.topic) : q;

  // A page action's pages by path, the first few and how many more, and
  // what was found on them (AC queue 1): "/pricing, /guides/crm and 4 more".
  const tech = facts.tech ?? null;
  if (tech) {
    const shown = tech.pages.slice(0, LISTED_PAGES).map(pageName);
    const restPages = tech.total - shown.length;
    values.pages =
      restPages > 0
        ? words.t('pages.more', { list: shown.join(words.t('list.separator')), n: restPages })
        : words.and(shown);
    values.first = pageName(tech.pages[0]);
    values.firstUrl = tech.pages[0];
    values.robots = robotsTxtOf(tech.pages[0]);
    values.checks = words.and(tech.issues.slice(0, 3));
    values.bots = words.and(tech.bots);
    values.firewall = words.and(tech.firewall);
    values.types = words.and(tech.types.slice(0, 4));
    values.from = words.and(tech.linkFrom.map(pageName));
  }

  // An AI traffic action's figures (AC queue 2): shares as percentages, key
  // events per 100 AI visits, in the locale's digits.
  const traffic = facts.traffic ?? null;
  if (traffic) {
    const digits = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
    const per100 = (rate) => (rate === null ? null : digits.format(Math.round(rate * 1000) / 10));
    values.now = traffic.visits?.now ?? null;
    values.before = traffic.visits?.before ?? null;
    values.sources = words.and(traffic.platforms);
    values.engaged = per100(traffic.engaged);
    values.siteEngaged = per100(traffic.siteEngaged);
    values.keyRate = per100(traffic.keyRate);
    values.siteKeyRate = per100(traffic.siteKeyRate);
    const link = traffic.links[0];
    if (link) {
      values.linkSource = pageName(link.from);
      values.linkTarget = pageName(link.to);
      values.anchor = link.anchor ? words.quote(link.anchor) : null;
    }
  }

  // A competitor action's figures, lead, sources and page events (AC queue 3).
  const rival = rivalLines(facts.rival, values, words, locale);
  // A third-party source action's site, figures and pages (AC queue 4).
  const source = sourceLines(facts.source, values, words);
  // A search action's queries and their figures (AC queue 5).
  const search = searchLines(facts.search, values, words, locale);
  // A country or platform action's rates, and a paid overlap's spend (AC queue 6).
  const place = placeLines(facts.place, values, words, locale);
  const paid = paidLines(facts.paid, values, words, locale);
  const prices = priceLines(facts.prices, values, words, locale);
  const soldOut = soldOutLines(facts.soldOut, values, words, locale);

  // A page to write: its suggested address and why it's new (new-page.js).
  const newPage = newPageFor(facts, prompts, words, locale);
  values.path = newPage?.path ?? null;
  values.closest = newPage?.closest ? pageName(newPage.closest) : null;
  values.closestUrl = newPage?.closest ?? null;
  const newPageWhy = newPage
    ? sentences([
        newPage.closest ? words.t('newPage.why.closest', values) : words.t('newPage.why', values),
        newPage.fromSite && newPage.path
          ? words.t('newPage.why.folder', { folder: `/${newPage.folder}` })
          : null,
      ])
    : null;

  const ctx = {
    t: (key, more = {}) => words.t(`${taskKey}.${key}`, { ...values, ...more }),
    quote: words.quote,
    and: words.and,
    answers: facts.prompt ? words.t('answers', { q: words.quote(facts.prompt), on }) : null,
    /** How many prompts it is about, by name. */
    count: prompts.length,
    newPage,
    newPageWhere: newPage?.path ? words.t('newPage.where', values) : null,
    newPageWhy,
    rival,
    source,
    search,
    place,
    paid,
    prices,
    soldOut,
  };
  const task = build(facts, subject, ctx);
  if (!task?.title) return null;
  return {
    title: task.title,
    where: task.where ?? null,
    ...(task.why ? { why: task.why } : {}),
    how: task.how.filter(Boolean),
    doneWhen: task.doneWhen ?? null,
  };
}
