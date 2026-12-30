'use client';

import { useTranslations } from 'next-intl';
import { getSimulationDownload } from '@/lib/actions/simulation';
import {
  readAllParts,
  simulationReport,
  simulationWorkbook,
  type DownloadSource,
} from '@/lib/simulation/download';
import type { SimulationResults } from '@/lib/simulation/results';
import { FileMenu, useSimulationFiles } from './_files';
import { usePercent } from './_result-parts';

/**
 * "Download all": the whole simulation as one file, a short report to share
 * or every number behind it.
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
  const percent = usePercent();
  const files = useSimulationFiles(brandId);
  if (!run) return null;

  const rest = `customer-simulation_${run.toDay.slice(0, 10)}`;
  const read = async (): Promise<DownloadSource> => ({
    brand: files.brandName,
    run,
    rows,
    details: await readAllParts((from) => getSimulationDownload(brandId, run.id, from)),
  });
  const savePdf = async () => {
    const source = await read();
    await files.savePdf(rest, async (branding) => {
      const { simulationPdf } = await import('./_report-pdf');
      return simulationPdf(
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
        branding,
      );
    });
  };
  const saveExcel = async () =>
    files.saveExcel(
      rest,
      simulationWorkbook(await read(), t, { rightToLeft: files.rightToLeft }),
      rows.length,
    );

  return (
    <FileMenu
      label={t('download.button')}
      choices={[
        {
          kind: 'pdf',
          title: t('download.report'),
          hint: t(files.hasPdf ? 'download.reportHint' : 'download.noPdf'),
          off: !files.hasPdf,
          make: savePdf,
        },
        {
          kind: 'xlsx',
          title: t('download.table'),
          hint: t('download.tableHint'),
          make: saveExcel,
        },
      ]}
    />
  );
}
