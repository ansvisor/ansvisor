import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../messages/en.json';
import { UpgradeDialogContext } from '@/components/providers/upgrade-gate';
import type { VisibilityAlert } from '@/lib/visibility-alerts';

/**
 * Settings › Notifications, "Visibility score alerts" (00607): each brand's
 * line, what the daily check last found, and Save and Remove.
 */

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('sonner', () => ({ toast }));

const actions = vi.hoisted(() => ({
  alerts: [] as VisibilityAlert[],
  saved: [] as { brandId: string; threshold: number | null }[],
}));
vi.mock('@/lib/actions/visibility-alerts', () => ({
  getVisibilityAlerts: async () => ({ canEdit: true, alerts: actions.alerts }),
  saveVisibilityAlert: async (input: { brandId: string; threshold: number | null }) => {
    actions.saved.push(input);
    const row = actions.alerts.find((alert) => alert.brandId === input.brandId)!;
    return { ...row, threshold: input.threshold, alertedAt: null };
  },
}));

const { VisibilityAlertsCard } = await import('./visibility-alerts-card');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

let container: HTMLDivElement;
let root: Root;
const openUpgrade = vi.fn();

beforeEach(() => {
  actions.saved = [];
  actions.alerts = [
    {
      brandId: 'b1',
      brandName: 'Acme',
      threshold: 40,
      alertedAt: '2026-12-09T06:30:00Z',
      lastScore: 31.5,
      checkedAt: '2026-12-10T06:30:00Z',
    },
    {
      brandId: 'b2',
      brandName: 'Beta',
      threshold: null,
      alertedAt: null,
      lastScore: null,
      checkedAt: null,
    },
  ];
  openUpgrade.mockClear();
  toast.success.mockClear();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

async function render({ isLocked = false } = {}) {
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <UpgradeDialogContext.Provider
          value={{ isLocked, reason: 'ended', adminName: null, openUpgrade }}
        >
          <VisibilityAlertsCard />
        </UpgradeDialogContext.Provider>
      </NextIntlClientProvider>,
    );
  });
}

const row = (brandId: string) => container.querySelector(`[data-brand="${brandId}"]`)!;
const rowButton = (brandId: string, text: string) =>
  [...row(brandId).querySelectorAll('button')].find((b) => b.textContent === text);
const input = (brandId: string) =>
  container.querySelector<HTMLInputElement>(`#visibility-alert-${brandId}`)!;

async function type(brandId: string, value: string) {
  const field = input(brandId);
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
  await act(async () => {
    setter.call(field, value);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

describe('VisibilityAlertsCard', () => {
  it("shows each brand's line and what the daily check found", async () => {
    await render();
    expect(container.textContent).toContain('Visibility score alerts');
    expect(container.textContent).toContain('Admins and Managers');
    expect(input('b1').value).toBe('40');
    expect(row('b1').textContent).toContain('E-mail sent');
    expect(row('b1').textContent).toContain('stays below 40');
    expect(input('b2').value).toBe('');
    expect(row('b2').textContent).toContain('No alert set.');
    // Remove only where there's a line.
    expect(rowButton('b1', 'Remove')).toBeTruthy();
    expect(rowButton('b2', 'Remove')).toBeUndefined();
  });

  it('saves a new line and says so', async () => {
    await render();
    await type('b2', '35');
    await act(async () => rowButton('b2', 'Save')!.click());
    expect(actions.saved).toEqual([{ brandId: 'b2', threshold: 35 }]);
    expect(toast.success).toHaveBeenCalledWith('Alert line saved for Beta');
    expect(row('b2').textContent).toContain('Checked once a day');
  });

  it('removes a line', async () => {
    await render();
    await act(async () => rowButton('b1', 'Remove')!.click());
    expect(actions.saved).toEqual([{ brandId: 'b1', threshold: null }]);
    expect(toast.success).toHaveBeenCalledWith('Alert removed for Acme');
    expect(row('b1').textContent).toContain('No alert set.');
  });

  it('refuses a line outside 1 to 100, and saves nothing', async () => {
    await render();
    await type('b1', '150');
    await act(async () => rowButton('b1', 'Save')!.click());
    expect(actions.saved).toEqual([]);
    expect(row('b1').textContent).toContain('Enter a whole number from 1 to 100');
  });

  it('opens the upgrade dialog instead of saving on a read-only workspace', async () => {
    await render({ isLocked: true });
    await type('b2', '35');
    await act(async () => rowButton('b2', 'Save')!.click());
    expect(actions.saved).toEqual([]);
    expect(openUpgrade).toHaveBeenCalled();
  });
});
