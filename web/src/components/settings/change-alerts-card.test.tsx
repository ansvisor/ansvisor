import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../messages/en.json';
import { UpgradeDialogContext } from '@/components/providers/upgrade-gate';
import {
  DEFAULT_CHANGE_ALERTS,
  type BrandChangeAlerts,
  type ChangeAlertSettings,
} from '@/lib/change-alerts';

/**
 * Settings › Notifications, "Change alerts" (00691): each brand's switch,
 * thresholds, competitors and fewest answers, what the daily check found,
 * Reset to defaults and Save.
 */

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('sonner', () => ({ toast }));

const actions = vi.hoisted(() => ({
  canEdit: true,
  brands: [] as BrandChangeAlerts[],
  saved: [] as { brandId: string; settings: ChangeAlertSettings }[],
}));
vi.mock('@/lib/actions/change-alerts', () => ({
  getChangeAlerts: async () => ({ canEdit: actions.canEdit, brands: actions.brands }),
  saveChangeAlerts: async (input: { brandId: string; settings: ChangeAlertSettings }) => {
    actions.saved.push(input);
    return input.settings;
  },
}));

const { ChangeAlertsCard } = await import('./change-alerts-card');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

let container: HTMLDivElement;
let root: Root;
const openUpgrade = vi.fn();

beforeEach(() => {
  actions.canEdit = true;
  actions.saved = [];
  actions.brands = [
    {
      brandId: 'b1',
      brandName: 'Acme',
      competitorCount: 6,
      settings: {
        ...DEFAULT_CHANGE_ALERTS,
        thresholds: { ...DEFAULT_CHANGE_ALERTS.thresholds, citation_share: null },
      },
      lastCheckedDay: '2026-12-24',
      recentChanges: 3,
    },
    {
      brandId: 'b2',
      brandName: 'Beta',
      competitorCount: 0,
      settings: DEFAULT_CHANGE_ALERTS,
      lastCheckedDay: null,
      recentChanges: 0,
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
          <ChangeAlertsCard />
        </UpgradeDialogContext.Provider>
      </NextIntlClientProvider>,
    );
  });
}

const row = (brandId: string) => container.querySelector(`[data-brand="${brandId}"]`)!;
const rowButton = (brandId: string, text: string) =>
  [...row(brandId).querySelectorAll('button')].find((b) => b.textContent === text);
const metricInput = (brandId: string, metric: string) =>
  row(brandId).querySelector<HTMLInputElement>(`[data-metric="${metric}"] input`)!;
const answersInput = (brandId: string) =>
  container.querySelector<HTMLInputElement>(`#change-alerts-${brandId}-answers`)!;

async function type(field: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
  await act(async () => {
    setter.call(field, value);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

describe('ChangeAlertsCard', () => {
  it("shows each brand's thresholds and what the daily check found", async () => {
    await render();
    expect(container.textContent).toContain('Change alerts');
    expect(row('b1').textContent).toContain('6 competitors tracked');
    expect(metricInput('b1', 'visibility').value).toBe('10');
    expect(metricInput('b1', 'average_position').value).toBe('1');
    // An unticked metric keeps the default shown, greyed out.
    expect(metricInput('b1', 'citation_share').disabled).toBe(true);
    expect(answersInput('b1').value).toBe('30');
    expect(row('b1').textContent).toContain('3 changes in the last 7 days');
    expect(row('b2').textContent).toContain('from the next check');
    expect(row('b2').querySelector('[role="switch"]')?.getAttribute('aria-checked')).toBe('true');
  });

  it('saves the brand’s whole settings and says so', async () => {
    await render();
    await type(metricInput('b2', 'visibility'), '7.5');
    await type(answersInput('b2'), '50');
    await act(async () => rowButton('b2', 'Save')!.click());
    expect(actions.saved).toEqual([
      {
        brandId: 'b2',
        settings: {
          ...DEFAULT_CHANGE_ALERTS,
          thresholds: { ...DEFAULT_CHANGE_ALERTS.thresholds, visibility: 7.5 },
          minAnswers: 50,
        },
      },
    ]);
    expect(toast.success).toHaveBeenCalledWith('Change alerts saved for Beta');
  });

  it('turns a brand off, hiding its thresholds', async () => {
    await render();
    await act(async () => row('b2').querySelector<HTMLButtonElement>('[role="switch"]')!.click());
    expect(row('b2').textContent).toContain("isn't checked while change alerts are off");
    expect(row('b2').querySelector('[data-metric]')).toBeNull();
    await act(async () => rowButton('b2', 'Save')!.click());
    expect(actions.saved[0].settings.enabled).toBe(false);
  });

  it('puts the defaults back with Reset to defaults', async () => {
    await render();
    await type(metricInput('b1', 'visibility'), '40');
    await act(async () => rowButton('b1', 'Reset to defaults')!.click());
    expect(metricInput('b1', 'visibility').value).toBe('10');
    expect(metricInput('b1', 'citation_share').disabled).toBe(false);
    expect(actions.saved).toEqual([]);
  });

  it('refuses an invalid threshold, and saves nothing', async () => {
    await render();
    await type(metricInput('b1', 'average_position'), '25');
    await act(async () => rowButton('b1', 'Save')!.click());
    expect(actions.saved).toEqual([]);
    expect(row('b1').textContent).toContain('Enter a number above 0');
  });

  it('opens the upgrade dialog instead of saving on a read-only workspace', async () => {
    await render({ isLocked: true });
    await act(async () => rowButton('b1', 'Save')!.click());
    expect(actions.saved).toEqual([]);
    expect(openUpgrade).toHaveBeenCalled();
  });

  it('shows the settings without buttons to someone who cannot change them', async () => {
    actions.canEdit = false;
    await render();
    expect(rowButton('b1', 'Save')).toBeUndefined();
    expect(metricInput('b1', 'visibility').disabled).toBe(true);
  });
});
