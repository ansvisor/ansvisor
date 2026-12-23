import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../../../messages/en.json';
import type { Prompt } from '@/types';

/** How often the selected prompts run (00638, 00659). The action is mocked. */

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const action = vi.hoisted(() => ({ setPromptsFrequency: vi.fn() }));
vi.mock('@/lib/actions/prompt', () => action);
vi.mock('sonner', () => ({ toast: { success: vi.fn() } }));

const { FrequencyDialog } = await import('./_frequency-dialog');

const prompt = (id: string, regions: string[], more: Partial<Prompt> = {}) =>
  ({ id, regions, isActive: true, platforms: [], models: [], ...more }) as unknown as Prompt;

let root: Root;
let container: HTMLDivElement;
const onDone = vi.fn();

function render({
  maxRuns = 1,
  weekly = true,
  used = 10,
  maxPrompts = 50,
  prompts = [
    prompt('p1', ['US', 'DE', 'FR', 'GB', 'ES']),
    prompt('p2', ['US'], { isActive: false }),
  ],
} = {}) {
  act(() => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <FrequencyDialog
          open
          onOpenChange={() => {}}
          prompts={prompts}
          selectedIds={new Set(prompts.map((p) => p.id))}
          maxRuns={maxRuns}
          weekly={weekly}
          zone="Europe/Istanbul"
          quota={{
            maxPrompts,
            used,
            planId: 'growth',
            planName: 'Growth',
            maxDailyRuns: maxRuns,
            weeklyTracking: weekly,
          }}
          onDone={onDone}
        />
      </NextIntlClientProvider>,
    );
  });
}

const body = () => document.body.textContent ?? '';
const option = (key: string) =>
  document.body.querySelector<HTMLButtonElement>(`[role="radio"][data-frequency="${key}"]`);
const day = (n: number) =>
  document.body.querySelector<HTMLButtonElement>(`[role="radio"][data-day="${n}"]`);
const save = () =>
  [...document.body.querySelectorAll<HTMLButtonElement>('button')].find(
    (b) => b.textContent === 'Save',
  )!;
const click = (el: HTMLElement) =>
  act(async () => {
    el.click();
  });

beforeEach(() => {
  vi.clearAllMocks();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe('the frequency dialog', () => {
  it('offers daily and weekly, the days once weekly is picked', async () => {
    render();
    expect(option('daily')!.getAttribute('aria-checked')).toBe('true');
    expect(option('weekly')!.textContent).toContain('counts 1/5');
    expect(day(1)).toBeNull();
    await click(option('weekly')!);
    expect(day(1)!.getAttribute('aria-checked')).toBe('true');
    expect(day(7)!.textContent).toBe('Sun');
    expect(body()).toContain("Charts keep a weekly prompt's latest answer until its next run.");
  });

  it('shows the room weekly frees, counting active prompts only', async () => {
    render();
    await click(option('weekly')!);
    // p1: 5 locations to a fifth, 1; p2 is paused. 10 → 6.
    expect(body()).toContain('10 → 6 of 50');
    expect(body()).toContain('Frees 4 · room for 44 more daily or 220 more weekly prompts.');
    expect(save().disabled).toBe(false);
  });

  it('saves weekly on the day picked', async () => {
    action.setPromptsFrequency.mockResolvedValue({ updated: 2 });
    render();
    await click(option('weekly')!);
    await click(day(4)!);
    await click(save());
    expect(action.setPromptsFrequency).toHaveBeenCalledWith(['p1', 'p2'], {
      frequency: 'weekly',
      weeklyDay: 4,
    });
    expect(onDone).toHaveBeenCalled();
  });

  it('opens on the prompts’ own frequency, and meters going back to daily', async () => {
    const weekly = { trackingFrequency: 'weekly' as const, weeklyDay: 3 };
    render({ used: 48, prompts: [prompt('p1', ['US', 'DE', 'FR', 'GB', 'ES'], weekly)] });
    expect(option('weekly')!.getAttribute('aria-checked')).toBe('true');
    expect(day(3)!.getAttribute('aria-checked')).toBe('true');
    await click(option('daily')!);
    // 1 back to 5: 48 + 4 > 50.
    expect(body()).toContain("That's more than your plan's prompt locations");
    expect(save().disabled).toBe(true);
  });

  it('offers runs a day where staff allowed them, and no weekly without it', async () => {
    action.setPromptsFrequency.mockResolvedValue({ updated: 2 });
    render({ maxRuns: 3, weekly: false });
    expect(option('weekly')).toBeNull();
    expect(option('daily-3')!.textContent).toContain('03:00 · 11:00 · 19:00');
    expect(option('daily-4')).toBeNull();
    await click(option('daily-2')!);
    await click(save());
    expect(action.setPromptsFrequency).toHaveBeenCalledWith(['p1', 'p2'], {
      frequency: 'daily',
      runs: 2,
    });
  });
});
