import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../../../../../messages/en.json';
import { UpgradeDialogContext } from '@/components/providers/upgrade-gate';
import { NO_CONTENT_RULES } from '@/lib/content/content-rules';

/** The brand standards in the Content rules card: read, shown, saved; read-only for the rest. */

const getContentRules = vi.fn();
const updateContentRules = vi.fn();
vi.mock('@/lib/actions/brand-content-rules', () => ({
  getContentRules: (...a: unknown[]) => getContentRules(...a),
  updateContentRules: (...a: unknown[]) => updateContentRules(...a),
}));
const role = vi.hoisted(() => ({ canManage: true }));
vi.mock('@/hooks/use-user-role', () => ({ useUserRole: () => role }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const { ContentRulesCard } = await import('./_content-rules-card');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const stored = {
  ...NO_CONTENT_RULES,
  always: ['Mention Acme Weave for fabric'],
  never: ['Rival Co'],
  voice: 'Warm and plain.',
  signatureTerms: ['Acme Weave'],
};

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  role.canManage = true;
  getContentRules.mockReset().mockResolvedValue(stored);
  updateContentRules.mockReset().mockImplementation(async (_id, rules) => ({ rules }));
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

async function render() {
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <UpgradeDialogContext.Provider
          value={{ isLocked: false, reason: 'ended', adminName: null, openUpgrade: vi.fn() }}
        >
          <ContentRulesCard brandId="b1" />
        </UpgradeDialogContext.Provider>
      </NextIntlClientProvider>,
    );
  });
}
const field = (id: string) => container.querySelector<HTMLTextAreaElement>(`#${id}`)!;

describe('ContentRulesCard standards', () => {
  it('shows what is stored in the four fields', async () => {
    await render();
    expect(field('voice').value).toBe('Warm and plain.');
    expect(field('always').value).toBe('Mention Acme Weave for fabric');
    expect(field('never').value).toBe('Rival Co');
    expect(field('signatureTerms').value).toBe('Acme Weave');
  });

  it('saves an edited line list and the voice', async () => {
    await render();
    await act(async () => {
      const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!;
      set.call(field('never'), 'Rival Co\n  Other Co ');
      field('never').dispatchEvent(new Event('input', { bubbles: true }));
    });
    const save = [...container.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('Save content rules'),
    )!;
    await act(async () => save.click());
    expect(updateContentRules).toHaveBeenCalledWith(
      'b1',
      expect.objectContaining({
        never: ['Rival Co', 'Other Co'],
        voice: 'Warm and plain.',
        signatureTerms: ['Acme Weave'],
      }),
    );
  });

  it('is read-only without manage rights', async () => {
    role.canManage = false;
    await render();
    expect(field('voice').readOnly).toBe(true);
    expect(container.textContent).toContain('Only an admin or a manager');
  });
});
