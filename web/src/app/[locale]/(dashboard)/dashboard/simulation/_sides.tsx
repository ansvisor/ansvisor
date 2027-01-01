'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { Choice } from './_choice';
import { AgentsView } from './_agents-view';
import { SimulationView } from './_view';

const SIDES = ['people', 'agents'] as const;
type Side = (typeof SIDES)[number];

/** Keeps the side in the address, so that a reload or a link opens it again. */
function keepSide(side: Side) {
  const url = new URL(window.location.href);
  if (side === 'people') url.searchParams.delete('side');
  else url.searchParams.set('side', side);
  window.history.replaceState(window.history.state, '', url);
}

/** Customer simulation with both of its sides: who decides, invented customers or AI agents. */
export function SimulationSides({ first }: { first?: string }) {
  const t = useTranslations('simulation.sides');
  const [side, setSide] = useState<Side>(first === 'agents' ? 'agents' : 'people');
  const switcher = (
    <div role="group" aria-label={t('label')} className="flex flex-wrap gap-2">
      {SIDES.map((id) => (
        <Choice
          key={id}
          on={side === id}
          onClick={() => {
            setSide(id);
            keepSide(id);
          }}
          className="font-medium"
        >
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
