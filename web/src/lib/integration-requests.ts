import { z } from 'zod';
import {
  OTHER_INTEGRATION_KEY,
  REQUEST_NOTE_MAX,
  REQUEST_NOTE_MIN,
  isSoonKey,
} from '@/config/integrations-soon';

/**
 * Integration requests (00571), checked the same way in the browser and on
 * the server: a Coming soon key, or a "Don't see yours?" note.
 */

/** Why a note was turned down. */
export type RequestNoteProblem = 'short' | 'long';

/**
 * A "Don't see yours?" note as it is kept: control characters dropped,
 * spaces and line breaks run together, trimmed, and 2–200 characters long.
 */
export function cleanRequestNote(
  value: unknown,
): { ok: true; note: string } | { ok: false; problem: RequestNoteProblem } {
  const text = typeof value === 'string' ? value : '';
  const note = text
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if ([...note].length < REQUEST_NOTE_MIN) return { ok: false, problem: 'short' };
  if ([...note].length > REQUEST_NOTE_MAX) return { ok: false, problem: 'long' };
  return { ok: true, note };
}

/** A Coming soon key: one the list names, never 'other' (its note goes through sendIntegrationRequest). */
export const soonKeySchema = z.string().refine((key) => isSoonKey(key));

/** The brand a request was made on, when one is picked (any id's shape: seed brands aren't RFC 4122). */
export const requestBrandSchema = z.guid().nullable();

/** Whether a stored key is the "Don't see yours?" one. */
export function isOtherRequest(key: string): boolean {
  return key === OTHER_INTEGRATION_KEY;
}
