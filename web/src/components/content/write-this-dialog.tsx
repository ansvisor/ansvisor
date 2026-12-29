'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { useServerErrorText } from '@/hooks/use-server-error';
import { toast } from 'sonner';
import { useRouter } from '@/i18n/navigation';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { LoadingDots } from '@/components/ui/loading-dots';
import { useAiUsage } from '@/components/providers/ai-usage-provider';
import { percentLabel } from '@/lib/billing/ai-usage';
import { useRuleDescriber } from '@/lib/content/agent-write';
import { contentEditorPath } from '@/lib/content/drafts';
import { pagePath } from '@/lib/content/overlap';
import type { SiteType } from '@/lib/content/page-types';
import { startWriteThis, type WriteThisStage } from '@/lib/content/start-write-this';
import {
  similarPages,
  writeThisNewPage,
  writeThisPrompts,
  writeThisStart,
  type WriteThisPage,
} from '@/lib/content/write-this';
import { cn } from '@/lib/utils';
import { useBrandStore } from '@/stores/use-brand-store';
import type { ContentOpportunity } from '@/types';

/**
 * Write this (customer priorities item 9): an opportunity to a page to
 * review in one go. The dialog says what happens (the brief, the page from
 * it, the person's review) and what it takes of the month's AI usage; Write
 * this starts the draft as Start would, and the Content Agent builds the
 * brief and writes from it in one run (startWriteThis), while the editor
 * shows it at work. An opportunity on an existing page has
 * that page read first, and the agent leaves suggestions on it. A new page
 * whose topic the brand's site already has a page like offers to expand
 * that page instead (item 10): the person picks, nothing is hidden.
 */
export function WriteThisDialog({
  opportunity,
  onOpenChange,
  siteType,
}: {
  /** The opportunity to write for; null when closed. */
  opportunity: ContentOpportunity | null;
  onOpenChange: (open: boolean) => void;
  siteType: SiteType;
}) {
  const t = useTranslations('content.writeThis');
  const tStart = useTranslations('contentEditor.newContent.start');
  const serverError = useServerErrorText();
  const router = useRouter();
  const describeRule = useRuleDescriber();
  const brandId = opportunity?.brandId;
  // The Language rule's default for the agent: the brand's language.
  const language = useBrandStore((s) => s.brands.find((b) => b.id === brandId)?.language);
  const [starting, setStarting] = useState(false);
  const [stage, setStage] = useState<WriteThisStage>('draft');
  // The similar page picked to expand, for the opportunity it was picked on.
  const [picked, setPicked] = useState<{ id: string; page: WriteThisPage } | null>(null);
  // A new page on the topic instead of the brand's page, for the opportunity it was picked on.
  const [newPageFor, setNewPageFor] = useState<string | null>(null);

  const similar = opportunity ? similarPages(opportunity) : [];
  const expand =
    picked && picked.id === opportunity?.id && similar.some((p) => p.url === picked.page.url)
      ? picked.page
      : null;
  // The brand's page the opportunity is on, when it is: improve it, or write a new page.
  const ownPage = opportunity ? (writeThisStart(opportunity, siteType).page ?? null) : null;
  const newPage = ownPage !== null && newPageFor === opportunity?.id;
  const start = opportunity
    ? newPage
      ? writeThisNewPage(opportunity, siteType)
      : writeThisStart(opportunity, siteType, expand)
    : null;
  const prompts = opportunity ? writeThisPrompts(opportunity) : null;

  const close = (open: boolean) => {
    if (!starting) onOpenChange(open);
  };

  const write = async () => {
    if (!opportunity || !start || !brandId) return;
    setStage('draft');
    setStarting(true);
    const outcome = await startWriteThis({
      opportunity,
      siteType,
      language,
      describeRule,
      expand,
      newPage,
      onStage: setStage,
    });
    if (outcome.kind === 'draftFailed') {
      toast.error(serverError(outcome.error, tStart('failed')));
      setStarting(false);
      return;
    }
    const draftId = outcome.draftId;
    if (outcome.kind === 'agentFailed') {
      // The draft stays in the Library, to open and start again.
      setStarting(false);
      onOpenChange(false);
      toast.error(tStart(`agentErrors.${outcome.error}`), {
        action: {
          label: tStart('openDraft'),
          onClick: () => router.push(contentEditorPath(draftId)),
        },
      });
      return;
    }
    // The page couldn't be read: the agent writes a new version, and says why.
    if (outcome.unread) {
      toast.info(
        t('pageUnread', { page: pagePath(outcome.unread.url), why: outcome.unread.reason }),
        { duration: 12_000 },
      );
    }
    // A long page: only its start is in the draft.
    if (outcome.partial) {
      toast.warning(t('pagePartial', { page: pagePath(outcome.partial) }), { duration: 12_000 });
    }
    // As Start's Agent: the dialog stays busy until the editor shows the agent at work.
    router.push(contentEditorPath(draftId));
  };

  return (
    <WriteThisConfirm
      open={opportunity !== null}
      title={opportunity?.title}
      prompts={prompts}
      page={start?.page?.url ?? null}
      similar={similar}
      ownPage={ownPage?.url ?? null}
      newPage={newPage}
      onNewPageChange={(next) => setNewPageFor(next && opportunity ? opportunity.id : null)}
      expandUrl={expand?.url ?? null}
      onExpandChange={(page) =>
        setPicked(page && opportunity ? { id: opportunity.id, page } : null)
      }
      ready={start !== null}
      starting={starting}
      stage={stage}
      onOpenChange={close}
      onConfirm={() => void write()}
    />
  );
}

