import { z } from 'zod';
import { noteDraftWritten } from '@/lib/activity-log/suggestions';
import { publishDraftToCms, sendDraftToCms, sendDraftToWebhook } from '@/lib/actions/cms-send';
import { takeDownDraft } from '@/lib/actions/cms-take-down';
import {
  setContentDraftReady,
  suggestDraftChanges,
  updateContentDraft,
} from '@/lib/actions/content-drafts';
import { actorOf } from '@/lib/chat/actor/access';
import { updateContentDraftFor } from '@/lib/chat/actor/drafts';
import { CHAT_CMS_TARGETS, CMS_NAMES } from '@/lib/content/cms-names';
import { MAX_BODY_HTML_LENGTH, MAX_TITLE_LENGTH } from '@/lib/content/editor';
import { sanitizeDraftHtml } from '@/lib/content/sanitize-draft-html';
import { contentUuid } from '@/lib/mcp/content-schemas';
import { OPTIMIZE_TOOL, optimizeDraftHere, type OptimizeResult } from '../page-optimize';
import { refuseBannedPhrases } from '../banned-guard';
import { refuseChatSentenceTitle } from '../page-title';
import { refuseMissingFacts } from '../placeholders';
import { readPageVersion } from '../page-versions';
import { FIXTURE_IDS, defineTool, type ChatToolContext } from './define-tool';
import { draftPageOfOrganization, draftTitleOfOrganization, pageChanges } from './targets';

/**
 * Chat's Content Library rows beyond create_draft (CHAT-20 §9 rows 55, 57, 58):
 * changing a draft and marking it Ready (WRITEs), and sending one to the brand's CMS as a draft
 * (an EXECUTE in the publishing group: it leaves Ansvisor). Each calls a
 * server action over the editor's own path, as the signed-in member; a
 * change also has its write for a run without a session (runFor). Both
 * are Admins' and Managers' (DECISIONS T: an Analyst's Chat only creates
 * drafts; the API sends pages for Admins and Managers). Publishing a new page
 * live in Webflow, WordPress or Wix (publish_cms, row 59, AUTONOMOUS-GO-LIVE
 * PR 9) is an EXECUTE too; Framer publishes whole sites, so it isn't offered.
 * The send and the publish are the rows an agent an Admin allowed may take
 * on its own (AUTONOMOUS-GO-LIVE §4 rows 1 and 2, their goLive): the engine
 * sends them through the API's internal route as the run's person, after
 * its checks. Taking a published page down (unpublish_cms, PR 10) is always
 * the person's click: outside the go-live groups, a Manager may even while
 * publishing is off for Managers, as it only lowers what is live. Sending a
 * page to the brand's saved webhook (trigger_content_webhook, row 61, PR 11)
 * is an EXECUTE of the publishing group too, and an allowed agent's on its
 * own (§4 row 5): its workflow decides what happens next, so it has no Undo.
 */

const ITEM = FIXTURE_IDS.item;

/**
 * The agent run whose card the person clicked to send or publish a page: the
 * run the chat is (its place), else null. A row's `run` is the click here:
 * an agent going live on its own is sent by the engine's own route (goLive),
 * so this run is always "agent run, you approved" (00480), counted for the
 * agent in the impact ledger and the run's outcome. A send from the Content
 * Editor or the Library has no chat and names none.
 */
const viaAgentRun = (ctx: ChatToolContext) => ctx.chat?.agentRunId ?? null;

/** A page Optimize here put in, with the History version that kept the page before it. */
const optimized = (output: unknown): output is Extract<OptimizeResult, { ok: true }> =>
  !!output &&
  typeof output === 'object' &&
  (output as { ok?: unknown }).ok === true &&
  typeof (output as { beforeVersionId?: unknown }).beforeVersionId === 'string' &&
  typeof (output as { body_html?: unknown }).body_html === 'string';

