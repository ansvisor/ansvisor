import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../../../messages/en.json';
import type { Prompt } from '@/types';

/** Runs a day for the selected prompts (00638). The action is mocked. */

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const action = vi.hoisted(() => ({ setPromptsDailyRuns: vi.fn() }));
vi.mock('@/lib/actions/prompt', () => action);
vi.mock('sonner', () => ({ toast: { success: vi.fn() } }));

const { DailyRunsDialog } = await import('./_daily-runs-dialog');

const prompt = (id: string, regions: string[], isActive = true, dailyRuns?: number) =>
  ({ id, regions, isActive, platforms: [], models: [], dailyRuns }) as unknown as Prompt;

let root: Root;
let container: HTMLDivElement;
const onDone = vi.fn();

function render({ maxRuns = 4, used = 10, maxPrompts = 50 } = {}) {
  act(() => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <DailyRunsDialog
          open
          onOpenChange={() => {}}
          prompts={[prompt('p1', ['US', 'DE']), prompt('p2', ['US'], false)]}
          selectedIds={new Set(['p1', 'p2'])}
          maxRuns={maxRuns}
          zone="Europe/Istanbul"
          quota={{ maxPrompts, used, planId: 'growth', planName: 'Growth', maxDailyRuns: maxRuns }}
          onDone={onDone}
        />
      </NextIntlClientProvider>,
    );
  });
}

const body = () => document.body.textContent ?? '';
const radio = (runs: number) =>
  document.body.querySelector<HTMLButtonElement>(`[role="radio"][data-runs="${runs}"]`);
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

describe('the runs a day dialog', () => {
  it('offers 1 up to the workspace’s allowance, each with its start times', () => {
    render({ maxRuns: 3 });
    expect(radio(3)).not.toBeNull();
    expect(radio(4)).toBeNull();
    expect(radio(3)!.textContent).toContain('03:00 · 11:00 · 19:00');
    expect(body()).toContain('Europe/Istanbul');
    expect(save().disabled).toBe(true);
  });

  it('shows the prompt locations after the change, counting active prompts only', async () => {
    render();
    await click(radio(2)!);
    // p1: 2 locations, one more run; p2 is paused.
    expect(body()).toContain('10 → 12 of 50');
    expect(save().disabled).toBe(false);
  });

  it('won’t save past the plan’s prompt locations', async () => {
    render({ used: 49 });
    await click(radio(4)!);
    expect(body()).toContain("That's more than your plan's prompt locations");
    expect(save().disabled).toBe(true);
  });

  it('saves the runs for the selected prompts', async () => {
    action.setPromptsDailyRuns.mockResolvedValue({ updated: 2 });
    render();
    await click(radio(2)!);
    await click(save());
    expect(action.setPromptsDailyRuns).toHaveBeenCalledWith(['p1', 'p2'], 2);
    expect(onDone).toHaveBeenCalled();
  });
});
