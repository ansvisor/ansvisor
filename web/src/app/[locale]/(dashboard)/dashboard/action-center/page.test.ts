import { describe, expect, it, vi } from 'vitest';

/** /dashboard/action-center opens the tab actionCenterLanding picks. */

vi.mock('next/navigation', () => ({
  redirect: (url: string) => {
    throw new Error(`NEXT_REDIRECT ${url}`);
  },
}));
const landing = vi.hoisted(() => ({ to: '/dashboard/action-center/today' }));
vi.mock('@/lib/playbooks/landing', () => ({ actionCenterLanding: async () => landing.to }));

const { default: ActionCenterPage } = await import('./page');

describe('the Action Center’s own address', () => {
  it('opens the tab picked for the brand on screen', async () => {
    await expect(ActionCenterPage()).rejects.toThrow(
      'NEXT_REDIRECT /dashboard/action-center/today',
    );
    landing.to = '/dashboard/action-center/playbook';
    await expect(ActionCenterPage()).rejects.toThrow(
      'NEXT_REDIRECT /dashboard/action-center/playbook',
    );
  });
});
