import { LOW_SAMPLE_ANSWERS } from '@/lib/insights-summary';

/**
 * How an answer names a brand (#4242): in a list, in a sentence (headings
 * too) or in a table, read from the answer's own formatting (server
 * lib/answer-forms.js). An answer can use more than one, and counts in each.
 * One that came with no formatting has an unknown form, never a sentence.
 */

export const ANSWER_FORMS = ['list', 'text', 'table'] as const;
export type AnswerForm = (typeof ANSWER_FORMS)[number];

export function parseAnswerForm(value: unknown): AnswerForm | null {
  return (ANSWER_FORMS as readonly unknown[]).includes(value) ? (value as AnswerForm) : null;
}

/** The stored forms a label can show: none when unknown, or not read yet. */
export function parseAnswerForms(value: unknown): AnswerForm[] {
  return Array.isArray(value) ? ANSWER_FORMS.filter((form) => value.includes(form)) : [];
}

export interface FormRow {
  /** A platform's id, a competitor's id, or empty for your brand. */
  key: string;
  /** A competitor's name; null for a platform and for your brand. */
  name: string | null;
  /** Answers naming the brand, those read, and those of them whose form is known. */
  named: number;
  read: number;
  known: number;
  counts: Record<AnswerForm, number>;
}

/** A prompt whose answers put competitors in a list or table, and never you. */
export interface FormGap {
  promptId: string;
  text: string;
  /** Up to three competitors, most often there first. */
  names: string[];
  /** The newest such answer, to open. */
  resultId: string;
  platform: string;
}

export interface AnswerFormsData {
  /** The first UTC day whose forms were read, when the window has days that weren't. */
  countedFrom: string | null;
  platforms: FormRow[];
  /** Your brand first (when it is named), then the competitors, most named first. */
  brands: FormRow[];
  /** Every such prompt's count, and the first ones. */
  gapsTotal: number;
  gaps: FormGap[];
}

type Raw = Record<string, unknown>;
const num = (r: Raw, key: string): number => Number(r[key] ?? 0) || 0;
const list = (value: unknown): Raw[] => (Array.isArray(value) ? (value as Raw[]) : []);

const formRow = (r: Raw): FormRow => ({
  key: String(r.key ?? ''),
  name: typeof r.name === 'string' && r.name !== '' ? r.name : null,
  named: num(r, 'named'),
  read: num(r, 'read'),
  known: num(r, 'known'),
  counts: { list: num(r, 'list'), text: num(r, 'text'), table: num(r, 'table') },
});

/** mentions_answer_forms' jsonb (00793); null when there is nothing to read. */
export function parseAnswerFormsData(raw: unknown): AnswerFormsData | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Raw;
  return {
    countedFrom: typeof r.counted_from === 'string' ? r.counted_from : null,
    platforms: list(r.platforms).map(formRow),
    brands: list(r.brands).map(formRow),
    gapsTotal: num(r, 'gaps_total'),
    gaps: list(r.gaps).map((g) => ({
      promptId: String(g.prompt_id ?? ''),
      text: String(g.text ?? ''),
      names: Array.isArray(g.names) ? g.names.map(String) : [],
      resultId: String(g.result_id ?? ''),
      platform: String(g.platform ?? ''),
    })),
  };
}

/**
 * Whether a row's answers come without formatting to read: more of them
 * unknown than known. The few known ones would then speak for the rest.
 */
export const isFormUnknown = (row: FormRow): boolean => row.read - row.known > row.known;

/** Too few answers for a share to mean much. */
export const isLowFormSample = (row: FormRow): boolean => row.known < LOW_SAMPLE_ANSWERS;

/** The share of a row's answers in each form; together they can pass 100%. */
export function formShares(row: FormRow): Record<AnswerForm, number> | null {
  if (row.known === 0) return null;
  const of = (count: number) => (count * 100) / row.known;
  return { list: of(row.counts.list), text: of(row.counts.text), table: of(row.counts.table) };
}
