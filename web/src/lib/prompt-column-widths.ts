import {
  parseLocationColumn,
  type PromptColumnId,
  type TableColumnId,
} from './prompt-table-columns';

/**
 * How wide each column of the Tracked Prompts table is. Only the rows in
 * sight are drawn, so a width read from them changes as the table scrolls
 * (owner, 28 Dec 2026). Each one is worked out from the column's heading and
 * the longest words a cell of it can hold, in the reader's language, never
 * from a row. The Prompt column takes the room left.
 */

/** Prompt: 320px for the text, and the cell's padding. */
export const PROMPT_COLUMN_MIN = 352;
/** + Add column, and the row's menu. */
export const ACTIONS_COLUMN = 60;

/** Both sides of a cell (`px-2`), and of a centered heading (`px-5`). */
const CELL = 16;
const CENTERED_HEAD = 40;
/** What stands beside a heading that isn't centered: the (?) and the sort's chevron. */
const HINT = 16;
const CHEVRON = 18;
/** The clock before "Within 24h", the spinner before "Analyzing". */
const ICON = 16;
/** A location's longer notes wrap at this width rather than widen its column. */
const LOCATION_NOTE = 104;

/** The words the columns show, in the reader's language. */
export interface PromptColumnWords {
  heading: (id: PromptColumnId) => string;
  /** A location column's two lines. */
  location: (id: TableColumnId) => readonly string[];
  statuses: readonly string[];
  stages: readonly string[];
  morePlatforms: string;
  frequencies: readonly string[];
  workStatuses: readonly string[];
  cited: string;
  /** Demand's notes, and the one with a spinner. */
  demandNone: string;
  analyzing: string;
  dates: readonly string[];
  lastRuns: readonly string[];
  nextRuns: readonly string[];
  /** Why a prompt has no answers yet, in the first answer column. */
  pending: readonly string[];
  /** The Positions button in words (a brand's first days); null for its icon. */
  seeAnswer: string | null;
}

/** A character's width as a share of the font's size: Inter's own, rounded up. */
function charWidth(char: string): number {
  if (/\p{M}|\p{Cf}/u.test(char)) return 0;
  if (/[\u3000-\u9fff\uac00-\ud7af\uff00-\uffef]/.test(char)) return 1.12;
  if (/\p{Script=Arabic}/u.test(char)) return 0.5;
  if (/[\s.,:;'’|!iIjlıİł·()]/.test(char)) return 0.31;
  if (/[ftr/-]/.test(char)) return 0.41;
  if (/[mwMW]/.test(char)) return 0.94;
  if (/\p{Lu}/u.test(char)) return 0.75;
  if (/[0-9+#%]/.test(char)) return 0.67;
  return 0.61;
}

/** About how wide a text is on one line, in px; never less than it is. */
export function textWidth(text: string, size: number): number {
  let ems = 0;
  for (const char of text) ems += charWidth(char);
  return Math.ceil(ems * size);
}

const widest = (texts: readonly string[], size: number) =>
  Math.max(0, ...texts.map((text) => textWidth(text, size)));

/** The columns whose heading starts at the cell's edge; the others are centered. */
const START_HEADINGS: readonly PromptColumnId[] = [
  'topic',
  'platforms',
  'positions',
  'volume',
  'source',
];

function headingWidth(id: PromptColumnId, words: PromptColumnWords): number {
  const label = textWidth(words.heading(id), 14);
  if (!START_HEADINGS.includes(id)) return label + CENTERED_HEAD;
  return label + CELL + HINT + (id === 'positions' ? 24 + CHEVRON : id === 'volume' ? CHEVRON : 0);
}

function cellWidth(id: PromptColumnId, words: PromptColumnWords): number {
  switch (id) {
    case 'topic':
      return 140;
    case 'stage':
      return widest(words.stages, 12);
    case 'status':
      return widest(words.statuses, 12) + 18;
    case 'platforms':
      return 3 * 18 + textWidth(words.morePlatforms, 12);
    case 'perDay':
      return widest(words.frequencies, 12);
    case 'work':
      // The chip with its chevron; the action link under it is 96px at most.
      return Math.max(widest(words.workStatuses, 12) + 38, textWidth(words.cited, 10), 96);
    case 'visibility':
      // The score, its bar and its change.
      return 36 + 8 + 64 + 8 + 36;
    case 'mentions':
    case 'citations':
    case 'runs':
      return textWidth('000,000', 14);
    case 'positions':
      return 24 + 88 + 8 + (words.seeAnswer === null ? 24 : textWidth(words.seeAnswer, 12) + 18);
    case 'citationPosition':
      // The change hangs off the centered number: as much room on both sides.
      return textWidth('#00.0', 14) + 2 * 36;
    case 'volume':
      return Math.max(textWidth(words.demandNone, 12), textWidth(words.analyzing, 12) + ICON);
    case 'competition':
      return 40;
    case 'source':
      return 208;
    case 'added':
      return widest(words.dates, 12);
    case 'lastRun':
      return Math.max(widest([...words.dates, ...words.lastRuns], 12), widest(words.nextRuns, 11));
  }
}

/** A location's column: its heading on two lines, and its notes, wrapped between words. */
function locationWidth(id: TableColumnId, words: PromptColumnWords): number {
  const longestWord = widest(
    words.pending.flatMap((note) => note.split(/\s+/)),
    11,
  );
  const notes = Math.min(widest(words.pending, 11) + ICON, LOCATION_NOTE);
  return Math.max(widest(words.location(id), 12), longestWord + ICON, notes) + CELL;
}

/**
 * Each shown column's width in px. `firstAnswer` is the answer column that
 * says why a prompt has no answers yet (pendingColumn): it holds that too.
 */
export function promptColumnWidths(
  columns: readonly TableColumnId[],
  firstAnswer: PromptColumnId | null,
  words: PromptColumnWords,
): number[] {
  return columns.map((id) => {
    if (parseLocationColumn(id)) return locationWidth(id, words);
    const column = id as PromptColumnId;
    const note =
      column === firstAnswer
        ? widest(words.pending, 11) + ICON + (column === 'positions' ? 24 : 0)
        : 0;
    return Math.max(headingWidth(column, words), Math.max(cellWidth(column, words), note) + CELL);
  });
}
