/**
 * The year in generated text.
 *
 * Generators wrote the year they ran in into prompts and opportunity titles
 * ("Top 10 CRM tools in 2026"), and the text froze with it: on New Year's Day
 * every such title reads a year out of date. Generators are now told the
 * current year and to leave years out unless the need is about one
 * (yearRule); those that write prompts, to leave them out altogether, and
 * their text is cleaned as well (promptYearRule, withoutYear). What was written before is shown with the current year
 * (refreshYears): a past year in an opportunity's title or question reads as
 * this year, and a range ("2025-2026") ends this year. Stored text is not
 * changed, and a tracked prompt's own text never is: it is what the prompt is
 * tracked by.
 *
 * web/src/lib/content/current-year.ts shows text the same way; change both
 * together.
 */

/**
 * Ansvisor writes opportunities and prompts since 2025. A year before that in
 * one is history ("since 2019"), not the year it was written in.
 */
export const FIRST_WRITTEN_YEAR = 2025;

export function currentYear(now = new Date()) {
  return now.getUTCFullYear();
}

/** The generators' rule, one line in their instructions. */
export function yearRule(year = currentYear()) {
  return `- Current year: ${year}. Leave years out unless the need is about a particular year (a tax rule, an event, a season); when one belongs, write ${year} or later, never an earlier year.`;
}

/**
 * The rule for a page's dated figures. A draft written on 29 December 2026
 * opened with 2025's market size: true, and two days from reading as two years
 * old. The day itself is in each prompt (todayLine).
 */
export const FRESH_FIGURES_RULE = `- A figure about a period (a market's size, sales, a growth rate) reads as current on the day the page is written. From October to December: this year's, and next year's when an official body or a reputable source has forecast it; never last year's. From January to September: this year's when there is one, else last year's. A forecast is said as a forecast, with whose it is. Never an older year's, unless the page is about that year or compares years: with nothing newer, leave the sentence out.`;

/** Today, for the prompts that hold FRESH_FIGURES_RULE. */
export function todayLine(now = new Date()) {
  return `Today is ${now.toISOString().slice(0, 10)}.`;
}

/**
 * The rule for generators that write prompts, stricter than yearRule: a
 * prompt is asked every day for months, and its text can't move on with the
 * year. Only a product's own model year may stay.
 */
export function promptYearRule(year = currentYear()) {
  return `- NO YEARS: these questions are asked every day for months, so never write a year as a point in time: not "in ${year}", "for ${year}", "summer ${year}" or "${year} prices", in any language. Ask the same question without it. The one exception is a product's own model year ("a ${year} model SUV").`;
}

/** A year next to a word for "model" is the product's own ("2026 model SUV"). */
const MODEL_YEAR =
  /20\d{2}(?:\s+yılı)?[\s-]*(?:mod[eè]l|年?\s*(?:モデル|式|款)|款|년형|년식|모델)|(?:mod[eè]l\p{L}*|موديل|طراز)(?:\s+(?:year|yılı|of|de|del|van|z|für))?\s+20\d{2}/giu;

/** A year, not a part of a range or a longer number. */
const YEAR =
  '(?<![\\d\\-\u2013\u2014/.,])20\\d{2}(?!\\d|\\s*[-\u2013\u2014/]\\s*\\d|[.,]\\d|\\s*[€$£₺]|\\s*(?:euros?|dollars?|usd|eur|tl|lira|km|kg)(?!\\p{L}))';

