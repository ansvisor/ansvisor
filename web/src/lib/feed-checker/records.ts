/**
 * Product feeds read a piece at a time, so a file of any size is never held
 * whole: each reader takes the text as it comes and hands over the products
 * that are complete. Rows are numbered as people see them: a spreadsheet's
 * row (the header is 1), a line of a JSONL file, or an XML feed's nth item.
 */

export interface FeedRecord {
  row: number;
  /** By field name as the file writes it. A repeated or listed field has several values. */
  fields: Map<string, string | string[]>;
  /** The line couldn't be read (JSONL only). */
  unreadable?: true;
}

export interface FeedReader {
  push(text: string): FeedRecord[];
  end(): FeedRecord[];
}

export type FeedFormat = 'csv' | 'tsv' | 'jsonl' | 'xml';
/** Why a file can't be read as a feed; the page says what to do about each. */
export type FeedFileProblem =
  | 'empty'
  | 'excel'
  | 'compressed'
  | 'encoding'
  | 'jsonArray'
  | 'notFeed'
  | 'tooLongRow'
  | 'unreadable';

export class FeedFileError extends Error {
  constructor(readonly problem: FeedFileProblem) {
    super(problem);
    this.name = 'FeedFileError';
  }
}

/** A product, or a part of the file with none, longer than this isn't a feed's. */
const MAX_PENDING = 8 * 1024 * 1024;

/** The header's delimiter: the one it has most of outside quotes. */
export function delimiterOf(header: string): string {
  const bare = header.replace(/"[^"]*"/g, '');
  const count = (delimiter: string) => bare.split(delimiter).length - 1;
  return ['\t', ',', ';', '|'].reduce((best, next) => (count(next) > count(best) ? next : best));
}

/** CSV and TSV: quoted fields, doubled quotes, line breaks inside quotes, CRLF or LF. */
export function csvReader(delimiter: string): FeedReader {
  let header: string[] | null = null;
  let row = 0;
  let cells: string[] = [];
  let cell = '';
  let quoted = false;
  /** The last character was a quote that may close the field, or a CR that may start a CRLF. */
  let held: '"' | '\r' | null = null;
  let size = 0;

  const endRow = (out: FeedRecord[]) => {
    cells.push(cell);
    cell = '';
    size = 0;
    const read = cells;
    cells = [];
    row += 1;
    if (read.length === 1 && !read[0].trim()) return;
    if (!header) {
      header = read.map((name) => name.trim());
      return;
    }
    const fields = new Map<string, string | string[]>();
    header.forEach((name, i) => {
      if (name && !fields.has(name)) fields.set(name, read[i] ?? '');
    });
    out.push({ row, fields });
  };

  return {
    push(text) {
      const out: FeedRecord[] = [];
      for (const ch of text) {
        if (held === '\r') {
          held = null;
          if (ch === '\n') continue;
        }
        if (held === '"') {
          held = null;
          if (ch === '"') {
            cell += '"';
            continue;
          }
          quoted = false;
        } else if (quoted) {
          if (ch === '"') held = '"';
          else cell += ch;
          if (++size > MAX_PENDING) throw new FeedFileError('tooLongRow');
          continue;
        }
        if (ch === '"' && cell === '') quoted = true;
        else if (ch === delimiter) {
          cells.push(cell);
          cell = '';
        } else if (ch === '\n' || ch === '\r') {
          endRow(out);
          if (ch === '\r') held = '\r';
        } else cell += ch;
        if (++size > MAX_PENDING) throw new FeedFileError('tooLongRow');
      }
      return out;
    },
    end() {
      const out: FeedRecord[] = [];
      if (cell || cells.length) endRow(out);
      return out;
    },
  };
}

const textOf = (value: unknown): string =>
  typeof value === 'string' ? value : value == null ? '' : JSON.stringify(value);

/** JSONL: a product a line. */
export function jsonlReader(): FeedReader {
  let pending = '';
  let row = 0;
  const line = (text: string): FeedRecord[] => {
    row += 1;
    if (!text.trim()) return [];
    let value: unknown;
    try {
      value = JSON.parse(text);
    } catch {
      return [{ row, fields: new Map(), unreadable: true }];
    }
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
      return [{ row, fields: new Map(), unreadable: true }];
    }
    const fields = new Map(
      Object.entries(value).map(([name, v]): [string, string | string[]] => [
        name,
        Array.isArray(v) ? v.map(textOf) : textOf(v),
      ]),
    );
    return [{ row, fields }];
  };
  return {
    push(text) {
      const lines = (pending + text).split('\n');
      pending = lines.pop()!;
      if (pending.length > MAX_PENDING) throw new FeedFileError('tooLongRow');
      return lines.flatMap(line);
    },
    end: () => (pending ? line(pending) : []),
  };
}

