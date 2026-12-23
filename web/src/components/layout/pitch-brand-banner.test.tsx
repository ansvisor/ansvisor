import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../messages/en.json';
import { RoleProvider, type TeamRole } from '@/components/providers/role-provider';

/**
 * Pitch projects (00677): the band while a pitch is on screen. Running, its
 * days left and the day tracking stops; ended, the day it is deleted. Admins
 * and Managers get Convert to brand, whose dialog shows Now and After and
 * stays off without room; nothing for an ordinary brand, nor beside the
 * read-only band.
 */

type TestBrand = {
  id: string;
  name: string;
  isActive: boolean;
  isDemo: boolean;
  pitchExpiresAt?: string | null;
};
const brands = vi.hoisted(() => ({
  loaded: true,
  activeBrandId: 'b1',
  brands: [] as TestBrand[],
  updateBrand: vi.fn(),
}));
vi.mock('@/stores/use-brand-store', () => ({
  useBrandStore: (selector: (state: typeof brands) => unknown) => selector(brands),
}));
const state = vi.hoisted(() => ({
  upgrade: null as { isLocked: boolean; isDemo: boolean } | null,
  conversion: null as unknown,
  convert: vi.fn(async () => ({ ok: true })),
  refresh: vi.fn(),
}));
vi.mock('@/components/providers/upgrade-gate', () => ({
  useUpgradeDialog: () => state.upgrade,
}));
vi.mock('@/lib/actions/pitch-projects', () => ({
  getPitchConversion: vi.fn(async () => state.conversion),
  convertPitchProject: state.convert,
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
  useRouter: () => ({ refresh: state.refresh }),
}));

const { PitchBrandBanner } = await import('./pitch-brand-banner');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

let container: HTMLDivElement;
let root: Root;

function render(role: TeamRole = 'admin') {
  act(() => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <RoleProvider role={role}>
          <PitchBrandBanner />
        </RoleProvider>
      </NextIntlClientProvider>,
    );
  });
}

const band = () => container.querySelector('[data-slot="pitch-brand-band"]');
const convertButton = () =>
  container.querySelector<HTMLButtonElement>('[data-action="pitch-band.convert"]');
const dialog = () => document.querySelector('[data-slot="convert-pitch-dialog"]');
const flush = () => act(async () => {});

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-23T10:00:00Z'));
  state.upgrade = null;
  state.conversion = {
    brands: { used: 6, max: 10 },
    locations: { used: 640, max: 1000 },
    prompts: 25,
  };
  state.convert.mockClear();
  brands.brands = [
    {
      id: 'b1',
      name: 'Northwind Bikes',
      isActive: true,
      isDemo: false,
      pitchExpiresAt: '2026-12-28T10:00:00Z',
    },
  ];
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.body.innerHTML = '';
  vi.useRealTimers();
});

describe('PitchBrandBanner', () => {
  it('says the days left and when tracking stops, with Convert for an Admin', () => {
    render();
    expect(band()?.textContent).toContain(
      "Pitch project for Northwind Bikes · 5 days left. It doesn't use your plan's brands or prompts; tracking stops on December 28.",
    );
    expect(convertButton()).not.toBeNull();
    // Share with prospect: its ready report, with the share dialog open.
    expect(container.querySelector('[data-action="pitch-band.share"]')?.getAttribute('href')).toBe(
      '/dashboard/reports?make=pitch&brand=b1',
    );
  });

  it('says an ended pitch’s deletion day', () => {
    brands.brands[0] = {
      ...brands.brands[0],
      isActive: false,
      pitchExpiresAt: '2026-12-20T10:00:00Z',
    };
    render();
    expect(band()?.getAttribute('data-ended')).toBe('true');
    expect(band()?.textContent).toContain('ended on December 20');
    expect(band()?.textContent).toContain('deleted on January 3');
  });

  it('tells an Analyst who can convert it, with no button', () => {
    render('analyst');
    expect(convertButton()).toBeNull();
    expect(container.querySelector('[data-action="pitch-band.share"]')).toBeNull();
    expect(band()?.textContent).toContain('An Admin or Manager can convert it to a brand.');
  });

  it('shows nothing for an ordinary brand or beside the read-only band', () => {
    brands.brands[0] = { ...brands.brands[0], pitchExpiresAt: null };
    render();
    expect(band()).toBeNull();
    brands.brands[0] = { ...brands.brands[0], pitchExpiresAt: '2026-12-28T10:00:00Z' };
    state.upgrade = { isLocked: true, isDemo: false };
    render();
    expect(band()).toBeNull();
  });

  it('converts after showing Now and After', async () => {
    render();
    act(() => convertButton()?.click());
    await flush();
    expect(dialog()?.textContent).toContain('6 of 10');
    expect(dialog()?.textContent).toContain('7 of 10');
    expect(dialog()?.textContent).toContain('665 of 1,000');
    const confirm = document.querySelector<HTMLButtonElement>('[data-action="pitch.convert"]');
    expect(confirm?.disabled).toBe(false);
    act(() => confirm?.click());
    await flush();
    expect(state.convert).toHaveBeenCalledWith('b1');
    expect(brands.updateBrand).toHaveBeenCalledWith('b1', { pitchExpiresAt: null });
  });

  it('keeps Convert off and says why when the plan’s brands are full', async () => {
    state.conversion = {
      brands: { used: 10, max: 10 },
      locations: { used: 640, max: 1000 },
      prompts: 25,
    };
    render();
    act(() => convertButton()?.click());
    await flush();
    expect(dialog()?.textContent).toContain("Your plan's 10 brands are in use.");
    expect(
      document.querySelector<HTMLButtonElement>('[data-action="pitch.convert"]')?.disabled,
    ).toBe(true);
  });
});
