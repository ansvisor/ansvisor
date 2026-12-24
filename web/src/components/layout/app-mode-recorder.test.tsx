import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Open Ansvisor in › Last used (00572): the mode the person moves into, Chat
 * or Workspace, is kept on them as it changes, and only then.
 */

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const nav = vi.hoisted(() => ({ pathname: '/dashboard/insights' }));
vi.mock('@/i18n/navigation', () => ({ usePathname: () => nav.pathname }));
const prefs = vi.hoisted(() => ({ saveLastMode: vi.fn() }));
vi.mock('@/lib/actions/chat-prefs', () => prefs);
// Saved at once here; in the browser after the page's own reads.
vi.mock('@/lib/when-idle', () => ({
  whenIdle: (run: () => void) => {
    run();
    return () => {};
  },
}));

const { AppModeRecorder } = await import('./app-mode-recorder');

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  prefs.saveLastMode.mockReset().mockResolvedValue({ ok: true });
  nav.pathname = '/dashboard/insights';
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

async function visit(pathname: string, lastMode: 'chat' | 'workspace' | null = null) {
  nav.pathname = pathname;
  await act(async () => root.render(<AppModeRecorder lastMode={lastMode} />));
}

describe('AppModeRecorder', () => {
  it('keeps a change of mode, once per change', async () => {
    await visit('/dashboard/insights', 'chat');
    expect(prefs.saveLastMode).toHaveBeenLastCalledWith('workspace');
    await visit('/dashboard/prompts/tracked', 'chat');
    await visit('/dashboard/chat', 'chat');
    await visit('/dashboard/chat/c1', 'chat');
    expect(prefs.saveLastMode.mock.calls).toEqual([['workspace'], ['chat']]);
  });

  it('writes nothing for the mode already kept, nor on Settings', async () => {
    await visit('/dashboard/chat', 'chat');
    await visit('/dashboard/settings/appearance', 'chat');
    await visit('/dashboard/chat/c2', 'chat');
    expect(prefs.saveLastMode).not.toHaveBeenCalled();
  });

  it('tries again on the next change when a save fails', async () => {
    prefs.saveLastMode.mockResolvedValueOnce({ ok: false });
    await visit('/dashboard/chat', 'workspace');
    await visit('/dashboard/insights', 'workspace');
    await visit('/dashboard/chat', 'workspace');
    expect(prefs.saveLastMode.mock.calls).toEqual([['chat'], ['chat']]);
  });
});
