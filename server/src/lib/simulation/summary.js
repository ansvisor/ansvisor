import { createHash } from 'node:crypto';
import { onSite } from './answer-body.js';
import { changed, isAmount, optionsOf } from './changes.js';
import { brandShares, keptBrands, simulate } from './engine.js';
import { explain, factsOf } from './explain.js';

/**
 * What the results screens list of a prediction (simulation_predictions.summary,
 * 00819), worked out once with it, so that a run of many prompts opens
 * without playing each again. Words and counts only: no points, no
 * coefficients.
 */

/** Of the brand's own pages in one prediction, the most cited. */
const PAGES = 3;
/** Brands and reasons shown for a topic, the own brand on top of them. */
const RIVALS = 6;
const REASONS = 5;
/** The same for a whole stage. */
const STAGE_RIVALS = 4;
const STAGE_REASONS = 3;

/** An address as itself: without what the AI platform or a campaign added to it. */
function cleanUrl(address) {
  const url = new URL(address);
  url.hash = '';
  for (const name of [...url.searchParams.keys()]) {
    if (/^(utm_|srsltid$|gclid$)/i.test(name)) url.searchParams.delete(name);
  }
  return url.href;
}

/**
 * The brand's own pages among an answer's sources, each once.
 *
 * @param {Array<{ url?: string }>} [citations]
 * @param {string[]} [domains]
 */
export function ownPages(citations, domains = []) {
  const pages = new Set();
  for (const { url } of citations ?? []) {
    if (!URL.canParse(url ?? '')) continue;
    if (onSite(new URL(url).hostname.replace(/^www\./, ''), domains)) pages.add(cleanUrl(url));
  }
  return [...pages];
}

/** What a page says of these needs, by their id: two topics word them each their own way. */
const factsFor = (facts, needs) =>
  Object.fromEntries(needs.flatMap((n) => (facts[n.label] ? [[n.id, facts[n.label]]] : [])));

/**
 * The own pages one prediction's answers cite most, with how reading each
 * went and what it says of the needs (page-facts.js).
 */
export function pagesOf(answers, opened = new Map(), needs = []) {
  const count = new Map();
  for (const url of answers.flatMap((a) => a.pages ?? []))
    count.set(url, (count.get(url) ?? 0) + 1);
  return [...count]
    .map(([url, times]) => ({
      url,
      answers: times,
      ...(opened.has(url) && { state: opened.get(url).state }),
      ...(opened.get(url)?.facts && { facts: factsFor(opened.get(url).facts, needs) }),
    }))
    .sort((a, b) => b.answers - a.answers || (a.url < b.url ? -1 : 1))
    .slice(0, PAGES);
}

/** The brand's share if the answers recommended it and said it has all that customers look for. */
function bestShare(input, stage, ownId, k) {
  const options = optionsOf(input.answers, ownId, input.needs).filter((o) => o.id !== 'first');
  const answers = changed(input.answers, ownId, options);
  return brandShares(simulate({ ...input, answers }, k), stage, k)[ownId] ?? 0;
}

/**
 * Who read: the same customers read every prompt of their audience, so it tells
 * them apart. A budget worked out from the answers' prices is no part of it:
 * other answers move it, and the customers are still the same.
 */
const audienceKey = ({ needs, personas }) =>
  createHash('sha256')
    .update(
      JSON.stringify([
        needs,
        personas.map(({ workedOut, budget, ...p }) => ({
          ...p,
          budget: workedOut ? null : (budget ?? null),
        })),
      ]),
    )
    .digest('hex')
    .slice(0, 12);

/**
 * @param {object} prediction
 * @param {object} prediction.input - simulate()'s
 * @param {Array<{ brands: object[], pages?: string[] }>} prediction.answers
 * @param {object[]} prediction.decisions
 * @param {Map<string, object>} [prediction.opened] - keepPageFacts()'s
 */
