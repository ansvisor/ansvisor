'use client';

import { useLocale, useTranslations } from 'next-intl';
import { getAgentPage, getAgentResult } from '@/lib/actions/simulation-agents';
import { agentWorkbook, readTasks } from '@/lib/simulation/agent-file';
import type { AgentRunRow, AgentTaskRow } from '@/lib/simulation/agent-results';
import type { BasisById } from '@/lib/simulation/basis';
import { regionLabel } from '@/lib/region';
import { useNumbers } from './_agents-result-cards';
import { FileMenu, useFileWords, useSimulationFiles } from './_files';

/** Every task of one run as an Excel file, or what the page's view shows: a page's prompts, of every run. */
export function AgentsDownload({
  brandId,
  run,
  tasks,
  bases,
  page,
}: {
  brandId: string;
  run: AgentRunRow;
  tasks: AgentTaskRow[];
  bases: BasisById;
  /** The page looked at, where it is one. */
  page?: string;
}) {
  const t = useTranslations('simulation');
  const locale = useLocale();
  const numbers = useNumbers();
  const { demand, source } = useFileWords();
  const files = useSimulationFiles(brandId);
  return (
    <FileMenu
      label={t('download.button')}
      choices={[
        {
          kind: 'xlsx',
          title: t('download.table'),
          hint: t('aiAgents.results.file.hint'),
          make: async () => {
            const shown = page ? await getAgentPage(brandId, page) : { tasks, bases };
            const read = await readTasks(shown.tasks, (id) => getAgentResult(brandId, id));
            await files.saveExcel(
              `ai-agents_${page ? `page_${new Date().toISOString().slice(0, 10)}` : run.finished_at.slice(0, 10)}`,
              agentWorkbook(read, t, numbers, {
                country: (code) => regionLabel(code, locale),
                bases: shown.bases ?? {},
                demand,
                source,
                rightToLeft: files.rightToLeft,
              }),
              shown.tasks.length,
            );
          },
        },
      ]}
    />
  );
}
