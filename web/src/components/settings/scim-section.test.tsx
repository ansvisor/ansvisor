import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../messages/en.json';
import { toast } from 'sonner';
import { UpgradeDialogContext } from '@/components/providers/upgrade-gate';
import type { ScimSettings } from '@/lib/actions/scim';

/**
 * Settings › Team & access › Provisioning (SCIM), #3483 part 5: company
 * sign-in first, then the endpoint and the token, shown once; Replace and
 * Revoke ask first. A read-only workspace makes no token. With a token,
 * part 7: the pushed groups, mapped to a team and role, and the sync log.
 */

const scim = vi.hoisted(() => ({
  createScimToken: vi.fn(),
  revokeScimToken: vi.fn(),
  getScimSettings: vi.fn(),
  getScimGroups: vi.fn(),
  getScimLog: vi.fn(),
  saveScimGroupMapping: vi.fn(),
  removeScimGroupMapping: vi.fn(),
}));
vi.mock('@/lib/actions/scim', () => scim);
// Google Workspace (#3701): not set up on this install unless a test says so.
const google = vi.hoisted(() => ({
  getGoogleWorkspaceSettings: vi.fn(async (): Promise<unknown> => null),
  connectGoogleWorkspace: vi.fn(),
  disconnectGoogleWorkspace: vi.fn(),
  getGoogleWorkspaceGroups: vi.fn(async () => ({ groups: [] })),
  pickGoogleGroup: vi.fn(),
  unpickGoogleGroup: vi.fn(),
  syncGoogleWorkspaceNow: vi.fn(),
}));
vi.mock('@/lib/actions/google-workspace', () => google);
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const { ScimSection } = await import('./scim-section');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const TOKEN = 'scim_9fK2xQ7mVt3LwB8nR4cY1hZ6pD0sJ5gE2aU7kN3qW8vXk7Qz';
const openUpgrade = vi.fn();
const onChanged = vi.fn();
const onOpenSso = vi.fn();
let container: HTMLDivElement;
let root: Root;

const settings = (over: Partial<ScimSettings> = {}): ScimSettings => ({
  allowed: true,
  ssoConnected: true,
  token: null,
  ...over,
});
const inUse = {
  lastFour: 'k7Qz',
  createdAt: '2026-12-21T10:00:00Z',
  createdByName: 'Elif Kaya',
  lastUsedAt: null,
};

beforeEach(() => {
  vi.clearAllMocks();
  scim.createScimToken.mockResolvedValue({ token: TOKEN, lastFour: 'k7Qz' });
  scim.revokeScimToken.mockResolvedValue({ ok: true });
  scim.getScimGroups.mockResolvedValue([]);
  scim.getScimLog.mockResolvedValue({ entries: [], problems: 0 });
  scim.saveScimGroupMapping.mockResolvedValue({ ok: true, changed: 2 });
  scim.removeScimGroupMapping.mockResolvedValue({ ok: true, changed: 1 });
  Object.defineProperty(navigator, 'clipboard', {
    value: { writeText: vi.fn(async () => {}) },
    configurable: true,
  });
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.body.replaceChildren();
});

async function render(
  value: ScimSettings,
  isLocked = false,
  onError?: (error: { code: string }) => void,
) {
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC" onError={onError}>
        <UpgradeDialogContext.Provider
          value={{ isLocked, reason: 'ended', adminName: null, openUpgrade }}
        >
          <ScimSection
            settings={value}
            onChanged={onChanged}
            onOpenSso={onOpenSso}
            teams={[{ id: 'team-1', name: 'Growth' }]}
            customRoles={[{ id: 'role-1', name: 'Writer', baseRole: 'analyst' }]}
          />
        </UpgradeDialogContext.Provider>
      </NextIntlClientProvider>,
    );
  });
}

const byText = (text: string) =>
  [...document.body.querySelectorAll<HTMLElement>('button')].find(
    (b) => b.textContent?.trim() === text,
  );
const click = (el: Element | undefined) =>
  act(async () => {
    (el as HTMLElement).click();
  });
