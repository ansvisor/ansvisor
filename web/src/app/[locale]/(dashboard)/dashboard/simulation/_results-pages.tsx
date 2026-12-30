'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { platformLabel } from '@/config/platform-labels';
import { mostToGain, type QuestionResult } from '@/lib/simulation/results';
import { Choice } from './_choice';
import { OwnPageFacts } from './_own-page';
import { PromptScope, ResultCard, usePercent } from './_result-parts';

/** The brand's own page in the answers to each prompt, one platform at a time. */
export function PagesView({
  questions,
  platforms,
  onOpen,
}: {
  questions: QuestionResult[];
  platforms: string[];
  onOpen: (id: string) => void;
}) {
  return (
    <div className="space-y-4">
      {questions.map((question) => (
        <PageCard key={question.key} question={question} platforms={platforms} onOpen={onOpen} />
      ))}
    </div>
  );
}

function PageCard({
  question,
  platforms,
  onOpen,
}: {
  question: QuestionResult;
  platforms: string[];
  onOpen: (id: string) => void;
}) {
  const t = useTranslations('simulation.results');
  const percent = usePercent();
  const rows = platforms.flatMap((id) => question.byPlatform.get(id) ?? []);
  const [platform, setPlatform] = useState(mostToGain(rows).platform);
  const row = question.byPlatform.get(platform) ?? rows[0];
  return (
    <ResultCard image="simulation-page" title={question.text} hint={t('page.help')}>
      <div className="space-y-4">
        <PromptScope topic={question.topic} regions={question.regions} />
        <div className="flex flex-wrap items-center gap-2">
          {rows.map((r) => (
            <Choice
              key={r.id}
              on={r === row}
              onClick={() => setPlatform(r.platform)}
              className="px-2.5 py-1"
            >
              {platformLabel(r.platform)}
              <span className="tabular-nums opacity-70">{percent(r.share)}</span>
            </Choice>
          ))}
        </div>
        <OwnPageFacts row={row} />
        <Button
          variant="outline"
          size="sm"
          data-card-image="skip"
          aria-label={t('openOne', { name: question.text })}
          onClick={() => onOpen(row.id)}
        >
          {t('open')}
        </Button>
      </div>
    </ResultCard>
  );
}
