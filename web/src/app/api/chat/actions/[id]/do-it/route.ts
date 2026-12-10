import { NextResponse } from 'next/server';
import { z } from 'zod';
import { writeRefusal } from '@/lib/subscription-guard';
import { agentContextFor, agentIdOf, agentRefusalResponse } from '@/lib/chat/agent-api';
import { doItForMe, doItPlan, type DoItPlan } from '@/lib/chat/agent-do-it';
import { agentActDenial } from '@/lib/chat/agent-rules';
import { denied } from '@/lib/chat/agents';
import { chatActor, runFailure } from '@/lib/chat/run-api';

// A run that starts is driven past the answer (the agent run driver's after()), within this.
export const maxDuration = 300;

type Params = { params: Promise<{ id: string }> };

const body = z.object({
  /** The ready-made agent's name in the person's language, for one set up now. */
  name: z.string().trim().min(1).max(60).optional(),
  timezone: z.string().trim().max(64).optional(),
});

/** No ready-made agent fits the action: the page opens Run agent's picker instead. */
const noFit = () =>
  runFailure(409, 'failed', 'no_agent_fits', 'No ready-made agent fits this action');

/**
 * GET /api/chat/actions/{id}/do-it
 *
 * Do it for me's question (growth plan item 18): the ready-made agent for
 * the action's type, the brand's agent for it or null when one would be set
 * up, and Run now's facts for its estimate of the AI usage (UX-03). `plan`
 * null when no ready-made agent fits. Reads only. Admins and Managers, as
 * Run agent.
 *
 * POST /api/chat/actions/{id}/do-it `{ name?, timezone? }`
 *
 * On the person's yes: sets the brand's agent up from its preset when there
 * is none (a draft), then runs it on the action as Run agent does. 202 with
 * the agent (`created` when set up now), its run's state and, once it
 * started, its chat (`chatId`) for the side panel, or why it stopped
 * (`stopReason`). 409 `no_agent_fits` when none fits.
 *
 * Refusals as values (#1777): 400 a bad body, 401 no session, 402
 * read-only or the demo brand's action, 403 the out-of-permission answer
 * (CHAT-20 §4c), 404 Chat off for the workspace (CHAT_AGENTIC) or an action
 * the person can't see, 409 a closed action, 429 the AI limit used up.
 */
export async function GET(_req: Request, { params }: Params) {
  try {
    const actor = await chatActor();
    if (actor instanceof NextResponse) return actor;
    const actionId = agentIdOf((await params).id);
    if (!actionId) return runFailure(404, 'not_found', 'not_found', 'Not found');
    const ctx = await agentContextFor(actor);
    if (ctx instanceof NextResponse) return ctx;
    const denial = agentActDenial('run', ctx.viewer, null, ctx.settings);
    if (denial) return agentRefusalResponse((await denied(ctx, denial)).refusal);
    const result = await doItPlan(ctx, actionId);
    if (!result.ok) return agentRefusalResponse(result.refusal);
    return NextResponse.json<{ ok: true; plan: DoItPlan | null }>({ ok: true, plan: result.value });
  } catch (error) {
    console.error('[chat/actions] could not read Do it for me’s agent:', error);
    return runFailure(500, 'failed', 'failed', 'Failed to read the agent');
  }
}

export async function POST(req: Request, { params }: Params) {
  try {
    const actor = await chatActor();
    if (actor instanceof NextResponse) return actor;
    const refusal = await writeRefusal();
    if (refusal) return refusal;
    const actionId = agentIdOf((await params).id);
    if (!actionId) return runFailure(404, 'not_found', 'not_found', 'Not found');
    const input = body.safeParse(await req.json().catch(() => ({})));
    if (!input.success) return runFailure(400, 'failed', 'invalid', 'Invalid body');
    const ctx = await agentContextFor(actor);
    if (ctx instanceof NextResponse) return ctx;
    const denial = agentActDenial('run', ctx.viewer, null, ctx.settings);
    if (denial) return agentRefusalResponse((await denied(ctx, denial)).refusal);
    const result = await doItForMe(ctx, actionId, {
      name: input.data.name,
      timeZone: input.data.timezone,
    });
    if (!result.ok) return agentRefusalResponse(result.refusal);
    if (!result.value) return noFit();
    const { agent, run } = result.value;
    return NextResponse.json(
      {
        ok: true,
        agent,
        runs: [
          {
            brand: run.brand,
            status: run.status,
            repeated: run.repeated,
            coalesced: run.coalesced,
          },
        ],
        chatId: run.chatId,
        stopReason: run.stopReason,
      },
      { status: 202 },
    );
  } catch (error) {
    console.error('[chat/actions] could not do an action for the person:', error);
    return runFailure(500, 'failed', 'failed', 'Failed to start the agent');
  }
}
