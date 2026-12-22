/**
 * The 00627 backfill: gives each brand that has no daily tracking time zone
 * (brands.tracking_time_zone) the main time zone of its market, so it runs
 * at about 03:00 there (lib/tracking-schedule.js) instead of in the one
 * 02:00 UTC batch. Brands made since 00627 have their creator's zone; this
 * is for the ones from before, whose creator's zone the server never saw.
 * Run by src/scripts/backfill-brand-time-zones.js, which has the options.
 *
 * The market is the brand's country (brands.region) and, for a US brand, its
 * state (brands.state): MARKET_ZONES and US_STATE_ZONES name one zone each,
 * the one most of the country (or state) lives in. A brand whose market isn't
 * listed is left in the 02:00 UTC batch, and counted.
 *
 * One update per brand, by its id and only while its zone is still empty:
 * a run can be stopped and run again, changes nothing twice, and never
 * overwrites a zone someone picked. Brands go by id, so `fromBrand` resumes
 * where a run stopped. Updates go one at a time with a pause, as this shares
 * the instance with live dashboards. Demo brands (00380) are never tracked
 * and are left alone.
 */

/** The main IANA zone of each market the app offers (web config/prompt-options.ts). */
export const MARKET_ZONES = Object.freeze({
  AE: 'Asia/Dubai',
  AR: 'America/Argentina/Buenos_Aires',
  AT: 'Europe/Vienna',
  AU: 'Australia/Sydney',
  BE: 'Europe/Brussels',
  BR: 'America/Sao_Paulo',
  CA: 'America/Toronto',
  CH: 'Europe/Zurich',
  CL: 'America/Santiago',
  CO: 'America/Bogota',
  CZ: 'Europe/Prague',
  DE: 'Europe/Berlin',
  DK: 'Europe/Copenhagen',
  EG: 'Africa/Cairo',
  ES: 'Europe/Madrid',
  FI: 'Europe/Helsinki',
  FR: 'Europe/Paris',
  GB: 'Europe/London',
  GR: 'Europe/Athens',
  HU: 'Europe/Budapest',
  ID: 'Asia/Jakarta',
  IE: 'Europe/Dublin',
  IL: 'Asia/Jerusalem',
  IN: 'Asia/Kolkata',
  IT: 'Europe/Rome',
  JP: 'Asia/Tokyo',
  KE: 'Africa/Nairobi',
  KR: 'Asia/Seoul',
  KW: 'Asia/Kuwait',
  MA: 'Africa/Casablanca',
  MX: 'America/Mexico_City',
  MY: 'Asia/Kuala_Lumpur',
  NG: 'Africa/Lagos',
  NL: 'Europe/Amsterdam',
  NO: 'Europe/Oslo',
  NZ: 'Pacific/Auckland',
  PE: 'America/Lima',
  PH: 'Asia/Manila',
  PK: 'Asia/Karachi',
  PL: 'Europe/Warsaw',
  PT: 'Europe/Lisbon',
  QA: 'Asia/Qatar',
  RO: 'Europe/Bucharest',
  SA: 'Asia/Riyadh',
  SE: 'Europe/Stockholm',
  SG: 'Asia/Singapore',
  TH: 'Asia/Bangkok',
  TR: 'Europe/Istanbul',
  TW: 'Asia/Taipei',
  // The older name: every database's zone list has it, not only the newest.
  UA: 'Europe/Kiev',
  US: 'America/New_York',
  VN: 'Asia/Ho_Chi_Minh',
  ZA: 'Africa/Johannesburg',
});

const EASTERN = 'America/New_York';
const CENTRAL = 'America/Chicago';
const MOUNTAIN = 'America/Denver';
const PACIFIC = 'America/Los_Angeles';

