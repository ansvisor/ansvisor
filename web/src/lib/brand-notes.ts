import { z } from 'zod';

/**
 * A brand's own notes on the visibility trend (#4234, brand_notes, 00800):
 * what happened outside Ansvisor on a day, such as a new site or a campaign.
 * Their limits are the table's.
 */

export const NOTE_TITLE_MAX = 80;
export const NOTE_BODY_MAX = 1000;
/** Notes read for one range: the latest ones. */
export const NOTES_MAX = 200;

export interface BrandNote {
  id: string;
  /** The day it happened, 'YYYY-MM-DD'. */
  day: string;
  title: string;
  /** Empty without a longer text. */
  body: string;
}

/** The columns a note is read with. */
export const NOTE_COLUMNS = 'id, day, title, body';

/** A real calendar day: 2026-02-31 isn't one. */
const day = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((value) => {
    const at = new Date(`${value}T00:00:00Z`);
    return !Number.isNaN(at.getTime()) && at.toISOString().slice(0, 10) === value;
  });

export const noteInput = z.object({
  // guid, not uuid: the demo brand's id is made by hand.
  brandId: z.guid(),
  /** The note changed; without one, a new note. */
  id: z.guid().optional(),
  day,
  title: z.string().trim().min(1).max(NOTE_TITLE_MAX),
  body: z.string().trim().max(NOTE_BODY_MAX).default(''),
});

export type NoteInput = z.input<typeof noteInput>;

/** The notes as the table gives them (NOTE_COLUMNS); rows that aren't notes are left out. */
export function parseBrandNotes(rows: unknown): BrandNote[] {
  if (!Array.isArray(rows)) return [];
  return (rows as (Record<string, unknown> | null)[]).flatMap((r) => {
    if (
      !r ||
      typeof r.id !== 'string' ||
      typeof r.day !== 'string' ||
      typeof r.title !== 'string'
    ) {
      return [];
    }
    return [
      {
        id: r.id,
        day: r.day,
        title: r.title,
        body: typeof r.body === 'string' ? r.body : '',
      },
    ];
  });
}

/** Whether a day is in a range of days; an open end takes every day. */
export function dayInRange(
  value: string,
  range: { from: string | null; to: string | null },
): boolean {
  return (!range.from || value >= range.from) && (!range.to || value <= range.to);
}

/** A list with a saved note put in, replacing its earlier self, latest day first. */
export function withNote(notes: readonly BrandNote[], saved: BrandNote): BrandNote[] {
  return [saved, ...notes.filter((n) => n.id !== saved.id)].sort((a, b) =>
    b.day.localeCompare(a.day),
  );
}
