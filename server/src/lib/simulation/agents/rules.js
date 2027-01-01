import { hash, random } from '../engine.js';
import { ASSUMPTIONS } from './assumptions.js';

/**
 * 100 tries of an AI agent at one task, from what one research found: the
 * places of each company in the search results, and what its page says. Fixed
 * rules decide, the same for every company; no model is asked. The same
 * research and seed give the same tries, so a what-if needs no new research
 * and differs by what was changed alone.
 *
 * The tries are split evenly over the behaviours. In each one the agent comes
 * across some of the companies, opens the first few, drops those that don't
 * meet the conditions, and takes the best of the rest, or nobody.
 *
 * @typedef {boolean | null} Said - What the page says; null: not found, never guessed.
 *
 * @typedef {object} Facts
 * @property {Said | 'partly'} [fits] - Is it what was asked for; for a question: does it answer it.
 * @property {number | null} [price] - In the task's currency.
 * @property {number | null} [speed] - Days until it arrives, or until the earliest slot.
 * @property {Said} [place] - Serves the place asked for.
 * @property {number | null} [features] - How many details it gives.
 * @property {number | null} [rating] - Out of 5.
 * @property {{ free?: boolean, days?: number } | null} [returns]
 * @property {true | null} [short] - For a question, as the next three: a short answer at the top,
 *   told step by step, its writer known, shown in pictures or a video.
 * @property {true | null} [steps]
 * @property {true | null} [expert]
 * @property {true | null} [visual]
 * @property {'part' | 'aside' | 'absent'} [name] - For a question: its name or product is part
 *   of the answer, stands beside it, or isn't there.
 * @property {Record<string, 'recommended' | 'named'>} [brands] - For a question: the own brand and
 *   the competitors its page names, by id.
 * @property {Record<string, Said>} [wishes] - By the behaviour's id.
 *
 * @typedef {object} Candidate - A company; for a question, a source.
 * @property {string} id
 * @property {boolean} [own]
 * @property {number[]} places - Its best place, from 1, in each search that found it. None: it was
 *   in no result.
 * @property {boolean} [closed] - Its page couldn't be opened, or asks agents to stay out.
 * @property {Facts} facts
 *
 * @typedef {object} Research
 * @property {'choose' | 'inform'} kind
 * @property {{ budget?: number | null, days?: number | null, place?: boolean }} [conditions]
 * @property {Candidate[]} candidates
 * @property {import('./behaviours.js').Behaviour[]} behaviours
 * @property {number} seed
 *
 * @typedef {object} Try
 * @property {string} behaviour
 * @property {string[]} found - The companies it came across, in order.
 * @property {string[]} opened
 * @property {string[]} passed
 * @property {string | null} chosen
 * @property {Record<string, 'recommended' | 'named' | 'link'>} [names] - For a question: how each
 *   source of the answer shows in it, and each brand a source names.
 */

export const TRIES = 100;

/** The steps of the map, in order: each company's tries that got that far. */
export const STEPS = ['search', 'page', 'conditions', 'choice'];

/**
 * A kept task as the tries take it: the same at its run and when its tries are
 * made again.
 *
 * @returns {Research}
 */
export const asResearch = ({ task, candidates, behaviours, seed }) => ({
  kind: task.kind,
  conditions: { ...task.conditions, place: Boolean(task.place) },
  candidates,
  behaviours,
  seed,
});

const clamp = (x, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, x));

/** What the task asks of everyone, by the fact it is checked with. */
export function checksOf({ kind, conditions = {} }) {
  if (kind === 'inform') return ['fits'];
  return [
    'fits',
    ...(conditions.budget ? ['price'] : []),
    ...(conditions.days ? ['speed'] : []),
    ...(conditions.place ? ['place'] : []),
  ];
}

/** Met, not met, in part, or null when the page doesn't say. */
export function checkOf(check, facts, conditions = {}) {
  const fact = facts[check] ?? null;
  if (fact === null) return null;
  if (check === 'price') return fact <= conditions.budget;
  if (check === 'speed') return fact <= conditions.days;
  return fact;
}