/** A change update_draft made, with the History version that kept the page before it. */
const changed = (output: unknown): output is { ok: true; beforeVersionId: string } =>
  !!output &&
  typeof output === 'object' &&
  (output as { ok?: unknown }).ok === true &&
  typeof (output as { beforeVersionId?: unknown }).beforeVersionId === 'string';

/** The change's result, once a page Chat rewrote is noted for the activity log; a title alone isn't. */
function noted<T>(
  ctx: ChatToolContext,
  input: { draft_id: string; body_html?: string },
  output: T,
): T {
  if (input.body_html !== undefined && changed(output)) {
    noteDraftWritten(ctx, input.draft_id, 'edits');
  }
  return output;
}

export const CONTENT_TOOLS = [
  defineTool({
    name: 'update_draft',
    class: 'write',
    area: 'content',
    description:
      'Change a draft in the Content Library (its id from list_content_drafts): its title, its page as HTML, or both. History keeps the page before the change. Only what the person asked to change; send the whole page when changing it. Not for the page open in the Content Editor beside this chat (the page context’s draft chip): use suggest_draft_changes for that one.',
    defaultPolicy: 'ask_full_auto',
    maxPolicy: 'always',
    minRole: 'manager',
    planGate: null,
    brandOf: { lookup: 'content_drafts', idField: 'draft_id' },
    costClass: 'C2',
    labelKey: 'reviseDraft',
    route: '/dashboard/content/library',
    mcpTool: null,
    specRow: '55',
    inputSchema: z
      .object({
        draft_id: contentUuid.describe('The draft, from list_content_drafts.'),
        title: z.string().trim().min(1).max(MAX_TITLE_LENGTH).optional().describe('Its new title.'),
        body_html: z
          .string()
          .max(MAX_BODY_HTML_LENGTH)
          .optional()
          .describe('The whole page as HTML, changed.'),
      })
      .refine((input) => input.title !== undefined || input.body_html !== undefined, {
        message: 'Change the title, the page, or both.',
      })
      .superRefine(refuseChatSentenceTitle)
      .superRefine(refuseMissingFacts),
    run: async (ctx, input) =>
      (await refuseBannedPhrases({ draftId: input.draft_id }, [input.title, input.body_html])) ??
      noted(
        ctx,
        input,
        await updateContentDraft(input.draft_id, {
          title: input.title,
          bodyHtml: input.body_html,
        }),
      ),
    sessionFree: true,
    runFor: async (ctx, input) =>
      (await refuseBannedPhrases({ draftId: input.draft_id }, [input.title, input.body_html])) ??
      noted(
        ctx,
        input,
        await updateContentDraftFor(actorOf(ctx), input.draft_id, {
          title: input.title,
          bodyHtml: input.body_html,
        }),
      ),
    // The page's next version in this chat (CHAT-25 §6, W4-12a): filed as the page Chat made is,
    // its card saying what changed. A change of the title alone makes none.
    deliverable: (input, output) =>
      changed(output) && input.body_html !== undefined
        ? {
            title: input.title ?? '',
            type: 'document',
            formats: ['html', 'md', 'docx', 'pdf'],
            body: sanitizeDraftHtml(input.body_html),
            mimeType: 'text/html',
            fileName: 'page.html',
            href: `/dashboard/content/editor/${input.draft_id}`,
            contentDraftId: input.draft_id,
          }
        : null,
    versionOf: (input, output, place) =>
      changed(output)
        ? readPageVersion({
            draftId: input.draft_id,
            conversationId: place.conversationId,
            beforeVersionId: output.beforeVersionId,
            run: place.run,
          })
        : Promise.resolve(null),
    target: async (input, run) => {
      const now = await draftPageOfOrganization(input.draft_id, run.organizationId);
      if (!now) return input.title ? `“${input.title}”` : null;
      const title =
        input.title && input.title !== now.title
          ? `“${now.title}” → “${input.title}”`
          : `“${now.title}”`;
      // What the page's change does, in short: its words and headings.
      return input.body_html !== undefined
        ? `${title} · ${pageChanges(now.bodyHtml, input.body_html)}`
        : title;
    },
    fixture: { input: { draft_id: ITEM, title: 'Pricing FAQ for teams' } },
  }),
  defineTool({
    name: 'suggest_draft_changes',
    // The page open in the Content Editor beside the chat (CHAT-25 §4 item 5, W4-14): never
    // changed from here. The Content Agent leaves suggestions for the person's Accept or
    // Reject in the editor; the engine offers it only then. A WRITE like any (AskFA).
    class: 'write',
    area: 'content',
    description:
      'For the page open in the Content Editor beside this chat (the page context’s draft chip): pass the person’s request in their own words; the Content Agent leaves suggestions in the editor for them to accept or reject, with the editor’s guards (kept quotes, known links, no invented facts). The page doesn’t change until they accept. When they quote a passage (lines starting with “> ”), keep the quote in the request: only that passage changes. One request a call.',
    defaultPolicy: 'ask_full_auto',
    maxPolicy: 'always',
    minRole: 'manager',
    planGate: null,
    brandOf: { lookup: 'content_drafts', idField: 'draft_id' },
    costClass: 'C2',
    labelKey: 'editorSuggestions',
    route: '/dashboard/content/library',
    mcpTool: null,
    specRow: '55',
    inputSchema: z.object({
      draft_id: contentUuid.describe('The draft open in the editor, from the page context.'),
      request: z
        .string()
        .trim()
        .min(1)
        .max(500)
        .describe('What the person asked to change, in their words.'),
    }),
    run: (_ctx, input) => suggestDraftChanges(input.draft_id, input.request),
    target: async (input, run) => {
      const title = await draftTitleOfOrganization(input.draft_id, run.organizationId);
      return title ? `“${title}”` : null;
    },
    fixture: { input: { draft_id: ITEM, request: 'Make answer 3 shorter' } },
  }),
  defineTool({
    name: OPTIMIZE_TOOL,
    // Optimize ▾ › Optimize here, no editor (CHAT-25 §7, W4-12b part 2): the editor's Rewrite the
    // page to these rules, put in as the next version with Undo. A WRITE (AskFA), C2, metered
    // from the workspace's AI usage as the editor's rewrite is.
    class: 'write',
    area: 'content',
    description:
      "Optimize a Library draft in chat, without the editor (its id from list_content_drafts): the Content Agent rewrites the page to its open rules, as the Content Editor's Rewrite does, with its guards (kept quotes, known links, no invented facts), and the result is saved as the page's next version, with Undo. Waits for the agent. Only when the person asked to optimize the page here; not for the page open in the Content Editor beside this chat.",
    defaultPolicy: 'ask_full_auto',
    maxPolicy: 'always',
    minRole: 'manager',
    planGate: null,
    brandOf: { lookup: 'content_drafts', idField: 'draft_id' },
    costClass: 'C2',
    labelKey: 'optimizePage',
    route: '/dashboard/content/library',
    mcpTool: null,
    specRow: '55',
    inputSchema: z.object({
      draft_id: contentUuid.describe('The draft, from list_content_drafts.'),
    }),
    run: (ctx, input) => optimizeDraftHere(ctx, input.draft_id),
    // The rewritten page is its next version in this chat (CHAT-25 §6), with what changed.
    deliverable: (input, output) =>
      optimized(output)
        ? {
            title: output.title,
            type: 'document',
            formats: ['html', 'md', 'docx', 'pdf'],
            body: output.body_html,
            mimeType: 'text/html',
            fileName: 'page.html',
            href: `/dashboard/content/editor/${input.draft_id}`,
            contentDraftId: input.draft_id,
          }
        : null,
    versionOf: (input, output, place) =>
      optimized(output)
        ? readPageVersion({
            draftId: input.draft_id,
            conversationId: place.conversationId,
            beforeVersionId: output.beforeVersionId,
            run: place.run,
          })
        : Promise.resolve(null),
    target: async (input, run) => {
      const title = await draftTitleOfOrganization(input.draft_id, run.organizationId);
      return title ? `“${title}”` : null;
    },
    fixture: { input: { draft_id: ITEM } },
  }),
  defineTool({
    name: 'set_draft_ready',
    // The editor's Mark ready (CHAT-25 §6): a WRITE, Undo for 7 days. Nothing is published.
    class: 'write',
    area: 'content',
    description:
      "Mark a Library draft Ready to publish (its id from list_content_drafts), as the Content Editor's Mark ready does: its Action Center task for the page is done. Nothing is published or sent. Only when the person asked for the page to be marked ready.",
    defaultPolicy: 'ask_full_auto',
    maxPolicy: 'always',
    minRole: 'manager',
    planGate: null,
    brandOf: { lookup: 'content_drafts', idField: 'draft_id' },
    costClass: 'C0',
    labelKey: 'markDraftReady',
    route: '/dashboard/content/library',
    mcpTool: null,
    specRow: '57',
    inputSchema: z.object({
      draft_id: contentUuid.describe('The draft, from list_content_drafts.'),
    }),
    run: (_ctx, input) => setContentDraftReady(input.draft_id),
    target: async (input, run) => {
      const title = await draftTitleOfOrganization(input.draft_id, run.organizationId);
      return title ? `“${title}”` : null;
    },
    fixture: { input: { draft_id: ITEM } },
  }),
  defineTool({
    name: 'push_cms_draft',
    // It leaves Ansvisor and has no Undo (a CMS item can't be taken back from here; an
    // item updated in Framer or Webflow goes live with the site's next publish): an
    // EXECUTE, so only the person's click sends it, in every mode, Full auto included,
    // and no Admin "Always" lifts it; only an agent an Admin allowed sends it on its own
    // (goLive). In the publishing group: an Admin's "Managers can't go live" for
    // publishing stops a Manager's send too.
    class: 'execute',
    executeGroup: 'publishing',
    area: 'content',
    description:
      "Send a Library draft to the brand's connected CMS as a draft there (Webflow, WordPress, Framer or Wix): nothing goes live. A page that is live already goes from the Content Editor; a send to the brand's webhook is trigger_content_webhook. Its slug and meta are what it kept from its last send, else the page's. Only when the person asked for this page to go to that CMS.",
    minRole: 'manager',
    // A connection, not a plan: the API says when the brand hasn't one (not_connected).
    planGate: null,
    brandOf: { lookup: 'content_drafts', idField: 'draft_id' },
    costClass: 'C1',
    labelKey: 'sendToCms',
    route: '/dashboard/content/library',
    mcpTool: null,
    specRow: '58',
    inputSchema: z.object({
      draft_id: contentUuid.describe('The draft, from list_content_drafts.'),
      destination: z.enum(CHAT_CMS_TARGETS).describe('The CMS the brand connected.'),
    }),
    run: (ctx, input) => sendDraftToCms(input.draft_id, input.destination, viaAgentRun(ctx)),
    goLive: (input) => ({ kind: 'cms_draft', draftId: input.draft_id, target: input.destination }),
    target: async (input, run) => {
      const title = await draftTitleOfOrganization(input.draft_id, run.organizationId);
      return [title ? `“${title}”` : null, `→ ${CMS_NAMES[input.destination]}`]
        .filter(Boolean)
        .join(' ');
    },
    fixture: { input: { draft_id: ITEM, destination: 'webflow' } },
  }),
  defineTool({
    name: 'publish_cms',
    // It goes live on the brand's site: an EXECUTE, only the person's click, or an agent an
    // Admin let go live on its own (goLive). New pages only; a live page is the editor's.
    class: 'execute',
    executeGroup: 'publishing',
    area: 'content',
    description:
      "Publish a new Library page live on the brand's site through its connected CMS (Webflow, WordPress or Wix): it goes live at once. The page is written into its CMS draft first, as Send to CMS writes it. Not for a page that is live already (the Content Editor changes it), nor Framer, which publishes the whole site. Only when the person asked for this page to go live.",
    minRole: 'manager',
    planGate: null,
    brandOf: { lookup: 'content_drafts', idField: 'draft_id' },
    costClass: 'C1',
    labelKey: 'publishToCms',
    route: '/dashboard/content/library',
    mcpTool: null,
    specRow: '59',
    inputSchema: z.object({
      draft_id: contentUuid.describe('The draft, from list_content_drafts.'),
      destination: z
        .enum(['webflow', 'wordpress', 'wix'])
        .describe('The CMS the brand connected: Webflow, WordPress or Wix.'),
    }),
    run: (ctx, input) => publishDraftToCms(input.draft_id, input.destination, viaAgentRun(ctx)),
    goLive: (input) => ({ kind: 'publish', draftId: input.draft_id, target: input.destination }),
    target: async (input, run) => {
      const title = await draftTitleOfOrganization(input.draft_id, run.organizationId);
      return [title ? `“${title}”` : null, `→ ${CMS_NAMES[input.destination]}`]
        .filter(Boolean)
        .join(' ');
    },
    fixture: { input: { draft_id: ITEM, destination: 'webflow' } },
  }),
  defineTool({
    name: 'trigger_content_webhook',
    // It hands the page to the brand's own workflow (Zapier, Make, n8n), which may publish it,
    // and Ansvisor can't take it back: an EXECUTE, only the person's click, or an agent an Admin
    // let go live on its own (goLive). No address in its input: only the brand's saved webhook.
    class: 'execute',
    executeGroup: 'publishing',
    area: 'content',
    description:
      "Send a Library page to the brand's saved webhook, for its workflow (Zapier, Make, n8n), as the Content Editor's Send to webhook does: the workflow decides what happens next, and Ansvisor can't take it back. Not for a page that is live already. Only when the person asked for this page to go to their webhook.",
    minRole: 'manager',
    // A connection, not a plan: the API says when the brand has no webhook (not_connected).
    planGate: null,
    brandOf: { lookup: 'content_drafts', idField: 'draft_id' },
    costClass: 'C1',
    labelKey: 'sendToWebhook',
    route: '/dashboard/content/library',
    mcpTool: null,
    specRow: '61',
    inputSchema: z.object({
      draft_id: contentUuid.describe('The draft, from list_content_drafts.'),
    }),
    run: (ctx, input) => sendDraftToWebhook(input.draft_id, viaAgentRun(ctx)),
    goLive: (input) => ({ kind: 'webhook', draftId: input.draft_id, target: 'webhook' }),
    target: async (input, run) => {
      const title = await draftTitleOfOrganization(input.draft_id, run.organizationId);
      return [title ? `“${title}”` : null, `→ ${CMS_NAMES.webhook}`].filter(Boolean).join(' ');
    },
    fixture: { input: { draft_id: ITEM } },
  }),
  defineTool({
    name: 'unpublish_cms',
    // Takes a page that went live back down to a draft in its CMS (§6.4): an EXECUTE, only
    // ever the person's click, never an agent on its own (no goLive, no group).
    class: 'execute',
    executeGroup: null,
    area: 'content',
    description:
      'Take a page published through Ansvisor (Webflow, WordPress or Wix) down to a draft in that CMS: it leaves the site at once, and links and AI answers that cited it may still point to it for a while. Only when the person asked for this page to come down.',
    minRole: 'manager',
    planGate: null,
    brandOf: { lookup: 'content_drafts', idField: 'draft_id' },
    costClass: 'C1',
    labelKey: 'takeDownFromCms',
    route: '/dashboard/content/library',
    mcpTool: null,
    specRow: '59',
    inputSchema: z.object({
      draft_id: contentUuid.describe('The published draft, from list_content_drafts.'),
    }),
    run: (_ctx, input) => takeDownDraft(input.draft_id),
    target: async (input, run) => {
      const title = await draftTitleOfOrganization(input.draft_id, run.organizationId);
      return title ? `“${title}”` : null;
    },
    fixture: { input: { draft_id: ITEM } },
  }),
];
