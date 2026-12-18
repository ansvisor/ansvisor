import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import messages from '../../../../messages/en.json';
import type { TodayDataStatus } from '@/lib/action-center/data-status';
import { DataStatusSection } from './data-status';

/**
 * Today's data status (AC maturity plan, PR 4): while a brand's data builds
 * up, what can be done now, what is watched and when the weekly plan opens.
 */

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

async function draw(status: TodayDataStatus | null, nowCount: number | null = 2) {
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <DataStatusSection read={Promise.resolve(status)} nowCount={nowCount} />
      </NextIntlClientProvider>,
    );
  });
}

const section = () => container.querySelector('[data-today-part="data-status"]');
const group = (name: string) => container.querySelector(`[data-data-status-group="${name}"]`);

describe('DataStatusSection', () => {
  it('shows how far a new brand’s data has come, in three groups', async () => {
    await draw({
      runs: { have: 3, need: 7 },
      watching: [
        {
          kind: 'create_content_for_topics',
          signals: 2,
          wait: { unit: 'runs', have: 3, need: 7 },
        },
      ],
    });
    expect(section()?.querySelector('h2')?.textContent).toContain('Collecting data · 3/7 runs');
    expect(section()?.textContent).toContain('Weekly plan in 4 runs');
    expect(group('now')?.textContent).toContain('2 actions open');
    expect(group('now')?.textContent).toContain('Measured from your site');
    const watched = container.querySelector('[data-watched="create_content_for_topics"]');
    expect(watched?.textContent).toContain('Create content for topic gaps');
    expect(watched?.textContent).toContain('3/7 runs · confirmed after 4 more runs');
    expect(watched?.textContent).toContain('Early');
    expect(watched?.textContent).toContain('2 signals');
    expect(group('plan')?.textContent).toContain('Opens on run 7');
  });

  it('says what a trend or a drop is waiting for', async () => {
    await draw({
      runs: { have: 30, need: 7 },
      watching: [
        {
          kind: 'recover_search_performance',
          signals: 1,
          wait: { unit: 'days', source: 'search_console', have: 12, need: 28 },
        },
        { kind: 'recover_visibility', signals: 1, wait: { unit: 'nights', have: 2, need: 3 } },
        { kind: 'protect_visibility', signals: 1, wait: { unit: 'lasting', have: 1, need: 3 } },
      ],
    });
    expect(section()?.querySelector('h2')?.textContent).toContain('Findings being watched');
    // The data has come far enough for the plan: no plan group, no countdown.
    expect(group('plan')).toBeNull();
    expect(section()?.textContent).not.toContain('Weekly plan in');
    expect(
      container.querySelector('[data-watched="recover_search_performance"]')?.textContent,
    ).toContain('12/28 days of Search Console data · 16 days to go');
    expect(container.querySelector('[data-watched="recover_visibility"]')?.textContent).toContain(
      'Drop held 2/3 nights · opens if it holds 1 more night',
    );
    // A one-night change waits to last (Plan v3, item 8).
    expect(container.querySelector('[data-watched="protect_visibility"]')?.textContent).toContain(
      'Lasted 1/3 runs · opens if it lasts 2 more runs',
    );
  });

  it('says so when nothing is watched yet', async () => {
    await draw({ runs: { have: 1, need: 7 }, watching: [] }, 0);
    expect(group('watching')?.textContent).toContain('No early findings yet.');
    expect(group('now')?.textContent).toContain('Nothing to do yet');
  });

  it('is gone once the data is mature and nothing is watched, or when it can’t be read', async () => {
    await draw({ runs: { have: 9, need: 7 }, watching: [] });
    expect(section()).toBeNull();
    await draw(null);
    expect(section()).toBeNull();
  });
});
