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

/**
 * What an action's tasks can name: its prompts (the first, and how many
 * more), competitor, platforms, page, topic and the domains cited, from its
 * payload and its signals' evidence.
 */
export function actionFacts(payload = {}, signals = []) {
  const evidence = buildEvidence(list(signals));
  const entity = str(payload.targetEntity);
  const labels = list(payload.targets).map(targetLabel).filter(Boolean);
  const named = (kind) => (entity === kind ? labels : []);

  const prompts = unique([
    str(payload.leadPrompt?.text),
    ...evidence.prompts.map((p) => p.text),
    ...named('prompts'),
    str(payload.promptText),
  ]);
  const promptCount = Math.max(
    prompts.length,
    entity === 'prompts' ? Number(payload.targetCount) || 0 : 0,
  );
  const competitors = unique([
    ...list(payload.competitorNames).map(str),
    str(payload.competitorName),
    ...named('competitors'),
    ...evidence.competitors.map((c) => c.name),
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
  const creates =
    payload.contentExists === false ||
    list(payload.assets).some((asset) => asset?.decision === 'create');
  return {
    prompt: prompts[0] ?? null,
    more: Math.max(0, promptCount - 1),
    competitor: competitors[0] ?? null,
    rivalPage,
    platforms: platforms.slice(0, 3),
    page: onePage(payload) ?? (evidence.pages.length === 1 ? evidence.pages[0].url : null),
    topic: str(payload.topicName) || named('topics')[0] || evidence.topics[0]?.name || null,
    domains: evidence.domains.map((d) => d.domain).slice(0, 3),
    creates,
    work: payload.source === 'content_opportunity' ? str(payload.title) || null : null,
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
    if (!f.competitor || !s) return null;
    const { t } = ctx;
    return {
      title: t('title'),
      where: ctx.answers,
      how: [t('how.open'), t('how.mark'), t('how.pages')],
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
    if (!f.competitor || !s) return null;
    const { t } = ctx;
    return {
      title: f.rivalPage ? t('title.rivalPage', { rivalPage: pageName(f.rivalPage) }) : t('title'),
      where: f.rivalPage ?? ctx.answers,
      how: [
        f.rivalPage ? t('how.openRivalPage', { url: f.rivalPage }) : t('how.openCited'),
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
    if (!s) return null;
    const { t } = ctx;
    return {
      title: f.page ? t('title.page') : t('title'),
      where: f.page ?? s,
      how: [t('how.ask'), f.page ? t('how.check.page') : t('how.check'), t('how.list')],
      doneWhen: t('doneWhen'),
    };
  },
  optimize_content: (f, s, ctx) => {
    if (!s && !f.page) return null;
    const { t } = ctx;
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
      how: [t('how.answer'), t('how.faq'), ...vs, t('how.publish')],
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
    return {
      title: f.work ? t('title.work') : t('title'),
      where: s ?? f.work,
      how: [
        t('how.prompt', { q }),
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
    return {
      title: f.work ? t('title.work') : t('title'),
      where: s ?? f.work,
      how: [t('how.brief'), t('how.answer', { q }), t('how.faq')],
      doneWhen: t('doneWhen', { q }),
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
    if (!f.page) return null;
    const { t } = ctx;
    return {
      title: t('title'),
      where: f.page,
      how: [s ? t('how.find.subject') : t('how.find'), t('how.link')],
      doneWhen: t('doneWhen'),
    };
  },
  publish_content: (f, s, ctx) => {
    if (!f.page && !f.work && !s) return null;
    const { t } = ctx;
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
    if (!f.competitor || !s) return null;
    const { t } = ctx;
    return {
      title: t('title'),
      where: ctx.answers,
      how: [t('how.open'), t('how.count')],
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
      how: [t('how.open'), t('how.note')],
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
      how: [s ? t('how.open.subject') : t('how.open'), t('how.compare'), t('how.pages')],
      doneWhen: t('doneWhen'),
    };
  },
  identify_target_pages: (f, s, ctx) => {
    if (!s) return null;
    const { t } = ctx;
    return {
      title: f.page ? t('title.page') : t('title'),
      where: f.page ?? s,
      how: [t('how.open'), t('how.find')],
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
};

/** The tasks this module can make concrete, for the tests. */
export const CONCRETE_TASKS = Object.freeze(Object.keys(BUILDERS));

/**
 * One library task, concrete: `{ title, where, how, doneWhen }`, or null
 * when the action names nothing it can be about. Written in `language`, the
 * brand's (`brands.language`); English for none or one the app lacks.
 */
export function concreteTask(taskKey, facts, language = 'en') {
  const build = BUILDERS[taskKey];
  if (!build || !facts) return null;
  const words = wordsFor(taskLocale(language));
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
  const ctx = {
    t: (key, more = {}) => words.t(`${taskKey}.${key}`, { ...values, ...more }),
    quote: words.quote,
    and: words.and,
    answers: facts.prompt ? words.t('answers', { q: words.quote(facts.prompt), on }) : null,
  };
  const task = build(facts, subject, ctx);
  if (!task?.title) return null;
  return {
    title: task.title,
    where: task.where ?? null,
    how: task.how.filter(Boolean),
    doneWhen: task.doneWhen ?? null,
  };
}
