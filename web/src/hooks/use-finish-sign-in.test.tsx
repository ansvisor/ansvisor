import { act, useLayoutEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useFinishSignIn } from './use-finish-sign-in';

/**
 * Finishing a sign-in that runs in a window of its own: a window that reads
 * as closed may be open still, and one the checks missed is finished when
 * the card opens again or the person comes back to the tab.
 */

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const KEY = 'aeo:test-sign-in:b1';
const check = vi.fn();
const onConnected = vi.fn();
let hook: ReturnType<typeof useFinishSignIn>;
let root: Root;

function Card({ storageKey = KEY }: { storageKey?: string | null }) {
  const signIn = useFinishSignIn({ storageKey, check, onConnected });
  useLayoutEffect(() => {
    hook = signIn;
  });
  return null;
}
const render = (storageKey?: string | null) =>
  act(async () => root.render(<Card storageKey={storageKey} />));
const pass = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
const popup = { closed: false, close: vi.fn() };
const watch = () => {
  let outcome: Promise<string>;
  act(() => {
    hook.remember('acct-1');
    outcome = hook.watch('acct-1', popup as unknown as Window);
  });
  return outcome!;
};

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  check.mockReset().mockResolvedValue('pending');
  onConnected.mockReset();
  popup.closed = false;
  popup.close.mockReset();
  root = createRoot(document.createElement('div'));
});
afterEach(() => {
  act(() => root.unmount());
  vi.useRealTimers();
});

describe('useFinishSignIn', () => {
  it('goes on checking after the window reads as closed, with the button given back', async () => {
    await render();
    const outcome = watch();
    popup.closed = true;
    await pass(3000);
    expect(hook.waiting).toBe(false);
    check.mockResolvedValue('connected');
    await pass(3000);
    expect(await outcome).toBe('connected');
    expect(onConnected).toHaveBeenCalledOnce();
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  it('gives up after two minutes, and finishes it when the card opens again', async () => {
    await render();
    const outcome = watch();
    expect(hook.waiting).toBe(true);
    await pass(121_000);
    expect(await outcome).toBe('unfinished');
    expect(hook.waiting).toBe(false);

    act(() => root.unmount());
    root = createRoot(document.createElement('div'));
    check.mockResolvedValue('connected');
    await render();
    expect(check).toHaveBeenLastCalledWith('acct-1');
    expect(onConnected).toHaveBeenCalledOnce();
  });

  it('finishes it when the person comes back to the tab', async () => {
    await render();
    act(() => hook.remember('acct-1'));
    check.mockResolvedValue('connected');
    await act(async () => void window.dispatchEvent(new Event('focus')));
    expect(onConnected).toHaveBeenCalledOnce();
  });

  it('asks no more about one that is gone, forgotten or older than half an hour', async () => {
    check.mockResolvedValue('gone');
    await render();
    act(() => hook.remember('acct-1'));
    await act(async () => void window.dispatchEvent(new Event('focus')));
    expect(localStorage.getItem(KEY)).toBeNull();

    act(() => hook.remember('acct-1'));
    act(() => hook.forget());
    act(() => hook.remember('acct-2'));
    await pass(31 * 60_000);
    check.mockClear();
    await act(async () => void window.dispatchEvent(new Event('focus')));
    expect(check).not.toHaveBeenCalled();
    expect(onConnected).not.toHaveBeenCalled();
  });

  it("stops with another brand's card, and does nothing without a brand", async () => {
    await render();
    const outcome = watch();
    await render(null);
    check.mockResolvedValue('connected');
    await pass(3000);
    expect(await outcome).toBe('stopped');
    expect(onConnected).not.toHaveBeenCalled();
    // Left for that brand's card.
    expect(localStorage.getItem(KEY)).toContain('acct-1');
  });
});
