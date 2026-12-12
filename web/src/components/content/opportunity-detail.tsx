'use client';

import { useState, useEffect } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { useFailureToast } from '@/hooks/use-failure-toast';
import { useCaughtErrorText, useServerErrorText } from '@/hooks/use-server-error';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  ArrowLeft,
  TrendingUp,
  Eye,
  Users,
  Search,
  Tag,
  Clock,
  Sparkles,
  FileText,
  Target,
  ListOrdered,
  Crown,
  Info,
  Funnel,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { HeaderWithAiUsage } from '@/components/ai-usage/ai-usage-meter';
import { AiUsageBanner } from '@/components/ai-usage/ai-usage-banner';
import { Link, useRouter } from '@/i18n/navigation';
import {
  getOpportunity,
  updateOpportunityStatus,
  sendToWebhook,
  generateBrief,
  getBriefQuota,
  sendOpportunityToActionCenter,
  suggestAlternative,
  getGenerationJobStatus,
  type BriefQuota,
} from '@/lib/actions/content';
import { EstimateBadge, EstimateRange } from '@/components/prompts/volume-estimate';
import { Skeleton } from '@/components/ui/skeleton';
import { LoadingDots } from '@/components/ui/loading-dots';
import {
  AlternativeDialog,
  DismissReasonDialog,
  type DismissReason,
} from '@/components/content/opportunity-angle-dialogs';
import type { ContentBrief, ContentOpportunity } from '@/types';
import { getPromptFanout, type FanoutSubQuery } from '@/lib/actions/fanout';
import {
  AssetsCard,
  OpportunityResultsCard,
  OpportunityBasketCard,
  ScoreBreakdown,
  TargetPagesCard,
} from '@/components/content/opportunity-basket';
import { opportunityDocument, opportunityToMarkdown } from '@/lib/content/opportunity-markdown';
import { useOpportunityVolume } from '@/hooks/use-opportunity-volume';
import type { QuestionVolume } from '@/lib/content/question-volume';
import {
  opportunityCsv,
  opportunityDocx,
  opportunityExportFileName,
  opportunityWorkbook,
  type OpportunityExportFormat,
} from '@/lib/content/opportunity-export';
import { BYTE_ORDER_MARK } from '@/lib/action-center/export';
import { saveBlob } from '@/lib/download';
import { exportAuthor, exportFileWord } from '@/lib/white-label/export-name';
import { canWriteOpportunity, opportunityStart } from '@/lib/content/opportunity-start';
import { contentEditorPath } from '@/lib/content/drafts';
import { siteTypeOf } from '@/lib/content/page-types';
import { getOpportunityDrafts } from '@/lib/actions/content-drafts';
import { getPlanPriorities, setPlanRowPriority } from '@/lib/actions/content-plan';
import { useUserRole } from '@/hooks/use-user-role';
import { useUpgradeGate } from '@/components/providers/upgrade-gate';
import { isNoPlan } from '@/lib/billing/no-plan';
import { useBrandStore } from '@/stores/use-brand-store';
import { useAiText } from '@/hooks/use-ai-text';
import { OpportunityActions } from '@/components/content/opportunity-actions';
import {
  WorkflowSendDialog,
  useWorkflowDestination,
  workflowHost,
  workflowMissing,
} from '@/components/content/workflow-send';
import { NewContentDialog, type DialogPreset } from '@/components/content/new-content-dialog';
import { WriteThisDialog } from '@/components/content/write-this-dialog';
import { useAssetTypeLabel } from '@/hooks/use-asset-type-label';
import { toast } from 'sonner';
import { suggestedDate } from '@/lib/suggested-date';
import { formatNumber } from '@/lib/format';
import { actionCode } from '@/lib/action-center/action-ref';
import { DotBadge } from '@/components/ui/dot-badge';
import { IMPACT_DOT, STATUS_DOT } from './opportunity-badges';
import { OpportunityStageBadge } from './opportunity-stages';
import { opportunityStage } from '@/lib/content/opportunity-stage';

/** A search intent's label, as its key under content.detail.intents. */
const INTENT_KEYS: Record<string, string> = {
  comparison: 'comparison',
  'how-to': 'howTo',
  'what-is': 'whatIs',
  'best-top': 'bestTop',
  'vs-review': 'vsReview',
  recommendation: 'recommendation',
  'problem-solving': 'problemSolving',
  other: 'other',
};

/**
 * What the volume is of: the question the opportunity is shown with, one of
 * its prompts, and for a long question, that it is read from head terms, with
 * the measured phrase closest to its words.
 */
function QuestionVolumeNote({
  question,
  prompts,
}: {
  question: QuestionVolume | null;
  prompts: number;
}) {
  const t = useTranslations('content.detail');
  return (
    <span className="block max-w-72 space-y-0.5 text-xs font-normal text-muted-foreground">
      <span className="block">
        {question
          ? t('volumeOfQuestion', { question: question.question, count: prompts })
          : t('volumeOfPrompts', { count: prompts })}
      </span>
      {question?.fromHeadTerms && (
        <span className="block">
          {question.closest
            ? t.rich('volumeHeadTerms', {
                phrase: question.closest.phrase,
                range: () => <EstimateRange estimate={question.closest!.estimate} perMonth />,
              })
            : t('volumeHeadTermsOnly')}
        </span>
      )}
    </span>
  );
}

function StatCard({
  icon: Icon,
  label,
  value,
  className,
}: {
  icon: React.ElementType;
  label: string;
  value: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('flex items-center gap-3 rounded-lg border p-3', className)}>
      <Icon className="h-4 w-4 text-muted-foreground shrink-0" />
      <div>
        <p className="text-xs text-muted-foreground">{label}</p>
        <div className="text-sm font-medium">{value}</div>
      </div>
    </div>
  );
}