export function summaryOf({ input, answers, decisions, stage, ownId, opened }, k) {
  const own = factsOf(input.answers, ownId, input.needs);
  return {
    names: Object.fromEntries(
      input.answers.flat().flatMap((b) => (b.name ? [[b.id, b.name]] : [])),
    ),
    why: explain(decisions, stage, ownId, k),
    audience: audienceKey(input),
    // Some budgets come from the prices of the platforms read (compare.js).
    workedOut: input.personas.some((p) => p.workedOut),
    // Those who ended up with the brand, by their number.
    chose: decisions
      .filter((d) => keptBrands(d, stage, k).includes(ownId))
      .map((d) => d.customer.index),
    personas: input.personas.map((p) => {
      const theirs = decisions.filter((d) => d.customer.personaId === p.id);
      return {
        id: p.id,
        name: p.name,
        count: theirs.length,
        own: theirs.filter((d) => keptBrands(d, stage, k).includes(ownId)).length,
        reasons: explain(theirs, stage, ownId, k).reasons,
      };
    }),
    answers: answers.length,
    // Some prices aren't clearly in the country's currency: they count as not known.
    otherMoney: input.answers.flat().some((b) => b.otherMoney),
    pages: pagesOf(answers, opened, input.needs),
    own: own && {
      answers: own.answers,
      tell: own.tell,
      needs: Object.fromEntries(
        input.needs.map((n) => [n.id, isAmount(n) && own.price !== null ? true : own.needs[n.id]]),
      ),
    },
    best: Math.round(bestShare(input, stage, ownId, k) * 100) / 100,
  };
}

/** A reason with its need in words: two topics' needs may share an id. */
export const worded = ({ key, needId }, needs) => ({
  key,
  ...(needId && { needId, need: needs.find((n) => n.id === needId)?.label ?? '' }),
});

/** The brand's own page in the answers, and what they say and don't say of the brand. */
export function pageOf({ answers, pages, own, best }, needs) {
  const labels = (is) => needs.filter((n) => is(own?.needs[n.id] ?? null)).map((n) => n.label);
  return {
    pages: pages.map(({ facts, ...page }) => ({
      ...page,
      ...(facts && {
        facts: needs.flatMap((n) => (facts[n.id] ? [{ need: n.label, ...facts[n.id] }] : [])),
      }),
    })),
    answers,
    named: own?.answers ?? 0,
    tell: own?.tell ?? null,
    said: labels((met) => met === true),
    unmet: labels((met) => met === false),
    unsaid: labels((met) => met === null),
    best,
  };
}

const grouped = (list, keyOf) => {
  const groups = new Map();
  for (const one of list) {
    const key = keyOf(one);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(one);
  }
  return [...groups.values()];
};

/** Reasons added up, the most common first. */
function addedUp(reasons) {
  return grouped(reasons, (r) => `${r.key}:${r.need ?? ''}`)
    .map((same) => ({ ...same[0], count: same.reduce((sum, r) => sum + r.count, 0) }))
    .sort((a, b) => b.count - a.count);
}

const reasonsOf = (list, needs) => list.map((r) => ({ ...worded(r, needs), count: r.count }));

/**
 * Each stage in counts: how many customers read, how many decisions they made,
 * how many of those went to the brand and how many different customers made
 * them. Only the decisions made count: a prompt a platform didn't answer has
 * none. Then the competitors that came out most, `others` for the rest of them
 * and `nobody` for the decisions that went to no brand (BOFU only: past it one
 * customer can keep several), and why not the brand. Each country on its own,
 * as in the two below: its answers are another market's.
 */
