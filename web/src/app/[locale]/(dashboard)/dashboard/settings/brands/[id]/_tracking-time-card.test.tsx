import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../../../../../messages/en.json';
import { UpgradeDialogContext } from '@/components/providers/upgrade-gate';
import type { Brand } from '@/types';

/**
 * Brand settings › General › Daily tracking time (00627): the brand's time
 * zone, saved as it changes by Admins and Managers, on the cloud only.
 */

const plan = vi.hoisted(() => ({ isCloud: true }));
vi.mock('@/components/providers/plan-provider', () => ({ usePlanContext: () => plan }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('sonner', () => ({ toast }));
const updateBrand = vi.hoisted(() => vi.fn());
vi.mock('@/lib/actions/brand', () => ({ updateBrand }));
const role = vi.hoisted(() => ({ canManage: true }));
vi.mock('@/hooks/use-user-role', () => ({ useUserRole: () => role }));
// The picker itself is tested on its own (time-zone-picker): a stand-in shows
// what it was given and picks a zone, or Not set, with a click.
vi.mock('@/components/settings/time-zone-picker', () => ({
  TimeZonePicker: (props: {
    value: string | null;
    automaticLabel: string | null;
    disabled?: boolean;
    onChange: (zone: string | null) => void;
  }) => (
    <div>
      <span data-testid="picked">{props.value ?? props.automaticLabel}</span>
      <button
        data-testid="pick-ny"
        disabled={props.disabled}
        onClick={() => props.onChange('America/New_York')}
      />
      <button
        data-testid="pick-not-set"
        disabled={props.disabled}
        onClick={() => props.onChange(null)}
      />
    </div>
  ),
}));
const onUpdate = vi.hoisted(() => vi.fn());

const { TrackingTimeCard } = await import('./_tracking-time-card');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const brand = {
  id: 'brand-1',
  name: 'Northwind',
  trackingTimeZone: 'Europe/Istanbul',
} as unknown as Brand;

let container: HTMLDivElement;
let root: Root;
const openUpgrade = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  plan.isCloud = true;
  role.canManage = true;
  updateBrand.mockResolvedValue({});
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

async function render(shown: Brand = brand, isLocked = false) {
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <UpgradeDialogContext.Provider
          value={{ isLocked, reason: 'ended', adminName: null, openUpgrade }}
        >
          <TrackingTimeCard brand={shown} onUpdate={onUpdate} />
        </UpgradeDialogContext.Provider>
      </NextIntlClientProvider>,
    );
  });
}

const picked = () => container.querySelector('[data-testid="picked"]')?.textContent;
const click = async (id: string) => {
  await act(async () => {
    container.querySelector<HTMLButtonElement>(`[data-testid="${id}"]`)!.click();
  });
};

describe('TrackingTimeCard', () => {
  it('says when the brand is tracked, in its zone', async () => {
    await render();
    expect(container.textContent).toContain('Daily tracking time');
    expect(container.textContent).toContain(
      'Ansvisor tracks Northwind once a night, at about 3:00 AM in this time zone',
    );
    expect(picked()).toBe('Europe/Istanbul');
  });

  it('shows Not set for a brand still in the 02:00 UTC batch', async () => {
    await render({ ...brand, trackingTimeZone: null } as Brand);
    expect(picked()).toBe('Not set (2:00 AM UTC)');
  });

  it('saves a picked zone and tells the page', async () => {
    await render();
    await click('pick-ny');
    expect(updateBrand).toHaveBeenCalledWith('brand-1', { trackingTimeZone: 'America/New_York' });
    expect(onUpdate).toHaveBeenCalledWith({ trackingTimeZone: 'America/New_York' });
    expect(toast.success).toHaveBeenCalledWith('Daily tracking time saved');
    expect(picked()).toBe('America/New_York');
  });

  it('saves Not set as null', async () => {
    await render();
    await click('pick-not-set');
    expect(updateBrand).toHaveBeenCalledWith('brand-1', { trackingTimeZone: null });
  });

  it('puts the zone back when the save fails', async () => {
    updateBrand.mockRejectedValue(new Error('boom'));
    await render();
    await click('pick-ny');
    expect(picked()).toBe('Europe/Istanbul');
    expect(onUpdate).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalled();
  });

  it('lets only Admins and Managers change it', async () => {
    role.canManage = false;
    await render();
    expect(container.querySelector<HTMLButtonElement>('[data-testid="pick-ny"]')!.disabled).toBe(
      true,
    );
    expect(container.textContent).toContain('Only admins and managers can change this setting.');
  });

  it('opens the upgrade dialog in a read-only workspace instead of saving', async () => {
    await render(brand, true);
    await click('pick-ny');
    expect(updateBrand).not.toHaveBeenCalled();
    expect(openUpgrade).toHaveBeenCalledWith('Changing the daily tracking time needs a plan');
  });

  it('is not shown on a self-hosted install, where every brand runs in one daily cron', async () => {
    plan.isCloud = false;
    await render();
    expect(container.innerHTML).toBe('');
  });
});