/**
 * A content opportunity in full: its decision, assets, basket, brief and
 * actions. Rendered as its own page (/dashboard/content/[id]) and inside the
 * list's drawer, so reviewing one never loses the list's filters.
 */
/** How long the panel follows an "Another angle" job before giving up. */
const ALTERNATIVE_TIMEOUT_MS = 3 * 60 * 1000;

export function OpportunityDetail({
  id,
  inDrawer = false,
  onChanged,
  onPrioritized,
  onOpportunity,
  workflowSend,
}: {
  id: string;
  /** In the list's drawer: no back link, and the layout follows the drawer's width. */
  inDrawer?: boolean;
  /** Called after any change to the opportunity, so the list can refresh. */
  onChanged?: () => void;
  /**
   * Called once Send to Plan marked it as a priority: the list keeps its
   * rows' marks (they aren't read again on a refresh), so its menu agrees.
   */
  onPrioritized?: (id: string) => void;
  /** Its own page: the opportunity as read, for Chat's side panel (the page sends it). */
  onOpportunity?: (opportunity: ContentOpportunity) => void;
  /**
   * In the list's drawer, the list's Send to workflow (UX-02): its question
   * (`ask` runs the send once confirmed) and, while no webhook takes
   * opportunities, Connect a workflow. null while the list hasn't read the
   * webhook. Left out on its own page, which asks with its own read.
   */
  workflowSend?: {
    missing: boolean;
    ask: (send: () => void) => void;
    connect: () => void;
  } | null;
}) {
  const t = useTranslations('content');
  const failureToast = useFailureToast();
  const serverError = useServerErrorText();
  const caughtError = useCaughtErrorText();
  const assetTypeLabel = useAssetTypeLabel();
  const locale = useLocale();
  // A read-only workspace (plan not active): every action here opens the
  // upgrade dialog instead; Copy, Export and Open draft stay open.
  const { guard, isLocked } = useUpgradeGate();
  const tActions = useTranslations('readOnly.actions');
  const tReadOnly = useTranslations('readOnly');
  const tManagers = useTranslations('managersOnly');

  const [opportunity, setOpportunity] = useState<ContentOpportunity | null>(null);
  useEffect(() => {
    if (opportunity) onOpportunity?.(opportunity);
  }, [opportunity, onOpportunity]);
  // Its title and reason in the person's interface language (LOC-010).
  const aiText = useAiText('opportunity', opportunity ? [opportunity.id] : []);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [generatingBrief, setGeneratingBrief] = useState(false);
  const [brief, setBrief] = useState<ContentBrief | null>(null);
  const [quota, setQuota] = useState<BriefQuota | null>(null);
  const [fanoutQueries, setFanoutQueries] = useState<FanoutSubQuery[]>([]);
  const { basket, basketFailed, volume, question, prompts } = useOpportunityVolume(opportunity);
  const router = useRouter();
  // Start's page types are the opportunity's brand's, which may not be the
  // active one (/dashboard/content/[id] opens any of the org's brands).
  const opportunityBrand = useBrandStore((s) =>
    s.brands.find((b) => b.id === (opportunity?.brandId ?? s.activeBrandId)),
  );
  // Send to Editor: Start for this opportunity, over the panel.
  const [contentPreset, setContentPreset] = useState<DialogPreset | null>(null);
  // Write this: the brief and the page in one go, over the panel.
  const [writeThisOpen, setWriteThisOpen] = useState(false);
  // The draft being written for it, opened instead of starting another. A
  // failed read is not "no draft": it offers to check again.
  const [draft, setDraft] = useState<{
    opportunityId: string;
    id: string | null;
    failed: boolean;
  } | null>(null);
  const [draftAttempt, setDraftAttempt] = useState(0);
  const brandId = opportunity?.brandId;
  useEffect(() => {
    if (!brandId) return;
    let cancelled = false;
    getOpportunityDrafts(brandId, [id]).then(
      (drafts) =>
        !cancelled && setDraft({ opportunityId: id, id: drafts[id] ?? null, failed: false }),
      () => !cancelled && setDraft({ opportunityId: id, id: null, failed: true }),
    );
    return () => {
      cancelled = true;
    };
  }, [brandId, id, draftAttempt]);
  const retryDraft = () => {
    setDraft(null);
    setDraftAttempt((n) => n + 1);
  };
  // Send to Plan: whether its Plan row is a priority already (admins and
  // managers mark Plan rows).
  const { canManage } = useUserRole();
  const [priority, setPriority] = useState<{ opportunityId: string; on: boolean } | null>(null);
  useEffect(() => {
    if (!brandId || !canManage) return;
    let cancelled = false;
    getPlanPriorities(brandId, [id]).then(
      (ids) => !cancelled && setPriority({ opportunityId: id, on: ids.includes(id) }),
      () => !cancelled && setPriority({ opportunityId: id, on: false }),
    );
    return () => {
      cancelled = true;
    };
  }, [brandId, id, canManage]);
  // Send to workflow on its own page asks with its own read (UX-02); in the
  // list's drawer the list's question and read are used instead.
  const ownWorkflow = useWorkflowDestination(brandId, canManage && workflowSend === undefined);
  const [askSend, setAskSend] = useState(false);
  const handleSendToPlan = async () => {
    if (!brandId) return;
    try {
      await setPlanRowPriority(brandId, `opportunity:${id}`, true);
      setPriority({ opportunityId: id, on: true });
      onPrioritized?.(id);
      toast.success(t('sentToPlan'), {
        action: { label: t('openPlan'), onClick: () => router.push('/dashboard/content/plan') },
      });
    } catch (err) {
      toast.error(serverError(err, t('sendToPlanError')));
    }
  };

  useEffect(() => {
    setLoading(true);
    getOpportunity(id)
      .then((opp) => {
        setOpportunity(opp);
        if (opp.brief) setBrief(opp.brief);
        // A cluster opportunity shows its whole basket instead (#857).
        if (opp.brandId && opp.promptId && !opp.clusterId) {
          getPromptFanout(opp.brandId, opp.promptId)
            .then((d) => setFanoutQueries(d.subQueries))
            .catch(() => setFanoutQueries([]));
        }
      })
      .catch((err) => {
        console.error('Failed to load opportunity:', err);
        toast.error(serverError(err, t('loadOpportunityError')));
      })
      .finally(() => setLoading(false));

    // Quota is informational — don't block the page if it fails.
    getBriefQuota()
      .then(setQuota)
      .catch(() => setQuota(null));
  }, [id, t, serverError]);

  const handleSend = async () => {
    setSending(true);
    try {
      const result = await sendToWebhook(id);
      if (result.success === false) {
        toast.error(
          result.code === 'no_webhook'
            ? t('noWorkflowConnected')
            : serverError(result, result.error, result.status),
        );
      } else {
        toast.success(t('sentToWorkflow'));
        const updated = await getOpportunity(id);
        setOpportunity(updated);
        onChanged?.();
      }
    } catch (err) {
      console.error('Send failed:', err);
      toast.error(serverError(err, t('sendError')));
    } finally {
      setSending(false);
    }
  };

  // Reviewed shows at once; the saved copy the server sends back replaces it
  // (no second read), and the panel goes back if it isn't saved.
  const handleReviewed = async () => {
    const before = opportunity;
    if (!before) return;
    setOpportunity({ ...before, status: 'reviewed' });
    try {
      setOpportunity(await updateOpportunityStatus(id, 'reviewed'));
      onChanged?.();
    } catch (err) {
      setOpportunity(before);
      toast.error(serverError(err, t('reviewedError')));
    }
  };

  // "Another angle" (CONTENT-006): generation runs as a content job; the
  // panel follows it and says when the alternative is in the list.
  const [alternativeOpen, setAlternativeOpen] = useState(false);
  const [dismissOpen, setDismissOpen] = useState(false);
  const [alternativeRunning, setAlternativeRunning] = useState(false);

  const followAlternative = async (jobId: string) => {
    setAlternativeRunning(true);
    const startedAt = Date.now();
    try {
      while (Date.now() - startedAt < ALTERNATIVE_TIMEOUT_MS) {
        await new Promise((r) => setTimeout(r, 3000));
        const job = await getGenerationJobStatus(jobId);
        if (job.status === 'completed') {
          if (job.result?.limited) toast.error(t('newLimitReached'));
          else if ((job.result?.generated ?? 0) > 0) toast.success(t('alternative.done'));
          else toast(t('alternative.none'));
          onChanged?.();
          return;
        }
        if (job.status === 'failed') {
          toast.error(job.failedReason || t('alternative.failed'), {
            description: t('newRefunded'),
          });
          return;
        }
      }
      // The job may still finish (and use its slot), so don't promise a refund.
      toast(t('alternative.stillRunning'));
    } finally {
      setAlternativeRunning(false);
    }
  };

  const handleAlternative = async (direction: string | null): Promise<boolean> => {
    const result = await suggestAlternative(id, {
      direction,
      idempotencyKey: crypto.randomUUID(),
    }).catch((err: unknown) => ({
      ok: false as const,
      error: caughtError(err, t('alternative.failed')),
      failure: 'failed' as const,
      quotaExhausted: false,
      noCluster: false,
    }));
    if (!result.ok) {
      // No cluster says what to do itself; anything else in plain words (BUG-001).
      if (result.quotaExhausted) toast.error(t('newLimitReached'));
      else if (result.noCluster) toast.error(result.error);
      else failureToast(result.failure);
      return false;
    }
    toast(t('alternative.started'));
    void followAlternative(result.jobId);
    return true;
  };

  const handleDismiss = async (reason?: DismissReason) => {
    try {
      await updateOpportunityStatus(id, 'dismissed', reason);
      const updated = await getOpportunity(id);
      setOpportunity(updated);
      onChanged?.();
      // The topic is right, the angle wrong: offer the other angle straight away.
      if (reason === 'wrong_angle') setAlternativeOpen(true);
      toast.success(t('dismissedToast'), {
        action: {
          label: t('undo'),
          onClick: async () => {
            try {
              await updateOpportunityStatus(id, 'new');
              const restored = await getOpportunity(id);
              setOpportunity(restored);
              onChanged?.();
            } catch (err) {
              toast.error(serverError(err, t('undoFailed')));
            }
          },
        },
      });
    } catch (err) {
      toast.error(serverError(err, t('dismissError')));
    }
  };

  // Action Center (#857): the whole opportunity, or one asset by its key.
  const [sendingAction, setSendingAction] = useState<string | null>(null);
  const handleSendToActionCenter = async (assetKey?: string) => {
    setSendingAction(assetKey ?? 'all');
    try {
      const result = await sendOpportunityToActionCenter(id, assetKey);
      if ('error' in result) {
        toast.error(serverError(result, result.error, result.status));
        return;
      }
      toast.success(result.created ? t('sentToActionCenter') : t('alreadyInActionCenter'));
      setOpportunity(await getOpportunity(id));
      onChanged?.();
    } catch (err) {
      toast.error(serverError(err, t('sendToActionCenterError')));
    } finally {
      setSendingAction(null);
    }
  };

  const handleRestore = async () => {
    try {
      await updateOpportunityStatus(id, 'new');
      setOpportunity(await getOpportunity(id));
      onChanged?.();
      toast.success(t('restoredToast'));
    } catch (err) {
      toast.error(serverError(err, t('restoreError')));
    }
  };

  const handleGenerateBrief = async () => {
    setGeneratingBrief(true);
    try {
      const result = await generateBrief(id);
      setBrief(result.brief);
      if (result.quota) setQuota(result.quota);
      onChanged?.();
      toast.success(t('briefGeneratedToast'));
    } catch (err) {
      console.error('Brief generation failed:', err);
      toast.error(caughtError(err, t('briefGenerateError')));
      // Refresh the counter — the failure may have been a quota rejection.
      getBriefQuota()
        .then(setQuota)
        .catch(() => {});
    } finally {
      setGeneratingBrief(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[400px]">
        <LoadingDots size="md" label={t('loadingOpportunity')} className="text-muted-foreground" />
      </div>
    );
  }

  if (!opportunity) {
    return (
      <div className="flex items-center justify-center min-h-[400px]">
        <p className="text-muted-foreground">{t('detail.notFound')}</p>
      </div>
    );
  }

  const sd = opportunity.sourceData;
  // What the opportunity makes: its primary asset's type.
  const primaryType = assetTypeLabel(sd.assets?.[0]?.type);
  const canSendToActionCenter = !['dismissed', 'archived', 'done'].includes(opportunity.status);
  const quotaLimited = quota !== null && quota.limit !== -1;
  // Without an active plan the quota reads 0 of 0: not used up. Generate
  // stays clickable, and opens the plan dialog.
  const noPlan = isNoPlan(quota, isLocked);
  const quotaExhausted = quotaLimited && !noPlan && quota.remaining <= 0;
  const actionId = sd.actions?.all ?? Object.values(sd.actions ?? {})[0];
  // Sending to the webhook is for admins and managers, as the server allows it.
  const canSendToWorkflow = canManage && !['dismissed', 'archived'].includes(opportunity.status);

  // Send to workflow asks first (UX-02): the list's question in its drawer,
  // its own here; with no webhook for opportunities, the drawer offers
  // Connect a workflow and its own page leaves Send out.
  const sendItem = (ask: () => void) => ({
    sending,
    sentBefore: !!opportunity.webhookSentAt,
    onSend: guard(ask, { action: tActions('sendToWorkflow') }),
  });
  const workflowItem =
    workflowSend !== undefined
      ? workflowSend === null
        ? null
        : workflowSend.missing
          ? { onConnect: workflowSend.connect }
          : sendItem(() => workflowSend.ask(() => void handleSend()))
      : ownWorkflow === null || workflowMissing(ownWorkflow)
        ? null
        : sendItem(() => setAskSend(true));

  // Export (the user's spec): what Copy All Data copies, as a file.
  const handleExport = async (format: OpportunityExportFormat) => {
    const doc = opportunityDocument(opportunity, brief, fanoutQueries, assetTypeLabel, volume);
    try {
      const fileName = opportunityExportFileName(doc, format, await exportFileWord());
      if (format === 'csv') {
        saveBlob(
          new Blob([BYTE_ORDER_MARK, opportunityCsv(doc)], { type: 'text/csv;charset=utf-8;' }),
          fileName,
        );
      } else if (format === 'xlsx') {
        const { default: writeXlsxFile } = await import('write-excel-file/browser');
        await writeXlsxFile(opportunityWorkbook(doc)).toFile(fileName);
      } else {
        saveBlob(await opportunityDocx(doc, await exportAuthor()), fileName);
      }
    } catch (err) {
      console.error('Export failed:', err);
      toast.error(serverError(err, t('exportOne.failed')));
    }
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(
        opportunityToMarkdown(opportunity, brief, fanoutQueries, assetTypeLabel, volume),
      );
      toast.success(t('copiedToast'));
    } catch {
      toast.error(t('copyError'));
    }
  };

  return (
    // A container, so the layout follows the space it is given — the page's
    // full width or the drawer's — rather than the viewport.
    <div className="@container space-y-6">
      <div className="space-y-3">
        {/* The month's AI usage at the row's right, as on every page, also in
            the drawer, which covers the Content page's header; there it
            leaves room for the drawer's close button (top-3 end-3, 28 px).
            The banner follows the whole header block. */}
        <HeaderWithAiUsage
          banner={false}
          askChat={!inDrawer}
          className={inDrawer ? 'pe-8' : undefined}
        >
          <div className="flex items-start gap-3">
            {!inDrawer && (
              <Link href="/dashboard/content">
                <Button variant="ghost" size="icon" aria-label={t('detail.backAria')}>
                  <ArrowLeft className="h-4 w-4" />
                </Button>
              </Link>
            )}
            <div className="min-w-0 flex-1">
              <h1 className="text-xl font-bold tracking-tight">
                {aiText(opportunity.id, 'title', opportunity.title)}
              </h1>
              {sd.alternativeOf && (
                <p className="mt-1 text-xs text-muted-foreground">
                  <Badge variant="outline" className="me-1.5 text-[10px] font-normal">
                    {t('alternative.badge')}
                  </Badge>
                  {t('alternative.of')}{' '}
                  <Link
                    href={`/dashboard/content?opportunity=${sd.alternativeOf.id}`}
                    className="text-primary hover:underline"
                  >
                    {sd.alternativeOf.title}
                  </Link>
                </p>
              )}
              {opportunity.description && (
                <p className="text-sm text-muted-foreground mt-1">
                  {aiText(opportunity.id, 'description', opportunity.description)}
                </p>
              )}
            </div>
          </div>
        </HeaderWithAiUsage>

        <div className="flex flex-wrap items-center gap-2">
          <Badge
            variant="outline"
            className="text-xs"
            title={t(`typeHint.${opportunity.type}` as 'typeHint.owned' | 'typeHint.earned')}
          >
            {t(`type.${opportunity.type}` as 'type.owned' | 'type.earned')}
          </Badge>
          {primaryType && (
            <Badge variant="outline" className="text-xs">
              {primaryType}
            </Badge>
          )}
          <DotBadge tone={IMPACT_DOT[opportunity.impact] ?? 'muted'}>
            {t(`impact.${opportunity.impact}` as 'impact.high' | 'impact.medium' | 'impact.low')}
          </DotBadge>
          {/* The funnel stage of its question (owner, 12 Dec 2026). */}
          <OpportunityStageBadge opportunity={opportunity} />
          <DotBadge tone={STATUS_DOT[opportunity.status] ?? 'muted'}>
            {t(`status.${opportunity.status}` as `status.${typeof opportunity.status}`)}
          </DotBadge>
          <Badge variant="outline" className="text-xs tabular-nums">
            {t('detail.scoreBadge', { score: Math.round(opportunity.opportunityScore) })}
          </Badge>
          {/* The UI's language, not the browser's: an English page showed "25 Eyl". */}
          <span
            className="ms-auto flex items-center gap-1.5 text-xs text-muted-foreground"
            title={suggestedDate(opportunity.createdAt, locale).full}
          >
            <Clock className="h-3.5 w-3.5" />
            {new Date(opportunity.createdAt).toLocaleDateString(locale, {
              day: 'numeric',
              month: 'short',
              year: 'numeric',
            })}
          </span>
        </div>
      </div>
      {/* Out of the header block, so in the drawer it can stay at the top
          of the whole panel (a sticky element only sticks inside its parent).
          In the drawer the bar stays at the top while the basket and
          the score scroll under it (mockup panel-sizes 7), clear of the
          close and size buttons; on the page it scrolls as before. */}
      <div
        data-slot="opportunity-actions"
        className={cn(
          '-mt-3',
          // Its top is the panel's own top padding pulled back (p-6, then
          // pt-12 from 760px), so nothing scrolls into view above it.
          inDrawer &&
            'sticky -top-6 z-[5] -mx-6 bg-card px-6 py-2 pe-14 min-[760px]:-top-12 min-[760px]:pe-40',
        )}
      >
        <OpportunityActions
          actionId={actionId ?? null}
          sendToActions={
            canSendToActionCenter
              ? {
                  sending: sendingAction === 'all',
                  disabled: sendingAction !== null,
                  onSend: guard(() => void handleSendToActionCenter(), {
                    action: tActions('sendAction'),
                  }),
                }
              : null
          }
          brief={{
            generated: !!brief,
            generating: generatingBrief,
            blockedReason: quotaExhausted ? t('briefLimitReached') : null,
            // Generating costs AI: admins and managers start it.
            onGenerate: canManage
              ? guard(() => void handleGenerateBrief(), { action: tActions('generateBrief') })
              : null,
          }}
          content={{
            draftId:
              draft?.opportunityId === opportunity.id && !draft.failed ? draft.id : undefined,
            lookupFailed: draft?.opportunityId === opportunity.id && draft.failed,
            onRetry: retryDraft,
            canStart: canWriteOpportunity(opportunity),
            onStart: guard(() => setContentPreset(opportunityStart(opportunity)), {
              action: tActions('createContent'),
            }),
            onWriteThis: guard(() => setWriteThisOpen(true), {
              action: tActions('createContent'),
            }),
            onOpenDraft: (draftId) => router.push(contentEditorPath(draftId)),
          }}
          plan={
            canManage && canWriteOpportunity(opportunity)
              ? {
                  prioritized: priority?.opportunityId === opportunity.id ? priority.on : undefined,
                  onSend: guard(() => void handleSendToPlan(), {
                    action: tActions('prioritizeContent'),
                  }),
                  onOpen: () => router.push('/dashboard/content/plan'),
                }
              : null
          }
          // Another angle is written from a cluster or a prompt; a task sent
          // from the Action Center (AC-004) has neither.
          alternative={
            canManage && opportunity.source !== 'action'
              ? {
                  running: alternativeRunning,
                  onOpen: guard(() => setAlternativeOpen(true), {
                    action: tActions('generateOpportunities'),
                  }),
                }
              : null
          }
          workflow={canSendToWorkflow ? workflowItem : null}
          onCopy={() => void handleCopy()}
          onExport={(format) => void handleExport(format)}
          onReviewed={
            opportunity.status === 'new'
              ? guard(() => void handleReviewed(), {
                  action: tActions('markOpportunityReviewed'),
                })
              : undefined
          }
          // A dismissed one comes back too: the bulk Dismiss says it can (UX-08),
          // and bringing it back is for admins and managers, as the server allows it.
          onRestore={
            opportunity.status === 'archived' || (canManage && opportunity.status === 'dismissed')
              ? guard(() => void handleRestore(), { action: tActions('restoreOpportunities') })
              : undefined
          }
          // Dismissing is for admins and managers, as the server allows it.
          onDismiss={
            canManage && opportunity.status === 'new'
              ? guard(() => setDismissOpen(true), { action: tActions('dismissOpportunities') })
              : undefined
          }
        />
      </div>
      <AiUsageBanner />

      {sd.reopened && ['new', 'reviewed'].includes(opportunity.status) && (
        <div className="rounded-md border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm">
          <p className="font-medium text-amber-700 dark:text-amber-400">{t('newSignal')}</p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {sd.reopened.reason === 'score_rose'
              ? t('newSignalScoreRose', {
                  from: Math.round(sd.reopened.previousScore),
                  to: Math.round(sd.reopened.score),
                })
              : t('newSignalGainLost', {
                  after: Math.round((sd.reopened.visibilityAfter ?? 0) * 10) / 10,
                  now: Math.round(sd.reopened.visibility * 10) / 10,
                })}
          </p>
        </div>
      )}

      {(sd.merged ?? []).length > 0 && (
        <div className="flex items-start gap-2 rounded-md border bg-muted/40 px-4 py-3 text-xs">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" />
          <p>
            <span className="font-medium">
              {t('sameQuestionMerged', { count: sd.merged?.length ?? 0 })}
            </span>{' '}
            <span className="text-muted-foreground">{t('sameQuestionMergedHint')}</span>
          </p>
        </div>
      )}

      {sd.mergedInto && (
        <div className="flex items-start gap-2 rounded-md border bg-muted/40 px-4 py-3 text-xs">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" />
          <p>
            <span className="font-medium">{t('mergedInto')}</span>{' '}
            <Link
              href={`/dashboard/content?opportunity=${sd.mergedInto}`}
              className="text-primary hover:underline"
            >
              {t('mergedIntoOpen')}
            </Link>
          </p>
        </div>
      )}

      {(sd.duplicatesMerged ?? 0) > 0 && (
        <div className="flex items-start gap-2 rounded-md border bg-muted/40 px-4 py-3 text-xs">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" />
          <p>
            <span className="font-medium">
              {t('duplicatesMerged', { count: sd.duplicatesMerged ?? 0 })}
            </span>{' '}
            <span className="text-muted-foreground">{t('duplicatesMergedHint')}</span>
          </p>
        </div>
      )}

      {/* An opportunity on a page of the brand's, from before groups of prompts
          (no cluster): its page here too, as Write this opens it (Content
          test 2026-11-19, item 17: the target URL showed only in Write this). */}
      {!opportunity.clusterId &&
        opportunity.decision &&
        opportunity.decision !== 'create' &&
        (sd.targetPages ?? []).some((p) => p?.url) && (
          <TargetPagesCard decision={opportunity.decision} sourceData={sd} />
        )}

      {opportunity.clusterId && (
        <div className="grid grid-cols-1 gap-4 @5xl:grid-cols-3">
          <div className="space-y-4 @5xl:col-span-2">
            {opportunity.decision && (
              <TargetPagesCard decision={opportunity.decision} sourceData={sd} />
            )}
            <AssetsCard
              sourceData={sd}
              onSend={
                canSendToActionCenter
                  ? guard(handleSendToActionCenter, { action: tActions('sendAction') })
                  : undefined
              }
              sendingKey={sendingAction}
            />
            <OpportunityBasketCard basket={basket} failed={basketFailed} />
          </div>
          <div className="space-y-4">
            {(Object.keys(sd.actions ?? {}).length > 0 || (sd.pastActions ?? []).length > 0) && (
              <OpportunityResultsCard
                actionIds={[...(sd.pastActions ?? []), ...Object.values(sd.actions ?? {})]}
              />
            )}
            <ScoreBreakdown sourceData={sd} />
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 @3xl:grid-cols-2">
        {/* Sent from an Action Center task (AC-004): what the task says to do,
            where a generated one shows the data it was built from. */}
        {sd.fromAction?.task ? (
          <FromTaskCard from={sd.fromAction} />
        ) : (
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-medium">{t('detail.sourceData')}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {sd.promptText && !opportunity.clusterId && (
                <StatCard icon={Search} label={t('detail.relatedPrompt')} value={sd.promptText} />
              )}

              <div className="grid grid-cols-2 gap-3">
                {(sd.estAiVolume !== undefined || volume !== null) && (
                  <StatCard
                    icon={TrendingUp}
                    label={t('detail.estAiVolume')}
                    value={
                      volume === undefined ? (
                        <Skeleton className="h-6 w-24" />
                      ) : volume === null ? (
                        '—'
                      ) : (
                        // Its question's estimate, one of its prompts (question-volume.ts).
                        <span className="flex flex-col items-start gap-1">
                          <EstimateRange estimate={volume} perMonth />
                          <EstimateBadge estimate={volume} />
                          <QuestionVolumeNote question={question} prompts={prompts} />
                        </span>
                      )
                    }
                  />
                )}
                {sd.visibilityScore !== undefined && (
                  <StatCard
                    icon={Eye}
                    label={t('detail.visibility')}
                    value={`${Math.round(sd.visibilityScore)}%`}
                  />
                )}
                {sd.competitorGap !== undefined && (
                  <StatCard
                    icon={Users}
                    label={t('detail.competitorGap')}
                    // Points between two visibilities, never a % past 100 (Content test 2026-11-19).
                    value={`${sd.competitorGap > 0 ? '+' : ''}${t('detail.gapPoints', {
                      gap: Math.round(Math.max(-100, Math.min(100, sd.competitorGap))),
                    })}`}
                  />
                )}
                {sd.topCompetitorVisibility !== undefined && (
                  <StatCard
                    icon={Users}
                    label={t('detail.topCompetitor')}
                    value={`${Math.round(sd.topCompetitorVisibility)}%`}
                  />
                )}
                {opportunityStage(opportunity) && (
                  <StatCard
                    icon={Funnel}
                    label={t('detail.funnelStage')}
                    value={<OpportunityStageBadge opportunity={opportunity} />}
                  />
                )}
                {sd.intent && (
                  <StatCard
                    icon={Tag}
                    label={t('detail.intent')}
                    value={
                      INTENT_KEYS[sd.intent]
                        ? t(`detail.intents.${INTENT_KEYS[sd.intent]}`)
                        : sd.intent
                    }
                  />
                )}
              </div>

              {sd.keywords && sd.keywords.length > 0 && (
                <div>
                  <p className="text-xs text-muted-foreground mb-1.5">{t('detail.keywords')}</p>
                  <div className="flex flex-wrap gap-1">
                    {sd.keywords.map((kw) => (
                      <Badge key={kw} variant="outline" className="text-xs">
                        {kw}
                      </Badge>
                    ))}
                  </div>
                </div>
              )}

              {fanoutQueries.length > 0 && (
                <div>
                  <p className="text-xs text-muted-foreground mb-1.5">{t('detail.fanoutTitle')}</p>
                  <div className="flex flex-wrap gap-1">
                    {fanoutQueries.map((sq) => (
                      <Badge
                        key={sq.query}
                        variant="outline"
                        className="text-xs border-violet-500/30 bg-violet-500/10 text-violet-600 dark:text-violet-400 gap-1"
                        title={t('detail.fanoutSearched', { count: sq.timesSearched })}
                      >
                        <Search className="h-2.5 w-2.5 shrink-0" />
                        {sq.query}
                        <span className="opacity-60 tabular-nums">×{sq.timesSearched}</span>
                      </Badge>
                    ))}
                  </div>
                </div>
              )}

              {sd.competitorsCited && sd.competitorsCited.length > 0 && (
                <div>
                  <p className="text-xs text-muted-foreground mb-1.5">
                    {t('detail.competitorsCited')}
                  </p>
                  <div className="flex flex-wrap gap-1">
                    {sd.competitorsCited.map((comp) => (
                      <Badge
                        key={comp}
                        variant="outline"
                        className="text-xs border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-400"
                      >
                        {comp}
                      </Badge>
                    ))}
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        )}

        {brief ? (
          <Card>
            <CardHeader className="pb-3">
              <div className="flex items-center gap-2">
                <FileText className="h-4 w-4 text-primary" />
                <CardTitle className="text-sm font-medium">{t('detail.brief.title')}</CardTitle>
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              <div>
                <h3 className="text-base font-semibold">{brief.suggestedTitle}</h3>
                <div className="flex items-center gap-2 mt-1.5">
                  <Badge variant="outline" className="text-xs">
                    {brief.contentType.replace(/-/g, ' ')}
                  </Badge>
                  <Badge variant="outline" className="text-xs tabular-nums">
                    {t('detail.brief.words', { count: formatNumber(brief.targetWordCount) })}
                  </Badge>
                </div>
              </div>

              <div>
                <div className="flex items-center gap-2 mb-1.5">
                  <Target className="h-3.5 w-3.5 text-muted-foreground" />
                  <p className="text-xs font-medium">{t('detail.keywords')}</p>
                </div>
                <div className="flex flex-wrap gap-1">
                  {brief.targetKeywords.map((kw) => (
                    <Badge
                      key={kw}
                      variant="outline"
                      className="text-xs border-primary/30 bg-primary/5"
                    >
                      {kw}
                    </Badge>
                  ))}
                </div>
              </div>

              <div className="rounded-lg border border-primary/20 bg-primary/5 p-2.5">
                <p className="text-xs text-muted-foreground mb-0.5">{t('detail.brief.cta')}</p>
                <p className="text-xs font-medium">{brief.callToAction}</p>
              </div>
            </CardContent>
          </Card>
        ) : (
          <Card>
            <CardContent className="flex flex-col items-center justify-center py-10 text-center">
              {quotaExhausted ? (
                <>
                  <Crown className="h-10 w-10 text-amber-500/60 mb-3" />
                  <h3 className="text-sm font-medium mb-1">{t('detail.brief.limitTitle')}</h3>
                  <p className="text-xs text-muted-foreground mb-4 max-w-sm">
                    {t('detail.brief.limitBody', { limit: quota.limit })}
                  </p>
                  <Link href="/dashboard/settings?tab=billing">
                    <Button className="gap-2">
                      <Crown className="h-4 w-4" />
                      {t('detail.brief.upgrade')}
                    </Button>
                  </Link>
                </>
              ) : (
                <>
                  <Sparkles className="h-10 w-10 text-muted-foreground/40 mb-3" />
                  <h3 className="text-sm font-medium mb-1">{t('detail.brief.emptyTitle')}</h3>
                  <p className="text-xs text-muted-foreground mb-4 max-w-sm">{t('briefEmpty')}</p>
                  {canManage ? (
                    <Button
                      onClick={guard(handleGenerateBrief, { action: tActions('generateBrief') })}
                      disabled={generatingBrief}
                      className="gap-2"
                    >
                      {generatingBrief ? <LoadingDots /> : <Sparkles className="h-4 w-4" />}
                      {generatingBrief ? t('generatingBrief') : t('generateBrief')}
                    </Button>
                  ) : (
                    <p className="text-xs text-muted-foreground">{tManagers('generateBrief')}</p>
                  )}
                  {quotaLimited && (
                    <p className="text-xs text-muted-foreground mt-3 tabular-nums">
                      {noPlan
                        ? tReadOnly('noPlan')
                        : t('detail.brief.remaining', {
                            remaining: quota.remaining,
                            limit: quota.limit,
                          })}
                    </p>
                  )}
                </>
              )}
            </CardContent>
          </Card>
        )}
      </div>

      {/* Full Brief Detail (shown when brief exists) */}
      {brief && (
        <Card>
          <CardHeader className="pb-3">
            <div className="flex items-center gap-2">
              <ListOrdered className="h-4 w-4 text-primary" />
              <CardTitle className="text-sm font-medium">{t('detail.brief.outline')}</CardTitle>
            </div>
          </CardHeader>
          <CardContent className="space-y-5">
            <div className="space-y-3">
              {brief.outline.map((section, idx) => (
                <div key={idx} className="rounded-lg border bg-muted/30 p-3">
                  <p className="text-sm font-medium mb-1.5">
                    {idx + 1}. {section.heading}
                  </p>
                  <ul className="space-y-1 ms-4">
                    {section.keyPoints.map((point, pIdx) => (
                      <li key={pIdx} className="text-xs text-muted-foreground list-disc">
                        {point}
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>

            <div>
              <div className="flex items-center gap-2 mb-2">
                <Users className="h-4 w-4 text-muted-foreground" />
                <p className="text-sm font-medium">{t('detail.brief.competitorInsights')}</p>
              </div>
              <p className="text-sm text-muted-foreground leading-relaxed">
                {brief.competitorInsights}
              </p>
            </div>
          </CardContent>
        </Card>
      )}
      <AlternativeDialog
        open={alternativeOpen}
        onOpenChange={setAlternativeOpen}
        onSubmit={handleAlternative}
      />
      <DismissReasonDialog
        open={dismissOpen}
        onOpenChange={setDismissOpen}
        onChoose={(reason) => void handleDismiss(reason)}
      />
      <NewContentDialog
        open={contentPreset !== null}
        onOpenChange={(open) => !open && setContentPreset(null)}
        brandId={opportunity.brandId}
        siteType={siteTypeOf(opportunityBrand ?? {})}
        preset={contentPreset}
      />
      <WriteThisDialog
        // With a brief generated here meanwhile: its suggested title names the page.
        opportunity={writeThisOpen ? { ...opportunity, brief: brief ?? opportunity.brief } : null}
        onOpenChange={setWriteThisOpen}
        siteType={siteTypeOf(opportunityBrand ?? {})}
      />
      {workflowSend === undefined && (
        <WorkflowSendDialog
          count={askSend ? 1 : null}
          host={workflowHost(ownWorkflow)}
          onConfirm={() => {
            setAskSend(false);
            void handleSend();
          }}
          onCancel={() => setAskSend(false)}
        />
      )}
    </div>
  );
}

/** The Action Center task an opportunity was sent from (AC-004): where, why, how, done when. */
function FromTaskCard({
  from,
}: {
  from: NonNullable<ContentOpportunity['sourceData']['fromAction']>;
}) {
  const t = useTranslations('content.detail.fromTask');
  const task = from.task ?? {};
  const effort = [task.effort, task.role].filter(Boolean).join(' · ');
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-sm font-medium">
          {from.actionNo !== null
            ? t('title', { ref: actionCode({ ...from, actionNo: from.actionNo }) })
            : t('titleNoRef')}
        </CardTitle>
      </CardHeader>
      <CardContent>
        <dl className="grid grid-cols-[6rem_1fr] gap-x-3 gap-y-1.5 text-sm">
          {task.url && (
            <>
              <dt className="text-muted-foreground">{t('url')}</dt>
              <dd className="min-w-0 break-words">{task.url}</dd>
            </>
          )}
          {task.where && (
            <>
              <dt className="text-muted-foreground">{t('where')}</dt>
              <dd className="min-w-0 break-words">{task.where}</dd>
            </>
          )}
          {task.why && (
            <>
              <dt className="text-muted-foreground">{t('why')}</dt>
              <dd className="min-w-0 break-words">{task.why}</dd>
            </>
          )}
          {task.change && (
            <>
              <dt className="text-muted-foreground">{t('change')}</dt>
              <dd className="min-w-0 break-words">
                {task.change.before ? (
                  <>
                    <span className="text-muted-foreground">{t('changeBefore')}: </span>
                    {task.change.before}
                    <br />
                    <span className="text-muted-foreground">{t('changeAfter')}: </span>
                    {task.change.after}
                  </>
                ) : (
                  <>
                    <span className="text-muted-foreground">{t('changeAdd')}: </span>
                    {task.change.after}
                  </>
                )}
              </dd>
            </>
          )}
          {task.how && task.how.length > 0 && (
            <>
              <dt className="text-muted-foreground">{t('how')}</dt>
              <dd>
                <ol className="list-decimal space-y-0.5 ps-4">
                  {task.how.map((step, i) => (
                    <li key={i}>{step}</li>
                  ))}
                </ol>
              </dd>
            </>
          )}
          {task.doneWhen && (
            <>
              <dt className="text-muted-foreground">{t('doneWhen')}</dt>
              <dd className="min-w-0 break-words">{task.doneWhen}</dd>
            </>
          )}
          {effort && (
            <>
              <dt className="text-muted-foreground">{t('effort')}</dt>
              <dd>{effort}</dd>
            </>
          )}
        </dl>
      </CardContent>
    </Card>
  );
}
