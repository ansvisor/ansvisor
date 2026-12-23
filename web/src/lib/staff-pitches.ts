import { PITCH_EXTENSION_DAYS, pitchDeletesAt } from '@/lib/pitch-projects';

/**
 * A workspace's pitch projects on Ansvisor staff's page for its account
 * (00677, the owner's mockup G): every pitch it started, newest first, with
 * what staff may still do to each. Staff extend a pitch once by
 * PITCH_EXTENSION_DAYS, end it now, or delete it now; the server's hourly
 * sweep (pitch-sweep.js) does the rest. The rules only: the page reads the
 * rows with loadPitchProjects (staff-pitches-load.ts).
 */

export type StaffPitchState = 'running' | 'ended' | 'converted' | 'deleted';

export interface StaffPitch {
  id: string;
  brandId: string | null;
  brandName: string;
  domain: string;
  startedAt: string;
  expiresAt: string;
  extendedAt: string | null;
  endedAt: string | null;
  endedBy: 'expiry' | 'staff' | null;
  convertedAt: string | null;
  deletedAt: string | null;
}

/** How many pitches the card lists: far more than any plan starts in a few months. */
export const STAFF_PITCH_ROWS = 50;

export const STAFF_PITCH_COLUMNS =
  'id, brand_id, brand_name, domain, started_at, expires_at, extended_at, ended_at, ended_by, converted_at, deleted_at';

export interface StaffPitchRow {
  id: string;
  brand_id: string | null;
  brand_name: string;
  domain: string;
  started_at: string;
  expires_at: string;
  extended_at: string | null;
  ended_at: string | null;
  ended_by: string | null;
  converted_at: string | null;
  deleted_at: string | null;
}

export function toStaffPitch(row: StaffPitchRow): StaffPitch {
  return {
    id: row.id,
    brandId: row.brand_id,
    brandName: row.brand_name,
    domain: row.domain,
    startedAt: row.started_at,
    expiresAt: row.expires_at,
    extendedAt: row.extended_at,
    endedAt: row.ended_at,
    endedBy: row.ended_by === 'expiry' || row.ended_by === 'staff' ? row.ended_by : null,
    convertedAt: row.converted_at,
    deletedAt: row.deleted_at,
  };
}

/** Where a pitch is: a deleted or converted one is history; otherwise running until its end. */
export function staffPitchState(
  pitch: Pick<StaffPitch, 'expiresAt' | 'endedAt' | 'convertedAt' | 'deletedAt'>,
  now = new Date(),
): StaffPitchState {
  if (pitch.deletedAt) return 'deleted';
  if (pitch.convertedAt) return 'converted';
  if (pitch.endedAt || new Date(pitch.expiresAt).getTime() <= now.getTime()) return 'ended';
  return 'running';
}

/** The day an ended pitch is deleted, or a running one would be. */
export const staffPitchDeletesAt = (pitch: Pick<StaffPitch, 'expiresAt'>): Date =>
  pitchDeletesAt(new Date(pitch.expiresAt));

/**
 * Its end after staff extend it: PITCH_EXTENSION_DAYS past its end, or past
 * now for one that has ended, so an extended pitch always has its days.
 */
export function extendedPitchExpiry(expiresAt: string, now = new Date()): Date {
  const from = Math.max(new Date(expiresAt).getTime(), now.getTime());
  return new Date(from + PITCH_EXTENSION_DAYS * 24 * 60 * 60 * 1000);
}

/** What staff may do to it: extend once while it isn't history, end a running one, delete either. */
export function staffPitchActions(pitch: StaffPitch, now = new Date()) {
  const state = staffPitchState(pitch, now);
  const open = state === 'running' || state === 'ended';
  return {
    extend: open && !pitch.extendedAt,
    end: state === 'running',
    delete: open && pitch.brandId !== null,
  };
}
