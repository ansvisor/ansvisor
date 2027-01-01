import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { expect, it, vi } from 'vitest';
import messages from '../../../../../../messages/en.json';

vi.mock('@/components/card-image', () => ({ CardImage: () => null }));
const { ShareBars, shortName } = await import('./_result-parts');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;
const LONG = 'a-very-long-name-of-a-shop-that-goes-on-and-on.example.com';

it('cuts a long name inside a sentence, and leaves a short one', () => {
  expect(shortName('Rival')).toBe('Rival');
  expect([...shortName(LONG)]).toHaveLength(32);
  expect(shortName(LONG).endsWith('…')).toBe(true);
});

it('keeps a long brand on one line with its whole name in the title, and a reason in full', async () => {
  const container = document.createElement('div');
  const root = createRoot(container);
  await act(async () =>
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <ShareBars
          bars={[
            { id: 'a', label: LONG, name: LONG, share: 40 },
            { id: 'b', label: 'A reason in words', share: 10 },
          ]}
        />
      </NextIntlClientProvider>,
    ),
  );
  const [brand, reason] = container.querySelectorAll('li');
  expect(brand.querySelector('bdi')!.title).toBe(LONG);
  expect(brand.querySelector('bdi')!.className).toContain('truncate');
  expect(reason.querySelector('.truncate')).toBeNull();
  await act(async () => root.unmount());
});
