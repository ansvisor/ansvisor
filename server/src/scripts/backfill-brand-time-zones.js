/**
 * Give each brand from before 00627 a daily tracking time zone: its market's
 * main zone (lib/brand-time-zone-backfill.js), so it runs at about 03:00
 * there instead of in the 02:00 UTC batch. Brands that already have one,
 * picked by someone or given at creation, are never touched.
 *
 * Run (from server/), after 00627 and the hourly scheduler are released:
 *   node src/scripts/backfill-brand-time-zones.js [options]
 *
 * Options:
 *   --pause-ms N      wait after each update (default 50)
 *   --from-brand ID   resume: start at this brand (brands go by id)
 *   --dry-run         print how many brands per zone, write nothing
 *
 * Safe to stop and run again: an update sets only an empty zone, and a run
 * reads only brands without one. On a failure it prints the --from-brand to
 * resume with, and exits 1.
 */

import 'dotenv/config';
import { parseArgs } from 'node:util';
import supabaseAdmin from '../config/supabase.js';
import {
  BRAND_TIME_ZONES_PAUSE_MS,
  backfillBrandTimeZones,
} from '../lib/brand-time-zone-backfill.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function options() {
  const { values } = parseArgs({
    options: {
      'pause-ms': { type: 'string' },
      'from-brand': { type: 'string' },
      'dry-run': { type: 'boolean' },
    },
  });
  if (values['from-brand'] !== undefined && !UUID.test(values['from-brand'])) {
    throw new Error('--from-brand must be a brand id (lower-case uuid)');
  }
  const pause =
    values['pause-ms'] === undefined ? BRAND_TIME_ZONES_PAUSE_MS : Number(values['pause-ms']);
  if (!Number.isInteger(pause) || pause < 0)
    throw new Error('--pause-ms must be a whole number >= 0');
  return {
    pauseMs: pause,
    fromBrand: values['from-brand'] ?? null,
    dryRun: values['dry-run'] ?? false,
  };
}

async function main() {
  const done = await backfillBrandTimeZones({ ...options(), db: supabaseAdmin });
  console.log(
    `Done: ${done.set} brand(s) given a zone, ${done.unknown} left in the 02:00 UTC batch.`,
  );
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
