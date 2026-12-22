/**
 * How many days of AI answers a brand has: the count a ranking built on
 * answers waits for (Action Center maturity plan, 10 Dec 2026).
 *
 * One day's answers are noise: each platform's answer changes from day to
 * day. Tracking asks once a day, so after a week every tracked prompt ×
 * platform has seven answers, enough of a sample to say "you're not seen".
 * A brand's answer days are the fewest any of its cells has: an active
 * prompt on one of its platforms. Seven on every cell (FIRM_ANSWER_DAYS) is
 * firm.
 *
 * Only platforms the brand has answers from in the window count: a prompt
 * may list a platform that never runs for it (paused, or not in its plan's
 * slots), and that cell would never fill. A prompt with none of those yet
 * counts as one cell with no days, so a new prompt holds the count at 0
 * until its first answers land. Prompts with no platform aren't tracked.
 *
 * Used by Content › Opportunities and Plan (Preview → Firm) and by the
 * Action Center's data maturity. Keep the API small:
 *
 *   loadBrandAnswerDays(brandId) → { days, need, firm, cells, prompts }
 *
 *   days    fewest answer days on any cell, 0 with none, capped at the window
 *   need    days a firm ranking waits for (FIRM_ANSWER_DAYS unless asked)
 *   firm    days >= need, and there is at least one cell
 *   cells   how many prompt × platform cells were counted
 *   prompts Map of prompt id → its own fewest days over its platforms, for a
 *           caller that judges a group of prompts (a topic, a cluster)
 */

import supabaseAdmin from '../config/supabase.js';

/** Days of answers on every tracked prompt × platform a firm ranking waits for. */
export const FIRM_ANSWER_DAYS = 7;

/**
 * Days back the answers are counted over. A brand whose tracking stopped for
 * longer has no recent answers to rank on and starts counting again.
 */
export const ANSWER_DAYS_WINDOW = 30;

const PAGE = 1000;

/**
 * A brand's answer days, from its active prompts and each cell's count.
 *
 * @param {{
 *   prompts: { id: string, platforms?: string[] | null }[],
 *   cells: { prompt_id: string, platform: string, days: number }[],
 * }} input - `prompts`: the brand's active prompts; `cells`: answer days per
 *   prompt and platform in the window (brand_prompt_answer_days)
 * @param {{ need?: number }} [opts]
 * @returns {{ days: number, need: number, firm: boolean, cells: number, prompts: Map<string, number> }}
 */
export function answerDays({ prompts, cells }, { need = FIRM_ANSWER_DAYS } = {}) {
  const answered = new Set((cells || []).map((c) => c.platform));
  const daysOf = new Map((cells || []).map((c) => [`${c.prompt_id}\n${c.platform}`, c.days]));

  const perPrompt = new Map();
  let counted = 0;
  for (const p of prompts || []) {
    const platforms = p.platforms ?? [];
    if (!platforms.length) continue;
    const live = platforms.filter((platform) => answered.has(platform));
    // None of its platforms has answered yet: one empty cell.
    const days = live.length
      ? Math.min(...live.map((platform) => daysOf.get(`${p.id}\n${platform}`) ?? 0))
      : 0;
    counted += Math.max(live.length, 1);
    perPrompt.set(p.id, Math.min(days, ANSWER_DAYS_WINDOW));
  }

  const days = perPrompt.size ? Math.min(...perPrompt.values()) : 0;
  return { days, need, firm: counted > 0 && days >= need, cells: counted, prompts: perPrompt };
}

/** The brand's active prompts with their platforms, every page of them. */
async function activePrompts(brandId) {
  const rows = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabaseAdmin
      .from('prompts')
      .select('id, platforms, prompt_sets!inner(brand_id)')
      .eq('prompt_sets.brand_id', brandId)
      .eq('is_active', true)
      .order('id')
      .range(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    rows.push(...(data || []).map((p) => ({ id: p.id, platforms: p.platforms })));
    if (!data || data.length < PAGE) break;
  }
  return rows;
}

/**
 * A brand's answer days, read now (see the file's header for the fields).
 *
 * @param {string} brandId - a brand the caller has already checked access to
 * @param {{ need?: number, now?: number }} [opts]
 */
export async function loadBrandAnswerDays(
  brandId,
  { need = FIRM_ANSWER_DAYS, now = Date.now() } = {},
) {
  const since = new Date(now - ANSWER_DAYS_WINDOW * 86_400_000).toISOString().slice(0, 10);
  const [prompts, cells] = await Promise.all([
    activePrompts(brandId),
    supabaseAdmin.rpc('brand_prompt_answer_days', { p_brand_id: brandId, p_since: since }),
  ]);
  if (cells.error) throw new Error(cells.error.message);
  return answerDays({ prompts, cells: cells.data || [] }, { need });
}
