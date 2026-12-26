import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../../../../messages/en.json';
import type { PromptDataSet } from '@/lib/prompt-data-sets';

/** The staff's Prompt data sets page: a file in, the sets, one read and published. */

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const actions = vi.hoisted(() => ({
  startPromptDataSet: vi.fn(),
  publishPromptDataSet: vi.fn(),
  deletePromptDataSet: vi.fn(),
}));
vi.mock('@/lib/actions/staff-prompt-data-sets', () => actions);
const router = vi.hoisted(() => ({ refresh: vi.fn(), push: vi.fn() }));
vi.mock('@/i18n/navigation', () => ({
  useRouter: () => router,
  Link: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));

const { PromptDataSetsAdmin } = await import('./_prompt-data-sets');

const NOW = '2026-12-27T10:00:00.000Z';
const set = (extra: Partial<PromptDataSet> = {}): PromptDataSet => ({
  id: 'set-1',
  industry: 'Education',
  language: 'en',
  status: 'draft',
  keywords: 500,
  with_volume: 480,
  prompts: 2,
  created_at: '2026-12-27T09:55:00.000Z',
  updated_at: '2026-12-27T09:59:00.000Z',
  ...extra,
});

let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  actions.startPromptDataSet.mockReset().mockResolvedValue({ ok: true });
  actions.publishPromptDataSet.mockReset().mockResolvedValue({ ok: true });
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = '';
});

const render = (sets: PromptDataSet[], openId: string | null = null) =>
  act(async () =>
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <PromptDataSetsAdmin
          sets={sets}
          openId={openId}
          now={NOW}
          prompts={[
            {
              id: 'p1',
              text: 'Which online course is worth it?',
              stage: 'compare',
              topic: 'courses',
              keywords: [{ text: 'online courses', volume: 74000 }],
              volume: 74000,
            },
          ]}
        />
      </NextIntlClientProvider>,
    ),
  );
const button = (name: string) =>
  [...document.querySelectorAll('button')].filter((b) => b.textContent === name).at(-1);

describe('PromptDataSetsAdmin', () => {
  it('writes a set from the picked file', async () => {
    await render([]);
    expect(button('Write')?.disabled).toBe(true);
    const bytes = new TextEncoder().encode('keyword\nonline courses\nlearn spanish');
    const input = document.querySelector<HTMLInputElement>('#data-set-file')!;
    Object.defineProperty(input, 'files', {
      value: [{ name: 'list.csv', arrayBuffer: async () => bytes.buffer }],
    });
    await act(async () => {
      input.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await vi.waitFor(() => expect(container.textContent).toContain('2 keywords read'));
    await act(async () => button('Write')?.click());
    expect(actions.startPromptDataSet).toHaveBeenCalledWith({
      industry: 'Technology',
      language: 'en',
      keywords: ['online courses', 'learn spanish'],
    });
  });

  it("shows the open set's prompts, and publishes it only after asking", async () => {
    await render([set()], 'set-1');
    expect(container.textContent).toContain('Which online course is worth it?');
    expect(container.textContent).toContain('online courses (74,000)');
    await act(async () => button('Publish')?.click());
    expect(actions.publishPromptDataSet).not.toHaveBeenCalled();
    await act(async () => button('Publish')?.click());
    expect(actions.publishPromptDataSet).toHaveBeenCalledWith('set-1');
  });

  it('shows a set its server left behind as failed', async () => {
    await render([set({ status: 'writing', updated_at: '2026-12-27T08:00:00.000Z' })]);
    expect(container.textContent).toContain('Failed');
    expect(container.textContent).not.toContain('A set is being written');
  });
});
