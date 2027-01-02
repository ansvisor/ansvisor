'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { HeaderWithAiUsage } from '@/components/ai-usage/ai-usage-meter';
import { AskAccess } from '@/components/early-access/ask-access';
import { AREA_TABS, areaTabClass } from '@/components/layout/area-tabs';
import { Badge } from '@/components/ui/badge';
import { platformLabel } from '@/config/platform-labels';
import { STEPS } from '@/lib/simulation/journey';
import type { StageSummary } from '@/lib/simulation/results';
import { STATE_TONES } from './_answer-path';
import { Chip, Line, ResultCard } from './_result-parts';
import { WhoCard, WhyCard } from './_results-summary';

const TABS = ['setup', 'results', 'map'] as const;
type Tab = (typeof TABS)[number];

/** The made-up example: a store nobody has, its rivals, and their numbers. */
const PROMPTS = ['waterproof', 'tent', 'sleepingBag'] as const;
const PLATFORMS = ['chatgpt-web', 'gemini-web', 'google-aimode'];
const PERSONAS = [
  ['first', 40],
  ['family', 35],
  ['winter', 25],
] as const;
/** Answers out of ANSWERS that name the brand. */
const ANSWERS = 21;
const JOURNEY = {
  learn: [
    ['lookFor', 17],
    ['rating', 6],
  ],
  compare: [
    ['seasons', 4],
    ['brands', 0],
  ],
  choose: [
    ['budget', 0],
    ['lightest', 3],
  ],
} as const;

function ExampleSetup() {
  const t = useTranslations('simulation');
  const tExample = useTranslations('simulation.early');
  const tPrompts = useTranslations('earlyAccess.examples');
  return (
    <div className="grid gap-5 @3xl:grid-cols-3">
      <ResultCard image="simulation-example-prompts" title={t('steps.prompts')}>
        <ul className="space-y-2.5">
          {PROMPTS.map((id) => (
            <li key={id}>{tPrompts(id)}</li>
          ))}
        </ul>
      </ResultCard>
      <ResultCard image="simulation-example-platforms" title={t('steps.platforms')}>
        <ul className="space-y-2.5">
          {PLATFORMS.map((id) => (
            <li key={id}>{platformLabel(id)}</li>
          ))}
        </ul>
      </ResultCard>
      <ResultCard image="simulation-example-personas" title={t('steps.personas')}>
        <div className="space-y-2.5">
          {PERSONAS.map(([id, agents]) => (
            <Line key={id} label={tExample(`personas.${id}`)}>
              {tExample('agents', { count: agents })}
            </Line>
          ))}
        </div>
      </ResultCard>
    </div>
  );
}

function ExampleResults() {
  const t = useTranslations('simulation.early');
  const rivals = (
    [
      ['first', 330],
      ['second', 102],
      ['third', 74],
    ] as const
  ).map(([id, times]) => ({ name: t(`rivals.${id}`), times }));
  const summary: StageSummary = {
    stage: 'bofu',
    region: '',
    agents: 100,
    prompts: PROMPTS.length,
    platforms: PLATFORMS.length,
    decisions: 900,
    own: 91,
    ownAgents: 34,
    rival: rivals[0],
    rivals,
    others: 0,
    nobody: 303,
    missed: 809,
    reasons: [
      { key: 'absent', count: 388 },
      { key: 'unsaid', need: t('price'), count: 218 },
      { key: 'opinion', count: 129 },
    ],
  };
  return (
    <div className="space-y-5">
      <WhoCard summary={summary} />
      <WhyCard summary={summary} />
    </div>
  );
}

function ExampleMap() {
  const t = useTranslations('simulation.journey');
  const tExample = useTranslations('simulation.early');
  return (
    <ResultCard image="simulation-example-journey" title={t('title')}>
      <div className="grid gap-5 @3xl:grid-cols-3">
        {STEPS.map((step) => (
          <div key={step} className="space-y-3">
            <div>
              <h3 className="font-medium">{t(`steps.${step}`)}</h3>
              <p className="text-[13px] text-muted-foreground">{t(`stepHints.${step}`)}</p>
            </div>
            <ul className="space-y-2">
              {JOURNEY[step].map(([id, present]) => {
                const state = present === 0 ? 'absent' : present > ANSWERS / 2 ? 'strong' : 'few';
                return (
                  <li key={id} className="space-y-2 rounded-lg border p-3">
                    <p>{tExample(`questions.${id}`)}</p>
                    <Chip tone={STATE_TONES[state]}>
                      {state === 'absent'
                        ? t('state.absent')
                        : t(`state.${state}`, { present, total: ANSWERS })}
                    </Chip>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </div>
    </ResultCard>
  );
}

/**
 * Customer Simulation's early access (owner, 2027-01-02): what it shows, with
 * a made-up brand, and a button to ask for it. Nothing runs or is read here.
 * Staff open it for the workspace from their Requests page.
 */
export function SimulationEarlyAccess({ asked }: { asked: boolean }) {
  const t = useTranslations('simulation');
  const tNav = useTranslations('nav');
  const [tab, setTab] = useState<Tab>('results');
  return (
    <div className="space-y-6" data-slot="simulation-early-access">
      <HeaderWithAiUsage>
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-2xl font-bold tracking-tight">{t('title')}</h1>
          <Badge variant="secondary">{tNav('adsEarlyAccess')}</Badge>
        </div>
        <p className="text-sm text-muted-foreground">{t('subtitle')}</p>
      </HeaderWithAiUsage>

      <section className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-gold bg-card p-4">
        <div className="min-w-0 flex-[1_1_18rem] space-y-1">
          <h2 className="font-medium">{t('early.title')}</h2>
          <p className="text-sm text-muted-foreground">{t('early.text')}</p>
        </div>
        <AskAccess area="simulation_access" asked={asked} />
      </section>

      <div className="space-y-4">
        <p className="text-sm">
          <strong className="font-medium">{t('early.example')}</strong>{' '}
          <span className="text-muted-foreground">{t('early.brand')}</span>
        </p>
        <nav className={AREA_TABS} aria-label={t('early.example')}>
          {TABS.map((id) => (
            <button
              key={id}
              type="button"
              aria-current={tab === id ? 'page' : undefined}
              onClick={() => setTab(id)}
              className={areaTabClass(tab === id, 'cursor-pointer')}
            >
              {t(`tabs.${id}`)}
            </button>
          ))}
        </nav>
        <div className="@container">
          {tab === 'setup' ? (
            <ExampleSetup />
          ) : tab === 'results' ? (
            <ExampleResults />
          ) : (
            <ExampleMap />
          )}
        </div>
      </div>
    </div>
  );
}
