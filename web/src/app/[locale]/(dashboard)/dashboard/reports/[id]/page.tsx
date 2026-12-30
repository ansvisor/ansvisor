'use client';

import { useState, useEffect } from 'react';
import { useParams, useSearchParams } from 'next/navigation';
import { useBrandStore } from '@/stores/use-brand-store';
import { pitchDeletesAt } from '@/lib/pitch-projects';
import { useTranslations } from 'next-intl';
import { useServerErrorText } from '@/hooks/use-server-error';
import { Link } from '@/i18n/navigation';
import { toast } from 'sonner';
import { getReport, type Report } from '@/lib/actions/reports';
import { getReportBranding } from '@/lib/actions/white-label';
import { type ReportBranding } from '@/lib/white-label/kit';
import { saveReportPdf } from '../_save-pdf';
import { ReportBody } from './_report-body';
import { ReportCommentCard, ReportCommentEditor } from './_report-comment';
import { ReportShareDialog } from '@/components/reports/report-share-dialog';
import { Button } from '@/components/ui/button';
import { GOLD_BUTTON } from '@/components/ui/selected';
import { ArrowLeft, FileDown, Loader2, MessageSquareText, RotateCw, Share2 } from 'lucide-react';
import { formatDate } from '@/lib/format';
import { cn } from '@/lib/utils';
import { reportDay } from '@/lib/reports/title-period';
import { REPORT_TEMPLATES } from '@/lib/reports/templates';
import { HeaderWithAiUsage } from '@/components/ai-usage/ai-usage-meter';
import { useChatPageContext } from '@/components/chat/panel/chat-panel-context';
import { rangeChipLabel } from '@/lib/chat/page-context';
import { useUserRole } from '@/hooks/use-user-role';

const KNOWN_TEMPLATE_IDS = new Set<string>(REPORT_TEMPLATES.map((tpl) => tpl.id));

const BRANDING_FAILED = { ok: false, failure: 'failed' } as const;

