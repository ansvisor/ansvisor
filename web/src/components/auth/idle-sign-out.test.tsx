import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../messages/en.json';
import { IDLE_LAST_ACTIVE_KEY, IDLE_SIGNED_OUT_KEY } from '@/lib/idle-sign-out';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const auth = vi.hoisted(() => ({ signOut: vi.fn(async () => ({ error: null })) }));
vi.mock('@/lib/supabase/client', () => ({ createClient: () => ({ auth }) }));
vi.mock('next/navigation', () => ({ usePathname: () => '/dashboard/prompts' }));

const { IdleSignOut } = await import('./idle-sign-out');

const MIN = 60_000;
const START = new Date('2026-12-23T10:00:00Z').getTime();
const assign = vi.fn();

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.useFakeTimers({ now: START });
  vi.clearAllMocks();
  localStorage.clear();
  vi.stubGlobal('location', { pathname: '/dashboard/prompts', search: '?brand=1', assign });
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

async function mount(minutes = 30, signedInAt: number | null = START - MIN) {
  await act(async () =>
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <IdleSignOut minutes={minutes} signedInAt={signedInAt} />
      </NextIntlClientProvider>,
    ),
  );
}
const advance = (ms: number) => act(async () => vi.advanceTimersByTime(ms));
const dialog = () => document.querySelector('[role="alertdialog"]');
const button = (text: string) =>
  [...document.querySelectorAll('button')].find((b) => b.textContent === text)!;
/** Another tab writing to localStorage: the browser sends this tab a storage event. */
function otherTab(key: string, value: string) {
  localStorage.setItem(key, value);
  window.dispatchEvent(new StorageEvent('storage', { key, newValue: value }));
}

describe('IdleSignOut', () => {
  it('warns a minute before the limit, as an alert dialog focused on Stay signed in', async () => {
    await mount();
    await advance(29 * MIN - 1000);
    expect(dialog()).toBeNull();
    await advance(1000);
    const warning = dialog()!;
    expect(warning).not.toBeNull();
    expect(warning.getAttribute('aria-labelledby')).toBeTruthy();
    expect(warning.getAttribute('aria-describedby')).toBeTruthy();
    expect(warning.textContent).toContain('Are you still there?');
    expect(warning.textContent).toContain('1:00');
    await advance(8000);
    expect(dialog()!.textContent).toContain('0:52');
    expect(document.activeElement?.textContent).toBe('Stay signed in');
  });

  it('signs out at the limit, to the sign-in page with the note and the page to come back to', async () => {
    await mount();
    await advance(30 * MIN);
    expect(auth.signOut).toHaveBeenCalledWith({ scope: 'local' });
    expect(assign).toHaveBeenCalledWith(
      '/sign-in?signed_out=idle&next=%2Fdashboard%2Fprompts%3Fbrand%3D1',
    );
    expect(localStorage.getItem(IDLE_SIGNED_OUT_KEY)).not.toBeNull();
  });

  it('starts over on activity, and keeps the warning until Stay signed in', async () => {
    await mount();
    await advance(20 * MIN);
    await act(async () => window.dispatchEvent(new KeyboardEvent('keydown')));
    await advance(20 * MIN);
    expect(dialog()).toBeNull();
    await advance(9 * MIN);
    expect(dialog()).not.toBeNull();
    // Moving the mouse to the button doesn't close it by itself.
    await act(async () => window.dispatchEvent(new MouseEvent('pointermove')));
    await advance(1000);
    expect(dialog()).not.toBeNull();
    await act(async () => button('Stay signed in').click());
    expect(dialog()).toBeNull();
    await advance(28 * MIN);
    expect(auth.signOut).not.toHaveBeenCalled();
  });

  it('keeps every tab open while one is used, and closes their warnings', async () => {
    await mount();
    await advance(29.5 * MIN);
    expect(dialog()).not.toBeNull();
    await act(async () => otherTab(IDLE_LAST_ACTIVE_KEY, String(Date.now())));
    expect(dialog()).toBeNull();
    await advance(10 * MIN);
    expect(auth.signOut).not.toHaveBeenCalled();
  });

  it('follows another tab that signed out', async () => {
    await mount();
    await act(async () => otherTab(IDLE_SIGNED_OUT_KEY, String(Date.now())));
    expect(assign).toHaveBeenCalledWith(expect.stringMatching(/^\/sign-in\?signed_out=idle/));
  });

  it('signs out at once when the browser comes back past the limit', async () => {
    localStorage.setItem(IDLE_LAST_ACTIVE_KEY, String(START - 45 * MIN));
    await mount(30, START - 60 * MIN);
    expect(auth.signOut).toHaveBeenCalled();
  });

  it('ignores a time left by an earlier session', async () => {
    localStorage.setItem(IDLE_LAST_ACTIVE_KEY, String(START - 45 * MIN));
    await mount(30, START - MIN);
    await advance(1000);
    expect(auth.signOut).not.toHaveBeenCalled();
    expect(dialog()).toBeNull();
  });
});
