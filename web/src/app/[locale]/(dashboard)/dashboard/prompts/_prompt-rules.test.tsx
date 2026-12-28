import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../../../messages/en.json';
import { UpgradeDialogContext } from '@/components/providers/upgrade-gate';

/** The brand's rules for suggestions: the line that says them, and their window. */

const actions = vi.hoisted(() => ({ getPromptRules: vi.fn(), setPromptRules: vi.fn() }));
vi.mock('@/lib/actions/prompt-rules', () => actions);
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('sonner', () => ({ toast }));

const { PromptRulesLine } = await import('./_prompt-rules');

let container: HTMLDivElement;
let root: Root;
const openUpgrade = vi.fn();

async function render(isLocked = false) {
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <UpgradeDialogContext.Provider
          value={{ isLocked, reason: 'ended', adminName: null, openUpgrade }}
        >
          <PromptRulesLine brandId="b1" />
        </UpgradeDialogContext.Provider>
      </NextIntlClientProvider>,
    );
  });
}
const button = (name: string) =>
  [...document.body.querySelectorAll('button')].find((b) => b.textContent === name)!;
const box = () => document.body.querySelector('textarea');
const line = () => container.querySelector('[data-slot="prompt-rules"]');
const type = async (text: string) => {
  const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!;
  await act(async () => {
    set.call(box(), text);
    box()!.dispatchEvent(new Event('input', { bubbles: true }));
  });
};

beforeEach(() => {
  vi.clearAllMocks();
  actions.getPromptRules.mockResolvedValue([]);
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = '';
});

describe('PromptRulesLine', () => {
  it('says there are none, saves what is typed and picked, and counts them', async () => {
    actions.setPromptRules.mockImplementation(async (_b: string, rules: string[]) => ({
      ok: true,
      rules,
    }));
    await render();
    expect(line()?.textContent).toContain('Optional: no rules yet');
    await act(async () => button('Edit').click());
    await type('  No rentals \n\nNo rentals');
    await act(async () => button('Buying only').click());
    expect(button('Buying only').disabled).toBe(true);
    await act(async () => button('Save').click());
    expect(actions.setPromptRules).toHaveBeenCalledExactlyOnceWith('b1', [
      'No rentals',
      'Only questions from people who want to buy',
    ]);
    expect(line()?.textContent).toContain('2 rules apply');
    expect(box()).toBeNull();
  });

  it('keeps the window and the text when saving fails, and refuses a rule too long', async () => {
    actions.getPromptRules.mockResolvedValue(['No rentals']);
    actions.setPromptRules.mockResolvedValue({ ok: false, reason: 'failed' });
    await render();
    expect(line()?.textContent).toContain('1 rule applies');
    await act(async () => button('Edit').click());
    expect(box()?.value).toBe('No rentals');
    await act(async () => button('Save').click());
    expect(toast.error).toHaveBeenCalledOnce();
    expect(box()?.value).toBe('No rentals');
    await type('x'.repeat(301));
    expect(button('Save').disabled).toBe(true);
    expect(document.body.querySelector('[role="alert"]')?.textContent).toContain('300');
  });

  it('shows nothing when the rules can’t be read, and never an empty list over them', async () => {
    actions.getPromptRules.mockResolvedValueOnce(['No rentals']).mockResolvedValue(null);
    await render();
    await act(async () => button('Edit').click());
    expect(box()).toBeNull();
    expect(toast.error).toHaveBeenCalledOnce();
    act(() => root.unmount());
    root = createRoot(container);
    await render();
    expect(line()).toBeNull();
  });

  it('opens the upgrade dialog on a read-only workspace', async () => {
    await render(true);
    await act(async () => button('Edit').click());
    expect(openUpgrade).toHaveBeenCalled();
    expect(box()).toBeNull();
  });
});
