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
import {
  type PageUnreadReason,
  type WriteThisPage,
  pageUnreadReason,
  writeThisNewPage,
  writeThisStart,
} from './write-this';

/** content_generate: Write this, until the Content Agent writes the page. */
const CONTENT_GENERATE = frictionFlow('content_generate');

/** What Write this is at until the editor opens: reading the live page is most of the wait. */
export type WriteThisStage = 'page' | 'draft' | 'agent';

/** How Write this's start went. */
export type WriteThisOutcome =
  /**
   * The draft exists and the Content Agent is writing it. `unread`: the
   * existing page it was to work on couldn't be read, so the agent writes a
   * new version of it from the brief instead, and why. `partial`: only the
   * start of that page was read (a long one), and the address.
   */
  | {
      kind: 'started';
      draftId: string;
      unread?: { url: string; reason: PageUnreadReason };
      partial?: string;
    }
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
 * budget, the subscription, one run at a time). An existing page that can't
 * be read (a bot wall, a slow site) doesn't stop it: the agent writes a new
 * version of the page from the brief, for the same address. Never throws.
 */
export async function startWriteThis({
  opportunity,
  siteType,
  language,
  describeRule,
  expand = null,
  newPage = false,
  onStage,
}: {
  opportunity: ContentOpportunity;
  siteType: SiteType;
  /** The Language rule's default for the agent: the brand's language. */
  language: string | undefined;
  describeRule: RuleDescriber;
  /** A similar page of the brand's to expand instead of a new page (similarPages). */
  expand?: WriteThisPage | null;
  /**
   * For an opportunity on a page of the brand's: write a new page on its
   * topic instead, from the brief, leaving that page as it is.
   */
  newPage?: boolean;
  /** Told what it is at, to say so while the person waits. */
  onStage?: (stage: WriteThisStage) => void;
}): Promise<WriteThisOutcome> {
  const brandId = opportunity.brandId;
  let start = newPage
    ? writeThisNewPage(opportunity, siteType)
    : writeThisStart(opportunity, siteType, expand);
  let unread: { url: string; reason: PageUnreadReason } | undefined;
  // The page's address, read or not: the draft is for it.
  let sourceUrl: string | undefined;
  let partial: string | undefined;
  CONTENT_GENERATE.started();
  let id: string;
  let bodyHtml: string | undefined;
  let pageAuthor: ImportedAuthor | null | undefined;
  try {
    // An existing page is read first: the agent's suggestions are on its live text.
    if (start.page) {
      onStage?.('page');
      const read = await importContentPage(brandId, start.page.url);
      if ('page' in read) {
        bodyHtml = cleanHtml(read.page.html, { keepImages: true }).html;
        pageAuthor = read.page.author;
        if (read.page.partial) partial = start.page.url;
      } else {
        // Nothing to suggest changes to: a new version, from the brief.
        unread = { url: start.page.url, reason: pageUnreadReason(read.error, read.status) };
        start = { ...writeThisNewPage(opportunity, siteType), pageType: start.pageType };
      }
    }
    onStage?.('draft');
    sourceUrl = start.page?.url ?? unread?.url;
    id = await createContentDraft(brandId, {
      method: start.method,
      title: start.title,
      pageType: start.pageType,
      typePicked: false,
      source: { kind: 'opportunity', id: opportunity.id },
      bodyHtml,
      sourceUrl,
      pageAuthor,
    });
  } catch (error) {
    console.error('Failed to start a draft for Write this:', error);
    CONTENT_GENERATE.failed();
    return { kind: 'draftFailed', error };
  }
  onStage?.('agent');
  let started: Awaited<ReturnType<typeof startAgentWriting>>;
  try {
    const request = await agentWriteRequest(
      {
        id,
        brandId,
        title: start.title,
        pageType: start.pageType,
        method: start.method,
        sourceUrl: sourceUrl ?? null,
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
  return { kind: 'started', draftId: id, ...(unread && { unread }), ...(partial && { partial }) };
}
