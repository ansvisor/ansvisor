/**
 * How an answer names a brand (#4242): in a list, in a sentence or in a table,
 * read from the answer's own formatting, line by line. An answer can name it
 * in more than one form, and then has each. A heading reads as a sentence.
 *
 * An answer that arrives with no formatting at all says nothing about its
 * form when it has more than one line: its lists and tables were flattened
 * into lines. Its form is 'unknown', never a sentence. One plain paragraph is
 * a sentence.
 */

/** The forms, in the order they are stored and shown. */
export const FORMS = ['list', 'text', 'table'];
export const UNKNOWN_FORM = 'unknown';

/** "- x", "* x", "• x", "1. x", "2) x", "1️⃣ x", in a quote or bold too. */
const LIST_ITEM =
  /^[ \t>]*(?:\*\*|__)?(?:[-*+•‣▪◦●○][ \t]+|\(?\d{1,3}[.)、][ \t]*(?=\D)|\d\uFE0F?\u20E3[ \t]*)\S/u;
/** "|---|:--:|": the line that makes the lines around it a table. */
const TABLE_RULE = /^[ \t>]*\|?[ \t]*:?-{2,}:?[ \t]*(?:\|[ \t]*:?-{2,}:?[ \t]*)+\|?[ \t]*$/;
const TABLE_ROW = /^[ \t>]*\|.*\|[ \t]*$/;
/**
 * A mark of formatting: a heading, bold, code or a rule. Not a link: a plain
 * text keeps those.
 */
const MARKS =
  /^[ \t]*#{1,6}[ \t]+\S|\*\*[^*\n]+\*\*|__[^_\n]+__|`[^`\n]+`|^[ \t]*(?:-{3,}|\*{3,})[ \t]*$/m;

/** Each line's form, with where it starts in the text. */
function readLines(text) {
  const lines = [];
  let at = 0;
  for (const line of text.split('\n')) {
    lines.push({ at, line, form: 'text' });
    at += line.length + 1;
  }
  lines.forEach((l, i) => {
    if (TABLE_RULE.test(l.line)) {
      l.form = 'table';
      // Its header is the line above, its rows the ones below with a column mark.
      if (i > 0 && lines[i - 1].line.includes('|')) lines[i - 1].form = 'table';
      for (let j = i + 1; j < lines.length && lines[j].line.includes('|'); j += 1) {
        lines[j].form = 'table';
      }
    } else if (TABLE_ROW.test(l.line)) {
      l.form = 'table';
    }
  });
  let inItem = false;
  for (const l of lines) {
    if (l.form === 'table') inItem = false;
    else if (LIST_ITEM.test(l.line)) {
      l.form = 'list';
      inItem = true;
    } else if (l.line.trim() !== '') {
      // An item's own second paragraph is indented under it.
      if (inItem && /^(?: {2,}|\t)/.test(l.line)) l.form = 'list';
      else inItem = false;
    }
  }
  return lines;
}

/**
 * A reader of one answer's forms: give it the matchable text the names were
 * found in (response-parser.js), then ask with a brand's ranges.
 *
 * @param {string} text
 * @returns {(ranges: [number, number][]) => string[] | null} its forms, or null when not named
 */
export function formReader(text) {
  let lines = null;
  let formatted = true;
  return (ranges) => {
    if (ranges.length === 0) return null;
    if (!lines) {
      lines = readLines(text);
      formatted =
        MARKS.test(text) ||
        lines.some((l) => l.form !== 'text') ||
        lines.filter((l) => l.line.trim() !== '').length < 2;
    }
    if (!formatted) return [UNKNOWN_FORM];
    const found = new Set();
    let i = 0;
    for (const [start] of ranges) {
      while (i + 1 < lines.length && lines[i + 1].at <= start) i += 1;
      found.add(lines[i].form);
    }
    return FORMS.filter((form) => found.has(form));
  };
}
