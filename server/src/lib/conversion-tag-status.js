/**
 * Whether a brand's conversions tag works (00615), for the conversions card
 * in Settings › Brands › Tracking: when the server last took an event from
 * a tag installed with conversions (brands.conversion_tag_seen_at), and the
 * brand's latest test conversion from the card's Test link
 * (conversion_test_at, conversion_test_goal, conversion_test_path).
 *
 * The time seen is written at most once per brand every TAG_SEEN_EVERY_MS,
 * remembered here in memory, so a busy site's events cost no write each:
 * the card says "seen 5 minutes ago", never to the second. A test's
 * conversion is written each time, with the time seen. Always for the
 * brand resolved from the tracking code, never an id from the body. Best
 * effort: a write that fails (a server deployed before 00615 is applied) is
 * logged, and the event goes on as before.
 */

import supabaseAdmin from '../config/supabase.js';
import logger from './logger.js';
import { eventUrl, readEvent } from './traffic-events.js';

/**
 * A test from the Test link: an event the snippet marked test: 1, read with
 * the journey events' schema (traffic-events.js). It is never a journey's
 * row and never an AI visit: it says the tag works and, for a conversion,
 * which goal it sent from which page. Its first visit is the test's own,
 * not an AI source's. Null when the body isn't a test, or is malformed.
 *
 * @returns {{ kind: 'page'|'conversion', goal: string|null, path: string } | null}
 */
export function testEvent(body) {
  const event = readEvent(body);
  if (!event || event.test !== 1) return null;
  const url = eventUrl(event.u);
  if (!url) return null;
  // The page's path as stored: no query string, an email segment masked.
  const path = url.slice(new URL(url).origin.length) || '/';
  if (event.k === 'pv') return { kind: 'page', goal: null, path };
  if (!event.g) return null;
  return { kind: 'conversion', goal: event.g, path };
}

/** How often a brand's time seen is written, at most. */
export const TAG_SEEN_EVERY_MS = 10 * 60_000;
/** Brands remembered at most; the one written longest ago goes first. */
export const MAX_REMEMBERED_BRANDS = 10_000;

/** brand id → when its time seen was last written (ms), oldest first. */
const lastWritten = new Map();

function remember(brandId, now) {
  lastWritten.delete(brandId);
  if (lastWritten.size >= MAX_REMEMBERED_BRANDS) {
    lastWritten.delete(lastWritten.keys().next().value);
  }
  lastWritten.set(brandId, now);
}

/**
 * Notes an event the brand's conversions tag sent and the server took (a
 * page or a conversion, a test's too): the time seen when it's due, and a
 * test's conversion (testEvent) always.
 *
 * @param {string} brandId
 * @param {{ kind: 'page'|'conversion', goal: string|null, path: string } | null} test
 * @param {{ now?: number }} [options]
 */
export async function noteConversionTag(brandId, test, { now = Date.now() } = {}) {
  const testConversion = test?.kind === 'conversion';
  const last = lastWritten.get(brandId);
  if (!testConversion && last !== undefined && now - last < TAG_SEEN_EVERY_MS) return;
  remember(brandId, now);
  const at = new Date(now).toISOString();
  const fields = { conversion_tag_seen_at: at };
  if (testConversion) {
    fields.conversion_test_at = at;
    fields.conversion_test_goal = test.goal;
    fields.conversion_test_path = test.path;
  }
  try {
    const { error } = await supabaseAdmin.from('brands').update(fields).eq('id', brandId);
    if (error) throw new Error(error.message);
  } catch (err) {
    logger.warn({ err }, 'conversion tag status write failed');
  }
}

// Test hook — what is written depends on what is remembered.
export function clearConversionTagNotes() {
  lastWritten.clear();
}