/** The chance that an agent comes across it, from its places in the searches. */
function seenChance(places, k) {
  const missed = places.reduce(
    (m, place) => m * (1 - Math.max(k.seenLeast, k.seenFirst - k.seenFall * (place - 1))),
    1,
  );
  return Math.min(k.seenMost, 1 - missed);
}

/** Lower is better: the best of all gets 1, the worst 0.1. */
function lowest(value, all) {
  const [low, high] = [Math.min(...all), Math.max(...all)];
  return high === low ? 1 : 0.1 + (0.9 * (high - value)) / (high - low);
}

/** What each fact is worth to one who looks at it, 0-1; null: not on the page. */
function worthOf(facts, all, k) {
  const given = (key) => all.map((f) => f[key]).filter((v) => v != null);
  const worth = {};
  for (const key of ['price', 'speed']) {
    worth[key] = facts[key] == null ? null : lowest(facts[key], given(key));
  }
  worth.features = facts.features == null ? null : clamp(facts.features / k.features);
  worth.rating = facts.rating == null ? null : clamp((facts.rating - 3) / 2, 0.05);
  const { returns } = facts;
  worth.returns = !returns ? null : returns.free ? 1 : clamp((returns.days ?? 14) / 30, 0.3, 0.9);
  for (const key of ['short', 'steps', 'expert', 'visual']) {
    worth[key] = facts[key] ? 1 : null;
  }
  return worth;
}

/**
 * Every company ready for the tries. `changes` are a what-if's, on the own
 * brand alone: 'found' (a page for the search), 'open' (agents may open it),
 * 'name' (its name made part of the answer) or a fact's key (written on the
 * page). Only what wasn't found can be written: a price over the budget stays
 * one, but for 'budget', which tries the budget as the price (overBudget).
 */
function prepare({ conditions, candidates: given, ...task }, changes, k) {
  const checks = checksOf({ conditions, ...task });
  const candidates = given.map((c) =>
    c.own && changes.has('budget') ? { ...c, facts: { ...c.facts, price: conditions.budget } } : c,
  );
  const all = candidates.filter((c) => !c.closed).map((c) => c.facts);
  return candidates.map((candidate) => {
    const { id, own, facts } = candidate;
    const has = (change) => Boolean(own && changes.has(change));
    const met = Object.fromEntries(
      checks.map((c) => [c, checkOf(c, facts, conditions) ?? (has(c) ? true : null)]),
    );
    const worth = worthOf(facts, all, k);
    for (const key of Object.keys(worth)) {
      if (worth[key] === null && has(key)) worth[key] = k.written;
    }
    const chance = seenChance(candidate.places, k);
    return {
      id,
      own: Boolean(own),
      closed: Boolean(candidate.closed) && !has('open'),
      chance: has('found') ? Math.min(k.seenMost, chance + k.foundMore) : chance,
      // In no result: at the end, behind everything that was.
      place:
        (candidate.places.length ? Math.min(...candidate.places) : 10) -
        (has('found') ? k.foundSooner : 0),
      met: Object.values(met),
      worth,
      wishes: facts.wishes ?? {},
      name: has('name') ? 'part' : (facts.name ?? 'absent'),
      brands: facts.brands ?? {},
    };
  });
}

/** How well it meets the conditions, and the behaviour's wish: 0 is out. */
function fitOf(c, behaviour, k) {
  if (c.met.includes(false)) return 0;
  if (c.met.includes(null) && behaviour.decides === 'strict') return 0;
  const conditions = c.met.includes(null) ? k.silent : c.met.includes('partly') ? k.partly : 1;
  if (!behaviour.wish) return conditions;
  const wish = c.wishes[behaviour.id] ?? null;
  if (wish === true) return conditions;
  if (behaviour.decides === 'strict') return 0;
  return conditions * (wish === false ? k.wishNo : k.wishSilent);
}

const STRONGER = ['link', 'named', 'recommended'];

/**
 * How an answer shows its sources, and the brands those name: each by the
 * strongest it has. Drawn by the two together, so it moves with neither alone.
 */
