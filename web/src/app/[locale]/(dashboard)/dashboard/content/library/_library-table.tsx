'use client';

import { useDotViewer } from '@/components/layout/menu-dot';
import { PageDot } from '@/components/layout/page-dot';
import { draftDots, pickDot } from '@/lib/page-dots';
import { useFormatter, useTranslations } from 'next-intl';
import {
  AlertTriangle,
  Archive,
  ArchiveRestore,
  Bot,
  Check,
  Clock,
  CloudOff,
  ExternalLink,
  FileText,
  MoreHorizontal,
  Send,
  ShoppingCart,
  Trash2,
} from 'lucide-react';
import { Link } from '@/i18n/navigation';
import { ExportFormatIcon } from '@/components/content/export-format-icon';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  AgentStateBadge,
  AgentStateLine,
  DraftMethodBadge,
  DraftStatusBadge,
} from '@/components/content/draft-badges';
import { ClientApprovalBadge } from '@/components/content/client-approval';
import { useChatAgentic } from '@/components/providers/chat-agentic-provider';
import { assigneeLabel, labelInitials } from '@/lib/action-center/display';
import {
  DRAFT_STATUSES,
  contentEditorPath,
  isPageType,
  type BingSubmit,
  type ContentDraftListItem,
  type DraftStatus,
  type LibraryTab,
} from '@/lib/content/drafts';
import type { CmsStatus } from '@/lib/content/cms-send-client';
import { crawlDelay } from '@/lib/content/first-ai-crawl';
import type { DraftShopping } from '@/lib/content/shopping-check';
import { DRAFT_EXPORT_FORMATS, type DraftExportFormat } from '@/lib/content/draft-export';
import { formatDate, formatMonthDay } from '@/lib/format';
import type { Scorecards } from '@/lib/content/scorecard';
import { InfoTip } from '@/components/settings/info-tip';
import { Skeleton } from '@/components/ui/skeleton';
import { ResultCell } from './_scorecard';

/** A date this year as "Oct 16", an older one with its year, so the table fits at 1024 px. */
function tableDate(iso: string): string {
  return new Date(iso).getFullYear() === new Date().getFullYear()
    ? formatMonthDay(iso)
    : formatDate(iso);
}

export interface LibraryRowActions {
  /** Admins and managers: archive, restore and delete too. */
  canManage: boolean;
  onStatus: (draft: ContentDraftListItem, status: DraftStatus) => void;
  onArchive: (draft: ContentDraftListItem, archived: boolean) => void;
  onDelete: (draft: ContentDraftListItem) => void;
  /** The draft's page as Word, HTML or Markdown, as the editor's Export. */
  onExport: (draft: ContentDraftListItem, format: DraftExportFormat) => void;
  /** Send to CMS (#1331), for admins and managers. */
  onSend: (draft: ContentDraftListItem) => void;
  /** Take down a page published through Ansvisor (AUTONOMOUS-GO-LIVE PR 10), for admins and managers. */
  onTakeDown: (draft: ContentDraftListItem, sent: CmsStatus) => void;
}

/** Where a page published through Ansvisor can be taken down from its row. */
const TAKE_DOWN_TARGETS: readonly CmsStatus['target'][] = ['webflow', 'wordpress', 'wix'];

/** The rows picked for a bulk Send to CMS (#1331): admins and managers, drafts not archived. */
export interface LibrarySelection {
  selected: ReadonlySet<string>;
  onToggle: (ids: string[], on: boolean) => void;
}

/** The Published tab's results (#4263): null cards while they're read. */
export interface LibraryResults {
  cards: Scorecards | null;
  failed: boolean;
  onRetry: () => void;
  onOpen: (draft: ContentDraftListItem) => void;
}

