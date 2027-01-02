'use client';

import { useState } from 'react';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import { Download, FileSpreadsheet, FileText, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import type { Sheet } from 'write-excel-file/browser';
import { useEarlyAccess } from '@/components/early-access/early-access';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { noteExport } from '@/lib/activity-log/note-transfer';
import { getReportBranding } from '@/lib/actions/white-label';
import { saveBlob } from '@/lib/download';
import { regionLabel } from '@/lib/region';
import { pdfCanPrint } from '@/lib/reports/comment';
import type { FileWords } from '@/lib/simulation/prompt-table';
import { exportFileName } from '@/lib/white-label/export-name';
import { fileWord, withFileWord, type ReportBranding } from '@/lib/white-label/kit';
import { pdfImage } from '@/lib/white-label/pdf-image';
import { useBrandStore } from '@/stores/use-brand-store';
import { useSourceName } from './_basis';
import { usePercent } from './_result-parts';

/** What a file says, in the reader's words. */
export function useFileWords(): FileWords {
  const t = useTranslations('simulation');
  const tDemand = useTranslations('promptDemand.level');
  const locale = useLocale();
  const percent = usePercent();
  const format = useFormatter();
  return {
    t,
    percent,
    number: (n) => format.number(n),
    country: (region) => regionLabel(region, locale),
    demand: (l) => tDemand(l),
    source: useSourceName(),
  };
}

/** How the simulation's files are saved: made in the browser, on demand. */
export function useSimulationFiles(brandId: string) {
  const t = useTranslations('simulation');
  const locale = useLocale();
  const brand = useBrandStore((s) => s.brands.find((b) => b.id === brandId));
  const nameOf = (rest: string) => `${brand?.slug || 'brand'}_${rest}`;
  return {
    brandName: brand?.name ?? '',
    rightToLeft: locale === 'ar',
    /** The PDF's font has no Arabic, Chinese, Japanese or Korean letters. */
    hasPdf: pdfCanPrint(t('results.notForecast')),
    savePdf: async (rest: string, draw: (branding: ReportBranding | null) => Promise<Blob>) => {
      // A kit that couldn't be read must not turn into Ansvisor's look.
      const kit = await getReportBranding(brandId);
      if (!kit.ok) throw new Error('white label kit not read');
      const { branding } = kit;
      const [logo, clientLogo] = await Promise.all([
        pdfImage(branding?.logo ?? null),
        pdfImage(branding?.clientLogo ?? null),
      ]);
      const blob = await draw(branding && { ...branding, logo, clientLogo });
      saveBlob(blob, withFileWord(fileWord(branding), `${nameOf(rest)}.pdf`));
      noteExport(brandId, 'simulation', 'pdf', undefined);
    },
    saveExcel: async (rest: string, sheets: Sheet<Blob>[], rows: number) => {
      const { default: writeXlsxFile } = await import('write-excel-file/browser');
      await writeXlsxFile(sheets).toFile(await exportFileName(`${nameOf(rest)}.xlsx`));
      noteExport(brandId, 'simulation', 'xlsx', rows);
    },
  };
}

export interface FileChoice {
  kind: 'pdf' | 'xlsx';
  title: string;
  hint: string;
  off?: boolean;
  make: () => Promise<void>;
}

/** A download button with the files it can make. */
export function FileMenu({ label, choices }: { label: string; choices: FileChoice[] }) {
  const t = useTranslations('simulation.download');
  const [working, setWorking] = useState(false);
  const early = useEarlyAccess();
  const save = async ({ make }: FileChoice) => {
    if (early) return early();
    setWorking(true);
    try {
      await make();
    } catch (err) {
      console.error('Simulation download failed:', err);
      toast.error(t('failed'));
    } finally {
      setWorking(false);
    }
  };
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={<Button variant="outline" disabled={working} aria-busy={working || undefined} />}
      >
        {working ? <Loader2 className="animate-spin" aria-hidden /> : <Download aria-hidden />}
        {working ? t('working') : label}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-72 max-w-[calc(100vw-2rem)]">
        {choices.map((choice) => {
          const Icon = choice.kind === 'pdf' ? FileText : FileSpreadsheet;
          return (
            <DropdownMenuItem
              key={choice.title}
              disabled={choice.off}
              onClick={() => void save(choice)}
            >
              <Icon className="me-2 h-4 w-4 shrink-0" aria-hidden />
              <div className="min-w-0">
                <div className="text-sm font-medium">{choice.title}</div>
                <div className="text-xs text-muted-foreground">{choice.hint}</div>
              </div>
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
