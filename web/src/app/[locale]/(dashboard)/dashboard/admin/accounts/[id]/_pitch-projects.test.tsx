import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../../../../../messages/en.json';
import type { StaffPitch } from '@/lib/staff-pitches';

/**
 * The staff page's Pitch projects card (00677, mockup G): each pitch with its
 * state, what staff may still do, a confirmation before each action, and
 * nothing to do to a converted one.
 */

const actions = vi.hoisted(() => ({
  extendPitchProject: vi.fn(async () => ({ ok: true })),
  endPitchProject: vi.fn(async () => ({ ok: true })),
  deletePitchProject: vi.fn(async () => ({ ok: true })),
  refresh: vi.fn(),
}));
vi.mock('@/lib/actions/staff-pitch-projects', () => actions);
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('@/i18n/navigation', () => ({ useRouter: () => ({ refresh: actions.refresh }) }));

const { PitchProjectsCard } = await import('./_pitch-projects');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const ORG = '11111111-1111-4111-8111-111111111111';
const pitch = (over: Partial<StaffPitch> = {}): StaffPitch => ({
  id: 'p1',
  brandId: 'b1',
  brandName: 'Northwind',
  domain: 'northwind.example',
  startedAt: '2026-12-20T12:00:00Z',
  expiresAt: '2026-12-27T12:00:00Z',
  extendedAt: null,
  endedAt: null,
  endedBy: null,
  convertedAt: null,
  deletedAt: null,
  ...over,
});

let container: HTMLDivElement;
let root: Root;

function render(pitches: StaffPitch[]) {
  act(() =>
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <PitchProjectsCard accountId={ORG} pitches={pitches} />
      </NextIntlClientProvider>,
    ),
  );
}
const button = (action: string, scope: ParentNode = container) =>
  scope.querySelector<HTMLButtonElement>(`[data-action="staff-pitch.${action}"]`);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-23T12:00:00Z'));
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  for (const fn of Object.values(actions)) fn.mockClear();
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.body.innerHTML = '';
  vi.useRealTimers();
});

describe('PitchProjectsCard', () => {
  it('says when there are none', () => {
    render([]);
    expect(container.textContent).toContain('No pitch projects yet.');
  });

  it('offers a running pitch extend, end and delete, and extends after confirming', async () => {
    render([pitch()]);
    expect(container.textContent).toContain('Running');
    expect(button('extend')?.textContent).toBe('Extend +7 days');
    expect(button('end')).not.toBeNull();
    expect(button('delete')).not.toBeNull();
    act(() => button('extend')?.click());
    const dialog = document.querySelector('[data-slot="staff-pitch-dialog"]')!;
    expect(dialog.textContent).toContain('Extend Northwind?');
    await act(async () => button('confirm', dialog)?.click());
    expect(actions.extendPitchProject).toHaveBeenCalledWith(ORG, 'p1');
    expect(actions.refresh).toHaveBeenCalled();
  });

  it('shows an ended pitch’s deletion day, with no End now', () => {
    render([
      pitch({
        endedAt: '2026-12-21T12:00:00Z',
        expiresAt: '2026-12-21T12:00:00Z',
        extendedAt: '2026-12-15T00:00:00Z',
      }),
    ]);
    expect(container.textContent).toContain('Ended');
    expect(container.textContent).toContain('Extended once');
    expect(container.textContent).toMatch(/Deleted Jan 4, 2027/);
    expect(button('end')).toBeNull();
    expect(button('extend')).toBeNull();
    expect(button('delete')).not.toBeNull();
  });

  it('offers nothing for a converted pitch', () => {
    render([pitch({ convertedAt: '2026-12-22T12:00:00Z' })]);
    expect(container.textContent).toContain('Converted');
    expect(container.querySelector('[data-action^="staff-pitch."]')).toBeNull();
  });
});
