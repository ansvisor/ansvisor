'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import { useParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useCaughtErrorText, useServerErrorText } from '@/hooks/use-server-error';
import { toast } from 'sonner';
import { Loader2, ArrowLeft, Trash2, RefreshCw, AlertCircle, ListChecks } from 'lucide-react';
import { Link, useRouter } from '@/i18n/navigation';
import { useRecentAudit } from '@/components/audit/use-recent-audit';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import {
  getAudit,
  runAudit,
  deleteAudit,
  recheckGoogleEligibility,
  sendAuditToActionCenter,
  type AuditResult,
  type GoogleEligibility,
} from '@/lib/actions/audits';
import { formatDate } from '@/lib/format';
import { CardImageScope } from '@/components/card-image';
import { AuditReport, CATEGORY_META } from '@/components/audit/audit-report';
import { AuditFailedCard } from '@/components/audit/audit-failed-card';
import { TargetPromptsSection } from '@/components/audit/target-prompts';
import {
  AuditPrintHeader,
  PrintReportButton,
  printDocumentPage,
  usePrintSetup,
} from '@/components/audit/audit-print';
import { auditFailure } from '@/lib/audit/failure';
import { useChatPageContext } from '@/components/chat/panel/chat-panel-context';
import { viewRows } from '@/lib/chat/page-view';
import { failingChecks } from '@/lib/audit/failing-checks';
import { actionCodeNo } from '@/lib/action-center/action-ref';
import { HeaderWithAiUsage } from '@/components/ai-usage/ai-usage-meter';
import { useUpgradeGate } from '@/components/providers/upgrade-gate';
import { useUserRole } from '@/hooks/use-user-role';

/** How long a running audit is waited for before the page says it takes longer: a slow site needs over two minutes. */
const RUNNING_MS = 180_000;

/** How long an audit takes, and how long this one has been running: a slow site takes minutes. */
function RunningNote({ since }: { since: string | null }) {
  const t = useTranslations('audit');
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const seconds =
    since && now !== null ? Math.max(0, Math.round((now - Date.parse(since)) / 1000)) : null;
  return (
    <div className="max-w-md text-xs text-muted-foreground">
      <p>{t('runningNote')}</p>
      {/* Its line is kept while the time isn't known, so nothing moves. */}
      <p data-slot="audit-elapsed" className="mt-1 min-h-4 tabular-nums">
        {seconds !== null && `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`}
      </p>
    </div>
  );
}