function namesIn(sources, drawOf, k) {
  const names = {};
  const put = (id, how) => {
    if (STRONGER.indexOf(how) > STRONGER.indexOf(names[id])) names[id] = how;
  };
  for (const { c, named, praised } of sources) {
    const { named: writes, recommended } = k.names[c.name];
    put(c.id, named >= writes ? 'link' : praised < recommended ? 'recommended' : 'named');
    for (const [id, how] of Object.entries(c.brands)) {
      if (id === c.id) continue;
      const draw = drawOf(`${c.id} ${id}`);
      if (draw() < k.brands[how].named)
        put(id, draw() < k.brands[how].recommended ? 'recommended' : 'named');
    }
  }
  return names;
}

/**
 * @param {Research} research
 * @param {{ changes?: string[], k?: typeof ASSUMPTIONS }} [options]
 * @returns {Try[]}
 */
export function makeTries(research, { changes = [], k = ASSUMPTIONS } = {}) {
  const { kind, behaviours, seed } = research;
  if (!behaviours.length || !research.candidates.length) return [];
  const all = prepare(research, new Set(changes), k);
  return Array.from({ length: TRIES }, (_, i) => {
    const behaviour = behaviours[i % behaviours.length];
    const found = all
      .map((c) => {
        // Drawn by the company itself: what one draws never moves with the others.
        const draw = random((seed ^ hash(c.id)) + i * 7919);
        const [seen, moved, liked, named, praised] = [draw(), draw(), draw(), draw(), draw()];
        return {
          c,
          seen: seen < c.chance,
          at: c.place + (moved - 0.5) * k.shuffle,
          liked,
          named,
          praised,
        };
      })
      .filter((x) => x.seen)
      .sort((a, b) => a.at - b.at || (a.c.id < b.c.id ? -1 : 1));
    const opened = found
      .slice(0, behaviour.decides === 'first' ? k.opensFirst : k.opens)
      .filter((x) => !x.c.closed);
    const passed = opened
      .map((x) => ({ ...x, fit: fitOf(x.c, behaviour, k) }))
      .filter((x) => x.fit > 0);
    const score = ({ c, fit, liked }) =>
      fit * behaviour.priorities.reduce((s, p, j) => s + (c.worth[p] ?? k.missing) / (j + 1), 0) +
      k.chance * liked;
    const ranked =
      behaviour.decides === 'first' ? passed : [...passed].sort((a, b) => score(b) - score(a));
    const ids = (list) => list.map((x) => x.c.id);
    return {
      behaviour: behaviour.id,
      found: ids(found),
      opened: ids(opened),
      passed: ids(passed),
      chosen: ranked[0]?.c.id ?? null,
      ...(kind === 'inform' && {
        names: namesIn(ranked.slice(0, k.sources), (id) => random((seed ^ hash(id)) + i * 7919), k),
      }),
    };
  });
}

/** Where the most of a company's tries were lost: its step, and how many. Null: nowhere. */
function lossOf(reached, tries) {
  const lost = reached.map((n, i) => (i ? reached[i - 1] : tries) - n);
  const most = Math.max(...lost);
  return most > 0 ? { step: STEPS[lost.indexOf(most)], lost: most } : null;
}

/**
 * What the tries came to. `steps` and `loss` are of all tries under '*', and
 * of each behaviour's under its id.
 *
 * @param {Try[]} tries
 * @param {Candidate[]} candidates
 */
export function sumUp(tries, candidates) {
  const ids = candidates.map((c) => c.id);
  const own = candidates.find((c) => c.own)?.id;
  const count = (list, has) => list.filter(has).length;
  const sum = (list) => {
    const reached = Object.fromEntries(
      ids.map((id) => [
        id,
        [
          count(list, (t) => t.found.includes(id)),
          count(list, (t) => t.opened.includes(id)),
          count(list, (t) => t.passed.includes(id)),
          count(list, (t) => t.chosen === id),
        ],
      ]),
    );
    return {
      tries: list.length,
      reached,
      loss: own && list.length ? lossOf(reached[own], list.length) : null,
    };
  };
  const behaviours = [...new Set(tries.map((t) => t.behaviour))];
  const steps = {
    '*': sum(tries),
    ...Object.fromEntries(behaviours.map((b) => [b, sum(tries.filter((t) => t.behaviour === b))])),
  };
  const asNamed = tries.some((t) => t.names)
    ? Object.fromEntries(
        ids.map((id) => [
          id,
          Object.fromEntries(
            ['recommended', 'named', 'link'].map((how) => [
              how,
              count(tries, (t) => t.names?.[id] === how),
            ]),
          ),
        ]),
      )
    : null;
  return {
    tries: tries.length,
    chosen: Object.fromEntries(ids.map((id) => [id, steps['*'].reached[id][3]])),
    nobody: count(tries, (t) => t.chosen === null),
    steps,
    names: asNamed,
  };
}