/**
 * Write this's ask (customer priorities item 9): what the run does (the
 * brief, the page from it, the person's review) and what it takes of the
 * month's AI usage, before it spends any. Write this and the Action
 * Center's Start now (one new draft) both ask with it.
 */
export function WriteThisConfirm({
  open,
  title,
  prompts,
  page,
  similar = [],
  ownPage = null,
  newPage = false,
  onNewPageChange,
  expandUrl = null,
  onExpandChange,
  ready = true,
  starting,
  stage = 'draft',
  onOpenChange,
  onConfirm,
}: {
  open: boolean;
  /** What is written: the opportunity's or the draft's title. */
  title: string | undefined;
  /** How many prompts the brief is built from, when known. */
  prompts: number | null;
  /** The live page it suggests changes to; null for a new page. */
  page: string | null;
  /** The brand's pages like the new page's topic, to expand one instead (similarPages). */
  similar?: (WriteThisPage & { reason: string | null })[];
  /** The brand's page the opportunity is on, offered against a new page on its topic. */
  ownPage?: string | null;
  /** A new page on the topic is picked instead of improving ownPage. */
  newPage?: boolean;
  onNewPageChange?: (newPage: boolean) => void;
  /** The similar page picked to expand; null writes the new page. */
  expandUrl?: string | null;
  onExpandChange?: (page: WriteThisPage | null) => void;
  /** False while there is nothing to write yet. */
  ready?: boolean;
  starting: boolean;
  /** What it is at while it starts, said in the usage line's place. */
  stage?: WriteThisStage;
  onOpenChange: (open: boolean) => void;
  onConfirm: () => void;
}) {
  const t = useTranslations('content.writeThis');
  const { usage } = useAiUsage();
  const estimate = usage && !usage.unlimited ? usage.estimates?.writeThis : undefined;

  const steps = [
    {
      key: 'brief',
      detail:
        prompts !== null ? t('steps.briefDetail', { count: prompts }) : t('steps.briefDetailAny'),
    },
    {
      key: 'draft',
      detail: page ? t('steps.draftDetailPage', { page: pagePath(page) }) : t('steps.draftDetail'),
    },
    { key: 'review', detail: t('steps.reviewDetail') },
  ];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t('title')}</DialogTitle>
          <DialogDescription className="[overflow-wrap:anywhere]">{title}</DialogDescription>
        </DialogHeader>
        <ol className="space-y-3">
          {steps.map((step, i) => (
            <li key={step.key} className="flex gap-3">
              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-muted text-[11px] font-medium tabular-nums text-muted-foreground">
                {i + 1}
              </span>
              <div className="min-w-0 space-y-0.5">
                <p className="text-sm font-medium">{t(`steps.${step.key}`)}</p>
                <p className="text-xs text-muted-foreground">{step.detail}</p>
              </div>
            </li>
          ))}
        </ol>
        {ownPage && onNewPageChange && (
          <div
            role="radiogroup"
            aria-label={t('own.label')}
            data-slot="write-this-own"
            className="space-y-1.5"
          >
            {[false, true].map((option) => (
              <button
                key={String(option)}
                type="button"
                role="radio"
                aria-checked={option === newPage}
                disabled={starting}
                data-action={option ? 'content.writeThis.newOnTopic' : 'content.writeThis.improve'}
                onClick={() => onNewPageChange(option)}
                className={cn(
                  'block w-full rounded-lg border px-3 py-2 text-start transition-colors hover:bg-muted/50',
                  option === newPage && 'border-foreground ring-1 ring-inset ring-foreground',
                )}
              >
                <span className="block text-sm font-medium [overflow-wrap:anywhere]">
                  {option ? t('own.newPage') : t('own.improve', { page: pagePath(ownPage) })}
                </span>
                <span className="block text-xs text-muted-foreground">
                  {option ? t('own.newPageHint') : t('own.improveHint')}
                </span>
              </button>
            ))}
          </div>
        )}
        {similar.length > 0 && onExpandChange && (
          <div data-slot="write-this-similar" className="space-y-2">
            <div className="space-y-0.5">
              <p className="text-sm font-medium">{t('similar.title', { count: similar.length })}</p>
              <p className="text-xs text-muted-foreground">{t('similar.hint')}</p>
            </div>
            <div role="radiogroup" aria-label={t('similar.label')} className="space-y-1.5">
              {[null, ...similar].map((option) => {
                const checked = (option?.url ?? null) === expandUrl;
                return (
                  <button
                    key={option?.url ?? 'new'}
                    type="button"
                    role="radio"
                    aria-checked={checked}
                    disabled={starting}
                    data-action={option ? 'content.writeThis.expand' : 'content.writeThis.newPage'}
                    onClick={() =>
                      onExpandChange(option ? { url: option.url, title: option.title } : null)
                    }
                    className={cn(
                      'block w-full rounded-lg border px-3 py-2 text-start transition-colors hover:bg-muted/50',
                      checked && 'border-foreground ring-1 ring-inset ring-foreground',
                    )}
                  >
                    <span className="block text-sm font-medium [overflow-wrap:anywhere]">
                      {option
                        ? t('similar.expand', { page: option.title || pagePath(option.url) })
                        : t('similar.newPage')}
                    </span>
                    <span className="block text-xs text-muted-foreground [overflow-wrap:anywhere]">
                      {option ? option.reason || pagePath(option.url) : t('similar.newPageHint')}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
        {starting && (
          <p
            role="status"
            data-slot="write-this-stage"
            className="rounded-lg border bg-muted/40 px-3 py-2 text-xs text-foreground [overflow-wrap:anywhere]"
          >
            {stage === 'page' && page
              ? t('stages.page', { page: pagePath(page) })
              : t(stage === 'agent' ? 'stages.agent' : 'stages.draft')}
          </p>
        )}
        {!starting && estimate !== undefined && usage && (
          <p
            className="rounded-lg border bg-muted/40 px-3 py-2 text-xs text-muted-foreground"
            data-guide="write-this-usage"
          >
            {t.rich(estimate >= 1 ? 'usage' : 'usageSmall', {
              estimate: `${Math.round(estimate)}%`,
              used: percentLabel(usage.percentUsed ?? 0),
              trial: usage.trial ? 'yes' : 'no',
              b: (chunks) => <span className="font-medium text-foreground">{chunks}</span>,
            })}
          </p>
        )}
        <DialogFooter>
          <Button variant="outline" disabled={starting} onClick={() => onOpenChange(false)}>
            {t('cancel')}
          </Button>
          <Button disabled={starting || !ready} onClick={onConfirm} className="gap-2">
            {starting && <LoadingDots />}
            {t('confirm')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
