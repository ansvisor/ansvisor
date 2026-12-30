'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { FileDown, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { Report } from '@/lib/actions/reports';
import type { ReportBranding } from '@/lib/white-label/kit';
import { formatDate } from '@/lib/format';
import { reportDay } from '@/lib/reports/title-period';
import { siteConfig } from '@/config/site';
import { ReportBody } from '../../../(dashboard)/dashboard/reports/[id]/_report-body';
import { saveReportPdf } from '../../../(dashboard)/dashboard/reports/_save-pdf';

/**
 * A shared report as its reader sees it: the same sections as the report
 * page in the dashboard, with the PDF, and nothing that needs a sign-in.
 * Without a white label it says it was made with Ansvisor.
 */
export function SharedReportView({
  report,
  branding,
}: {
  report: Report;
  branding: ReportBranding | null;
}) {
  const t = useTranslations('reports');
  const tShare = useTranslations('reportShare.public');
  const [downloading, setDownloading] = useState(false);
  const [downloadFailed, setDownloadFailed] = useState(false);

  const download = async () => {
    setDownloading(true);
    setDownloadFailed(false);
    try {
      await saveReportPdf(report, branding);
    } catch (err) {
      console.error('Shared report: PDF download failed:', err);
      setDownloadFailed(true);
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div className="mx-auto max-w-5xl space-y-6 p-6 md:p-10">
      <header className="flex items-start justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold tracking-tight">{report.title}</h1>
          <p className="text-sm text-muted-foreground">
            {reportDay(report.dateFrom)} — {reportDay(report.dateTo)} · {t('generatedOn')}{' '}
            {formatDate(report.createdAt)}
          </p>
        </div>
        <Button
          onClick={() => void download()}
          disabled={downloading}
          className="shrink-0 gap-2"
          data-action="sharedReport.downloadPdf"
        >
          {downloading ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <FileDown className="h-4 w-4" />
          )}
          {t('downloadPDF')}
        </Button>
      </header>
      {downloadFailed && <p className="text-sm text-destructive">{t('downloadFailed')}</p>}

      <ReportBody report={report} branding={branding} />

      <footer className="border-t pt-4 text-xs text-muted-foreground">
        {branding ? (
          branding.footerText
        ) : (
          <a
            href={`${siteConfig.url}/?ref=shared-report`}
            target="_blank"
            rel="noopener noreferrer"
            className="hover:text-foreground hover:underline"
          >
            {tShare('byAnsvisor')}
          </a>
        )}
      </footer>
    </div>
  );
}
