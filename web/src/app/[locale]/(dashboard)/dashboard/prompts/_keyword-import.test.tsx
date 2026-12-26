import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../../../messages/en.json';
import type { AiUsage } from '@/lib/billing/ai-usage';
import { KeywordImportDialog } from './_keyword-import';

/**
 * Prompts › Suggestions › Import (#3645): the window reads a pasted list,
 * says what a round takes of the month's AI usage, and sends the keywords
 * in parts before starting the import.
 */

const actions = vi.hoisted(() => ({
  createKeywordImport: vi.fn(),
  sendKeywordImportChunk: vi.fn(),
  startKeywordImport: vi.fn(),
  getKeywordImport: vi.fn(),
  getLatestKeywordImport: vi.fn(),
  stopKeywordImport: vi.fn(),
  writeNextKeywordGroups: vi.fn(),
}));
vi.mock('@/lib/actions/keyword-imports', () => actions);
vi.mock('@/lib/prompt-tab-reads', () => actions);
let usage: AiUsage | null = null;
vi.mock('@/components/providers/ai-usage-provider', () => ({
  useAiUsage: () => ({ usage, refresh: () => {} }),
}));
vi.mock('@/hooks/use-failure-toast', () => ({ useFailureToast: () => vi.fn() }));
vi.mock('sonner', () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const GROWTH: AiUsage = {
  plan: 'growth',
  planName: 'Growth',
  periodStart: '2026-12-01T00:00:00Z',
  periodEnd: '2027-01-01T00:00:00Z',
  unlimited: false,
  percentUsed: 12.4,
  features: [],
  estimates: { keywordImport3: 1.4, keywordImport5: 0.5 },
};

let container: HTMLDivElement;
let root: Root;
const onStarted = vi.fn();

function render() {
  act(() => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <KeywordImportDialog brandId="b1" open onOpenChange={() => {}} onStarted={onStarted} />
      </NextIntlClientProvider>,
    );
  });
}

const dialog = () => document.querySelector('[data-slot="keyword-import-dialog"]')!;
const button = (label: string) =>
  [...dialog().querySelectorAll('button')].find((b) => b.textContent?.trim() === label)!;

function paste(text: string) {
  const area = dialog().querySelector('textarea')!;
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!;
  act(() => {
    setter.call(area, text);
    area.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  usage = GROWTH;
  for (const fn of Object.values(actions)) fn.mockReset();
  onStarted.mockReset();
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.body.innerHTML = '';
});

describe('KeywordImportDialog', () => {
  it("says what a round takes of the month's AI usage, at the count picked", () => {
    render();
    const line = () => dialog().querySelector('[data-slot="keyword-import-usage"]')?.textContent;
    expect(line()).toContain('Uses under 1% of your monthly AI usage');
    expect(line()).toContain('12.4% used so far');
    act(() => button('3').click());
    expect(line()).toContain('Uses about 1% of your monthly AI usage');
  });

  it('says nothing of a share without a meter (self-hosted)', () => {
    usage = { ...GROWTH, unlimited: true, estimates: undefined };
    render();
    expect(dialog().querySelector('[data-slot="keyword-import-usage"]')).toBeNull();
  });

  it('reads a pasted list, sends it and starts the import', async () => {
    actions.createKeywordImport.mockResolvedValue({ ok: true, id: 'imp1' });
    actions.sendKeywordImportChunk.mockResolvedValue({ ok: true });
    actions.startKeywordImport.mockResolvedValue({ ok: true });
    render();
    act(() => button('Paste a list').click());
    paste('keyword\tvolume\nhiking boots\t1200\ntrail shoes\t900\nhiking boots\t50\n');
    expect(dialog().textContent).toContain('2 keywords ready to group');
    await act(async () => button('Import').click());
    expect(actions.createKeywordImport).toHaveBeenCalledWith(
      expect.objectContaining({ brandId: 'b1', promptsPerGroup: 5, stage: 'balanced' }),
    );
    expect(actions.sendKeywordImportChunk).toHaveBeenCalledWith('imp1', 0, [
      { text: 'hiking boots', volume: 1200 },
      { text: 'trail shoes', volume: 900 },
    ]);
    expect(actions.startKeywordImport).toHaveBeenCalledWith('imp1');
    expect(onStarted).toHaveBeenCalled();
  });
});
