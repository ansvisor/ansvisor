'use client';

import { useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Download, FileSpreadsheet, FileText, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { noteExport } from '@/lib/activity-log/note-transfer';
import { getSimulationDownload } from '@/lib/actions/simulation';
import { getReportBranding } from '@/lib/actions/white-label';
import { saveBlob } from '@/lib/download';
import { pdfCanPrint } from '@/lib/reports/comment';
import {
  readAllParts,
  simulationReport,
  simulationWorkbook,
  type DownloadSource,
} from '@/lib/simulation/download';
import type { SimulationResults } from '@/lib/simulation/results';
import { exportFileName } from '@/lib/white-label/export-name';
import { fileWord, withFileWord } from '@/lib/white-label/kit';
import { pdfImage } from '@/lib/white-label/pdf-image';
import { useBrandStore } from '@/stores/use-brand-store';
import { usePercent } from './_result-parts';

type Format = 'pdf' | 'xlsx';

/**
 * "Download all": the whole simulation as one file, a short report to share
 * or every number behind it. The files are made in the browser, on demand.
 */
export function DownloadAll({
  brandId,
  results: { run, rows },
  days,
}: {
  brandId: string;
  results: SimulationResults;
  /** The days the answers are from, in words. */
  days: string;
}) {
  const t = useTranslations('simulation');
  const locale = useLocale();
  const percent = usePercent();
  const brand = useBrandStore((s) => s.brands.find((b) => b.id === brandId));
  const [working, setWorking] = useState(false);
  // The PDF's font has no Arabic, Chinese, Japanese or Korean letters.
  const hasPdf = pdfCanPrint(t('results.notForecast'));
  if (!run) return null;

  const savePdf = async (source: DownloadSource, rest: string) => {
    // A kit that couldn't be read must not turn into Ansvisor's look.
    const kit = await getReportBranding(brandId);
    if (!kit.ok) throw new Error('white label kit not read');
    const { branding } = kit;
    const [{ simulationPdf }, logo, clientLogo] = await Promise.all([
      import('./_report-pdf'),
      pdfImage(branding?.logo ?? null),
      pdfImage(branding?.clientLogo ?? null),
    ]);
    const blob = await simulationPdf(
      simulationReport(source, t, { percent, days }),
      {
        reasons: t('download.reasons'),
        questions: t('download.questions'),
        question: t('results.questionColumn'),
        share: t('download.you'),
        rival: t('results.rivalColumn'),
        tries: t('whatIf.savedTitle'),
        notHere: t('download.notHere'),
      },
      branding && { ...branding, logo, clientLogo },
    );
    saveBlob(blob, withFileWord(fileWord(branding), `${rest}.pdf`));
  };

  const saveExcel = async (source: DownloadSource, rest: string) => {
    const { default: writeXlsxFile } = await import('write-excel-file/browser');
    const sheets = simulationWorkbook(source, t, { rightToLeft: locale === 'ar' });
    await writeXlsxFile(sheets).toFile(await exportFileName(`${rest}.xlsx`));
  };

  const download = async (format: Format) => {
    setWorking(true);
    try {
      const details = await readAllParts((from) => getSimulationDownload(brandId, run.id, from));
      const source = { brand: brand?.name ?? '', run, rows, details };
      const rest = `${brand?.slug || 'brand'}_customer-simulation_${run.toDay.slice(0, 10)}`;
      await (format === 'pdf' ? savePdf : saveExcel)(source, rest);
      noteExport(brandId, 'simulation', format, format === 'xlsx' ? rows.length : undefined);
    } catch (err) {
      console.error('Simulation download failed:', err);
      toast.error(t('download.failed'));
    } finally {
      setWorking(false);
    }
  };

  const item = (
    format: Format,
    Icon: typeof FileText,
    title: string,
    hint: string,
    off = false,
  ) => (
    <DropdownMenuItem disabled={off} onClick={() => void download(format)}>
      <Icon className="me-2 h-4 w-4 shrink-0" aria-hidden />
      <div className="min-w-0">
        <div className="text-sm font-medium">{title}</div>
        <div className="text-xs text-muted-foreground">{hint}</div>
      </div>
    </DropdownMenuItem>
  );

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={<Button variant="outline" disabled={working} aria-busy={working || undefined} />}
      >
        {working ? <Loader2 className="animate-spin" aria-hidden /> : <Download aria-hidden />}
        {t(working ? 'download.working' : 'download.button')}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-72 max-w-[calc(100vw-2rem)]">
        {item(
          'pdf',
          FileText,
          t('download.report'),
          t(hasPdf ? 'download.reportHint' : 'download.noPdf'),
          !hasPdf,
        )}
        {item('xlsx', FileSpreadsheet, t('download.table'), t('download.tableHint'))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
