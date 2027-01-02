import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it } from 'vitest';
import { MenuAccessProvider, useHiddenMenuSections, useMenuSections } from './menu-access-provider';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

/** The customer simulation as the menu and the lists of sections see it. */
async function seen(simulation?: boolean, hidden: string[] = [], onMenu = simulation) {
  const container = document.createElement('div');
  const root = createRoot(container);
  function Probe() {
    const hidden = useHiddenMenuSections().has('simulation');
    const listed = useMenuSections().includes('simulation');
    return <>{JSON.stringify({ hidden, listed })}</>;
  }
  await act(async () => {
    root.render(
      simulation === undefined ? (
        <Probe />
      ) : (
        <MenuAccessProvider
          hidden={hidden}
          canManageMenus={false}
          simulation={simulation}
          simulationOnMenu={onMenu}
        >
          <Probe />
        </MenuAccessProvider>
      ),
    );
  });
  const read = JSON.parse(container.textContent!);
  await act(async () => root.unmount());
  return read;
}

it('keeps Customer Simulation off every menu and list while it is off', async () => {
  expect(await seen()).toEqual({ hidden: true, listed: false });
  expect(await seen(false)).toEqual({ hidden: true, listed: false });
});

it('lists it once it is on, and lets a menu leave it out', async () => {
  expect(await seen(true)).toEqual({ hidden: false, listed: true });
  expect(await seen(true, ['simulation'])).toEqual({ hidden: true, listed: true });
});

it('lists it in early access too, while it is off', async () => {
  expect(await seen(false, [], true)).toEqual({ hidden: false, listed: true });
});
