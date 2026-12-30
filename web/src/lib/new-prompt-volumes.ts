import { API_BASE_URL } from '@/config/api';

/** How long saving prompts waits for the API's answer before going on without it. */
export const ASK_TIMEOUT_MS = 3_000;

/**
 * Ask the API to analyze the brand's newly saved prompts: their keywords,
 * which give a prompt its funnel stage on Tracked Prompts and its Demand,
 * within minutes rather than at the nightly sweep (owner, 2026-12-14;
 * server/src/lib/new-prompt-volumes.js). The API answers before the run and
 * claims the brand at once, so this is awaited, briefly: the Prompts page,
 * reading the brand's volumes right after the add, sees the analysis going
 * and fills the stages in when it ends. Never throws; an ask that is lost
 * is the API's ten-minute sweep's.
 *
 * Called only after the prompts were written for a brand the caller may
 * change (its own session's row rules, or a brand already scoped to the
 * caller's organization).
 *
 * `firstPicks`: prompts a person added, not setup's own. On a brand's first
 * day the API also asks them within a minute (server/src/lib/first-picks.js),
 * so tracking starts with the first prompt picked. `untilGoal`: picked on
 * Prompt Suggestions, they're asked at once after that day too, until the
 * brand's first 25.
 */
export async function askNewPromptVolumes(
  brandId: string | null | undefined,
  { firstPicks = false, untilGoal = false }: { firstPicks?: boolean; untilGoal?: boolean } = {},
): Promise<void> {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret || !brandId) return;
  try {
    await fetch(`${API_BASE_URL}/api/internal/new-prompt-volumes`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${cronSecret}`,
      },
      body: JSON.stringify({
        brandId,
        ...(firstPicks && { firstPicks }),
        ...(untilGoal && { untilGoal }),
      }),
      cache: 'no-store',
      signal: AbortSignal.timeout(ASK_TIMEOUT_MS),
    });
  } catch (err) {
    console.error('[new-prompt-volumes] ask failed', err);
  }
}
