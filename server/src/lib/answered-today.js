/**
 * One answer a day (decided 2026-12-04): on the cloud, a prompt is asked on
 * each engine and location at most once per UTC day, whatever starts the run
 * (the daily run, Run All, Track now, a retry). Every answer is paid to the
 * provider, and the plan sells one a day: a run that came after another the
 * same day asks only what that one left unanswered.
 *
 * This reads which of a run's prompts already have an answer today, as keys
 * of prompt × platform × location (× model for the API models), and which
 * were asked today and still wait for theirs (cloro_pending_tasks): a run
 * that starts while another's answers are on their way doesn't ask them
 * again (2026-12-11, a brand set up got 12 answers twice). A pending task
 * older than two hours is swept (cleanupStalePendingTasks), so a task the
 * provider never answers holds its pair at most that long.
 */
import supabaseAdmin from '../config/supabase.js';

const PAGE = 1000;
const CHUNK = 200;

/** A result's key: the prompt, where it was asked, and by which model (API models only). */
export function answerKey({ promptId, platform, region, model }) {
  return `${promptId}|${platform}|${region ?? ''}|${model ?? ''}`;
}

/** The start of the UTC day `now` is in, as an ISO string. */
export function utcDayStart(now = new Date()) {
  const day = new Date(now);
  day.setUTCHours(0, 0, 0, 0);
  return day.toISOString();
}

/**
 * The keys of the answers these prompts got today (UTC), and of the scraper
 * tasks asked for them today that are still pending. Scraper answers are
 * keyed without a model (one per engine); API-model answers with theirs.
 * Throws when either can't be read: the caller decides what that means.
 *
 * @param {string} brandId
 * @param {string[]} promptIds
 * @param {{ apiPlatforms: Set<string>, now?: Date }} opts the platforms API models store
 */
export async function answeredTodayKeys(brandId, promptIds, { apiPlatforms, now = new Date() }) {
  const keys = new Set();
  const since = utcDayStart(now);
  for (let i = 0; i < promptIds.length; i += CHUNK) {
    const ids = promptIds.slice(i, i + CHUNK);
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await supabaseAdmin
        .from('prompt_results')
        .select('prompt_id, platform, region, model_used')
        .eq('brand_id', brandId)
        .in('prompt_id', ids)
        .gte('created_at', since)
        .order('created_at', { ascending: true })
        .range(from, from + PAGE - 1);
      if (error) throw new Error(`answers today: ${error.message}`);
      for (const row of data ?? []) {
        keys.add(
          answerKey({
            promptId: row.prompt_id,
            platform: row.platform,
            region: row.region,
            model: apiPlatforms.has(row.platform) ? row.model_used : null,
          }),
        );
      }
      if (!data || data.length < PAGE) break;
    }
    for (const key of await pendingKeys(brandId, ids, since)) keys.add(key);
  }
  return keys;
}

/** The keys of the scraper tasks these prompts were asked since `since` and still wait on. */
async function pendingKeys(brandId, promptIds, since) {
  const keys = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabaseAdmin
      .from('cloro_pending_tasks')
      .select('prompt_id, scraper_id, region')
      .eq('brand_id', brandId)
      .in('prompt_id', promptIds)
      .gte('submitted_at', since)
      .order('submitted_at', { ascending: true })
      .range(from, from + PAGE - 1);
    if (error) throw new Error(`answers pending today: ${error.message}`);
    for (const row of data ?? []) {
      keys.push(
        answerKey({ promptId: row.prompt_id, platform: row.scraper_id, region: row.region }),
      );
    }
    if (!data || data.length < PAGE) break;
  }
  return keys;
}