export default function AuditDetailPage() {
  const params = useParams();
  const id = params.id as string;
  const t = useTranslations('audit');
  const router = useRouter();
  const { askOne } = useRecentAudit();
  const tFailed = t('failed');
  const tFailure = useTranslations('audit.failure');
  // A read-only workspace (plan not active): Re-audit and Delete open the
  // upgrade dialog instead (Delete without its confirm).
  const { guard, isLocked, openUpgrade } = useUpgradeGate();
  const { canManage } = useUserRole();
  const tActions = useTranslations('readOnly.actions');
  const caughtError = useCaughtErrorText();

  const [audit, setAudit] = useState<AuditResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [stage, setStage] = useState(0);
  const [timedOut, setTimedOut] = useState(false);
  const genRef = useRef(0);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [rerunning, setRerunning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadAndPoll = useCallback(async () => {
    const gen = ++genRef.current;
    const cancelled = () => genRef.current !== gen;
    setError(null);
    setLoading(true);

    try {
      setTimedOut(false);

      let result = await getAudit(id);

      if (cancelled()) return;

      setAudit(result);
      setLoading(false);

      const deadline = Date.now() + RUNNING_MS;

      while (!cancelled() && result.status === 'running' && Date.now() < deadline) {
        await new Promise((resolve) => {
          timerRef.current = setTimeout(resolve, 3000);
        });

        if (cancelled()) return;

        result = await getAudit(id);

        if (cancelled()) return;

        setAudit(result);
      }

      if (!cancelled() && result.status === 'running' && Date.now() >= deadline) {
        setTimedOut(true);
      }

      if (!cancelled() && result.status === 'failed') {
        // Why, in words: "Your site turned our reader away", not its raw error.
        const why = auditFailure(result.error);
        toast.error(why === 'other' ? result.error || tFailed : tFailure(`${why}.title`));
      }
    } catch (err) {
      if (cancelled()) return;

      const message = caughtError(err, tFailed);

      setError(message);
      setLoading(false);
      toast.error(message);
    }
  }, [id, tFailed, tFailure, caughtError]);

  useEffect(() => {
    const startPolling = async () => {
      await loadAndPoll();
    };

    startPolling();

    return () => {
      genRef.current++;

      if (timerRef.current) {
        clearTimeout(timerRef.current);
      }
    };
  }, [loadAndPoll]);

  // Advance the running-state stage label so the wait reads as progress.
  const isRunning = !audit || audit.status === 'running';
  useEffect(() => {
    if (!isRunning) return;
    const interval = setInterval(() => setStage((s) => Math.min(s + 1, 2)), 8000);
    return () => clearInterval(interval);
  }, [isRunning]);

  const handleDelete = async () => {
    try {
      await deleteAudit(id);
      router.push('/dashboard/audit');
    } catch (err) {
      toast.error(caughtError(err, tFailed));
    }
  };

  // Chat's side panel sees the page (the owner's plan of 2026-11-16, step 9's detail pages): the
  // report it holds open by its id, named by the page it audits, and once complete the checks it
  // fails or warns on, in the report's order, by their keys.
  const tChatPanel = useTranslations('chatPanel');
  const serverError = useServerErrorText();
  const shown = audit?.id === id ? audit : null;
  useChatPageContext(
    shown
      ? {
          pageName: tChatPanel('pageNames.siteAuditReport'),
          view: {
            open: { ref: id, label: shown.finalUrl || shown.url },
            ...(shown.status === 'completed'
              ? {
                  rows: viewRows(
                    CATEGORY_META.flatMap((category) =>
                      shown.signals.filter(
                        (s) =>
                          s.category === category.key &&
                          (s.status === 'fail' || s.status === 'warn'),
                      ),
                    ),
                    (s) => ({
                      ref: s.key,
                      label: t(s.status === 'fail' ? 'viewRow.failed' : 'viewRow.warning', {
                        label: s.label,
                      }),
                    }),
                  ),
                }
              : {}),
          },
        }
      : null,
  );

  // The page and the checks it fails, sent to the Action Center as one Fix action (learning D2).
  const [sendingToAction, setSendingToAction] = useState(false);
  const failing = failingChecks(audit?.signals ?? [], audit?.googleEligibility ?? null);
  const handleSendToAction = async () => {
    if (!audit) return;
    setSendingToAction(true);
    const toastId = toast.loading(t('sendToAction.sending'));
    try {
      const result = await sendAuditToActionCenter(audit.brandId, audit.id);
      if ('error' in result) {
        // An older report of a page audited since: send from its latest report instead.
        const latestAuditId = result.code === 'newer_audit' ? result.latestAuditId : undefined;
        if (latestAuditId) {
          toast.error(t('sendToAction.newerAudit'), {
            id: toastId,
            description: t('sendToAction.newerAuditDescription'),
            duration: 10_000,
            action: {
              label: t('sendToAction.openLatest'),
              onClick: () => router.push(`/dashboard/audit/${latestAuditId}`),
            },
          });
          return;
        }
        toast.error(t('sendToAction.failed'), {
          id: toastId,
          description:
            result.code === 'nothing_to_fix'
              ? t('sendToAction.nothingToFix')
              : serverError(result, result.error),
        });
        return;
      }
      const open = {
        label: t('sendToAction.open'),
        onClick: () => router.push(`/dashboard/action-center/actions?action=${result.actionId}`),
      };
      if (result.created) {
        toast.success(t('sendToAction.sent'), {
          id: toastId,
          description: t('sendToAction.sentDescription', {
            number: actionCodeNo(result),
            count: failing,
          }),
          duration: 10_000,
          action: open,
        });
      } else {
        toast.info(t('sendToAction.alreadySent'), {
          id: toastId,
          description: t('sendToAction.alreadySentDescription', { number: actionCodeNo(result) }),
          duration: 10_000,
          action: open,
        });
      }
    } catch (err) {
      toast.error(t('sendToAction.failed'), {
        id: toastId,
        // The reason in the person's language when its code is mapped (LOC-008).
        description: caughtError(err, '') || undefined,
      });
    } finally {
      setSendingToAction(false);
    }
  };

  // Re-run the audit on the same URL → navigate to the new audit's detail
  // page (the page's own when one runs already). An audit finished minutes
  // ago asks first: Open it or Audit again.
  const rerun = async (brandId: string, url: string, force = false) => {
    setRerunning(true);

    try {
      const started = force
        ? await runAudit(brandId, url, { force: true })
        : await runAudit(brandId, url);
      if (started.recent) {
        askOne(started.recent, () => void rerun(brandId, url, true));
        return;
      }
      router.push(`/dashboard/audit/${started.audit.id}`);
    } catch (err) {
      toast.error(caughtError(err, tFailed));
    } finally {
      setRerunning(false);
    }
  };
  const handleRefresh = async () => {
    if (!audit) return;
    await rerun(audit.brandId, audit.url);
  };

  // Mark fixed on a Google AI Overviews eligibility check: the page read again
  // now, the group kept on the audit. A read-only workspace gets the upgrade
  // dialog instead (null: nothing ran).
  const recheckGoogle = async () => {
    if (!audit) return null;
    if (isLocked) {
      openUpgrade(tActions('runAudit'));
      return null;
    }
    return recheckGoogleEligibility(audit.brandId, audit.id);
  };
  const keepGoogleEligibility = (group: GoogleEligibility) =>
    setAudit((current) =>
      current && current.id === audit?.id ? { ...current, googleEligibility: group } : current,
    );

  // Printed or saved as a PDF (#3628): only a finished report, named by its page.
  const printable = shown?.status === 'completed' ? shown : null;
  const tPrint = useTranslations('audit.print');
  usePrintSetup(
    printable
      ? tPrint('documentTitle', { page: printDocumentPage(printable.finalUrl || printable.url) })
      : null,
  );

  return (
    <div className="space-y-6" {...(printable ? { 'data-audit-print': '' } : {})}>
      {printable && (
        <AuditPrintHeader brandId={printable.brandId} auditedAt={printable.createdAt} />
      )}
      {/* On paper the report alone: no back link, actions, AI meter or Ask. */}
      <div className="space-y-6 print:hidden">
        <HeaderWithAiUsage>
          <div className="flex items-center justify-between">
            <Link
              href="/dashboard/audit"
              className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
            >
              <ArrowLeft className="h-4 w-4" /> {t('title')}
            </Link>
            {audit && (audit.status !== 'running' || timedOut) && (
              <div className="flex items-center gap-1">
                {audit.status === 'completed' && failing > 0 && (
                  <Button
                    variant="outline"
                    className="me-1 gap-1.5"
                    disabled={sendingToAction}
                    onClick={() => void handleSendToAction()}
                  >
                    {sendingToAction ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <ListChecks className="h-3.5 w-3.5" />
                    )}
                    {t('sendToAction.button')}
                  </Button>
                )}
                {audit.status === 'completed' && <PrintReportButton />}
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-8 w-8 text-muted-foreground hover:text-foreground"
                  disabled={rerunning}
                  onClick={guard(handleRefresh, { action: tActions('runAudit') })}
                  aria-label={t('reaudit')}
                >
                  {rerunning ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <RefreshCw className="h-3.5 w-3.5" />
                  )}
                </Button>
                {/* Deleting an audit: admins and managers (2026-11-03). */}
                {canManage && (
                  <Dialog
                    onOpenChange={(open, details) => {
                      if (!open || !isLocked) return;
                      details.cancel();
                      openUpgrade(tActions('deleteAudits'));
                    }}
                  >
                    <DialogTrigger
                      render={
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8 text-muted-foreground hover:text-destructive"
                          aria-label={t('deleteAudit')}
                        />
                      }
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </DialogTrigger>
                    <DialogContent className="sm:max-w-sm">
                      <DialogHeader>
                        <DialogTitle>{t('deleteAudit')}</DialogTitle>
                        <DialogDescription>{t('deleteConfirm')}</DialogDescription>
                      </DialogHeader>
                      <DialogFooter>
                        <DialogClose render={<Button variant="outline" />}>
                          {t('cancel')}
                        </DialogClose>
                        <DialogClose
                          render={<Button variant="destructive" onClick={handleDelete} />}
                        >
                          {t('deleteAudit')}
                        </DialogClose>
                      </DialogFooter>
                    </DialogContent>
                  </Dialog>
                )}
              </div>
            )}
          </div>
        </HeaderWithAiUsage>
      </div>

      {loading ? (
        <Card>
          <CardContent className="flex flex-col items-center gap-3 py-12 text-center">
            <Loader2 className="h-6 w-6 animate-spin text-primary" />
            <div className="text-sm font-medium">{t('stages.fetch')}</div>
            <RunningNote since={null} />
          </CardContent>
        </Card>
      ) : error ? (
        <Card className="border-destructive/50 bg-destructive/5">
          <CardContent className="flex flex-col items-center gap-3 py-8 text-center">
            <AlertCircle className="h-8 w-8 text-destructive" />
            <div className="text-base font-semibold">{t('loadFailed')}</div>
            <p className="max-w-md text-sm text-muted-foreground">{error}</p>
            <Button variant="outline" size="sm" onClick={() => void loadAndPoll()}>
              <RefreshCw className="me-2 h-4 w-4" />
              {t('retry')}
            </Button>
          </CardContent>
        </Card>
      ) : audit && audit.status === 'running' && timedOut ? (
        <Card>
          <CardContent className="flex flex-col items-center gap-3 py-12 text-center">
            <div className="text-sm font-medium">{t('takingLongerThanExpected')}</div>
            <Button onClick={() => void loadAndPoll()}>{t('checkAgain')}</Button>
          </CardContent>
        </Card>
      ) : audit && audit.status === 'running' ? (
        <Card>
          <CardContent className="flex flex-col items-center gap-3 py-12 text-center">
            <Loader2 className="h-6 w-6 animate-spin text-primary" />
            <div className="text-sm font-medium">
              {[t('stages.fetch'), t('stages.analyze'), t('stages.recommend')][stage]}
            </div>
            <RunningNote since={audit.createdAt} />
          </CardContent>
        </Card>
      ) : audit && audit.status === 'failed' ? (
        <AuditFailedCard error={audit.error} />
      ) : audit ? (
        <CardImageScope range={`${audit.finalUrl || audit.url} · ${formatDate(audit.createdAt)}`}>
          <AuditReport
            audit={audit}
            recheckGoogle={recheckGoogle}
            onGoogleEligibilityChange={keepGoogleEligibility}
            afterHeadline={
              audit.status === 'completed' ? (
                // The workspace's own tracking, not the client's report: left off paper.
                <div className="print:hidden">
                  <TargetPromptsSection auditId={audit.id} brandId={audit.brandId} />
                </div>
              ) : null
            }
          />
        </CardImageScope>
      ) : null}
    </div>
  );
}
