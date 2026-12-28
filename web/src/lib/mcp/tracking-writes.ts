import type { McpAuthContext } from '@/lib/mcp-auth';
import { supabaseAdmin } from '@/lib/supabase/admin';
import {
  addCompetitorsWith,
  removeCompetitorWith,
  type Client as CompetitorClient,
} from '@/lib/competitors/store';
import { pausePromptsWith, type Client as PromptClient } from '@/lib/prompt-pause';
import { addTopicPromptsWith } from '@/lib/prompt-writes';
import { recordPromptChange } from '@/lib/activity-log/record';
import {
  addTopicWith,
  readActiveTopic,
  renameTopicWith,
  type Client as TopicClient,
} from '@/lib/topics/store';
import { brandAllowed } from './data';
import { requireManager } from './role-gate';

/**
 * The brand's tracking setup over MCP (the owner's request of 2026-12-05):
 * add or rename a topic, add or remove competitors, add or pause prompts,
 * through the same functions as Chat's rows of the same names (CHAT-20 §9
 * rows 20, 22, 25, 30, 32). Admins and managers, as the tables' rules let them. Every id
 * comes from a model: the brand (or the topic's brand) is checked against
 * the caller's organization and brand access before anything is written
 * with the service role (CLAUDE.md rule 3); one that isn't theirs answers as
 * not found (null). A refusal comes back as `{ error }`.
 */

const admin = supabaseAdmin as unknown as TopicClient & CompetitorClient & PromptClient;

async function allowed(auth: McpAuthContext, brandId: string): Promise<boolean> {
  if (!auth.organizationId) return false;
  requireManager(auth, 'prompts');
  return brandAllowed(auth, brandId);
}

/** A refusal's words, or the result without its `ok`. */
function answer<T extends { ok: boolean }>(result: T) {
  if (!result.ok) return { error: (result as unknown as { message: string }).message };
  const rest: Record<string, unknown> = { ...result };
  delete rest.ok;
  return rest as Omit<Extract<T, { ok: true }>, 'ok'>;
}

/** Add a topic to the brand, unless it has an active one by that name. */
export async function addTopicFor(auth: McpAuthContext, params: { brandId: string; name: string }) {
  if (!(await allowed(auth, params.brandId))) return null;
  return answer(await addTopicWith(admin, params.brandId, params.name));
}

/** Rename one of the brand's active topics. */
export async function renameTopicFor(
  auth: McpAuthContext,
  params: { topicId: string; name: string },
) {
  if (!auth.organizationId) return null;
  requireManager(auth, 'prompts');
  const topic = await readActiveTopic(admin, params.topicId);
  if (!topic || !(await brandAllowed(auth, topic.brand_id))) return null;
  return answer(await renameTopicWith(admin, topic.id, params.name));
}

/** Add competitors to the brand: one it has (by domain, else name) or a merged one is skipped. */
export async function addCompetitorsFor(
  auth: McpAuthContext,
  params: {
    brandId: string;
    competitors: { name: string; domain: string; type?: string | null }[];
  },
) {
  if (!(await allowed(auth, params.brandId))) return null;
  return answer(await addCompetitorsWith(admin, params.brandId, params.competitors));
}

/** Remove one of the brand's competitors, with its page events and timeline. */
export async function removeCompetitorFor(
  auth: McpAuthContext,
  params: { brandId: string; competitorId: string },
) {
  if (!(await allowed(auth, params.brandId))) return null;
  return answer(await removeCompetitorWith(admin, params.brandId, params.competitorId));
}

/** Pause some of the brand's active prompts: they stop being tracked and keep their history. */
export async function pausePromptsFor(
  auth: McpAuthContext,
  params: { brandId: string; promptIds: string[] },
) {
  if (!(await allowed(auth, params.brandId))) return null;
  const result = await pausePromptsWith(admin, params.brandId, params.promptIds);
  if (!result.ok) return answer(result);
  const { prompts, ...paused } = result;
  // The activity log (00602): in the key's own workspace, the brand checked above.
  if (auth.organizationId) {
    await recordPromptChange('paused', {
      organizationId: auth.organizationId,
      brandId: params.brandId,
      actorId: auth.userId,
      prompts,
    });
  }
  return answer(paused);
}

/**
 * Track new prompts in one of the brand's topics, as Chat's add_prompts does.
 * No first run here: it needs the person's session, so they start at the
 * brand's next scheduled run (as accept_prompt_suggestion's do).
 */
export async function addPromptsFor(
  auth: McpAuthContext,
  params: { brandId: string; topicId: string; prompts: string[] },
) {
  if (!(await allowed(auth, params.brandId))) return null;
  const added = await addTopicPromptsWith(
    admin,
    params.brandId,
    params.topicId,
    params.prompts,
    undefined,
    undefined,
    { source: 'mcp' },
  );
  // The activity log (00602): in the key's own workspace, the brand checked above.
  if (added.ok && auth.organizationId) {
    await recordPromptChange('added', {
      organizationId: auth.organizationId,
      brandId: params.brandId,
      actorId: auth.userId,
      prompts: [...added.added, ...(added.waiting ?? [])],
    });
  }
  const result = answer(added);
  if ('error' in result) return result;
  const rest: Record<string, unknown> = { ...result };
  delete rest.analysisStarted;
  return rest as Omit<typeof result, 'analysisStarted'>;
}