/** The own brand's tries that count: chosen, and for a question also named. */
function ownCount({ chosen, names }, own) {
  const named = names ? names[own].recommended + names[own].named : 0;
  return chosen[own] + named;
}

/** What could be changed on the own brand's side, from what wasn't found there. */
export function openChanges({ kind, conditions, candidates, behaviours }, k = ASSUMPTIONS) {
  const own = candidates.find((c) => c.own);
  if (!own) return [];
  if (own.closed) return ['open'];
  const asked = new Set([
    ...checksOf({ kind, conditions }),
    ...behaviours.flatMap((b) => b.priorities),
  ]);
  const silent = [...asked].filter((key) => (own.facts[key] ?? null) === null);
  return [
    ...(seenChance(own.places, k) < k.seenMost ? ['found'] : []),
    ...(own.places.length ? silent : []),
    ...(own.places.length && kind === 'inform' && own.facts.name !== 'part' ? ['name'] : []),
  ];
}

/**
 * The own brand's price where it was read and is over the task's budget, else
 * null. What-if may try it at the budget ('budget'). It is never a change to
 * suggest: what a thing costs is the brand's own business.
 *
 * @param {Research} research
 * @returns {{ price: number, budget: number } | null}
 */
export function overBudget({ kind, conditions, candidates }) {
  const own = candidates.find((c) => c.own);
  const price = own?.facts.price ?? null;
  const budget = conditions?.budget ?? null;
  return kind === 'choose' && !own?.closed && budget && price > budget ? { price, budget } : null;
}

/** How much so many more of the 100 tries are. */
export const effectName = (more, k = ASSUMPTIONS) =>
  more >= k.effectHigh ? 'high' : more >= k.effectSome ? 'some' : 'low';

/**
 * Each change with how many more of the 100 tries it alone would bring, and
 * how many beside all the others: two things a page doesn't say may only help
 * once both are there. The most first; one that brings none either way is no
 * suggestion. An estimate under the same assumptions, never a promise.
 *
 * @param {Research} research
 * @returns {{ change: string, more: number, together: number, effect: 'high' | 'some' | 'low' }[]}
 */
export function effectsOf(research, k = ASSUMPTIONS) {
  const own = research.candidates.find((c) => c.own)?.id;
  const after = (changes) =>
    ownCount(sumUp(makeTries(research, { changes, k }), research.candidates), own);
  const open = openChanges(research, k);
  if (!open.length || !research.behaviours.length) return [];
  const [now, all] = [after([]), after(open)];
  const most = ({ more, together }) => Math.max(more, together);
  return open
    .map((change) => {
      const more = after([change]) - now;
      const together = all - after(open.filter((c) => c !== change));
      return { change, more, together, effect: effectName(most({ more, together }), k) };
    })
    .sort((a, b) => most(b) - most(a) || b.more - a.more);
}

/**
 * The try that tells the most of one behaviour: the own page opened, somebody
 * chosen, others compared with. Null without one.
 *
 * @param {Try[]} tries
 */
export function exampleTry(tries, behaviour, own) {
  const tells = (t) =>
    (t.opened.includes(own) ? 4 : 0) + (t.chosen ? 2 : 0) + (t.opened.length > 2 ? 1 : 0);
  return tries
    .filter((t) => t.behaviour === behaviour)
    .reduce((best, t) => (!best || tells(t) > tells(best) ? t : best), null);
}
