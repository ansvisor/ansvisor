import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { getSuggestionSourceStates } from '@/lib/actions/integrations';
import { getLatestKeywordImport } from '@/lib/actions/keyword-imports';
import { getPromptSuggestions, getSuggestionSourceCounts } from '@/lib/actions/prompt-suggestions';
import { getTopicsOverview } from '@/lib/actions/topic';
import { getTopicMap } from '@/lib/actions/topic-map';
import { getTopicSuggestions } from '@/lib/actions/topic-suggestions';
import { createReadTiming, serverTiming, withReadTiming } from '@/lib/perf/read-timing';
import { PROMPT_TAB_READS, type PromptTabRead } from '@/lib/prompt-tab-reads';

/**
 * POST /api/prompts/tabs — one of Prompts › Suggestions' or › Topics' reads,
 * by name, with the server action's own arguments (lib/prompt-tab-reads.ts).
 * A route because the browser runs fetches side by side, where Next runs a
 * page's server actions one at a time.
 *
 * Reads through the signed-in member's session, as the actions do, so RLS
 * and the server's brand checks decide whose brand this is. The answer's
 * Server-Timing says how long the read took, and its slow parts.
 */

export const runtime = 'nodejs';

// The topics' period, as customUtcWindow and the presets give it.
const period = z.object({
  from: z.string().max(40),
  to: z.string().max(40).nullish(),
});

const body = z.object({
  read: z.enum(PROMPT_TAB_READS),
  // The brand, and for the topics' two reads the period.
  args: z.union([z.tuple([z.guid()]), z.tuple([z.guid(), period.nullish()])]),
});

type Window = NonNullable<Parameters<typeof getTopicsOverview>[1]>;

const READS: Record<PromptTabRead, (brandId: string, window?: Window) => Promise<unknown>> = {
  promptSuggestions: (brandId) => getPromptSuggestions(brandId),
  suggestionSources: (brandId) => getSuggestionSourceStates(brandId),
  suggestionSourceCounts: (brandId) => getSuggestionSourceCounts(brandId),
  latestKeywordImport: (brandId) => getLatestKeywordImport(brandId),
  topicSuggestions: (brandId) => getTopicSuggestions(brandId),
  topicsOverview: (brandId, window) => getTopicsOverview(brandId, window),
  // Never without a period: the body is refused below.
  topicMap: (brandId, window) => getTopicMap(brandId, window!),
};

export async function POST(req: Request) {
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: 'invalid' }, { status: 400 });
  const { read } = parsed.data;
  const [brandId, given] = parsed.data.args;
  if (read === 'topicMap' && !given) return Response.json({ error: 'invalid' }, { status: 400 });

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return Response.json({ error: 'unauthorized' }, { status: 401 });

  // JSON has no undefined: an end left out arrives as null.
  const window = given ? { from: given.from, ...(given.to ? { to: given.to } : {}) } : undefined;
  try {
    const timing = createReadTiming();
    const started = performance.now();
    const data = await withReadTiming(timing, () => READS[read](brandId, window));
    return Response.json(
      { data },
      {
        headers: {
          'Cache-Control': 'private, no-store',
          'Server-Timing': serverTiming(performance.now() - started, timing),
        },
      },
    );
  } catch (err) {
    // The tab shows its own failed state; the details stay in the log.
    console.error(`[prompts/tabs] ${read} failed:`, err);
    return Response.json({ error: 'Failed to load' }, { status: 500 });
  }
}
