import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it, vi } from 'vitest';
import messages from '../../../messages/en.json';
import type { ActionClosedReason } from '@/lib/action-center/registry';

const getActionResult = vi.hoisted(() => vi.fn());
vi.mock('@/lib/actions/action-history', () => ({ getActionResult }));

import { ActionResultSection } from './action-result-section';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

async function textFor(dismissReason: ActionClosedReason) {
  getActionResult.mockResolvedValue({
    status: 'dismissed',
    outcome: 'pending_measurement',
    results: [],
    dismissReason,
    timeToCloseDays: null,
  });
  const container = document.createElement('div');
  const root = createRoot(container);
  await act(async () =>
    root.render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <ActionResultSection brandId="b1" actionId="a1" />
      </NextIntlClientProvider>,
    ),
  );
  const text = container.textContent;
  act(() => root.unmount());
  return text;
}

describe('ActionResultSection', () => {
  it('says why the nightly pass closed an action itself, not as a person’s dismissal', async () => {
    const resolved = await textFor('signals_resolved');
    expect(resolved).toContain('Closed on its own: every signal behind it had resolved');
    expect(resolved).not.toContain('Dismissed:');
    const replaced = await textFor('replaced');
    expect(replaced).toContain('Replaced by a newer action of the same kind');
    expect(replaced).not.toContain('Dismissed:');
  });

  it('gives a person’s reason as they said it', async () => {
    const text = await textFor('not_now');
    expect(text).toContain('Dismissed:');
    expect(text).not.toContain('Closed on its own');
  });
});
