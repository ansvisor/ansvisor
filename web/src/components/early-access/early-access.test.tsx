import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import messages from '../../../messages/en.json';
import { UpgradeDialogContext, useUpgradeGate } from '@/components/providers/upgrade-gate';
import { useKeptRead } from '@/hooks/use-kept-read';
import { RoleProvider } from '@/components/providers/role-provider';

/**
 * Early access is the area's own page: what would start, save or send
 * something asks for access, and the ask itself still goes out.
 */
const requestEarlyAccess = vi.hoisted(() => vi.fn());
vi.mock('@/lib/actions/purchase-requests', () => ({ requestEarlyAccess }));
vi.mock('@/stores/use-brand-store', () => ({
  useBrandStore: (pick: (s: object) => unknown) => pick({ activeBrandId: 'b1' }),
}));
const { EarlyAccess, EarlyBadge, EarlyBand } = await import('./early-access');
const { useEarlyAccess } = await import('./context');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const started = vi.fn();
const followed = vi.fn();
function Area() {
  const { guard } = useUpgradeGate();
  const early = useEarlyAccess();
  return (
    <>
      <EarlyBadge />
      <EarlyBand />
      <button onClick={guard(started, { action: 'Start simulation' })}>start</button>
      <button onClick={() => (early ? early() : started())}>file</button>
      <a href="https://www.nike.com/running/trail" onClick={followed}>
        page
      </a>
    </>
  );
}

let container: HTMLDivElement;
let root: Root;
const plan = vi.fn();
const draw = (isLocked: boolean, inside = true, area: ReactNode = <Area />) =>
  act(async () =>
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <RoleProvider role="manager">
          <UpgradeDialogContext.Provider
            value={{ isLocked, openUpgrade: plan, reason: 'ended', adminName: null }}
          >
            {inside ? (
              <EarlyAccess area="simulation_access" asked={false}>
                {area}
              </EarlyAccess>
            ) : (
              area
            )}
          </UpgradeDialogContext.Provider>
        </RoleProvider>
      </NextIntlClientProvider>,
    ),
  );
const press = (name: string) =>
  act(async () =>
    [...container.querySelectorAll<HTMLElement>('button, a')]
      .find((b) => b.textContent === name)!
      .click(),
  );
const dialog = () => document.querySelector('[data-slot="early-access-dialog"]');

beforeEach(() => {
  vi.resetAllMocks();
  requestEarlyAccess.mockResolvedValue({ ok: true });
  container = document.body.appendChild(document.createElement('div'));
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

it.each(['start', 'file', 'page'])(
  'asks for access when %s is pressed, and does nothing else',
  async (name) => {
    await draw(false);
    expect(dialog()).toBeNull();
    await press(name);
    expect(started).not.toHaveBeenCalled();
    expect(followed).not.toHaveBeenCalled();
    expect(plan).not.toHaveBeenCalled();
    expect(dialog()!.textContent).toContain(messages.earlyAccess.dialog.simulation_access);
    expect(dialog()!.textContent).not.toContain('Start simulation');
  },
);

it.each(['dialog', 'band'])(
  'sends the request from the %s, and both say it arrived',
  async (from) => {
    await draw(false);
    await press('start');
    const place = from === 'band' ? container : dialog()!;
    await act(async () =>
      place.querySelector<HTMLElement>('[data-action="earlyAccess.ask"]')!.click(),
    );
    expect(requestEarlyAccess).toHaveBeenCalledExactlyOnceWith('b1', 'simulation_access');
    expect(plan).not.toHaveBeenCalled();
    for (const one of [container, dialog()!])
      expect(one.querySelector('[data-slot="early-access-asked"]')).not.toBeNull();
  },
);

it('keeps the plan dialog of a workspace that is read-only', async () => {
  await draw(true);
  await press('start');
  expect(plan).toHaveBeenCalledWith('Start simulation');
  expect(dialog()).toBeNull();
});

it('keeps the example apart from what the brand reads once it is open', async () => {
  const read = vi.fn<(brand: string) => Promise<string>>().mockResolvedValue('example');
  function Kept() {
    return <p>{useKeptRead('results', read, ['b1']).value ?? 'loading'}</p>;
  }
  await draw(false, true, <Kept />);
  expect(container.querySelector('p:last-child')!.textContent).toBe('example');
  read.mockReturnValue(new Promise(() => {}));
  await draw(false, false, <Kept />);
  expect(container.textContent).toBe('loading');
});

it('leaves an open area as it is', async () => {
  await draw(false, false);
  expect(container.textContent).not.toContain(messages.earlyAccess.band.title);
  await press('start');
  await press('file');
  expect(started).toHaveBeenCalledTimes(2);
});
