import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useBrandStore } from '@/stores/use-brand-store';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const push = vi.hoisted(() => vi.fn());
vi.mock('@/i18n/navigation', () => ({ useRouter: () => ({ push }) }));
const viewer = vi.hoisted(() => ({ canManage: true }));
vi.mock('@/hooks/use-user-role', () => ({ useUserRole: () => viewer }));
const reads = vi.hoisted(() => ({ getTrackingWindow: vi.fn() }));
vi.mock('@/lib/visibility-reads', () => reads);
vi.mock('@/lib/analytics', () => ({ track: vi.fn() }));

const { useStartGuide } = await import('./use-start-guide');

let host: HTMLDivElement;
let root: Root;
function Start() {
  const { start } = useStartGuide();
  return <button onClick={() => void start('test')}>go</button>;
}
beforeEach(() => {
  push.mockReset();
  viewer.canManage = true;
  reads.getTrackingWindow.mockReset();
  useBrandStore.setState({ activeBrandId: 'b1' });
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});
async function go() {
  await act(async () => root.render(<Start />));
  await act(async () => host.querySelector('button')!.click());
}

it('starts at picking prompts while the brand has no answers', async () => {
  reads.getTrackingWindow.mockResolvedValue({ lastRunAt: null, activeRun: null });
  await go();
  expect(push).toHaveBeenCalledWith('/dashboard/prompts/suggestions');
});

it('starts at the results once it has them, and for someone who only reads', async () => {
  reads.getTrackingWindow.mockResolvedValue({ lastRunAt: '2026-12-27T00:00:00Z' });
  await go();
  expect(push).toHaveBeenCalledWith('/dashboard/prompts/tracked');
  push.mockReset();
  reads.getTrackingWindow.mockClear();
  viewer.canManage = false;
  await go();
  expect(push).toHaveBeenCalledWith('/dashboard/prompts/tracked');
  expect(reads.getTrackingWindow).not.toHaveBeenCalled();
});
