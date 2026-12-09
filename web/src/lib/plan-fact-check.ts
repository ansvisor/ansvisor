import type { PublicPlanFacts, PublicPlanId } from '@/lib/public-plans';

/**
 * Plan facts a text says that config/plans.ts contradicts (development
 * plan, job 1): a plan's price, prompt locations, brands or engines, and
 * the free trial's length, card, prompts, brands and engines. help/, docs/
 * and the README are held to the public plan facts by
 * plan-fact-check.test.ts, so a price changed in plans.ts fails CI until
 * every page saying the old one is changed in the same pull request.
 *
 * Read so as never to cry wolf: a number counts only with a plan's name
 * (Starter, Growth, Enterprise) before it in the same sentence, or the
 * trial's, and only in the phrasings below. "From $49 a month" without a
 * plan is the lowest price. Enterprise's numbers are where a contract
 * starts, so only a smaller one is wrong.
 */

export interface PlanFactMismatch {
  /** 1-based line of the text. */
  line: number;
  /** What was said of what, as `plans.growth.priceMonthly` or `trial.days`. */
  fact: string;
  said: string;
  expected: string;
  /** The sentence it was said in. */
  sentence: string;
}

const PLAN_NAMES: Record<string, PublicPlanId> = {
  starter: 'starter',
  growth: 'growth',
  enterprise: 'enterprise',
};
// Capitalised, as a plan is named: "growth" in a sentence is the word, and
// "Enterprise-only" or "Growth-stage" another one.
const PLAN_NAME = /\b(Starter|Growth|Enterprise)\b(?!-)/g;
const TRIAL = /\b(?:free\s+)?trial\b/gi;

const WORD_NUMBERS: Record<string, number> = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
};
const COUNT = String.raw`(\d{1,3}(?:,\d{3})+|\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen)`;
const toNumber = (said: string): number =>
  WORD_NUMBERS[said.toLowerCase()] ?? Number(said.replace(/,/g, ''));

/** How far before a number its plan or trial may be named, in characters. */
const NEAR = 120;

type Subject = { kind: 'plan'; plan: PublicPlanId } | { kind: 'trial' } | null;

/**
 * What a number at `at` is said of: the plan or trial named last before it in
 * the sentence, within NEAR characters; a plan's trial ("Growth's trial") is
 * the trial. Null when neither is.
 */
function subjectBefore(sentence: string, at: number): Subject {
  let last: { at: number; subject: Exclude<Subject, null> } | null = null;
  for (const m of sentence.matchAll(PLAN_NAME)) {
    if (m.index >= at) break;
    last = { at: m.index, subject: { kind: 'plan', plan: PLAN_NAMES[m[1].toLowerCase()] } };
  }
  for (const m of sentence.matchAll(TRIAL)) {
    if (m.index >= at) break;
    if (!last || m.index > last.at) last = { at: m.index, subject: { kind: 'trial' } };
  }
  return last && at - last.at <= NEAR ? last.subject : null;
}

/** A plan named right after a count: "five AI platforms included on Growth". */
function planAfter(rest: string): PublicPlanId | null {
  const m = /^\s+(?:are\s+)?(?:included\s+)?(?:on|in|with)\s+(Starter|Growth|Enterprise)\b/.exec(
    rest,
  );
  return m ? PLAN_NAMES[m[1].toLowerCase()] : null;
}

interface Expectation {
  fact: string;
  value: number;
  /** Only a smaller number contradicts it (a contract's starting point). */
  atLeast: boolean;
}

type Field = 'promptLocations' | 'brands' | 'engineCount';

function expectationFor(
  facts: PublicPlanFacts,
  subject: Subject,
  field: Field,
): Expectation | null {
  if (!subject) return null;
  if (subject.kind === 'trial') {
    return { fact: `trial.${field}`, value: facts.trial[field], atLeast: false };
  }
  const plan = facts.plans[subject.plan];
  return { fact: `plans.${plan.id}.${field}`, value: plan[field], atLeast: plan.byContract };
}

