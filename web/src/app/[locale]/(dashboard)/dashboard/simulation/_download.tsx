'use client';

import { useTranslations } from 'next-intl';
import { getSimulationDemand, getSimulationDownload } from '@/lib/actions/simulation';
import {
  readAllParts,
  simulationReport,
  simulationWorkbook,
  type DownloadSource,
} from '@/lib/simulation/download';
import type { SimulationResults } from '@/lib/simulation/results';
import { FileMenu, useFileWords, useSimulationFiles } from './_files';

/**
 * "Download all": the whole simulation as one file, a short report to share
 * or every number behind it.
 */
export function DownloadAll({
  brandId,
  results: { run, rows, stages, personas },
  days,
}: {
  brandId: string;
  results: SimulationResults;
  /** The days the answers are from, in words. */
  days: string;
}) {
  const t = useTranslations('simulation');
  const words = useFileWords();
  const files = useSimulationFiles(brandId);
  if (!run) return null;

  const rest = `customer-simulation_${run.toDay.slice(0, 10)}`;
  const read = async (): Promise<DownloadSource> => {
    const [details, demands] = await Promise.all([
      readAllParts((from) => getSimulationDownload(brandId, run.id, from)),
      getSimulationDemand(
        brandId,
        rows.map((r) => r.promptId),
      ),
    ]);
    return { brand: files.brandName, run, rows, stages, personas, demands, details };
  };
  const savePdf = async (detailed: boolean) => {
    const source = await read();
    await files.savePdf(detailed ? `${rest}_detailed` : rest, async (branding) => {
      const { simulationPdf } = await import('./_report-pdf');
      return simulationPdf(
        simulationReport(source, words, { days, detailed }),
        {
          reasons: t('download.reasons'),
          jobs: t('jobs.title'),
          jobsHelp: t('jobs.help'),
          tries: t('whatIf.savedTitle'),
          how: t('download.howTitle'),
          notHere: t('download.notHere'),
        },
        branding,
      );
    });
  };
  const saveExcel = async () =>
    files.saveExcel(
      rest,
      simulationWorkbook(await read(), words, { rightToLeft: files.rightToLeft }),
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
          make: () => savePdf(false),
        },
        {
          kind: 'pdf',
          title: t('download.detailed'),
          hint: t(files.hasPdf ? 'download.detailedHint' : 'download.noPdf'),
          off: !files.hasPdf,
          make: () => savePdf(true),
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
