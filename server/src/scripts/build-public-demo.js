/**
 * Writes the public demo's snapshot (lib/demo/public-snapshot.js) into the web
 * app: web/src/lib/public-demo/snapshots/brewline.json. Run it after changing
 * the demo's data, and commit the file; public-snapshot.test.js fails while it
 * is out of date.
 *
 *   cd server && node src/scripts/build-public-demo.js
 *
 * It needs no .env and reaches no database: the demo's modules create their
 * client on import, so it is given an address that can't exist.
 */
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

process.env.SUPABASE_URL = 'http://demo.invalid';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'none';
process.env.SUPABASE_ANON_KEY = 'none';

const { buildPublicSnapshot, publicSnapshotJson } = await import('../lib/demo/public-snapshot.js');

const FILE = fileURLToPath(
  new URL('../../../web/src/lib/public-demo/snapshots/brewline.json', import.meta.url),
);
const text = publicSnapshotJson(await buildPublicSnapshot());
writeFileSync(FILE, text);
console.log(`Wrote ${FILE} (${Math.round(text.length / 1024)} KB)`);
process.exit(0);