/**
 * The Library's list (CE-002): one row per draft, the latest changed first.
 * Columns: Content · Type · Method (Create / Optimize) · By (a person or the
 * Content Agent) · Status · Updated, few enough to fit a laptop. A row opens
 * the draft in the editor; its menu sets the status and, for admins and
 * managers, sends it to the CMS (#1331), archives or deletes it (00233).
 * Under By, where a draft made outside the editor was made (W4-10); beside
 * its status, its last send to the CMS, and under it, on an online shop, its
 * checked shopping path (00352); Updated's tip has the day it was created.
 * With a selection, a box to pick rows to send together; with results (the
 * Published tab), what each page earned since it went live (#4263).
 */
export function LibraryTable({
  drafts,
  tab,
  actions,
  cms,
  selection,
  shopping = false,
  results,
}: {
  drafts: ContentDraftListItem[];
  tab: LibraryTab;
  actions: LibraryRowActions;
  /** Each draft's last send to the CMS; none for a draft never sent. */
  cms: ReadonlyMap<string, CmsStatus>;
  selection?: LibrarySelection;
  /** Whether to show each draft's shopping path: the brand sells online. */
  shopping?: boolean;
  results?: LibraryResults;
}) {
  const t = useTranslations('contentEditor.library');
  const tTypes = useTranslations('contentEditor.pageTypes');
  const chatOn = useChatAgentic();
  const viewer = useDotViewer();

  if (drafts.length === 0) {
    return tab === 'all' ? (
      <div className="flex flex-col items-center gap-2 px-6 py-12 text-center">
        <FileText className="h-8 w-8 text-muted-foreground/50" aria-hidden="true" />
        <p className="text-sm font-medium">{t('empty.title')}</p>
        <p className="max-w-sm text-sm text-muted-foreground">{t('empty.body')}</p>
      </div>
    ) : (
      <p className="px-6 py-12 text-center text-sm text-muted-foreground">{t(`emptyTab.${tab}`)}</p>
    );
  }

  const ids = drafts.map((draft) => draft.id);
  const picked = selection ? ids.filter((id) => selection.selected.has(id)).length : 0;
  return (
    // Wider than its card on a laptop: a fade and a scrollbar that stays say
    // more columns are to the side.
    <Table scrollHint>
      <TableHeader>
        <TableRow>
          {selection && (
            <TableHead className="w-10 ps-4 pe-0">
              <Checkbox
                aria-label={t('bulk.selectAll')}
                checked={picked === 0 ? false : picked === ids.length ? true : 'indeterminate'}
                onCheckedChange={(checked) => selection.onToggle(ids, checked === true)}
              />
            </TableHead>
          )}
          <TableHead className={selection ? 'ps-2' : 'ps-6'}>{t('columns.content')}</TableHead>
          <TableHead>{t('columns.type')}</TableHead>
          {results && (
            <TableHead>
              <span className="flex items-center gap-1.5">
                {t('result.column')}
                <InfoTip label={t('result.column')} text={t('result.info')} />
              </span>
            </TableHead>
          )}
          <TableHead>{t('columns.method')}</TableHead>
          <TableHead>{t('columns.by')}</TableHead>
          <TableHead>{t('columns.status')}</TableHead>
          <TableHead>{t('columns.updated')}</TableHead>
          <TableHead className="w-8 ps-0 pe-4">
            <span className="sr-only">{t('columns.menu')}</span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {drafts.map((draft) => {
          const sent = cms.get(draft.id);
          return (
            <TableRow key={draft.id}>
              {selection && (
                <TableCell className="w-10 ps-4 pe-0">
                  <Checkbox
                    aria-label={t('bulk.selectRow', { title: draft.title.trim() || t('untitled') })}
                    checked={selection.selected.has(draft.id)}
                    onCheckedChange={(checked) => selection.onToggle([draft.id], checked === true)}
                  />
                </TableCell>
              )}
              <TableCell
                className={`max-w-[180px] xl:max-w-[400px] ${selection ? 'ps-2' : 'ps-6'}`}
              >
                <div className="flex min-w-0 items-center gap-2">
                  <Link
                    href={contentEditorPath(draft.id)}
                    className="block truncate font-medium hover:underline"
                  >
                    {draft.title.trim() || t('untitled')}
                  </Link>
                  <PageDot
                    dot={pickDot(
                      draftDots({
                        status: draft.status,
                        writing: draft.agentState === 'writing',
                        sendFailed: sent?.status === 'failed',
                      }),
                      viewer,
                    )}
                  />
                </div>
              </TableCell>
              <TableCell>
                {isPageType(draft.pageType) ? (
                  <Badge variant="outline" className="font-normal">
                    {tTypes(draft.pageType)}
                  </Badge>
                ) : (
                  <span className="text-muted-foreground">—</span>
                )}
              </TableCell>
              {results && (
                <TableCell>
                  <DraftResult draft={draft} results={results} />
                </TableCell>
              )}
              <TableCell>
                <DraftMethodBadge method={draft.method} />
              </TableCell>
              <TableCell>
                <DraftAuthorCell draft={draft} />
                {/* Most drafts are made in the editor: only the others say where. */}
                {draft.origin !== 'editor' && (
                  <span className="mt-0.5 block">
                    <MadeInLine draft={draft} chatOn={chatOn} />
                  </span>
                )}
              </TableCell>
              <TableCell>
                {/* The agent works on drafts only: its state says more than "Draft".
                    One marked ready by hand since reads Ready. With the new Chat on,
                    it reads as Chat lists a run: its dot and the line. */}
                <span className="flex items-center gap-1.5">
                  {draft.agentState &&
                  (draft.status === 'draft' || draft.status === 'in_review') ? (
                    chatOn ? (
                      <AgentStateLine state={draft.agentState} />
                    ) : (
                      <AgentStateBadge state={draft.agentState} />
                    )
                  ) : (
                    <DraftStatusBadge status={draft.status} />
                  )}
                  {/* The client's latest answer (00606), beside the status it never changes. */}
                  {draft.clientApproval && <ClientApprovalBadge approval={draft.clientApproval} />}
                  {sent && <CmsStatusMark status={sent} bingSubmit={draft.bingSubmit ?? null} />}
                </span>
                {shopping && <ShoppingPathMark shopping={draft.shopping} />}
              </TableCell>
              <TableCell className="whitespace-nowrap text-xs text-muted-foreground tabular-nums">
                <time
                  dateTime={draft.updatedAt}
                  title={t('columns.datesTip', {
                    created: formatDate(draft.createdAt),
                    updated: formatDate(draft.updatedAt),
                  })}
                >
                  {tableDate(draft.updatedAt)}
                </time>
              </TableCell>
              <TableCell className="ps-0 pe-4">
                <RowMenu draft={draft} sent={sent} actions={actions} />
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}

/** A published row's result, as wide while it's read as once it's there. */
function DraftResult({ draft, results }: { draft: ContentDraftListItem; results: LibraryResults }) {
  const t = useTranslations('contentEditor.library');
  if (results.failed) {
    return (
      <span className="text-xs whitespace-nowrap text-muted-foreground">
        {t('result.loadError')}{' '}
        <button type="button" className="font-medium underline" onClick={results.onRetry}>
          {t('result.retry')}
        </button>
      </span>
    );
  }
  if (!results.cards) return <Skeleton className="h-9 w-36" />;
  const row = results.cards.get(draft.id);
  // Published after the results were read: the next read has it.
  if (!row) return <span className="text-muted-foreground">—</span>;
  return (
    <ResultCell
      row={row}
      title={draft.title.trim() || t('untitled')}
      onOpen={() => results.onOpen(draft)}
    />
  );
}

/**
 * A row's menu: its status, then archive or restore, and delete (admins and
 * managers); Take down too while its last send is live in Webflow, WordPress
 * or Wix.
 */
function RowMenu({
  draft,
  sent,
  actions,
}: {
  draft: ContentDraftListItem;
  sent: CmsStatus | undefined;
  actions: LibraryRowActions;
}) {
  const t = useTranslations('contentEditor.library.rowMenu');
  const tStatus = useTranslations('contentEditor.status');
  const tExport = useTranslations('contentEditor.editor.export');
  const title = draft.title.trim() || null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className="rounded p-1 text-muted-foreground hover:bg-muted"
        aria-label={t('label', { title: title ?? '—' })}
      >
        <MoreHorizontal className="h-4 w-4" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-48">
        <DropdownMenuGroup>
          <DropdownMenuLabel>{t('status')}</DropdownMenuLabel>
          {DRAFT_STATUSES.map((status) => (
            <DropdownMenuItem
              key={status}
              // An archived page is restored before it's marked live (CE-013).
              disabled={status === draft.status || (status === 'published' && !!draft.archivedAt)}
              onClick={() => actions.onStatus(draft, status)}
            >
              <Check
                aria-hidden="true"
                className={status === draft.status ? 'h-4 w-4' : 'h-4 w-4 opacity-0'}
              />
              {tStatus(status)}
            </DropdownMenuItem>
          ))}
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        {DRAFT_EXPORT_FORMATS.map((format) => (
          <DropdownMenuItem key={format} onClick={() => actions.onExport(draft, format)}>
            <ExportFormatIcon format={format} className="h-4 w-4" />
            {tExport(format)}
          </DropdownMenuItem>
        ))}
        {actions.canManage && (
          <>
            {/* An archived draft isn't sent: restored, it is. */}
            {!draft.archivedAt && (
              <DropdownMenuItem onClick={() => actions.onSend(draft)}>
                <Send className="h-4 w-4" />
                {t('sendToCms')}
              </DropdownMenuItem>
            )}
            {sent?.status === 'published' && TAKE_DOWN_TARGETS.includes(sent.target) && (
              <DropdownMenuItem
                variant="destructive"
                data-action="library.takeDown"
                onClick={() => actions.onTakeDown(draft, sent)}
              >
                <CloudOff className="h-4 w-4" />
                {t('takeDown')}
              </DropdownMenuItem>
            )}
            <DropdownMenuSeparator />
            {draft.archivedAt ? (
              <DropdownMenuItem onClick={() => actions.onArchive(draft, false)}>
                <ArchiveRestore className="h-4 w-4" />
                {t('restore')}
              </DropdownMenuItem>
            ) : (
              <DropdownMenuItem onClick={() => actions.onArchive(draft, true)}>
                <Archive className="h-4 w-4" />
                {t('archive')}
              </DropdownMenuItem>
            )}
            <DropdownMenuItem variant="destructive" onClick={() => actions.onDelete(draft)}>
              <Trash2 className="h-4 w-4" />
              {t('delete')}
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

const SHOPPING_BADGE = {
  ok: 'border-green-500/30 bg-green-500/10 text-green-600 dark:text-green-400',
  attention: 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-400',
} as const;

/**
 * A draft's checked shopping path (00352), on a line under its status: OK, or
 * how many of the products it links no longer sell, by a cart so it reads
 * as the shopping path. Its tip says what it links, which ones and why, and
 * where and when it was checked. Nothing for a page with no shopping links
 * or not checked yet: the Shopping path filter still finds them.
 */
function ShoppingPathMark({ shopping }: { shopping: DraftShopping | undefined }) {
  const t = useTranslations('contentEditor.library.shopping');
  const format = useFormatter();
  if (!shopping || shopping.state === 'none' || shopping.state === 'unchecked') return null;
  const label =
    shopping.state === 'ok'
      ? t('ok')
      : shopping.bad.every((link) => link.state === 'sold_out')
        ? t('soldOut', { count: shopping.bad.length })
        : t('notForSale', { count: shopping.bad.length });
  return (
    <span data-slot="shopping-path" className="mt-1 flex">
      <Tooltip>
        <TooltipTrigger
          delay={300}
          closeDelay={0}
          render={
            <button
              type="button"
              className="rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
              aria-label={t('mark', { state: label })}
            />
          }
        >
          <Badge
            variant="outline"
            className={`gap-1 whitespace-nowrap ${SHOPPING_BADGE[shopping.state]}`}
          >
            <ShoppingCart aria-hidden="true" className="h-3 w-3" />
            {label}
          </Badge>
        </TooltipTrigger>
        <TooltipContent className="max-w-72 space-y-1">
          <p>
            {t('linked', {
              categoriesLinked: shopping.categoriesLinked,
              categories: shopping.categories,
              productsLinked: shopping.productsLinked,
              products: shopping.products,
            })}
          </p>
          {shopping.bad.map((link) => (
            <p key={link.id} className="[overflow-wrap:anywhere]">
              {t(`states.${link.state}`, { title: link.title })}
            </p>
          ))}
          <p className="opacity-80">
            {t(shopping.readFrom === 'page' ? 'checkedPage' : 'checkedDraft', {
              when: format.dateTime(new Date(shopping.checkedAt), { dateStyle: 'medium' }),
            })}
          </p>
        </TooltipContent>
      </Tooltip>
    </span>
  );
}

/**
 * A draft's last send to the CMS, as an icon whose tip says when and how it
 * went, and on wide screens its word: "In Webflow · draft", "Live"… Live, the
 * tip also says what came of its Bing Webmaster Tools submission (#2381).
 */
function CmsStatusMark({
  status,
  bingSubmit = null,
}: {
  status: CmsStatus;
  bingSubmit?: BingSubmit | null;
}) {
  const t = useTranslations('contentEditor.library.cms');
  const tShort = useTranslations('contentEditor.editor.sentChip');
  const format = useFormatter();
  // Time to first AI crawl (#2142): when an AI bot first came after it went live.
  const firstCrawlLine = (
    liveAt: string,
    { logs, crawl }: NonNullable<CmsStatus['firstAiCrawl']>,
  ) => {
    if (!logs) return t('firstCrawl.noLogs');
    if (!crawl) return t('firstCrawl.none');
    if (crawl.dayOnly) {
      return t('firstCrawl.onDay', {
        bot: crawl.bot,
        date: format.dateTime(new Date(`${crawl.at}T00:00:00Z`), {
          dateStyle: 'medium',
          timeZone: 'UTC',
        }),
      });
    }
    const delay = crawlDelay(liveAt, crawl.at);
    return t(`firstCrawl.${delay.unit}`, { bot: crawl.bot, count: delay.count });
  };
  const when = format.dateTime(new Date(status.at), { dateStyle: 'medium', timeStyle: 'short' });
  const live = status.status === 'published' ? status.publishedUrl : null;
  // A send to a CMS (#1331, phase 2) says so: sent, it's a draft item or post there.
  const label = t(
    status.target === 'webflow' ||
      status.target === 'wordpress' ||
      status.target === 'framer' ||
      status.target === 'wix' ||
      status.target === 'hubspot' ||
      status.target === 'github' ||
      status.target === 'ghost' ||
      status.target === 'contentful' ||
      status.target === 'strapi' ||
      status.target === 'directus' ||
      status.target === 'payload_cms' ||
      status.target === 'sanity'
      ? `${status.target}.${status.status}`
      : status.status,
    { when },
  );
  const icon = {
    queued: <Clock className="h-3.5 w-3.5" />,
    sent: <Send className="h-3.5 w-3.5" />,
    failed: <AlertTriangle className="h-3.5 w-3.5" />,
    published: <ExternalLink className="h-3.5 w-3.5" />,
    taken_down: <CloudOff className="h-3.5 w-3.5" />,
  }[status.status];
  const tone =
    status.status === 'failed'
      ? 'text-red-600 dark:text-red-400'
      : status.status === 'published'
        ? 'text-blue-600 dark:text-blue-400'
        : 'text-muted-foreground';
  const className = `inline-flex items-center gap-1 rounded p-0.5 hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 ${tone}`;
  return (
    <Tooltip>
      <TooltipTrigger
        delay={300}
        closeDelay={0}
        render={
          // Published: the live page, a click away, in a new tab.
          live ? (
            <a
              href={live}
              target="_blank"
              rel="noreferrer noopener"
              className={className}
              aria-label={t('openLive', { when })}
            />
          ) : (
            <button type="button" className={className} aria-label={label} />
          )
        }
      >
        {icon}
        <span aria-hidden className="hidden whitespace-nowrap text-xs font-medium xl:inline">
          {status.status === 'taken_down'
            ? tShort('takenDown')
            : tShort(`${status.target}.${status.status}`)}
        </span>
      </TooltipTrigger>
      <TooltipContent className="max-w-72 space-y-1">
        <p>{label}</p>
        {/* Sent by an agent without a click (AUTONOMOUS-GO-LIVE §6.4). */}
        {status.agent && (
          <p data-slot="cms-sent-on-its-own" className="opacity-80">
            {status.agent.name ? t('onItsOwn', { agent: status.agent.name }) : t('onItsOwnUnnamed')}
          </p>
        )}
        {live && <p className="opacity-80 [overflow-wrap:anywhere]">{live}</p>}
        {live && bingSubmit && (
          <p data-slot="bing-submit" className="opacity-80">
            {t(`bing.${bingSubmit.result}`)}
          </p>
        )}
        {live && status.firstAiCrawl && (
          <p data-slot="first-ai-crawl" className="opacity-80">
            {firstCrawlLine(status.at, status.firstAiCrawl)}
          </p>
        )}
        {status.status === 'failed' && (status.httpStatus || status.error) && (
          <p className="opacity-80 [overflow-wrap:anywhere]">
            {/* What the webhook answered when it refused the page; else the
                reason (not reached, or the workflow's callback after a 2xx). */}
            {status.httpStatus && (status.httpStatus < 200 || status.httpStatus > 299)
              ? t('answered', { status: status.httpStatus })
              : status.error}
          </p>
        )}
      </TooltipContent>
    </Tooltip>
  );
}

/** Who wrote it: the Content Agent, "You", or the member by name. */
/**
 * Where a draft made outside the editor was made (00463, W4-10), on a line
 * under By: "in Chat", "in Action Center"… One made in a chat the member may
 * open has Open chat, with the new Chat on.
 */
function MadeInLine({ draft, chatOn }: { draft: ContentDraftListItem; chatOn: boolean }) {
  const t = useTranslations('contentEditor.library.madeIn');
  return (
    <span className="flex items-center gap-1 whitespace-nowrap text-xs text-muted-foreground">
      <span data-slot="made-in" data-origin={draft.origin}>
        {t('in', { place: t(draft.origin) })}
      </span>
      {chatOn && draft.conversation && (
        <Link
          href={`/dashboard/chat/${draft.conversation.id}`}
          data-action="library.openChat"
          title={draft.conversation.title || undefined}
          className="font-medium text-foreground underline underline-offset-2 hover:no-underline"
        >
          {t('openChat')}
        </Link>
      )}
    </span>
  );
}

function DraftAuthorCell({ draft }: { draft: ContentDraftListItem }) {
  const t = useTranslations('contentEditor.library');
  if (draft.author === 'agent') {
    return (
      <span className="flex items-center gap-1.5 whitespace-nowrap text-xs text-muted-foreground">
        <span className="flex h-5 w-5 items-center justify-center rounded-md bg-muted">
          <Bot className="h-3.5 w-3.5" aria-hidden="true" />
        </span>
        {t('contentAgent')}
      </span>
    );
  }
  const label = draft.isMine
    ? t('you')
    : ((draft.createdBy && assigneeLabel(draft.createdBy)) ?? t('formerMember'));
  const named = draft.createdBy && assigneeLabel(draft.createdBy);
  return (
    <span className="flex items-center gap-1.5 whitespace-nowrap text-xs text-muted-foreground">
      <Avatar className="h-5 w-5">
        {draft.createdBy?.avatarUrl && <AvatarImage src={draft.createdBy.avatarUrl} alt="" />}
        <AvatarFallback className="text-[9px]">
          {(named && labelInitials(named)) || '?'}
        </AvatarFallback>
      </Avatar>
      {label}
    </span>
  );
}
