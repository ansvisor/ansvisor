/**
 * Dates as a reader sees them in a page's text: ISO ("2026-12-03"),
 * numeric ("03.12.2026", "12/3/2026") and written out with a month name in
 * English, Turkish, German, French or Spanish ("3 Dec 2026",
 * "December 3, 2026", "3 Aralık 2026"). Only whole dates are read, with a
 * day, a month and a year, so a copyright year or a price is never one.
 */

/** Month names and their short forms, by month, in the languages read. */
const MONTH_NAMES = [
  ['january', 'jan', 'ocak', 'oca', 'januar', 'janvier', 'janv', 'enero', 'ene'],
  ['february', 'feb', 'şubat', 'şub', 'februar', 'février', 'févr', 'febrero'],
  ['march', 'mar', 'mart', 'märz', 'mars', 'marzo'],
  ['april', 'apr', 'nisan', 'nis', 'avril', 'avr', 'abril', 'abr'],
  ['may', 'mayis', 'mai', 'mayo'],
  ['june', 'jun', 'haziran', 'haz', 'juni', 'juin', 'junio'],
  ['july', 'jul', 'temmuz', 'tem', 'juli', 'juillet', 'juil', 'julio'],
  ['august', 'aug', 'ağustos', 'ağu', 'août', 'agosto', 'ago'],
  ['september', 'sept', 'sep', 'eylül', 'eyl', 'septembre', 'septiembre', 'sept'],
  ['october', 'oct', 'ekim', 'eki', 'oktober', 'okt', 'octobre', 'octubre'],
  ['november', 'nov', 'kasim', 'kas', 'novembre', 'noviembre'],
  ['december', 'dec', 'aralik', 'ara', 'dezember', 'dez', 'décembre', 'déc', 'diciembre', 'dic'],
];
const MONTH_OF = new Map(MONTH_NAMES.flatMap((names, i) => names.map((name) => [name, i + 1])));
const MONTH = `(${[...MONTH_OF.keys()].sort((a, b) => b.length - a.length).join('|')})\\.?`;

const DAY = String.raw`(\d{1,2})(?:st|nd|rd|th|er|\.|º)?`;
const YEAR = String.raw`((?:19|20)\d{2})`;
const NOT_BEFORE = String.raw`(?<![\p{L}\p{N}])`;
const NOT_AFTER = String.raw`(?![\p{L}\p{N}])`;

/** Each way a date is written, and which of its groups hold the day, the month and the year. */
const FORMATS = [
  { re: String.raw`(\d{4})-(\d{1,2})-(\d{1,2})(?=t\d|${NOT_AFTER})`, y: 1, m: 2, d: 3 },
  { re: String.raw`(\d{1,2})([./])(\d{1,2})\2${YEAR}${NOT_AFTER}`, numeric: true },
  {
    re: String.raw`${DAY}(?:\sde)?\s${MONTH}(?:\sde)?,?\s${YEAR}${NOT_AFTER}`,
    d: 1,
    m: 2,
    y: 3,
  },
  { re: String.raw`${MONTH}\s${DAY},?\s${YEAR}${NOT_AFTER}`, m: 1, d: 2, y: 3 },
].map((format) => ({ ...format, re: new RegExp(NOT_BEFORE + format.re, 'gu') }));

/**
 * Text as dates are matched in: lower case, Turkish's dotted and dotless i
 * read as i, with every character where it was, so a match's index is the
 * original text's.
 */
export function dateText(text) {
  return String(text ?? '')
    .replace(/[İı]/g, 'i')
    .replace(/\s/g, ' ')
    .toLowerCase();
}

/** A calendar day as YYYY-MM-DD, or null when there is no such day. */
function dayOf(y, m, d) {
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  const t = Date.UTC(y, m - 1, d);
  if (new Date(t).getUTCDate() !== d) return null;
  return new Date(t).toISOString().slice(0, 10);
}

/**
 * The whole dates in a text, in the order they're written: where each
 * starts, its length, and its day (YYYY-MM-DD). A numeric date is read day
 * first, as most of the world writes it, except in English with a slash
 * ("12/3/2026" is 3 December); a part over 12 says which is the day.
 * @param {string} text
 * @param {string|null} [language] a two-letter code
 * @returns {{ index: number, length: number, day: string, text: string }[]}
 */
export function findDates(text, language = null) {
  const lower = dateText(text);
  const found = [];
  const taken = [];
  for (const format of FORMATS) {
    for (const match of lower.matchAll(format.re)) {
      const start = match.index;
      const end = start + match[0].length;
      if (taken.some(([a, b]) => start < b && end > a)) continue;
      let day;
      if (format.numeric) {
        const [a, sep, b, y] = [Number(match[1]), match[2], Number(match[3]), Number(match[4])];
        const monthFirst = b > 12 || (a <= 12 && sep === '/' && language === 'en');
        day = monthFirst ? dayOf(y, a, b) : dayOf(y, b, a);
      } else {
        const month = (g) => (/^\d+$/.test(g) ? Number(g) : MONTH_OF.get(g.replace(/\.$/, '')));
        day = dayOf(Number(match[format.y]), month(match[format.m]), Number(match[format.d]));
      }
      if (!day) continue;
      taken.push([start, end]);
      found.push({ index: start, length: end - start, day, text: text.slice(start, end) });
    }
  }
  return found.sort((a, b) => a.index - b.index);
}

/** A date a page gives in its markup ("2026-12-03T10:00:00+03:00") as its calendar day, or null. */
export function markupDay(value) {
  if (typeof value !== 'string') return null;
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(value.trim());
  if (iso) return dayOf(Number(iso[1]), Number(iso[2]), Number(iso[3]));
  return findDates(value)[0]?.day ?? null;
}
