import type { McpAuthContext } from '@/lib/mcp-auth';
import { getPlaybook } from '@/lib/actions/playbooks';
import { supabaseAdmin } from '@/lib/supabase/admin';
import {
  assignPlaybookStepWith,
  startPlaybookWith,
  writePlaybookStep,
  type Client,
  type PlaybookWriteResult,
} from '@/lib/playbooks/store';
import { brandAllowed } from './data';
import { asService } from './chat-facts';
import { playbookRead } from './playbook-reads';
import { requireManager } from './role-gate';

/**
 * Action Center › Playbook's writes for MCP and Chat (the owner's request of
 * 2026-12-05): pick or change the goal, give a step to someone, skip a step
 * or bring it back, as the page does them. Admins and managers, as 00584's
 * rules let them on the page. The brand id comes from a model: it is checked
 * against the caller's organization and brand access before anything is
 * written with the service role (CLAUDE.md rule 3); a brand that isn't
 * theirs answers as not found (null). The answer carries the playbook as
 * get_playbook reads it, so the model sees what changed.
 */

const admin = supabaseAdmin as unknown as Client;

/** Why a write was refused, in words a model can pass on. */
export const PLAYBOOK_FAILURES: Record<
  Exclude<PlaybookWriteResult, { ok: true }>['failure'],
  string
> = {
  option: "That goal isn't one of this brand's: use a key from get_playbook's goals.",
  step: "That step isn't one of the playbook's: use a step key from get_playbook.",
  person: "That person can't see this brand: assign someone with access to it (get_me, the team).",
  value: 'That target must be a share in %, above 0 and up to 100.',
  failed: "Couldn't save it. Try again.",
};

async function answer(brandId: string, result: PlaybookWriteResult) {
  if (!result.ok) return { error: PLAYBOOK_FAILURES[result.failure] } as const;
  const view = await asService(() => getPlaybook(brandId));
  return { ok: true as const, playbook: view ? playbookRead(view) : null };
}

async function allowed(auth: McpAuthContext, brandId: string): Promise<boolean> {
  if (!auth.organizationId) return false;
  requireManager(auth, 'daily');
  return brandAllowed(auth, brandId);
}

/** Start the playbook on a goal of the brand's site type, or change its goal (the 14 days stay). */
export async function setPlaybookGoalFor(
  auth: McpAuthContext,
  params: { brandId: string; goal: string },
) {
  if (!(await allowed(auth, params.brandId))) return null;
  const result = await startPlaybookWith(admin, params.brandId, params.goal, auth.userId);
  return answer(params.brandId, result);
}

/** Give a step to a person who can see the brand, or take it back (null). */
export async function assignPlaybookStepFor(
  auth: McpAuthContext,
  params: { brandId: string; step: string; assigneeId: string | null },
) {
  if (!(await allowed(auth, params.brandId))) return null;
  const result = await assignPlaybookStepWith(
    admin,
    params.brandId,
    params.step,
    params.assigneeId,
  );
  return answer(params.brandId, result);
}

/** Skip a step (it counts as complete), or bring a skipped one back. */
export async function skipPlaybookStepFor(
  auth: McpAuthContext,
  params: { brandId: string; step: string; skipped: boolean },
) {
  if (!(await allowed(auth, params.brandId))) return null;
  const result = await writePlaybookStep(admin, params.brandId, params.step, {
    skipped_at: params.skipped ? new Date().toISOString() : null,
  });
  return answer(params.brandId, result);
}