const ENTITIES: Readonly<Record<string, string>> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
};

/** Text between tags: its CDATA as it is, its entities read. */
function xmlText(raw: string): string {
  return raw
    .split(/(<!\[CDATA\[[\s\S]*?\]\]>)/)
    .map((part) =>
      part.startsWith('<![CDATA[')
        ? part.slice(9, -3)
        : part.replace(/<[^>]*>/g, '').replace(/&(#x?[\da-f]+|\w+);/gi, (whole, name: string) => {
            if (name[0] !== '#') return ENTITIES[name] ?? whole;
            const code = /^#x/i.test(name)
              ? Number.parseInt(name.slice(2), 16)
              : Number(name.slice(1));
            return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
          }),
    )
    .join('')
    .trim();
}

/** An item's own fields, not what is inside them: a price under g:shipping isn't the product's. */
function xmlFields(block: string): Map<string, string | string[]> {
  const fields = new Map<string, string | string[]>();
  const tag = /<!\[CDATA\[[\s\S]*?\]\]>|<!--[\s\S]*?-->|<(\/?)([\w:.-]+)([^>]*?)(\/?)>/g;
  let depth = 0;
  let name = '';
  let start = 0;
  const add = (value: string) => {
    const before = fields.get(name);
    if (before === undefined) fields.set(name, value);
    else fields.set(name, [...(typeof before === 'string' ? [before] : before), value]);
  };
  for (let m = tag.exec(block); m; m = tag.exec(block)) {
    const [, closing, tagName, attributes, empty] = m;
    if (!tagName) continue;
    if (closing) {
      depth -= 1;
      if (depth === 0 && name) add(xmlText(block.slice(start, m.index)));
      continue;
    }
    if (depth === 0) {
      name = tagName.replace(/^g:/, '');
      start = tag.lastIndex;
      if (empty) {
        // Atom's <link href="…"/>: the product's own page, not the other kinds.
        const href = /\bhref\s*=\s*(["'])(.*?)\1/.exec(attributes)?.[2];
        const rel = /\brel\s*=\s*(["'])(.*?)\1/.exec(attributes)?.[2] ?? 'alternate';
        if (href && rel === 'alternate') add(xmlText(href));
      }
    }
    if (!empty) depth += 1;
  }
  return fields;
}

/** Google's product feed: RSS items, or Atom entries. */
export function xmlReader(element: 'item' | 'entry'): FeedReader {
  const pattern = new RegExp(`<${element}(?:\\s[^>]*)?>([\\s\\S]*?)</${element}\\s*>`, 'g');
  let pending = '';
  let row = 0;
  return {
    push(text) {
      pending += text;
      const out: FeedRecord[] = [];
      let end = 0;
      pattern.lastIndex = 0;
      for (let m = pattern.exec(pending); m; m = pattern.exec(pending)) {
        row += 1;
        end = pattern.lastIndex;
        out.push({ row, fields: xmlFields(m[1]) });
      }
      pending = pending.slice(end);
      if (pending.length > MAX_PENDING) throw new FeedFileError('tooLongRow');
      return out;
    },
    end: () => [],
  };
}

/** The reader for a file that starts with this text. */
export function readerFor(start: string): { format: FeedFormat; reader: FeedReader } {
  const head = start.trimStart();
  if (!head) throw new FeedFileError('empty');
  if (head.startsWith('<')) {
    const atom = /<feed[\s>]/.test(head);
    if (!atom && !/<rss[\s>]/.test(head)) throw new FeedFileError('notFeed');
    return { format: 'xml', reader: xmlReader(atom ? 'entry' : 'item') };
  }
  if (head.startsWith('{')) return { format: 'jsonl', reader: jsonlReader() };
  if (/^\[\s*[{\]]/.test(head)) throw new FeedFileError('jsonArray');
  const delimiter = delimiterOf(head.slice(0, head.search(/\r|\n|$/)));
  return { format: delimiter === '\t' ? 'tsv' : 'csv', reader: csvReader(delimiter) };
}