/** A US brand's state (USPS code) → the zone most of the state lives in. */
export const US_STATE_ZONES = Object.freeze({
  AK: 'America/Anchorage',
  AL: CENTRAL,
  AR: CENTRAL,
  AZ: 'America/Phoenix',
  CA: PACIFIC,
  CO: MOUNTAIN,
  CT: EASTERN,
  DC: EASTERN,
  DE: EASTERN,
  FL: EASTERN,
  GA: EASTERN,
  HI: 'Pacific/Honolulu',
  IA: CENTRAL,
  ID: 'America/Boise',
  IL: CENTRAL,
  IN: 'America/Indiana/Indianapolis',
  KS: CENTRAL,
  KY: EASTERN,
  LA: CENTRAL,
  MA: EASTERN,
  MD: EASTERN,
  ME: EASTERN,
  MI: 'America/Detroit',
  MN: CENTRAL,
  MO: CENTRAL,
  MS: CENTRAL,
  MT: MOUNTAIN,
  NC: EASTERN,
  ND: CENTRAL,
  NE: CENTRAL,
  NH: EASTERN,
  NJ: EASTERN,
  NM: MOUNTAIN,
  NV: PACIFIC,
  NY: EASTERN,
  OH: EASTERN,
  OK: CENTRAL,
  OR: PACIFIC,
  PA: EASTERN,
  RI: EASTERN,
  SC: EASTERN,
  SD: CENTRAL,
  TN: CENTRAL,
  TX: CENTRAL,
  UT: MOUNTAIN,
  VA: EASTERN,
  VT: EASTERN,
  WA: PACIFIC,
  WI: CENTRAL,
  WV: EASTERN,
  WY: MOUNTAIN,
});

export const BRAND_TIME_ZONES_PAUSE_MS = 50;
/** Rows a read pages through at a time (PostgREST's default ceiling). */
const PAGE = 1000;

const sleepFor = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * The zone of a brand's market: its US state's when it has one, else its
 * country's; null for a market neither list names.
 *
 * @param {{ region?: string | null, state?: string | null }} brand
 * @returns {string | null}
 */
export function marketTimeZone({ region, state }) {
  const country = typeof region === 'string' ? region.trim().toUpperCase() : '';
  if (country === 'US' && typeof state === 'string') {
    const zone = US_STATE_ZONES[state.trim().toUpperCase()];
    if (zone) return zone;
  }
  return MARKET_ZONES[country] ?? null;
}

/** Every non-demo brand without a zone, by id, from `fromBrand` on. */
async function brandsWithoutZone(db, fromBrand) {
  const brands = [];
  for (let from = 0; ; from += PAGE) {
    let query = db
      .from('brands')
      .select('id, region, state')
      .is('tracking_time_zone', null)
      .eq('is_demo', false)
      .order('id');
    if (fromBrand) query = query.gte('id', fromBrand);
    const { data, error } = await query.range(from, from + PAGE - 1);
    if (error) throw new Error(`brands without a zone: ${error.message}`);
    brands.push(...(data ?? []));
    if (!data || data.length < PAGE) return brands;
  }
}

/**
 * Give the brands without a zone their market's.
 *
 * @param {object} options
 * @param {{ from: Function }} options.db           the service-role client
 * @param {number} [options.pauseMs]                wait after each update
 * @param {string|null} [options.fromBrand]         start at this brand id
 * @param {boolean} [options.dryRun]                count by zone, write nothing
 * @returns {Promise<{ brands: number, set: number, unknown: number, byZone: Record<string, number> }>}
 */
export async function backfillBrandTimeZones({
  db,
  pauseMs = BRAND_TIME_ZONES_PAUSE_MS,
  fromBrand = null,
  dryRun = false,
  log = console.log,
  sleep = sleepFor,
}) {
  const brands = await brandsWithoutZone(db, fromBrand);
  const byZone = {};
  let unknown = 0;
  const plan = [];
  for (const brand of brands) {
    const zone = marketTimeZone(brand);
    if (!zone) {
      unknown++;
      continue;
    }
    byZone[zone] = (byZone[zone] ?? 0) + 1;
    plan.push({ id: brand.id, zone });
  }
  log(
    `${brands.length} brand(s) without a zone: ${plan.length} to set, ${unknown} with a market no list names${dryRun ? ' (dry run)' : ''}`,
  );
  for (const [zone, count] of Object.entries(byZone).sort(([a], [b]) => a.localeCompare(b))) {
    log(`  ${zone}: ${count}`);
  }
  if (dryRun) return { brands: brands.length, set: 0, unknown, byZone };

  let set = 0;
  for (const { id, zone } of plan) {
    const { data, error } = await db
      .from('brands')
      .update({ tracking_time_zone: zone })
      .eq('id', id)
      .is('tracking_time_zone', null)
      .select('id');
    if (error) {
      throw new Error(`brand ${id}: ${error.message}. Resume with --from-brand ${id}`);
    }
    set += (data ?? []).length;
    if (pauseMs > 0) await sleep(pauseMs);
  }
  return { brands: brands.length, set, unknown, byZone };
}