export default function ReportDetailPage() {
  const params = useParams();
  const id = params.id as string;
  const t = useTranslations('reports');
  const tCommon = useTranslations('common');
  const { canAdmin, canManage } = useUserRole();

  const [report, setReport] = useState<Report | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [downloading, setDownloading] = useState(false);
  // Share with prospect (00677) opens the report with its share dialog: ?share=1.
  const askedToShare = useSearchParams()?.get('share') === '1';
  const [sharing, setSharing] = useState(askedToShare);
  const [commenting, setCommenting] = useState(false);
  // A pitch project's report: its links end when the pitch is deleted (00677).
  const pitchExpiresAt = useBrandStore(
    (st) => st.brands.find((b) => b.id === report?.brandId)?.pitchExpiresAt ?? null,
  );
  // The white label kit the report is shown and downloaded with (null: none);
  // undefined until it is read, or when it couldn't be.
  const [branding, setBranding] = useState<ReportBranding | null | undefined>(undefined);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setLoadFailed(false);
    setBranding(undefined);
    setCommenting(false);
    getReport(id)
      .then((r) => {
        if (cancelled) return;
        setReport(r);
        if (!r) return;
        void getReportBranding(r.brandId)
          .catch(() => BRANDING_FAILED)
          .then((read) => {
            if (!cancelled && read.ok) setBranding(read.branding);
          });
      })
      .catch((err) => {
        console.error('Failed to load report:', err);
        if (!cancelled) setLoadFailed(true);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [id, attempt]);

  // Chat's side panel sees the page (the owner's plan of 2026-11-16, step 9's detail pages): the
  // saved report it holds open by its id, and the days it covers. Its sections are a snapshot:
  // get_report reads them whole, so no row is sent.
  const tChatRange = useTranslations('chatPanel.range');
  const serverError = useServerErrorText();
  const period = report && {
    from: report.dateFrom.slice(0, 10),
    to: report.dateTo.slice(0, 10),
  };
  useChatPageContext(
    report && period && report.id === id && !loading
      ? {
          pageName: report.title,
          dateRange: {
            ...period,
            label: rangeChipLabel('custom', period, (key, values) => tChatRange(key, values)),
          },
          view: { open: { ref: id, label: report.title } },
        }
      : null,
  );

  if (loading) {
    return (
      <div className="flex items-center justify-center py-24">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  // A failed load is not a missing report: offer a retry instead of
  // reporting it as not found.
  if (loadFailed) {
    return (
      <div className="flex flex-col items-center gap-4 py-24 text-center">
        <p className="text-sm text-muted-foreground">{t('loadReportFailed')}</p>
        <Button variant="outline" className="gap-2" onClick={() => setAttempt((n) => n + 1)}>
          <RotateCw className="h-4 w-4" />
          {tCommon('retry')}
        </Button>
      </div>
    );
  }

  if (!report) {
    return (
      <div className="flex flex-col items-center gap-4 py-24 text-center">
        <p className="text-sm text-muted-foreground">{t('notFound')}</p>
        <Link
          href="/dashboard/reports"
          className="inline-flex items-center gap-2 rounded-md border px-4 py-2 text-sm font-medium hover:bg-accent"
        >
          <ArrowLeft className="h-4 w-4" />
          {t('backToReports')}
        </Link>
      </div>
    );
  }

  const { payload } = report;

  // Render a true vector PDF from the saved payload with @react-pdf/renderer
  // (selectable text, exact layout — no screenshot artifacts); see _save-pdf.
  const handleDownloadPdf = async () => {
    setDownloading(true);
    try {
      // A kit that couldn't be read is read again: a PDF in Ansvisor's look
      // must not go to an agency's client by mistake.
      let kit = branding;
      if (kit === undefined) {
        const read = await getReportBranding(report.brandId).catch(() => BRANDING_FAILED);
        if (!read.ok) {
          toast.error(t('brandingFailed'));
          return;
        }
        kit = read.branding;
        setBranding(kit);
      }
      await saveReportPdf(report, kit);
    } catch (err) {
      console.error('PDF download error:', err);
      toast.error(serverError(err, t('downloadFailed')));
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div className="space-y-6">
      <HeaderWithAiUsage>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 flex-1 basis-64 space-y-1">
            <Link
              href="/dashboard/reports"
              className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
            >
              <ArrowLeft className="h-4 w-4" />
              {t('backToReports')}
            </Link>
            <h1 className="text-2xl font-bold tracking-tight">{report.title}</h1>
            <p className="text-sm text-muted-foreground">
              {KNOWN_TEMPLATE_IDS.has(report.template) &&
                t.has(`templates.${report.template}.name`) && (
                  <>{t(`templates.${report.template}.name`)} · </>
                )}
              {reportDay(report.dateFrom)} — {reportDay(report.dateTo)} · {t('generatedOn')}{' '}
              {formatDate(report.createdAt)}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {canManage && !report.comment && (
              <Button
                variant="outline"
                className={cn('gap-2', GOLD_BUTTON)}
                data-action="reports.addComment"
                disabled={commenting}
                onClick={() => setCommenting(true)}
              >
                <MessageSquareText className="h-4 w-4" />
                {t('comment.add')}
              </Button>
            )}
            {canManage && (
              <Button
                variant="outline"
                className="gap-2"
                data-action="reports.share"
                onClick={() => setSharing(true)}
              >
                <Share2 className="h-4 w-4" />
                {t('share')}
              </Button>
            )}
            <Button onClick={handleDownloadPdf} disabled={downloading} className="gap-2">
              {downloading ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <FileDown className="h-4 w-4" />
              )}
              {t('downloadPDF')}
            </Button>
          </div>
        </div>
      </HeaderWithAiUsage>

      {/* A section that could not be gathered, even on a second try, is left
          out of the report a client reads (UX audit RP-06). Only an Admin
          sees a quiet note, outside the report and the PDF. */}
      {canAdmin && payload.missingSections && payload.missingSections.length > 0 && (
        <p className="text-xs text-muted-foreground">
          {t('missingSectionsAdmin', {
            sections: payload.missingSections.map((s) => t(`sections.${s}`)).join(', '),
          })}
        </p>
      )}

      <ReportBody
        report={report}
        branding={branding}
        imageRange={`${reportDay(report.dateFrom)} — ${reportDay(report.dateTo)}`}
        comment={
          commenting && canManage ? (
            <ReportCommentEditor
              reportId={report.id}
              comment={report.comment ?? null}
              onCancel={() => setCommenting(false)}
              onSaved={(comment) => {
                setReport({ ...report, comment });
                setCommenting(false);
              }}
            />
          ) : report.comment ? (
            <ReportCommentCard
              comment={report.comment}
              branding={branding}
              onEdit={canManage ? () => setCommenting(true) : undefined}
            />
          ) : null
        }
      />

      {canManage && (
        <ReportShareDialog
          reportId={report.id}
          open={sharing}
          onOpenChange={setSharing}
          pitchDeletesAt={pitchExpiresAt ? pitchDeletesAt(new Date(pitchExpiresAt)) : null}
        />
      )}
    </div>
  );
}