const dialog = () => document.querySelector('[role="dialog"]');

describe('ScimSection', () => {
  it('asks for company sign-in first, with a way to it', async () => {
    await render(settings({ ssoConnected: false }));
    expect(container.querySelector('[data-slot="scim-steps"]')?.textContent).toContain(
      'Connect company sign-in first',
    );
    expect(container.querySelector('[data-slot="scim-connection"]')).toBeNull();
    await click(byText('Open Sign-in & security'));
    expect(onOpenSso).toHaveBeenCalled();
  });

  it('shows the endpoint, and the token once when it is made', async () => {
    await render(settings());
    expect(container.querySelector('[data-slot="scim-endpoint"]')?.textContent).toMatch(
      /\/api\/scim\/v2$/,
    );
    expect(container.textContent).toContain('Not set up');
    await click(byText('Create token'));
    expect(scim.createScimToken).toHaveBeenCalledTimes(1);
    expect(dialog()?.textContent).toContain('Your SCIM token');
    expect(dialog()?.textContent).toContain(TOKEN);
    await click(byText('Copy token'));
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith(TOKEN);
    expect(onChanged).toHaveBeenCalled();
    // Closed, it is gone from the page.
    await click(byText('Done'));
    expect(document.body.textContent).not.toContain(TOKEN);
  });

  it('shows the token in use by its last four only, and replaces it after asking', async () => {
    await render(settings({ token: inUse }));
    expect(container.querySelector('[data-slot="scim-token"]')?.textContent).toBe(
      'scim_••••••••k7Qz',
    );
    expect(container.textContent).toContain('Created Dec 21 by Elif Kaya');
    expect(container.textContent).toContain('No request yet');
    await click(byText('Replace'));
    expect(scim.createScimToken).not.toHaveBeenCalled();
    expect(dialog()?.textContent).toContain('The current token stops at once');
    await click([...dialog()!.querySelectorAll('button')].find((b) => b.textContent === 'Replace'));
    expect(scim.createScimToken).toHaveBeenCalledTimes(1);
    expect(dialog()?.textContent).toContain(TOKEN);
  });

  it('says when the token was last used, against the current time', async () => {
    const onError = vi.fn();
    const lastUsedAt = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString();
    await render(settings({ token: { ...inUse, lastUsedAt } }), false, onError);
    expect(container.textContent).toContain('Last request 2 hours ago');
    // Without an explicit `now`, next-intl reports ENVIRONMENT_FALLBACK on every render.
    expect(onError).not.toHaveBeenCalled();
  });

  it('revokes the token after asking', async () => {
    await render(settings({ token: inUse }));
    await click(byText('Revoke'));
    expect(scim.revokeScimToken).not.toHaveBeenCalled();
    await click([...dialog()!.querySelectorAll('button')].find((b) => b.textContent === 'Revoke'));
    expect(scim.revokeScimToken).toHaveBeenCalledTimes(1);
    expect(toast.success).toHaveBeenCalledWith('SCIM token revoked');
    expect(onChanged).toHaveBeenCalled();
  });

  it('says why a token wasn’t made', async () => {
    scim.createScimToken.mockResolvedValue({ error: 'x', code: 'no_sso' });
    await render(settings());
    await click(byText('Create token'));
    expect(toast.error).toHaveBeenCalledWith('Connect company sign-in first.');
    expect(dialog()).toBeNull();
  });

  it('opens the upgrade dialog instead of making a token while read-only; Revoke still works', async () => {
    await render(settings({ token: inUse }), true);
    await click(byText('Replace'));
    expect(openUpgrade).toHaveBeenCalledWith('Changing SCIM needs a plan');
    expect(dialog()).toBeNull();
    await click(byText('Revoke'));
    await click([...dialog()!.querySelectorAll('button')].find((b) => b.textContent === 'Revoke'));
    expect(scim.revokeScimToken).toHaveBeenCalled();
  });

  it('shows no groups or log before there is a token', async () => {
    await render(settings());
    expect(scim.getScimGroups).not.toHaveBeenCalled();
    expect(container.querySelector('[data-slot="scim-groups"]')).toBeNull();
    expect(container.querySelector('[data-slot="scim-log"]')).toBeNull();
  });

  it('lists the pushed groups and maps one with the next order', async () => {
    scim.getScimGroups.mockResolvedValue([
      {
        id: 'g-sales',
        displayName: 'Sales',
        members: 4,
        mapping: { teamId: 'team-1', role: 'analyst', customRoleId: 'role-1', priority: 1 },
      },
      { id: 'g-seo', displayName: 'SEO', members: 2, mapping: null },
    ]);
    await render(settings({ token: inUse }));
    const groups = container.querySelector('[data-slot="scim-groups"]')!;
    expect(groups.textContent).toContain('2 groups pushed');
    const sales = groups.querySelector('[data-group="g-sales"]')!.textContent;
    expect(sales).toContain('Growth');
    expect(sales).toContain('Writer');
    expect(groups.querySelector('[data-group="g-seo"]')!.textContent).toContain('Not used');

    await click(byText('Map'));
    expect(dialog()?.textContent).toContain('Map “SEO”');
    expect(document.querySelector('[data-slot="scim-mapping-summary"]')?.textContent).toBe(
      '2 people get Analyst and no team.',
    );
    await click(byText('Save'));
    expect(scim.saveScimGroupMapping).toHaveBeenCalledWith({
      groupId: 'g-seo',
      teamId: null,
      role: 'analyst',
      customRoleId: null,
      priority: 2,
    });
    expect(toast.success).toHaveBeenCalledWith('SEO mapped. Its people follow at once.');
  });

  it('asks once more before mapping a group to Admin', async () => {
    scim.getScimGroups.mockResolvedValue([
      {
        id: 'g-it',
        displayName: 'IT',
        members: 3,
        mapping: { teamId: null, role: 'admin', customRoleId: null, priority: 1 },
      },
    ]);
    await render(settings({ token: inUse }));
    await click(container.querySelector('[aria-label="Edit IT"]')!);
    await click(byText('Save'));
    expect(scim.saveScimGroupMapping).not.toHaveBeenCalled();
    expect(document.querySelector('[data-slot="scim-admin-confirm"]')?.textContent).toContain(
      'Make everyone in this group an Admin?',
    );
    await click(byText('Map to Admin'));
    expect(scim.saveScimGroupMapping).toHaveBeenCalledWith(
      expect.objectContaining({ groupId: 'g-it', role: 'admin', priority: 1 }),
    );
  });

  it('stops using a group', async () => {
    scim.getScimGroups.mockResolvedValue([
      {
        id: 'g-it',
        displayName: 'IT',
        members: 3,
        mapping: { teamId: null, role: 'manager', customRoleId: null, priority: 1 },
      },
    ]);
    await render(settings({ token: inUse }));
    await click(container.querySelector('[aria-label="Stop using IT"]')!);
    expect(scim.removeScimGroupMapping).toHaveBeenCalledWith('g-it');
    expect(toast.success).toHaveBeenCalledWith('IT no longer sets anyone’s team and role');
  });

  it('opens the upgrade dialog instead of mapping while read-only', async () => {
    scim.getScimGroups.mockResolvedValue([
      { id: 'g-seo', displayName: 'SEO', members: 2, mapping: null },
    ]);
    await render(settings({ token: inUse }), true);
    await click(byText('Map'));
    expect(openUpgrade).toHaveBeenCalledWith('Changing SCIM needs a plan');
    expect(dialog()).toBeNull();
  });

  it('shows the sync log, and only its problems on request', async () => {
    const at = new Date().toISOString();
    const line = {
      at,
      reason: null,
      count: null,
      lastFour: null,
      role: null,
      roleName: null,
      teamName: null,
    };
    scim.getScimLog.mockResolvedValue({
      problems: 1,
      entries: [
        {
          ...line,
          id: '1',
          event: 'access_changed',
          outcome: 'ok',
          who: 'Ana Lima',
          role: 'analyst',
          roleName: 'Writer',
          teamName: 'Growth',
        },
        {
          ...line,
          id: '2',
          event: 'user_skipped',
          outcome: 'skipped',
          reason: 'other_domain',
          who: 'x@other.example',
        },
        { ...line, id: '3', event: 'group_members_added', outcome: 'ok', who: 'SEO', count: 2 },
      ],
    });
    await render(settings({ token: inUse }));
    const log = () => container.querySelector('[data-slot="scim-log"]')!;
    const rows = () => [...log().querySelectorAll('tbody tr')].map((r) => r.textContent);
    expect(rows()).toHaveLength(3);
    expect(rows()[0]).toContain('Team and role set');
    expect(rows()[0]).toContain('Writer · Growth');
    expect(rows()[2]).toContain('2 people');
    await click(
      [...log().querySelectorAll('button')].find((b) => b.textContent?.startsWith('Problems')),
    );
    expect(rows()).toEqual([
      expect.stringContaining('E-mail outside your company sign-in domains'),
    ]);
  });

  describe('with Google Workspace set up on this install (#3701)', () => {
    const offered = (over: Record<string, unknown> = {}) => ({
      configured: true,
      serviceAccount: 'sync@ansvisor.iam.gserviceaccount.com',
      scimTokenInUse: false,
      connection: null,
      ...over,
    });

    it('asks where people come from, and opens the Google steps or the SCIM token', async () => {
      google.getGoogleWorkspaceSettings.mockResolvedValue(offered());
      await render(settings());
      expect(container.querySelector('[data-slot="provisioning-source"]')).not.toBeNull();
      expect(container.querySelector('[data-slot="scim-connection"]')).toBeNull();
      await click(byText('Connect'));
      expect(dialog()?.textContent).toContain('Connect Google Workspace');
      expect(dialog()?.textContent).toContain('sync@ansvisor.iam.gserviceaccount.com');
      await click(byText('Cancel'));
      await click(byText('Create token'));
      expect(container.querySelector('[data-slot="provisioning-source"]')).toBeNull();
      expect(container.querySelector('[data-slot="scim-connection"]')).not.toBeNull();
    });

    it('shows the token, not the choice, once a SCIM token is in use', async () => {
      google.getGoogleWorkspaceSettings.mockResolvedValue(offered({ scimTokenInUse: true }));
      await render(settings({ token: inUse }));
      expect(container.querySelector('[data-slot="provisioning-source"]')).toBeNull();
      expect(container.querySelector('[data-slot="scim-connection"]')).not.toBeNull();
    });

    it('shows the connected directory with its sync, and a sync in the log', async () => {
      const at = new Date().toISOString();
      google.getGoogleWorkspaceSettings.mockResolvedValue(
        offered({
          connection: {
            customerId: 'C01ab2cd3',
            status: 'ok',
            lastError: null,
            pendingRemovals: null,
            lastSyncAt: at,
            lastSuccessAt: at,
            connectedAt: at,
            connectedByName: 'Elif Kaya',
            people: 12,
          },
        }),
      );
      scim.getScimLog.mockResolvedValue({
        problems: 0,
        entries: [
          {
            id: '1',
            at,
            event: 'sync_finished',
            outcome: 'ok',
            who: null,
            reason: null,
            count: null,
            lastFour: null,
            role: null,
            roleName: null,
            teamName: null,
            sync: { added: 2, removed: 1, changed: 0, skipped: 0 },
          },
        ],
      });
      await render(settings());
      const card = container.querySelector('[data-slot="google-connection"]');
      expect(card?.textContent).toContain('C01ab2cd3');
      expect(card?.textContent).toContain('Elif Kaya');
      expect(card?.textContent).toContain('12');
      expect(container.querySelector('[data-slot="scim-log"]')?.textContent).toContain(
        '2 added · 1 removed · 0 changed',
      );
    });
  });
});
