'use client';

import { useLocale, useTranslations } from 'next-intl';
import { getAgentResult } from '@/lib/actions/simulation-agents';
import { agentWorkbook, readTasks } from '@/lib/simulation/agent-file';
import type { AgentRunRow, AgentTaskRow } from '@/lib/simulation/agent-results';
import type { BasisById } from '@/lib/simulation/basis';
import { regionLabel } from '@/lib/region';
import { useNumbers } from './_agents-result-cards';
import { FileMenu, useFileWords, useSimulationFiles } from './_files';

/** Every task of one run as an Excel file. */
export function AgentsDownload({
  brandId,
  run,
  tasks,
  bases,
}: {
  brandId: string;
  run: AgentRunRow;
  tasks: AgentTaskRow[];
  bases: BasisById;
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
            const read = await readTasks(tasks, (id) => getAgentResult(brandId, id));
            await files.saveExcel(
              `ai-agents_${run.finished_at.slice(0, 10)}`,
              agentWorkbook(read, t, numbers, {
                country: (code) => regionLabel(code, locale),
                bases,
                demand,
                source,
                rightToLeft: files.rightToLeft,
              }),
              tasks.length,
            );
          },
        },
      ]}
    />
  );
}
