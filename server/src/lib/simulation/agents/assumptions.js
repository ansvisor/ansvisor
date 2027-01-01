/**
 * What the AI agents' tries assume. None of these numbers is measured: they
 * say how an agent that searches, opens a few pages and compares them might
 * behave, not how ChatGPT or Gemini do. They are all in this file, so that
 * they can be seen, and replaced once there is something to check them
 * against. What a page says is never assumed: it is read, or "not found".
 */
export const ASSUMPTIONS = {
  /** The chance that an agent comes across the first result of a search. */
  seenFirst: 0.95,
  /** How much less for each place further down, and the least. */
  seenFall: 0.06,
  seenLeast: 0.3,
  /** Never certain, in however many searches it is. */
  seenMost: 0.95,
  /** How far the order of two tries differs, in places: half up, half down. */
  shuffle: 2.6,
  /** Pages one agent opens; one that takes the first that fits opens fewer. */
  opens: 6,
  opensFirst: 2,
  /** A condition the page is silent on, unless the agent is strict: then it is out. */
  silent: 0.85,
  /** A page that answers the question in part. */
  partly: 0.5,
  /** A wish of an own behaviour the page says no to, or says nothing of. */
  wishNo: 0.4,
  wishSilent: 0.85,
  /** What a fact the page doesn't give is worth, 0-1. */
  missing: 0.15,
  /** What a fact is worth once it is written, its value not known: for what-ifs. */
  written: 0.6,
  /** Chance that weighs in, beside what the pages say. */
  chance: 0.3,
  /** Product details on a page that count as full information. */
  features: 6,
  /** What a what-if adds when a page is written for the search. */
  foundMore: 0.3,
  foundSooner: 1,
  /** Sources one answer rests on, for a question. */
  sources: 4,
  /**
   * Whether the answer writes a source's name, not only its link, by what the
   * page makes of it: `named`, and the share of those it recommends.
   */
  names: {
    part: { named: 0.8, recommended: 0.55 },
    aside: { named: 0.4, recommended: 0.35 },
    absent: { named: 0.15, recommended: 0.1 },
  },
  /**
   * Whether the answer writes the name of a brand that one of its sources
   * names or recommends, when that brand isn't the source itself.
   */
  brands: {
    recommended: { named: 0.6, recommended: 0.7 },
    named: { named: 0.35, recommended: 0.1 },
  },
  /** An effect of this many tries in 100 is high, or worth doing. */
  effectHigh: 8,
  effectSome: 3,
};

/** Goes up with every change to the rules or to the numbers above. */
export const RULES_VERSION = 1;
