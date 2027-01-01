import supabaseAdmin from '../../config/supabase.js';
import { TRY_MS } from './reader.js';
import { runRows } from './results.js';
import { unitId } from './unit.js';

/**
 * The latest finished run's results, each against the last one before it of the
 * same prompt in the same country on the same platform, whichever run that was
 * in. Compared only where the same personas read under the same rules, so that
 * a difference comes from the AI answers. Stored results only.
 *
 * A budget worked out from the answers' prices depends on the platforms that
 * were read, so a prompt with one is compared only where those are the same.
 *
 * Nor are results two models read compared: they may read the same answer otherwise.
 *
 * On an own AI key one prompt goes first and the rest right after. The run that
 * takes the try's prompt over, and counts it once with it, is the same
 * simulation: the try is no result before it.
 *
 * The caller has checked that the person may see the brand.
 */

/** Rows in one read. */
const PAGE = 1000;
/** Ids in one read: they travel in its address. */
const IDS = 100;
/** Fewer points than this are never called a change. */
const LEAST = 5;

const COLUMNS =
  'id, run_id, prompt_id, prompt_text, region, platform, stage, shares, range_low, range_high, customers, engine_version, coefficients, readers:summary->audience, workedOut:summary->workedOut';

const unitOf = (r) => unitId(r.prompt_id ?? r.prompt_text, r.region);
const keyOf = (r) => `${r.platform} ${unitOf(r)}`;
const rulesOf = (r) =>
  JSON.stringify([r.stage, r.readers, r.customers, r.engine_version, r.coefficients]);

/** The platforms each prompt was read on, by run and country. */
function platformsOf(rows) {
  const read = new Map();
  const at = (r) => `${r.run_id} ${unitOf(r)}`;
  for (const r of rows) read.set(at(r), (read.get(at(r)) ?? new Set()).add(r.platform));
  return (row) => read.get(at(row));
}

/** Every row of a query made anew for each page. */
async function all(query, what) {
  const rows = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await query().range(from, from + PAGE - 1);
    if (error) throw new Error(`simulation: ${what} not read: ${error.message}`);
    rows.push(...data);
    if (data.length < PAGE) return rows;
  }
}

/** Where the prompts of these results were read before: ids alone, of every earlier finished run. */
async function placesBefore(brand, rows, finished, db) {
  const read = (narrow) =>
    all(
      () =>
        narrow(
          db
            .from('simulation_predictions')
            .select('id, run_id, prompt_id, prompt_text, region, platform')
            .eq('brand_id', brand.id),
        ).order('id'),
      'earlier results',
    );
  const ids = [...new Set(rows.flatMap((r) => r.prompt_id ?? []))];
  const found = [];
  for (let at = 0; at < ids.length; at += IDS)
    found.push(...(await read((q) => q.in('prompt_id', ids.slice(at, at + IDS)))));
  // A deleted prompt is known by its words.
  if (rows.some((r) => r.prompt_id === null))
    found.push(...(await read((q) => q.is('prompt_id', null))));
  return found.filter((r) => finished.has(r.run_id));
}

/** The runs before the latest one, without the tries it took over. */
const runsBefore = ([latest, ...before]) =>
  before.filter(
    ({ trial, reader, first, finished_at }) =>
      !(
        trial &&
        latest.counted &&
        first === latest.counted &&
        reader === latest.reader &&
        Date.parse(latest.created_at) - Date.parse(finished_at) < TRY_MS
      ),
  );

const apartIn = (a, b) => [...new Set([...a, ...b])].filter((id) => !a.has(id) || !b.has(id));

/** Whether the two likely ranges are apart; a result without one can't tell. */
const apart = (a, b) =>
  [a, b].every((r) => r.range_low !== null && r.range_high !== null) &&
  (a.range_low > b.range_high || b.range_low > a.range_high);

/**
 * `results` has the latest run's predictions by id: `was`, the share before;
 * `finishedAt`, when that run finished; `change`, in whole points, 0 where the
 * difference could be chance; `same` where there is no difference at all. One
 * that can't be compared is null. `platforms` has those left out only because
 * other platforms were read for the prompt: the ones read in one run alone.
 * `models` has those left out because another AI model read the answers.
 * Null when there is no run before the latest.
 *
 * @param {{ id: string }} brand
 */
export async function readComparison(brand, { db = supabaseAdmin } = {}) {
  const runs = await all(
    () =>
      db
        .from('simulation_runs')
        .select(
          'id, created_at, finished_at, reader:setup->reader, trial:setup->trial, counted:setup->counted, first:setup->prompts->0',
        )
        .eq('brand_id', brand.id)
        .eq('status', 'done')
        .order('finished_at', { ascending: false }),
    'runs',
  );
  const [latest] = runs;
  const before = runsBefore(runs);
  if (!before.length) return null;
  // The latest first.
  const turn = new Map(before.map((run, i) => [run.id, i]));
  const rows = await runRows(brand, latest.id, COLUMNS, db);
  const places = await placesBefore(brand, rows, turn, db);
  const last = new Map();
  for (const place of places) {
    const had = last.get(keyOf(place));
    if (!had || turn.get(place.run_id) < turn.get(had.run_id)) last.set(keyOf(place), place);
  }
  const ids = [...new Set(rows.flatMap((r) => last.get(keyOf(r))?.id ?? []))];
  const earlier = [];
  for (let at = 0; at < ids.length; at += IDS)
    earlier.push(
      ...(await all(
        () =>
          db
            .from('simulation_predictions')
            .select(COLUMNS)
            .eq('brand_id', brand.id)
            .in('id', ids.slice(at, at + IDS))
            .order('id'),
        'earlier results',
      )),
    );
  const had = new Map(earlier.map((r) => [keyOf(r), r]));
  const [readNow, readThen] = [platformsOf(rows), platformsOf(places)];
  const platforms = {};
  const models = [];
  const readerOf = new Map(runs.map((run) => [run.id, run.reader ?? null]));
  const shareOf = (r) => r.shares[brand.id] ?? 0;
  const results = Object.fromEntries(
    rows.map((row) => {
      const old = had.get(keyOf(row));
      if (old && readerOf.get(old.run_id) !== readerOf.get(latest.id)) {
        models.push(row.id);
        return [row.id, null];
      }
      if (!old || rulesOf(old) !== rulesOf(row)) return [row.id, null];
      const other = apartIn(readNow(row), readThen(old));
      if (other.length && (row.workedOut || old.workedOut)) {
        platforms[row.id] = other.sort();
        return [row.id, null];
      }
      const points = Math.round(shareOf(row)) - Math.round(shareOf(old));
      const clear = Math.abs(points) >= LEAST && apart(row, old);
      return [
        row.id,
        {
          was: shareOf(old),
          finishedAt: before[turn.get(old.run_id)].finished_at,
          change: clear ? points : 0,
          same: shareOf(row) === shareOf(old),
        },
      ];
    }),
  );
  return { runId: latest.id, results, platforms, models };
}
