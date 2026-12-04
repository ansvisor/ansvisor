import {
  createContentDraft,
  importContentPage,
  startAgentWriting,
  type AgentWriteError,
} from '@/lib/actions/content-drafts';
import { agentWriteRequest, type RuleDescriber } from '@/lib/content/agent-write';
import { cleanHtml } from '@/lib/content/clean-html';
import type { ImportedAuthor } from '@/lib/content/drafts';
import type { SiteType } from '@/lib/content/page-types';
import { startingRules } from '@/lib/content/rules';
import { frictionFlow } from '@/lib/friction-events';
import type { ContentOpportunity } from '@/types';
import { type WriteThisPage, writeThisStart } from './write-this';

/** content_generate: Write this, until the Content Agent writes the page. */
const CONTENT_GENERATE = frictionFlow('content_generate');

/** How Write this's start went. */
export type WriteThisOutcome =
  /** The draft exists and the Content Agent is writing it. */
  | { kind: 'started'; draftId: string }
  /** The existing page it works on couldn't be read: nothing was made. */
  | { kind: 'pageUnread'; url: string }
  /** The draft couldn't be made. */
  | { kind: 'draftFailed'; error: unknown }
  /** The draft was made, in the Library, but the agent didn't start. */
  | { kind: 'agentFailed'; draftId: string; error: AgentWriteError };

/**
 * Write this (customer priorities item 9) for an opportunity, without its
 * dialog: the draft started as Start would (an existing page read first),
 * then the Content Agent builds the brief and writes from it in one run
 * (content-writer.js briefThenWrite). The dialog and the Overview's first
 * moves' Create content both start it; the server keeps its gates (the AI
 * budget, the subscription, one run at a time). Never throws.
 */
export async function startWriteThis({
  opportunity,
  siteType,
  language,
  describeRule,
  expand = null,
}: {
  opportunity: ContentOpportunity;
  siteType: SiteType;
  /** The Language rule's default for the agent: the brand's language. */
  language: string | undefined;
  describeRule: RuleDescriber;
  /** A similar page of the brand's to expand instead of a new page (similarPages). */
  expand?: WriteThisPage | null;
}): Promise<WriteThisOutcome> {
  const brandId = opportunity.brandId;
  const start = writeThisStart(opportunity, siteType, expand);
  CONTENT_GENERATE.started();
  let id: string;
  let bodyHtml: string | undefined;
  let pageAuthor: ImportedAuthor | null | undefined;
  try {
    // An existing page is read first: the agent's suggestions are on its live text.
    if (start.page) {
      const read = await importContentPage(brandId, start.page.url);
      if (!('page' in read)) {
        CONTENT_GENERATE.failed('page_unread');
        return { kind: 'pageUnread', url: start.page.url };
      }
      bodyHtml = cleanHtml(read.page.html, { keepImages: true }).html;
      pageAuthor = read.page.author;
    }
    id = await createContentDraft(brandId, {
      method: start.method,
      title: start.title,
      pageType: start.pageType,
      typePicked: false,
      source: { kind: 'opportunity', id: opportunity.id },
      bodyHtml,
      sourceUrl: start.page?.url,
      pageAuthor,
    });
  } catch (error) {
    console.error('Failed to start a draft for Write this:', error);
    CONTENT_GENERATE.failed();
    return { kind: 'draftFailed', error };
  }
  let started: Awaited<ReturnType<typeof startAgentWriting>>;
  try {
    const request = await agentWriteRequest(
      {
        id,
        brandId,
        title: start.title,
        pageType: start.pageType,
        method: start.method,
        sourceUrl: start.page?.url ?? null,
        bodyHtml: bodyHtml ?? '',
        rules: startingRules(start.method, bodyHtml),
        language,
      },
      describeRule,
    );
    started = await startAgentWriting(id, brandId, { ...request, buildBrief: true });
  } catch (err) {
    console.error('Failed to hand Write this to the Content Agent:', err);
    started = { error: 'failed' };
  }
  if ('error' in started) {
    CONTENT_GENERATE.failed(started.error);
    return { kind: 'agentFailed', draftId: id, error: started.error };
  }
  CONTENT_GENERATE.completed();
  return { kind: 'started', draftId: id };
}