export function stagesOf(rows, brand, names) {
  return grouped(rows, (r) => `${r.stage} ${r.region ?? ''}`).map((of) => {
    const readers = new Map();
    const rivals = {};
    for (const { customers, shares, summary } of of) {
      const { audience, chose } = summary;
      if (!readers.has(audience)) readers.set(audience, { count: customers, chose: new Set() });
      for (const index of chose) readers.get(audience).chose.add(index);
      for (const [id, share] of Object.entries(shares)) {
        if (id !== brand.id) rivals[id] = (rivals[id] ?? 0) + (share * customers) / 100;
      }
    }
    const sum = (list) => list.reduce((total, n) => total + n, 0);
    const groups = [...readers.values()];
    const list = Object.entries(rivals)
      .map(([id, times]) => ({ id, times: Math.round(times) }))
      .filter((r) => r.times > 0)
      .sort((a, b) => b.times - a.times || (a.id < b.id ? -1 : 1));
    const [rival] = list;
    const decisions = sum(of.map((r) => r.customers));
    const own = sum(of.map((r) => r.summary.chose.length));
    const others = sum(list.slice(STAGE_RIVALS).map((r) => r.times));
    return {
      stage: of[0].stage,
      region: of[0].region ?? '',
      agents: sum(groups.map((g) => g.count)),
      prompts: new Set(of.map((r) => r.prompt_id ?? r.prompt_text)).size,
      platforms: new Set(of.map((r) => r.platform)).size,
      decisions,
      own,
      ownAgents: sum(groups.map((g) => g.chose.size)),
      rival: rival ? { name: names.get(rival.id) ?? rival.id, times: rival.times } : null,
      rivals: list
        .slice(0, STAGE_RIVALS)
        .map(({ id, times }) => ({ name: names.get(id) ?? id, times })),
      others,
      nobody:
        of[0].stage === 'bofu'
          ? Math.max(0, decisions - own - sum(list.map((r) => r.times)))
          : null,
      missed: sum(of.map((r) => r.summary.why.missed)),
      reasons: addedUp(of.flatMap((r) => reasonsOf(r.summary.why.reasons, r.needs))).slice(
        0,
        STAGE_REASONS,
      ),
    };
  });
}

/** Each topic at each stage: whom the customers ended up with on average, and why not the brand. */
export function topicsOf(rows, brand, names) {
  return grouped(rows, (r) => `${r.stage} ${r.region ?? ''} ${r.topics ? r.topic_id : ''}`).map(
    (of) => {
      const sums = {};
      for (const { shares } of of) {
        for (const [id, share] of Object.entries(shares)) sums[id] = (sums[id] ?? 0) + share;
      }
      const line = (id) => ({
        id,
        name: id === brand.id ? brand.name : (names.get(id) ?? id),
        own: id === brand.id,
        share: (sums[id] ?? 0) / of.length,
      });
      const rivals = Object.keys(sums)
        .filter((id) => id !== brand.id && sums[id] > 0)
        .sort((a, b) => sums[b] - sums[a] || (a < b ? -1 : 1));
      return {
        stage: of[0].stage,
        region: of[0].region ?? '',
        topicId: of[0].topics ? of[0].topic_id : null,
        brands: [brand.id, ...rivals.slice(0, RIVALS)].map(line),
        missed: of.reduce((sum, r) => sum + r.summary.why.missed, 0),
        reasons: addedUp(of.flatMap((r) => reasonsOf(r.summary.why.reasons, r.needs))).slice(
          0,
          REASONS,
        ),
      };
    },
  );
}

/**
 * Each persona at each stage: how many of its customers ended up with the
 * brand on each platform, and what stopped the others where an answer named it.
 */
export function personasOf(rows) {
  const all = rows.flatMap(({ stage, region = '', platform, needs, summary }) =>
    summary.personas.map((p) => ({ ...p, stage, region, platform, needs })),
  );
  // Two topics' personas may share an id, never an id and a name.
  return grouped(all, (p) => `${p.stage} ${p.region} ${p.id} ${p.name}`).map((of) => {
    const percent = (list) => {
      const count = list.reduce((sum, p) => sum + p.count, 0);
      return count ? (100 * list.reduce((sum, p) => sum + p.own, 0)) / count : null;
    };
    const named = of
      .flatMap((p) => reasonsOf(p.reasons, p.needs))
      .filter((r) => r.key !== 'absent');
    const [first] = addedUp(named);
    return {
      id: of[0].id,
      name: of[0].name,
      stage: of[0].stage,
      region: of[0].region,
      platforms: Object.fromEntries(
        grouped(of, (p) => p.platform).map((list) => [list[0].platform, percent(list)]),
      ),
      reason: first ?? null,
    };
  });
}