/** The ways a prompt says "in 2026", by language, each with the words that go with it. */
const POINTS_IN_TIME = [
  // Turkish: 2026 yılında, 2026'da, 2026 piyasasında, 2026 yaz tatili.
  `${YEAR}\\s+yılı(?:nda|nın)?(?:\\s+(?:için|itibarıyla|itibariyle|piyasasında))?(?!\\p{L})`,
  `${YEAR}['\u2019](?:da|de|ta|te)(?!\\p{L})`,
  `${YEAR}\\s+(?:için|piyasasında|piyasasına göre|şartlarında|koşullarında)(?!\\p{L})`,
  `${YEAR}(?=\\s+(?:yaz|kış|sezon))`,
  // English, German, French, Spanish, Italian, Portuguese, Dutch, Polish.
  `(?<!\\p{L})(?:in the year|in|for|of|during|im jahr|für das jahr|für|en l['\u2019]an|en|pour|para el año|para|en el año|del|de|nel|per il|di|em|voor|van|w|na)\\s+${YEAR}(?:\\s+roku)?(?!\\p{L})`,
  // Japanese, Chinese, Korean, Arabic.
  `${YEAR}\\s*年(?:における|に|の|的)?`,
  `${YEAR}\\s*년(?:에는|에|의)?`,
  `(?<!\\p{L})(?:في|ل)?\\s*(?:عام|سنة|لعام|لسنة)\\s+${YEAR}`,
  // A bare year at the end: "Best CRM tools 2026".
  `[\\s,(]+${YEAR}\\)?(?=\\s*[?.!؟？。]?\\s*$)`,
].map((pattern) => new RegExp(pattern, 'giu'));

/** What a year is needed for: what happened in it, not when the question is asked. */
const HAPPENED = /(?:since|released|launched|introduced|built|founded|born)(?:\s+in)?\s*$/i;

/**
 * A written prompt without the year it was written in ("Best cars in 2026?":
 * "Best cars?"). The model is told so (promptYearRule) and often writes one
 * all the same. A model year, a range, and a year in wording not known here
 * are left as they are. A year before FIRST_WRITTEN_YEAR is history.
 */
export function withoutYear(text) {
  if (!text || typeof text !== 'string' || !/20\d{2}/.test(text)) return text;
  const kept = [];
  let out = text.replace(MODEL_YEAR, (match) => {
    kept.push(match);
    return `\u0001${kept.length - 1}\u0002`;
  });
  for (const pattern of POINTS_IN_TIME) {
    out = out.replace(pattern, (match, offset, whole) => {
      if (Number(match.match(/20\d{2}/)[0]) < FIRST_WRITTEN_YEAR) return match;
      return HAPPENED.test(whole.slice(0, offset)) ? match : ' ';
    });
  }
  // eslint-disable-next-line no-control-regex -- the marks set above
  out = out.replace(/\u0001(\d+)\u0002/g, (_, i) => kept[Number(i)]);
  if (out === text) return text;
  out = out
    .replace(/\s+/g, ' ')
    .replace(/\s+([?.!,;:؟？。])/g, '$1')
    .replace(/^[\s,;:]+/, '')
    .trim();
  // Nothing left to ask: better the year than half a question.
  if (out.replace(/[^\p{L}]/gu, '').length < 4) return text;
  // The first word starts the sentence now; Turkish has its own capital i.
  if (/^\p{Lu}|^\d/u.test(text) && /^\p{Ll}/u.test(out)) {
    const turkish = /[ığş]/i.test(text);
    out = (turkish ? out[0].toLocaleUpperCase('tr') : out[0].toUpperCase()) + out.slice(1);
  }
  return out;
}

/** Words before a year that make it a point in time, not the year written in. */
const HISTORY = /\b(?:since|from|until|till|before|after|between|in early|in late)\s*$/i;

const YEARS = /\b(20\d{2})(?:(\s*[-–—/]\s*)(20\d{2}))?\b/g;

/**
 * The text with a past year written as the current one, and a range ending in
 * a past year moved to end this year ("2024-2025" in 2026: "2025-2026").
 * Years before FIRST_WRITTEN_YEAR, after one of the HISTORY words, or not
 * past are left alone.
 */
export function refreshYears(text, year = currentYear()) {
  if (!text || typeof text !== 'string') return text;
  return text.replace(YEARS, (match, first, dash, last, offset, whole) => {
    if (HISTORY.test(whole.slice(Math.max(0, offset - 16), offset))) return match;
    const end = Number(last ?? first);
    if (end < FIRST_WRITTEN_YEAR || end >= year) return match;
    if (!last) return String(year);
    const start = Number(first);
    if (start > end) return match;
    return `${start + (year - end)}${dash}${year}`;
  });
}
