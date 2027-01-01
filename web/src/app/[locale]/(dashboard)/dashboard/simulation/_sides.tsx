'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { Choice } from './_choice';
import { AgentsView } from './_agents-view';
import { SimulationView } from './_view';

const SIDES = ['people', 'agents'] as const;
type Side = (typeof SIDES)[number];

/** Customer simulation with both of its sides: who decides, invented customers or AI agents. */
export function SimulationSides() {
  const t = useTranslations('simulation.sides');
  const [side, setSide] = useState<Side>('people');
  const switcher = (
    <div role="group" aria-label={t('label')} className="flex flex-wrap gap-2">
      {SIDES.map((id) => (
        <Choice key={id} on={side === id} onClick={() => setSide(id)} className="font-medium">
          {t(id)}
        </Choice>
      ))}
    </div>
  );
  return side === 'people' ? (
    <SimulationView switcher={switcher} />
  ) : (
    <AgentsView switcher={switcher} onPeople={() => setSide('people')} />
  );
}
