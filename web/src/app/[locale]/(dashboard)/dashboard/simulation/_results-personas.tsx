'use client';

import { useTranslations } from 'next-intl';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { platformLabel } from '@/config/platform-labels';
import type { PersonaSummary, ResultStage } from '@/lib/simulation/results';
import { wordedReason } from '@/lib/simulation/words';
import { Line, ResultCard, TableOrList, usePercent } from './_result-parts';

/** Each persona: how many of its agents ended up with the brand, and what stopped the others. */
export function PersonasView({
  stage,
  personas,
  platforms,
}: {
  stage: ResultStage;
  personas: PersonaSummary[];
  platforms: string[];
}) {
  const t = useTranslations('simulation.results');
  const tAll = useTranslations('simulation');
  const percent = usePercent();
  const cell = (persona: PersonaSummary, platform: string) => {
    const share = persona.platforms[platform];
    return share == null ? '–' : percent(share);
  };
  const why = ({ reason }: PersonaSummary) => (reason ? wordedReason(tAll, reason) : '–');
  const key = (p: PersonaSummary) => `${p.id}:${p.name}`;
  return (
    <ResultCard image="simulation-personas" title={t(`${stage}.question`)} hint={t('personaHelp')}>
      <TableOrList
        table={
          <Table scrollHint>
            <TableHeader>
              <TableRow>
                <TableHead className="min-w-40">{t('personaColumn')}</TableHead>
                {platforms.map((id) => (
                  <TableHead key={id} className="text-end">
                    {platformLabel(id)}
                  </TableHead>
                ))}
                <TableHead className="min-w-52 whitespace-normal">{t('personaWhy')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {personas.map((persona) => (
                <TableRow key={key(persona)}>
                  <TableCell className="font-medium break-words whitespace-normal">
                    <bdi>{persona.name}</bdi>
                  </TableCell>
                  {platforms.map((id) => (
                    <TableCell key={id} className="text-end tabular-nums">
                      {cell(persona, id)}
                    </TableCell>
                  ))}
                  <TableCell className="whitespace-normal">{why(persona)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        }
        list={
          <ul className="divide-y">
            {personas.map((persona) => (
              <li key={key(persona)} className="space-y-1.5 py-3 first:pt-0 last:pb-0">
                <p className="font-medium break-words">
                  <bdi>{persona.name}</bdi>
                </p>
                {platforms.map((id) => (
                  <Line key={id} label={platformLabel(id)}>
                    {cell(persona, id)}
                  </Line>
                ))}
                <p className="text-muted-foreground">{t('personaWhy')}</p>
                <p className="break-words">{why(persona)}</p>
              </li>
            ))}
          </ul>
        }
      />
    </ResultCard>
  );
}
