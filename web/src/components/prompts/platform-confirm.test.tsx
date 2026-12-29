import { act, useEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import messages from '../../../messages/en.json';
import {
  PlatformConfirmProvider,
  usePlatformConfirm,
  usePlatformsOnce,
  type PickedEngines,
} from './platform-confirm';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

let container: HTMLDivElement;
let root: Root;
const asker: { ask: ((count: number) => Promise<PickedEngines | null>) | null } = { ask: null };

function Asker() {
  const { askPlatforms } = usePlatformConfirm();
  useEffect(() => {
    asker.ask = askPlatforms;
  }, [askPlatforms]);
  return null;
}

async function render(withProvider: boolean) {
  await act(async () =>
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        {withProvider ? (
          <PlatformConfirmProvider>
            <Asker />
          </PlatformConfirmProvider>
        ) : (
          <Asker />
        )}
      </NextIntlClientProvider>,
    ),
  );
}

const byLabel = (label: string) =>
  document.body.querySelector<HTMLButtonElement>(`[aria-label="${label}"]`);
const button = (name: string) =>
  [...document.body.querySelectorAll<HTMLButtonElement>('button')].find(
    (b) => b.textContent?.trim() === name,
  );

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe('usePlatformConfirm (owner, 23 Dec 2026)', () => {
  it('asks first, with every platform picked, and tracks on the ones left', async () => {
    await render(true);
    let answer: Promise<PickedEngines | null> = Promise.resolve(null);
    await act(async () => {
      answer = asker.ask!(3);
    });
    expect(document.body.textContent).toContain('Track 3 prompts on these platforms?');
    expect(byLabel('Remove ChatGPT')).not.toBeNull();
    await act(async () => byLabel('Remove ChatGPT')!.click());
    expect(byLabel('Add ChatGPT')).not.toBeNull();
    await act(async () => button('Track 3 prompts')!.click());
    const picked = await answer;
    expect(picked!.platforms).not.toContain('chatgpt-web');
    expect(picked!.platforms.length).toBeGreaterThan(0);
  });

  it('adds nothing when cancelled', async () => {
    await render(true);
    let answer: Promise<PickedEngines | null> = Promise.resolve(null);
    await act(async () => {
      answer = asker.ask!(1);
    });
    await act(async () => button('Cancel')!.click());
    expect(await answer).toBeNull();
  });

  it("answers with the plan's platforms outside the dashboard's provider", async () => {
    await render(false);
    const picked = await asker.ask!(1);
    expect(picked!.platforms).toContain('chatgpt-web');
  });
});

describe('usePlatformsOnce (owner, 29 Dec 2026)', () => {
  const list: { current: ReturnType<typeof usePlatformsOnce> | null } = { current: null };
  function List({ brandId }: { brandId: string }) {
    const once = usePlatformsOnce(brandId);
    useEffect(() => {
      list.current = once;
    });
    return null;
  }
  const show = (brandId: string | null) =>
    act(async () =>
      root.render(
        <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
          <PlatformConfirmProvider>{brandId && <List brandId={brandId} />}</PlatformConfirmProvider>
        </NextIntlClientProvider>,
      ),
    );
  const pick = async () => {
    let answer: Promise<PickedEngines | null> = Promise.resolve(null);
    await act(async () => {
      answer = list.current!.pick(1);
    });
    return answer;
  };
  const dialog = () => document.body.querySelector('[data-slot="platform-confirm"]');

  it('asks with the first one only, also after the list was left', async () => {
    await show('b1');
    let first: Promise<PickedEngines | null> = Promise.resolve(null);
    await act(async () => {
      first = list.current!.pick(1);
    });
    await act(async () => byLabel('Remove ChatGPT')!.click());
    await act(async () => button('Track 1 prompt')!.click());
    const picked = await first;
    expect(await pick()).toEqual(picked);
    await show(null);
    await show('b1');
    expect(await pick()).toEqual(picked);
    expect(list.current!.labels).not.toContain('ChatGPT');
  });

  it('asks again for another brand, and after Cancel', async () => {
    await show('b1');
    for (const brandId of ['b1', 'b1', 'b2']) {
      await show(brandId);
      let answer: Promise<PickedEngines | null> = Promise.resolve(null);
      await act(async () => {
        answer = list.current!.pick(1);
      });
      expect(dialog()).not.toBeNull();
      await act(async () => button(brandId === 'b2' ? 'Track 1 prompt' : 'Cancel')!.click());
      expect((await answer) === null).toBe(brandId === 'b1');
    }
  });

  it('changes them for the next ones', async () => {
    await show('b1');
    await act(async () => void list.current!.change());
    expect(dialog()!.textContent).toContain(
      'Which platforms should your next prompts be asked on?',
    );
    await act(async () => byLabel('Remove ChatGPT')!.click());
    await act(async () => button('Save')!.click());
    expect((await pick())!.platforms).not.toContain('chatgpt-web');
  });
});
