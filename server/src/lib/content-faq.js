import { z } from 'zod';

/**
 * Every written page ends with a FAQ of 6 to 8 questions (owner request
 * 2026-12-02): the writer is asked for it, and a page that comes back with
 * fewer than FAQ_MINIMUM is given one pass to extend it. A page whose rules
 * ask for fewer (a short page type's Rules › questions) is held to that.
 */

export const FAQ_TARGET_MIN = 6;
export const FAQ_MAX = 8;
export const FAQ_MINIMUM = 5;

/** The writer's FAQ lines. */
export const FAQ_PROMPT = `End the page with a FAQ (faqHeading and faq): ${FAQ_TARGET_MIN} to ${FAQ_MAX} questions, never fewer than ${FAQ_MINIMUM} unless the topic truly has no more. Draw them from the questions and AI searches above, and from questions buyers ask about the products or catalog when the brand sells products. Each answer is short and direct, one to three sentences, with facts from your data only. No filler questions, no repeats.`;

/** The questions a page needs at least: the rules' own number when lower. */
export function faqMinimum(rules = []) {
  const rule = rules.find((r) => r.key === 'faq');
  const n = Number.parseInt(String(rule?.detail ?? '').match(/\d+/)?.[0] ?? '', 10);
  return Number.isInteger(n) && n > 0 ? Math.min(FAQ_MINIMUM, n) : FAQ_MINIMUM;
}

const filled = (item) => String(item?.question ?? '').trim() && String(item?.answer ?? '').trim();

/** Whether the page's FAQ is below `minimum`. */
export function faqShort(page, minimum = FAQ_MINIMUM) {
  return (page.faq ?? []).filter(filled).length < minimum;
}

export const faqExtendSchema = z.object({
  faqHeading: z.string().describe('The FAQ section heading in the page language.'),
  faq: z.array(z.object({ question: z.string(), answer: z.string() })).max(FAQ_MAX),
});

const key = (q) =>
  String(q ?? '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

/** What asks the model to add questions: the page's facts, what to draw from, how many. */
export function faqExtendPrompt({ page, questions = [], products = [], language = '' }) {
  const have = page.faq.filter(filled);
  const need = Math.max(FAQ_TARGET_MIN - have.length, 1);
  return `The page below needs a FAQ of ${FAQ_TARGET_MIN} to ${FAQ_MAX} questions; it has ${have.length}. Return the whole FAQ: the existing questions unchanged, then ${need} or more new ones, ${FAQ_MAX} at most. Draw the new ones from these questions and AI searches people ask:\n${questions.map((q) => `- ${q}`).join('\n') || '- none'}${products.length ? `\nand from questions buyers ask about these products: ${products.join('; ')}` : ''}\nEach answer is short and direct, one to three sentences, from the page's facts only (never invent numbers, prices or names). No filler, no repeats.${have.length ? '' : ' Give faqHeading too.'}\n\nThe page:\n${JSON.stringify({ title: page.title, intro: page.intro, sections: page.sections.map((s) => ({ heading: s.heading, paragraphs: s.paragraphs })), faqHeading: page.faqHeading, faq: have })}\n\nWrite in ${language || "the page's language"}.`;
}

/** The page's FAQ with the answer's new questions added (no repeat), eight at most. */
export function mergeFaq(page, extra) {
  const seen = new Set();
  const faq = [];
  for (const item of [...(page.faq ?? []), ...(extra?.faq ?? [])]) {
    if (!filled(item) || seen.has(key(item.question))) continue;
    seen.add(key(item.question));
    faq.push(item);
  }
  return {
    ...page,
    faqHeading: String(page.faqHeading ?? '').trim() ? page.faqHeading : (extra?.faqHeading ?? ''),
    faq: faq.slice(0, FAQ_MAX),
  };
}

/**
 * The page with a FAQ of enough questions: when it is below `minimum`, one
 * `ask(prompt)` (the model's answer, or null) extends it. A failed or short
 * answer leaves what it has: the topic may truly lack more.
 */
export async function enoughFaq({
  page,
  ask,
  minimum = FAQ_MINIMUM,
  questions,
  products,
  language,
}) {
  if (!faqShort(page, minimum)) return page;
  const answer = await ask(faqExtendPrompt({ page, questions, products, language }));
  return answer ? mergeFaq(page, answer) : page;
}
