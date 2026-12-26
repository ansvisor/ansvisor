import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../../../../messages/en.json';
import type { CompetitorComparisonEntry } from '@/lib/actions/tracking';
import type { ChosenFirst, ChosenFirstArgs, RivalFirstPrompt } from '@/lib/chosen-first';
import type { DataHealthRun } from '@/lib/data-health';
import { ChosenFirstPanel } from './_chosen-first';

vi.mock('@/lib/visibility-reads', () => ({ getChosenFirst: vi.fn() }));
vi.mock('@/i18n/navigation', () => ({
  Link: ({ children, ...props }: React.ComponentProps<'a'>) => <a {...props}>{children}</a>,
}));

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const prompt = (n: number): RivalFirstPrompt => ({
  promptId: `p${n}`,
  text: `best trail shoes ${n}`,
  competitorId: 'n',
  answers: 146,
  rival: 92,
  brand: 11,
  platforms: ['ChatGPT'],
});
const DATA: ChosenFirst = {
  tracked: 8,
  prompts: 8,
  answers: 100,
  none: 16,
  platforms: [
    { name: 'ChatGPT', answers: 88, brand: 22, rivals: { n: 44 } },
    { name: 'Gemini', answers: 12, brand: 3, rivals: { n: 6 } },
  ],
  behindTotal: 7,
  behind: [1, 2, 3, 4, 5, 6, 7].map(prompt),
};
const BRANDS = [
  { name: 'Acme', isOwnBrand: true },
  { name: 'Northwind', isOwnBrand: false, competitorId: 'n' },
] as CompetitorComparisonEntry[];
const FILTERS = {
  datePreset: 'custom',
  dateFrom: '2026-11-01',
  dateTo: '2026-11-30',
  region: '',
  topic: '',
  model: '',
};

let container: HTMLDivElement;
let root: Root;
const read = vi.fn<(brandId: string, args?: ChosenFirstArgs) => Promise<ChosenFirst>>();

async function render(
  filters: Partial<typeof FILTERS> & { stage?: 'learn' } = {},
  run?: DataHealthRun | null,
) {
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <ChosenFirstPanel
          brandId="b1"
          filters={{ ...FILTERS, ...filters } as never}
          run={run}
          brands={BRANDS}
          entities={[]}
          read={read}
        />
      </NextIntlClientProvider>,
    );
  });
}
const slot = (name: string) => container.querySelector(`[data-slot="${name}"]`);

beforeEach(() => {
  read.mockReset();
  read.mockResolvedValue(DATA);
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe('ChosenFirstPanel', () => {
  it('shows every brand’s share, and a thin platform as Low sample with dashes', async () => {
    await render();
    expect(slot('chosen-first-base')?.textContent).toContain('8 Choose prompts · 100 AI answers');
    const cells = [...container.querySelectorAll('tbody tr')].map((tr) =>
      [...tr.querySelectorAll('td')].slice(1).map((td) => td.textContent),
    );
    expect(cells).toEqual([
      ['50%', '50%', '—'],
      ['25%', '25%', '—'],
    ]);
    expect(container.querySelector('[data-platform="Gemini"]')?.textContent).toContain(
      'Low sample',
    );
    expect(slot('chosen-first-none')?.textContent).toBe(
      '16% of the answers put none of these brands first.',
    );
  });

  it('lists five prompts as counts, each a link, then the rest', async () => {
    await render();
    const list = slot('chosen-first-prompts')!;
    expect(list.textContent).toContain('7 of 8 prompts');
    expect(list.querySelectorAll('li')).toHaveLength(5);
    expect(list.querySelector('a')?.getAttribute('href')).toBe('/dashboard/prompts/p1');
    expect(list.querySelector('a')?.textContent).toContain('92 of 146');
    expect(list.querySelector('a')?.textContent).toContain('You 11');
    const more = list.querySelector('button')!;
    expect(more.textContent).toBe('Show all 7');
    act(() => more.click());
    expect(list.querySelectorAll('li')).toHaveLength(7);
  });

  it('under 20 answers says Low sample, with no rate and no list', async () => {
    read.mockResolvedValue({ ...DATA, answers: 14 });
    await render();
    expect(slot('chosen-first-low')?.textContent).toContain('Low sample · 14 answers');
    expect(container.querySelector('table')).toBeNull();
    expect(slot('chosen-first-prompts')).toBeNull();
    expect(container.textContent).not.toContain('%');
  });

  it('offers to add prompts when there are none', async () => {
    read.mockResolvedValue({
      ...DATA,
      tracked: 0,
      prompts: 0,
      answers: 0,
      platforms: [],
      behind: [],
      behindTotal: 0,
    });
    await render();
    expect(slot('chosen-first-empty')?.textContent).toContain('No Choose prompts yet');
    expect(slot('chosen-first-empty')?.querySelector('a')?.getAttribute('href')).toBe(
      '/dashboard/prompts/suggestions',
    );
  });

  it('takes the page’s dates and filters, but not its funnel stage', async () => {
    await render({ region: 'US', topic: 't1', model: 'gpt-4o', stage: 'learn' });
    expect(read).toHaveBeenCalledWith('b1', {
      dayFrom: '2026-11-01',
      dayTo: '2026-11-30',
      region: 'US',
      topicId: 't1',
      model: 'gpt-4o',
    });
  });

  it('on 24 hours waits for the last run, then reads its days', async () => {
    await render({ datePreset: '24h' });
    expect(read).not.toHaveBeenCalled();
    await render({ datePreset: '24h' }, {
      runDays: { dayFrom: '2026-12-24', dayTo: '2026-12-24' },
      lastRunAt: '2026-12-24T03:20:00Z',
    } as DataHealthRun);
    expect(read).toHaveBeenCalledWith(
      'b1',
      expect.objectContaining({ dayFrom: '2026-12-24', dayTo: '2026-12-24' }),
    );
  });

  it('a failed read says so and retries, never zeros', async () => {
    read.mockRejectedValueOnce(new Error('timeout'));
    await render();
    const alert = container.querySelector('[role="alert"]')!;
    expect(alert.textContent).toContain("Couldn't load Chosen first");
    await act(async () => alert.querySelector('button')!.click());
    expect(read).toHaveBeenCalledTimes(2);
    expect(container.querySelector('table')).not.toBeNull();
  });
});
