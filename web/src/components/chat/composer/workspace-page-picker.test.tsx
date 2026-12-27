import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../messages/en.json';

/**
 * "Add workspace page" (2026-12-05): it shows together with the date range
 * chip before it, once the person's range is read, so nothing moves as the
 * page loads (owner, 12-05); its list is the menu's.
 */

const range = vi.hoisted(() => ({
  read: vi.fn(),
  save: vi.fn(async () => ({ ok: true })),
}));
vi.mock('@/lib/actions/chat-range', () => ({
  readChatDateRange: range.read,
  saveChatDateRange: range.save,
}));
vi.mock('sonner', () => ({ toast: Object.assign(vi.fn(), { error: vi.fn() }) }));
vi.mock('@/components/providers/chat-agentic-provider', () => ({ useChatAgentic: () => true }));
vi.mock('@/components/providers/ads-provider', () => ({ useAdsEnabled: () => false }));
vi.mock('@/components/providers/menu-access-provider', () => ({
  useHiddenMenuSections: () => new Set<string>(),
}));
vi.mock('@/hooks/use-feature-gate', () => ({ useFeatureGate: () => ({ canUse: () => true }) }));
vi.mock('@/components/settings/settings-nav', () => ({
  useSettingsNav: () => [
    { id: 'chatApi', title: 'Chat & API', items: [{ id: 'api-keys', label: 'MCP & API Keys' }] },
  ],
}));
vi.mock('@/stores/use-brand-store', () => ({
  useBrandStore: (selector: (s: { brands: never[]; activeBrandId: null }) => unknown) =>
    selector({ brands: [], activeBrandId: null }),
}));

const { WorkspacePagePicker } = await import('./workspace-page-picker');
const { useChatRangeStore } = await import('../range/use-chat-range');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

let container: HTMLDivElement;
let root: Root;
const chip = () =>
  container.querySelector<HTMLButtonElement>('[data-action="composer.addWorkspacePage"]');

beforeEach(() => {
  useChatRangeStore.setState({ state: undefined });
  range.read.mockReset();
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
        <WorkspacePagePicker onPick={vi.fn()} />
      </NextIntlClientProvider>,
    );
  });
}

describe('WorkspacePagePicker', () => {
  it('waits for the date range, then shows with it', async () => {
    let answer: (value: { ok: true; range: null }) => void = () => {};
    range.read.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    await render();
    expect(chip()).toBeNull();
    await act(async () => answer({ ok: true, range: null }));
    expect(chip()!.textContent).toBe('Add workspace page');
  });

  it("still shows when the range can't be read (the date chip hides then)", async () => {
    range.read.mockResolvedValue({ ok: false });
    await render();
    expect(chip()).not.toBeNull();
  });

  it("lists the menu's pages and Settings'", async () => {
    range.read.mockResolvedValue({ ok: true, range: null });
    await render();
    await act(async () => chip()!.click());
    const picker = document.querySelector('[data-slot="workspace-page-picker"]')!;
    const labels = [...picker.querySelectorAll('[data-action="composer.pickWorkspacePage"]')].map(
      (b) => b.textContent,
    );
    expect(labels).toEqual(
      expect.arrayContaining(['Tracked Prompts', 'Actions', 'Competitors', 'MCP & API Keys']),
    );
  });
});