/** Markdown out of a line: links to their text, no emphasis or code marks. */
function plain(line: string): string {
  return line
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[*_`]+/g, '')
    .replace(/<[^>]+>/g, ' ');
}

/** A line's sentences, each with where it starts. */
function sentences(line: string): string[] {
  return line.split(/(?<=[.!?])\s+(?=[A-Z0-9("'])/);
}

/** Every contradiction in one sentence. */
function sentenceMismatches(
  sentence: string,
  facts: PublicPlanFacts,
): Omit<PlanFactMismatch, 'line' | 'sentence'>[] {
  const out: Omit<PlanFactMismatch, 'line' | 'sentence'>[] = [];
  const check = (expectation: Expectation | null, said: string) => {
    if (!expectation) return;
    const n = toNumber(said);
    const wrong = expectation.atLeast ? n < expectation.value : n !== expectation.value;
    if (wrong) out.push({ fact: expectation.fact, said, expected: String(expectation.value) });
  };

  // Prices: "$249 a month", "$49/month", "$470 a year". Cents (an offer's
  // first month) are left alone.
  for (const m of sentence.matchAll(
    /\$(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?\s*(?:a|per|\/)\s*(month|mo|year|yr)\b/gi,
  )) {
    if (m[2]) continue;
    const yearly = /^y/i.test(m[3]);
    const subject = subjectBefore(sentence, m.index);
    if (subject?.kind === 'plan') {
      const plan = facts.plans[subject.plan];
      // "$39 a month billed annually": a year up front, by the month.
      const annually =
        !yearly &&
        /^\s*,?\s*(?:\(?\s*)?(?:billed|paid)\s+(?:annually|yearly)/i.test(
          sentence.slice(m.index + m[0].length),
        );
      const value = yearly
        ? plan.priceAnnual
        : annually
          ? plan.priceAnnual && Math.round(plan.priceAnnual / 12)
          : plan.priceMonthly;
      if (value === null) continue;
      check(
        {
          fact: `plans.${plan.id}.${yearly ? 'priceAnnual' : annually ? 'priceAnnual/12' : 'priceMonthly'}`,
          value,
          atLeast: plan.priceFrom,
        },
        m[1],
      );
    } else if (
      !subject &&
      !yearly &&
      /\bfrom\s*$/i.test(sentence.slice(0, m.index)) &&
      /\b(?:Ansvisor|plans?|pricing)\b/i.test(sentence)
    ) {
      // "Ansvisor Cloud, from $49 a month": the lowest plan's price.
      check({ fact: 'priceFrom', value: facts.priceFrom, atLeast: false }, m[1]);
    }
  }

  // Prompt locations: "250 prompt locations", "25 prompts". Not an add-on's
  // ("100 prompts" of tracking slots) or "your first 20 prompts".
  if (!/\badd-?ons?\b|\bslots?\b/i.test(sentence)) {
    for (const m of sentence.matchAll(
      new RegExp(
        String.raw`(?<![\d.,$])${COUNT}\s+(?:tracked\s+)?prompt(?:s|\s+locations?)\b`,
        'gi',
      ),
    )) {
      if (/\bfirst\s+$/i.test(sentence.slice(0, m.index))) continue;
      check(expectationFor(facts, subjectBefore(sentence, m.index), 'promptLocations'), m[1]);
    }
  }

  // Brands: "4 brands", "for one brand"; not "on one brand", which is no allowance.
  for (const m of sentence.matchAll(
    new RegExp(String.raw`(?<![\d.,$])${COUNT}\s+brands?\b`, 'gi'),
  )) {
    if (/\b(?:on|per|each|of|in|any|every)\s+$/i.test(sentence.slice(0, m.index))) continue;
    check(expectationFor(facts, subjectBefore(sentence, m.index), 'brands'), m[1]);
  }

  // Engines: "five AI platforms", "2 engines".
  for (const m of sentence.matchAll(
    new RegExp(
      String.raw`(?<![\d.,$])${COUNT}\s+(?:AI\s+)?(?:platforms|engines|answer\s+engines)\b`,
      'gi',
    ),
  )) {
    const after = planAfter(sentence.slice(m.index + m[0].length));
    const subject: Subject = after
      ? { kind: 'plan', plan: after }
      : subjectBefore(sentence, m.index);
    check(expectationFor(facts, subject, 'engineCount'), m[1]);
  }

  // The trial's length: "7-day free trial", "the trial lasts 7 days".
  for (const re of [
    /(?<!\d)(\d{1,3})[\s-]?days?[\s-]+(?:free\s+)?trial\b/gi,
    /\btrial\s+(?:of|for|lasts?|is)\s+(\d{1,3})\s+days?\b/gi,
  ]) {
    for (const m of sentence.matchAll(re)) {
      check({ fact: 'trial.days', value: facts.trial.days, atLeast: false }, m[1]);
    }
  }

  // The trial's card: "the trial requires a card", while it starts without one.
  // Not said on a condition ("If the trial needs a card that day"): a trial
  // past the daily cap starts with one.
  if (facts.trial.withoutCard && !/\b(?:if|when|unless|whether|once)\b/i.test(sentence)) {
    for (const m of sentence.matchAll(
      /\btrial\b[^.]{0,80}?\b(?:requires?|needs?)\s+(?:a\s+)?(?:credit\s+|payment\s+)?card\b|\btrial\b[^.]{0,60}?\b(?:credit\s+)?card\s+(?:is\s+)?required\b/gi,
    )) {
      out.push({ fact: 'trial.withoutCard', said: m[0], expected: 'starts without a card' });
    }
  }
  return out;
}

/** Every plan fact `text` says that `facts` contradicts, by line; code blocks are skipped. */
export function planFactMismatches(text: string, facts: PublicPlanFacts): PlanFactMismatch[] {
  const out: PlanFactMismatch[] = [];
  let inCode = false;
  text.split('\n').forEach((raw, i) => {
    if (/^\s*(```|~~~)/.test(raw)) {
      inCode = !inCode;
      return;
    }
    if (inCode) return;
    for (const sentence of sentences(plain(raw))) {
      for (const m of sentenceMismatches(sentence, facts)) {
        out.push({ line: i + 1, ...m, sentence: sentence.trim() });
      }
    }
  });
  return out;
}
