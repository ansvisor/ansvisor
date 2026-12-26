import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../messages/en.json';
import { toast } from 'sonner';
import { UpgradeDialogContext } from '@/components/providers/upgrade-gate';

/**
 * Settings › Team on a read-only workspace (plan not active): Invite, a
 * role, Resend and Edit brands open the upgrade dialog instead, and change
 * nothing. Remove and Revoke still work: they end access. On an active plan
 * all work. An admin chooses the brands each person sees (BRAND-ACCESS
 * §3.2) on a plan with more than one brand.
 */

const team = vi.hoisted(() => ({
  listMembers: vi.fn(),
  listInvitations: vi.fn(),
  getTeamInfo: vi.fn(),
  updateMemberRole: vi.fn(),
  removeMember: vi.fn(),
  revokeInvitation: vi.fn(),
  resendInvitation: vi.fn(),
  inviteMember: vi.fn(),
  listShareableBrands: vi.fn(),
  setMemberBrands: vi.fn(),
}));
vi.mock('@/lib/actions/team', () => team);
// Company sign-in (00639): its tab shows only when the plan has it.
const ssoSettings = vi.hoisted(() => ({
  getSsoSettings: vi.fn(async (): Promise<unknown> => null),
  saveSsoSettings: vi.fn(async () => ({ ok: true })),
}));
vi.mock('@/lib/actions/sso-settings', () => ssoSettings);
// The IP allowlist (00684): in the same tab, for the same Admins.
const ipAllowlist = vi.hoisted(() => ({
  getIpAllowlistSettings: vi.fn(async (): Promise<unknown> => null),
  addIpRule: vi.fn(async () => ({ ok: true })),
  removeIpRule: vi.fn(async () => ({ ok: true })),
  enableIpAllowlist: vi.fn(async () => ({ ok: true })),
  disableIpAllowlist: vi.fn(async () => ({ ok: true })),
}));
vi.mock('@/lib/actions/ip-allowlist', () => ipAllowlist);
// Sign-out after inactivity (00678): in the same tab, for every Admin.
const idleSettings = vi.hoisted(() => ({
  getIdleSignOutSettings: vi.fn(async (): Promise<unknown> => null),
  saveIdleSignOut: vi.fn(async () => ({ ok: true })),
}));
vi.mock('@/lib/actions/idle-sign-out', () => idleSettings);
// Provisioning (SCIM, 00674): its tab shows on the same plans.
const scimSettings = vi.hoisted(() => ({
  getScimSettings: vi.fn(async (): Promise<unknown> => null),
  createScimToken: vi.fn(),
  revokeScimToken: vi.fn(),
}));
vi.mock('@/lib/actions/scim', () => scimSettings);
// Google Workspace provisioning (#3701) lives in the same tab.
vi.mock('@/lib/actions/google-workspace', () => ({
  getGoogleWorkspaceSettings: vi.fn(async () => null),
}));
// The roles read Team, roles & access's one table adds (owner, 2026-11-09),
// and the roles' facts the Roles & permissions tab and the plan line read.
const access = vi.hoisted(() => ({ listRoleMembers: vi.fn(), getChatAccess: vi.fn() }));
vi.mock('@/lib/actions/chat-access', () => access);
// Roles & permissions and Requests have tests of their own (chat-access.test.tsx).
vi.mock('@/components/chat-access/roles-access-section', () => ({
  MemberBrandsCell: ({ brands }: { brands: { scope: string } }) => <>{brands.scope}</>,
  RolesPanel: ({ access, onChanged }: { access: { role: string }; onChanged: () => void }) => (
    <button type="button" data-mock="RolesPanel" data-role={access.role} onClick={onChanged}>
      RolesPanel
    </button>
  ),
}));
vi.mock('@/components/chat-access/requests-section', () => ({
  RequestsSection: ({ version }: { version: number }) => (
    <div data-mock="RequestsSection" data-version={version} />
  ),
}));
vi.mock('@/lib/actions/chat-access-requests', () => ({ requestAccess: vi.fn() }));
// Custom roles (00670): the workspace's, on Roles & permissions and in the role picker.
const customRoles = vi.hoisted(() => ({
  listCustomRoles: vi.fn(),
  createCustomRole: vi.fn(),
  updateCustomRole: vi.fn(),
  deleteCustomRole: vi.fn(),
}));
vi.mock('@/lib/actions/custom-roles', () => customRoles);
// Teams (00670, 00672): the Teams tab and Members' Team column.
const teams = vi.hoisted(() => ({
  listTeams: vi.fn(),
  createTeam: vi.fn(),
  updateTeam: vi.fn(),
  deleteTeam: vi.fn(),
  setMemberTeam: vi.fn(),
}));
vi.mock('@/lib/actions/teams', () => teams);
// The month's AI usage, for the teams' shares used (00673).
const aiUsage = vi.hoisted(() => ({ usage: null as Record<string, unknown> | null }));
vi.mock('@/components/providers/ai-usage-provider', () => ({
  useAiUsage: () => ({ usage: aiUsage.usage, refresh: () => {} }),
}));
const planContext = vi.hoisted(() => ({ isCloud: false }));
vi.mock('@/components/providers/plan-provider', () => ({ usePlanContext: () => planContext }));
vi.mock('@/i18n/navigation', () => ({
  useRouter: () => ({ push: vi.fn() }),
  Link: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const { TeamSection } = await import('./team-section');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

let container: HTMLDivElement;
let root: Root;
const openUpgrade = vi.fn();

const ME = {
  userId: 'u1',
  email: 'ada@acme.test',
  fullName: 'Ada Admin',
  avatarUrl: null,
  role: 'admin',
  createdAt: '2026-01-01',
  isCurrentUser: true,
  brandAccess: { scope: 'all', brandIds: [] as string[] },
};
const BOB = { ...ME, userId: 'u2', email: 'bob@acme.test', fullName: 'Bob', role: 'analyst' };
BOB.isCurrentUser = false;
const INVITE = {
  id: 'i1',
  email: 'cal@acme.test',
  role: 'analyst',
  status: 'pending',
  invitedBy: 'u1',
  expiresAt: '2099-01-01T00:00:00Z',
  createdAt: '2026-10-01',
  acceptedAt: null,
  brandAccess: { scope: 'selected', brandIds: ['b1', 'b2'] },
};
const BRANDS = [
  { id: 'b1', name: 'Acme' },
  { id: 'b2', name: 'Globex' },
];

beforeEach(() => {
  vi.clearAllMocks();
  planContext.isCloud = false;
  window.history.replaceState(null, '', '/dashboard/settings/roles-access');
  access.getChatAccess.mockResolvedValue({ ok: true, access: { role: 'admin', plan: null } });
  team.listMembers.mockResolvedValue([ME, BOB]);
  team.listInvitations.mockResolvedValue([INVITE]);
  team.getTeamInfo.mockResolvedValue({
    memberCount: 2,
    pendingCount: 1,
    seatsUsed: 3,
    maxTeamMembers: 5,
    canInvite: true,
    planName: 'Growth',
    multiBrand: true,
  });
  team.listShareableBrands.mockResolvedValue(BRANDS);
  team.setMemberBrands.mockResolvedValue({ brandAccess: { scope: 'selected', brandIds: ['b2'] } });
  team.removeMember.mockResolvedValue(undefined);
  team.revokeInvitation.mockResolvedValue(undefined);
  customRoles.listCustomRoles.mockResolvedValue({ roles: [], available: false, canManage: true });
  teams.listTeams.mockResolvedValue({ teams: [], available: false, canManage: true });
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.body.replaceChildren();
});

async function render(isLocked: boolean, withChatAccess = false, pendingRequests = 0) {
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <UpgradeDialogContext.Provider
          value={{ isLocked, reason: 'ended', adminName: null, openUpgrade }}
        >
          <TeamSection withChatAccess={withChatAccess} pendingRequests={pendingRequests} />
        </UpgradeDialogContext.Provider>
      </NextIntlClientProvider>,
    );
  });
}

const byText = (text: string) =>
  [...document.body.querySelectorAll<HTMLElement>('button, [role="menuitem"]')].find(
    (b) => b.textContent?.trim() === text,
  );
const byLabel = (label: string) =>
  document.body.querySelector<HTMLElement>(`button[aria-label="${label}"]`)!;
const click = (el: Element | undefined) =>
  act(async () => {
    (el as HTMLElement).click();
  });
const dialog = () => document.querySelector('[role="dialog"]');

describe('TeamSection on a read-only workspace', () => {
  it('invites and resends nothing: each opens the upgrade dialog', async () => {
    await render(true);
    await click(byText('Invite member'));
    expect(openUpgrade).toHaveBeenLastCalledWith('Inviting members needs a plan');
    expect(dialog()).toBeNull();

    await click(byLabel('Invitation actions'));
    await click(byText('Resend invite'));
    expect(openUpgrade).toHaveBeenLastCalledWith('Resending invitations needs a plan');

    expect(openUpgrade).toHaveBeenCalledTimes(2);
    expect(team.inviteMember).not.toHaveBeenCalled();
    expect(team.resendInvitation).not.toHaveBeenCalled();
  });

  it('still removes a member and revokes an invitation: they end access', async () => {
    await render(true);
    await click(byLabel('Remove team member'));
    expect(dialog()?.textContent).toContain('Remove');
    await click(byText('Remove member'));
    expect(team.removeMember).toHaveBeenCalledWith('u2');

    await click(byLabel('Invitation actions'));
    await click(byText('Revoke'));
    expect(team.revokeInvitation).toHaveBeenCalledWith('i1');
    expect(openUpgrade).not.toHaveBeenCalled();
  });

  it('changes no role: picking one opens the upgrade dialog', async () => {
    await render(true);
    await click(container.querySelector('[role="combobox"]')!);
    const manager = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find(
      (o) => o.textContent === 'Manager',
    )!;
    await act(async () => {
      manager.dispatchEvent(new MouseEvent('mousemove', { bubbles: true }));
    });
    await click(manager);
    expect(openUpgrade).toHaveBeenCalledExactlyOnceWith('Changing roles needs a plan');
    expect(team.updateMemberRole).not.toHaveBeenCalled();
  });

  it("shows a new invitation's link outside session replays", async () => {
    team.inviteMember.mockResolvedValue({
      inviteLink: 'https://app.ansvisor.test/en/invite/tok_123',
      emailSent: false,
    });
    await render(false);
    await click(byText('Invite member'));
    const email = document.querySelector<HTMLInputElement>('#invite-email')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(
        email,
        'cal@acme.test',
      );
      email.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await click(byText('Send invitation'));

    expect(team.inviteMember).toHaveBeenCalledWith('cal@acme.test', 'analyst', {
      scope: 'all',
      brandIds: [],
    });
    const link = [...document.querySelectorAll<HTMLInputElement>('input')].find(
      (i) => i.value === 'https://app.ansvisor.test/en/invite/tok_123',
    );
    expect(link?.classList.contains('ph-no-capture')).toBe(true);
  });

  it('opens Invite and asks before removing on an active plan', async () => {
    await render(false);
    await click(byText('Invite member'));
    expect(dialog()?.textContent).toContain('Invite');
    await act(async () => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });

    await click(byLabel('Remove team member'));
    await click(byText('Remove member'));
    expect(team.removeMember).toHaveBeenCalledWith('u2');
    expect(openUpgrade).not.toHaveBeenCalled();
  });
});

const radio = (name: string) =>
  [...document.querySelectorAll<HTMLElement>('[role="radio"]')].find((r) =>
    r.textContent?.startsWith(name),
  );
const checkbox = (brand: string) =>
  [...document.querySelectorAll<HTMLElement>('label')]
    .find((l) => l.textContent === brand)
    ?.querySelector<HTMLElement>('[role="checkbox"]') ?? undefined;

async function typeEmail(value: string) {
  const email = document.querySelector<HTMLInputElement>('#invite-email')!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(email, value);
    email.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

describe('TeamSection: brands each person sees', () => {
  it('invites to Selected brands: at least one brand, kept by the invitation', async () => {
    team.inviteMember.mockResolvedValue({ inviteLink: 'https://x.test/i/t', emailSent: true });
    await render(false);
    await click(byText('Invite member'));
    expect(radio('All brands')?.getAttribute('aria-checked')).toBe('true');
    await typeEmail('cal@acme.test');

    await click(radio('Selected brands'));
    expect(dialog()?.textContent).toContain('Pick at least one brand.');
    expect(byText('Send invitation')?.hasAttribute('disabled')).toBe(true);

    await click(checkbox('Globex'));
    expect(dialog()?.textContent).toContain('1 brand picked.');
    await click(byText('Send invitation'));
    expect(team.inviteMember).toHaveBeenCalledWith('cal@acme.test', 'analyst', {
      scope: 'selected',
      brandIds: ['b2'],
    });
  });

  it('shows each person’s brands to an admin, and the invitation’s', async () => {
    await render(false);
    expect(container.textContent).toContain('2 brands');
    expect(byLabel('Edit brands for Bob')?.textContent).toBe('All brands');
    // An admin's own row: All brands, nothing to edit.
    expect(document.querySelector('button[aria-label="Edit brands for Ada Admin"]')).toBeNull();
  });

  it('edits a person’s brands in a dialog, saved in one go', async () => {
    await render(false);
    await click(byLabel('Edit brands for Bob'));
    expect(dialog()?.textContent).toContain('Choose which brands Bob sees.');
    await click(radio('Selected brands'));
    expect(byText('Save')?.hasAttribute('disabled')).toBe(true);
    await click(checkbox('Globex'));
    await click(byText('Save'));
    expect(team.setMemberBrands).toHaveBeenCalledWith('u2', {
      scope: 'selected',
      brandIds: ['b2'],
    });
    expect(team.listMembers).toHaveBeenCalledTimes(2);
  });

  it('opens the upgrade dialog instead of Edit brands on a read-only workspace', async () => {
    await render(true);
    await click(byLabel('Edit brands for Bob'));
    expect(openUpgrade).toHaveBeenCalledExactlyOnceWith('Changing roles needs a plan');
    expect(dialog()).toBeNull();
    expect(team.setMemberBrands).not.toHaveBeenCalled();
  });

  it('asks nothing about brands on a one-brand plan', async () => {
    team.getTeamInfo.mockResolvedValue({
      memberCount: 2,
      pendingCount: 1,
      seatsUsed: 3,
      maxTeamMembers: 5,
      canInvite: true,
      planName: 'Starter',
      multiBrand: false,
    });
    await render(false);
    expect(team.listShareableBrands).not.toHaveBeenCalled();
    expect(document.querySelector('button[aria-label="Edit brands for Bob"]')).toBeNull();
    await click(byText('Invite member'));
    expect(radio('All brands')).toBeUndefined();
  });
});

/** Team, roles & access (owner, 2026-11-09): the members in one table, with the roles' columns. */
describe('TeamSection in Team, roles & access', () => {
  beforeEach(() => {
    access.listRoleMembers.mockResolvedValue({
      ok: true,
      members: [
        {
          userId: 'u1',
          name: 'Ada Admin',
          email: 'ada@acme.test',
          role: 'admin',
          lastActiveAt: null,
          isYou: true,
          brands: { scope: 'all', names: null },
        },
        {
          userId: 'u2',
          name: 'Bob',
          email: 'bob@acme.test',
          role: 'analyst',
          lastActiveAt: null,
          isYou: false,
          brands: { scope: 'all', names: null },
        },
      ],
    });
  });

  it('lists each member once, in a table with Through Chat and Last active', async () => {
    await render(false, true);
    await act(async () => undefined);
    const heads = [...document.querySelectorAll('thead th')].map((th) => th.textContent);
    expect(heads).toEqual([
      'Member',
      'Role',
      'Brands',
      'Through Chat',
      'Last active',
      'Remove team member',
    ]);
    const rows = [...document.querySelectorAll('tbody tr')];
    expect(rows).toHaveLength(2);
    expect(rows[1].textContent).toContain('Bob');
    // Through Chat in short, the full words on hover or focus.
    const through = rows[1].querySelector('[data-slot="hover-detail"]')!;
    expect(through.textContent).toBe('Read-only');
    expect(through.getAttribute('aria-description')).toBe('Read-only composer · asks an Admin');
    expect(rows[0].querySelector('[data-slot="hover-detail"]')?.textContent).toBe('Everything');
    expect(rows[1].textContent).toContain('Not yet');
    expect(access.listRoleMembers).toHaveBeenCalled();
  });

  it("keeps Team's controls in the row: an Admin changes Bob's role, his brands, or removes him", async () => {
    await render(false, true);
    await act(async () => undefined);
    const bob = [...document.querySelectorAll('tbody tr')][1];
    expect(bob.querySelector('[aria-label="Role"]')).not.toBeNull();
    expect(bob.querySelector('[aria-label="Remove team member"]')).not.toBeNull();
    // Your own row: no role picker and no Remove.
    const me = [...document.querySelectorAll('tbody tr')][0];
    expect(me.querySelector('[aria-label="Remove team member"]')).toBeNull();
    await click(byLabel('Remove team member'));
    expect(dialog()?.textContent).toContain('Bob');
  });

  it('leaves Last active as "–" when the roles read fails', async () => {
    access.listRoleMembers.mockResolvedValue({ ok: false, failure: 'error' });
    await render(false, true);
    await act(async () => undefined);
    const bob = [...document.querySelectorAll('tbody tr')][1];
    expect(bob.querySelectorAll('td')[4].textContent).toBe('–');
  });

  it('keeps Team alone without the roles read: no tabs, no Chat columns', async () => {
    await render(false);
    const heads = [...document.querySelectorAll('thead th')].map((th) => th.textContent);
    expect(heads).toEqual(['Member', 'Role', 'Brands', 'Remove team member']);
    expect(document.querySelector('[role="tablist"]')).toBeNull();
    expect(container.querySelector('h2')?.textContent).toBe('Team');
    expect(access.listRoleMembers).not.toHaveBeenCalled();
    expect(access.getChatAccess).not.toHaveBeenCalled();
  });
});

/** Team & access as tabs (the redesign): Members, Roles & permissions and Requests. */
describe('TeamSection: Team & access tabs', () => {
  beforeEach(() => {
    access.listRoleMembers.mockResolvedValue({ ok: true, members: [] });
  });
  const tab = (name: string) =>
    [...container.querySelectorAll<HTMLElement>('[role="tab"]')].find((t) =>
      t.textContent?.startsWith(name),
    );

  it('heads the page with its title and Invite member, the members first', async () => {
    await render(false, true, 2);
    expect(container.querySelector('h2')?.textContent).toBe('Team & access');
    expect(container.textContent).toContain("Who's here and what each role can do.");
    // Invite member, a word button in the header, outside the tabs.
    const invite = byText('Invite member')!;
    expect(invite.closest('[role="tabpanel"]')).toBeNull();
    expect([...container.querySelectorAll('[role="tab"]')].map((t) => t.textContent)).toEqual([
      'Members2',
      'Roles & permissions',
      // On a plan without teams too, with the plan's lock.
      'Teams',
      'Requests2',
    ]);
    expect(tab('Members')?.getAttribute('aria-selected')).toBe('true');
    expect(container.querySelector('[data-slot="team-members"]')).not.toBeNull();
  });

  it('counts no requests while none wait', async () => {
    await render(false, true, 0);
    expect(tab('Requests')?.textContent).toBe('Requests');
  });

  it('shows the roles in their tab from the roles read, and keeps the tab in the address', async () => {
    await render(false, true);
    await click(tab('Roles & permissions'));
    const panel = container.querySelector('[data-mock="RolesPanel"]')!;
    expect(panel.getAttribute('data-role')).toBe('admin');
    expect(container.querySelector('[data-slot="team-members"]')).toBeNull();
    expect(new URLSearchParams(window.location.search).get('view')).toBe('roles');
    // A switch saved: the roles are read again.
    expect(access.getChatAccess).toHaveBeenCalledTimes(1);
    await click(panel);
    expect(access.getChatAccess).toHaveBeenCalledTimes(2);

    await click(tab('Requests'));
    expect(container.querySelector('[data-mock="RequestsSection"]')).not.toBeNull();
    expect(new URLSearchParams(window.location.search).get('view')).toBe('requests');
  });

  it('opens the tab the address names', async () => {
    window.history.replaceState(null, '', '/dashboard/settings/roles-access?view=requests');
    await render(false, true);
    expect(tab('Requests')?.getAttribute('aria-selected')).toBe('true');
    expect(container.querySelector('[data-mock="RequestsSection"]')).not.toBeNull();
  });

  it('says the roles could not be read in their tab, and reads them again on Retry', async () => {
    access.getChatAccess.mockResolvedValueOnce({ ok: false, failure: 'failed' });
    await render(false, true);
    await click(tab('Roles & permissions'));
    expect(container.textContent).toContain("Couldn't load Roles & access");
    await click(byText('Retry'));
    expect(container.querySelector('[data-mock="RolesPanel"]')).not.toBeNull();
  });
});

describe('TeamSection: the members table', () => {
  beforeEach(() => {
    access.listRoleMembers.mockResolvedValue({ ok: true, members: [] });
  });
  const rowOf = (id: string) => container.querySelector<HTMLElement>(`[data-member="${id}"]`)!;

  it("gives an Admin a compact role picker with the role's dot on everyone else's row", async () => {
    await render(false, true);
    const picker = rowOf('u2').querySelector('[aria-label="Role"]')!;
    expect(picker.textContent).toContain('Analyst');
    expect(picker.querySelector('[data-role-dot="analyst"]')).not.toBeNull();
    // Their own row: the role with its dot, nothing to pick.
    expect(rowOf('u1').querySelector('[aria-label="Role"]')).toBeNull();
    expect(rowOf('u1').querySelector('[data-slot="member-role"]')?.textContent).toBe('Admin');
    expect(rowOf('u1').querySelector('[data-role-dot="admin"]')).not.toBeNull();
  });

  it('shows Remove on hover or focus of the row, never on your own', async () => {
    await render(false, true);
    const remove = rowOf('u2').querySelector('[data-slot="remove-member"]')!;
    expect(remove.getAttribute('aria-label')).toBe('Remove team member');
    // Hidden until the row is hovered or focused; always on a touch screen.
    for (const name of [
      'opacity-0',
      'group-hover/row:opacity-100',
      'group-focus-within/row:opacity-100',
      'focus-visible:opacity-100',
      'pointer-coarse:opacity-100',
    ]) {
      expect(remove.className).toContain(name);
    }
    expect(rowOf('u2').className).toContain('group/row');
    expect(rowOf('u1').querySelector('[data-slot="remove-member"]')).toBeNull();
  });

  it('lets no one but an Admin change a role or remove anyone', async () => {
    team.listMembers.mockResolvedValue([
      { ...ME, role: 'analyst' },
      { ...BOB, role: 'manager' },
    ]);
    await render(false, true);
    expect(container.querySelector('[aria-label="Role"]')).toBeNull();
    expect(container.querySelector('[data-slot="remove-member"]')).toBeNull();
    expect(rowOf('u2').querySelector('[data-slot="member-role"]')?.textContent).toBe('Manager');
    expect(byText('Invite member')).toBeUndefined();
  });

  it('says the seats used and the plan, its inclusions behind an (i), and Compare plans', async () => {
    planContext.isCloud = true;
    team.getTeamInfo.mockResolvedValue({
      memberCount: 2,
      pendingCount: 1,
      seatsUsed: 3,
      maxTeamMembers: -1,
      canInvite: true,
      planName: 'Enterprise',
      multiBrand: true,
    });
    access.getChatAccess.mockResolvedValue({
      ok: true,
      access: {
        role: 'admin',
        plan: {
          planId: 'enterprise',
          planName: 'Enterprise',
          priceMonthly: null,
          isTrial: false,
          chips: [
            { key: 'platforms', count: 6, locked: null },
            { key: 'fullAuto', locked: null },
          ],
          next: null,
        },
      },
    });
    await render(false, true);
    const strip = container.querySelector('[data-slot="team-members"]')!;
    expect(strip.textContent).toContain('3 seats used');
    expect(strip.textContent).toContain('Unlimited seats on Enterprise · Custom contract');
    const tip = strip.querySelector('[aria-label="What your plan includes"]')!;
    expect(document.getElementById(tip.getAttribute('aria-describedby')!)?.textContent).toBe(
      'Your plan includes 6 AI platforms · Full auto.',
    );
    expect(strip.querySelector('a[href="/dashboard/settings/billing"]')?.textContent).toBe(
      'Compare plans',
    );
  });

  it('counts seats against the plan’s, and lets someone else ask an Admin for the next plan', async () => {
    team.listMembers.mockResolvedValue([{ ...ME, role: 'analyst' }, BOB]);
    access.getChatAccess.mockResolvedValue({
      ok: true,
      access: {
        role: 'analyst',
        plan: {
          planId: 'growth',
          planName: 'Growth',
          priceMonthly: 249,
          isTrial: false,
          chips: [{ key: 'platforms', count: 2, locked: null }],
          next: {
            planId: 'enterprise',
            planName: 'Enterprise',
            priceMonthly: null,
            priceDiff: null,
            afterTrial: false,
            benefits: [{ key: 'contract' }],
          },
        },
      },
    });
    await render(false, true);
    const strip = container.querySelector('[data-slot="team-members"]')!;
    expect(strip.textContent).toContain('3 of 5 seats used');
    expect(strip.textContent).toContain('Growth plan · $249/mo');
    expect(
      [...strip.querySelectorAll('button')].some((b) => b.textContent === 'Ask your Admin'),
    ).toBe(true);
    // Off the cloud, no plans to compare.
    expect(strip.querySelector('a[href="/dashboard/settings/billing"]')).toBeNull();
  });

  it('keeps the pending invitations, their explanation behind an (i)', async () => {
    await render(false, true);
    expect(container.textContent).toContain('Pending invitations');
    expect(container.textContent).toContain('cal@acme.test');
    expect(container.querySelector('[aria-label="About pending invitations"]')).not.toBeNull();
    expect(byLabel('Invitation actions')).not.toBeNull();
  });
});

describe('TeamSection: refusals in the person’s language (LOC-008)', () => {
  const translated = {
    ...messages,
    settings: {
      ...messages.settings,
      teamErrors: { ...messages.settings.teamErrors, already_invited: 'Déjà invité.' },
    },
    apiFailure: { ...messages.apiFailure, subscription: 'Lecture seule.' },
  };

  async function renderIn(over: typeof messages) {
    await act(async () => {
      root.render(
        <NextIntlClientProvider locale="fr" messages={over} timeZone="UTC">
          <UpgradeDialogContext.Provider
            value={{ isLocked: false, reason: 'ended', adminName: null, openUpgrade }}
          >
            <TeamSection />
          </UpgradeDialogContext.Provider>
        </NextIntlClientProvider>,
      );
    });
  }

  async function invite() {
    await click(byText('Invite member'));
    await typeEmail('cal@acme.test');
    await click(byText('Send invitation'));
  }

  it("says the invite action's coded refusal from the UI's messages, not the server's English", async () => {
    team.inviteMember.mockResolvedValue({
      error: 'A pending invitation already exists for this email',
      code: 'already_invited',
    });
    await renderIn(translated);
    await invite();
    expect(toast.error).toHaveBeenCalledWith('Déjà invité.');
  });

  it('keeps the server’s sentence for a refusal without a code', async () => {
    team.inviteMember.mockResolvedValue({ error: 'Something new' });
    await renderIn(translated);
    await invite();
    expect(toast.error).toHaveBeenCalledWith('Something new');
  });

  it("says a server action's masked refusal by its digest, else the page's own words", async () => {
    const masked = (digest: string) =>
      Object.assign(new Error('An error occurred in the Server Components render.'), { digest });
    team.inviteMember.mockRejectedValueOnce(masked('subscription_inactive'));
    await renderIn(translated);
    await invite();
    expect(toast.error).toHaveBeenLastCalledWith('Lecture seule.');

    team.inviteMember.mockRejectedValueOnce(masked('1234567'));
    await click(byText('Send invitation'));
    expect(toast.error).toHaveBeenLastCalledWith(messages.settings.team_invitationSendFailed);
  });
});

describe('TeamSection: company sign-in (00639)', () => {
  const SSO = {
    allowed: true,
    connected: true,
    domains: ['acme.test'],
    enforce: false,
    defaultRole: 'analyst',
    brandScope: 'all',
    brandIds: [],
    brands: [{ id: 'b1', name: 'Acme' }],
  };

  it('shows Sign-in & security to an Admin of a plan with it, and saves Only company sign-in', async () => {
    ssoSettings.getSsoSettings.mockResolvedValue(SSO);
    await render(false, true);
    const tab = [...document.querySelectorAll<HTMLElement>('[role="tab"]')].find(
      (el) => el.textContent === 'Sign-in & security',
    )!;
    await act(async () => {
      tab.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
      tab.click();
    });
    expect(document.body.textContent).toContain('Connected for acme.test.');
    const toggle = document.querySelector<HTMLElement>('[role="switch"]')!;
    expect(toggle.getAttribute('aria-checked')).toBe('false');
    await click(toggle);
    await click(byText('Save'));
    expect(ssoSettings.saveSsoSettings).toHaveBeenCalledWith({
      enforce: true,
      defaultRole: 'analyst',
      brandScope: 'all',
      brandIds: [],
    });
  });

  it('has no tab without the plan', async () => {
    ssoSettings.getSsoSettings.mockResolvedValue({ ...SSO, allowed: false });
    await render(false, true);
    const tabs = [...document.querySelectorAll('[role="tab"]')].map((el) => el.textContent);
    expect(tabs.some((text) => text?.includes('security'))).toBe(false);
  });

  it('shows the tab for sign-out after inactivity alone, locked without the plan', async () => {
    ssoSettings.getSsoSettings.mockResolvedValue({ ...SSO, allowed: false });
    idleSettings.getIdleSignOutSettings.mockResolvedValueOnce({ allowed: false, minutes: null });
    window.history.replaceState(null, '', '/dashboard/settings/roles-access?view=sso');
    await render(false, true);
    const tabs = [...document.querySelectorAll('[role="tab"]')].map((el) => el.textContent);
    expect(tabs).toContain('Sign-in & security');
    expect(document.querySelector('[data-slot="idle-sign-out"]')?.textContent).toContain(
      'On Enterprise and agency plans',
    );
    expect(document.body.textContent).not.toContain('Only company sign-in');
    window.history.replaceState(null, '', '/');
  });

  it('shows the tab for the IP allowlist alone, on a plan with it', async () => {
    ipAllowlist.getIpAllowlistSettings.mockResolvedValue({
      allowed: true,
      enabled: false,
      rules: [],
      yourIp: '203.0.113.7',
      yourRange: null,
      refusedLast7Days: 0,
    });
    try {
      await render(false, true);
      const tab = [...document.querySelectorAll<HTMLElement>('[role="tab"]')].find(
        (el) => el.textContent === 'Sign-in & security',
      )!;
      await act(async () => {
        tab.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
        tab.click();
      });
      expect(document.body.textContent).toContain('Allowed IP addresses');
      expect(document.body.textContent).toContain('203.0.113.7');
    } finally {
      ipAllowlist.getIpAllowlistSettings.mockResolvedValue(null);
    }
  });
});

describe('TeamSection: provisioning (SCIM, 00674)', () => {
  const tabs = () => [...document.querySelectorAll<HTMLElement>('[role="tab"]')];

  it('shows Provisioning (SCIM) to an Admin of a plan with it, opening on ?view=scim', async () => {
    scimSettings.getScimSettings.mockResolvedValue({
      allowed: true,
      ssoConnected: true,
      token: null,
    });
    window.history.replaceState(null, '', '/dashboard/settings/roles-access?view=scim');
    await render(false, true);
    expect(tabs().some((el) => el.textContent === 'Provisioning (SCIM)')).toBe(true);
    expect(document.querySelector('[data-slot="scim-connection"]')).not.toBeNull();
  });

  it('has no tab without the plan, and opens Members instead', async () => {
    scimSettings.getScimSettings.mockResolvedValue({
      allowed: false,
      ssoConnected: false,
      token: null,
    });
    window.history.replaceState(null, '', '/dashboard/settings/roles-access?view=scim');
    await render(false, true);
    expect(tabs().some((el) => el.textContent?.includes('SCIM'))).toBe(false);
    expect(document.querySelector('[data-slot="scim"]')).toBeNull();
  });
});

describe('TeamSection: custom roles (00670)', () => {
  const EDITOR = {
    id: 'r1',
    name: 'Content editor',
    description: 'Writes and publishes',
    baseRole: 'manager',
    permissions: ['view', 'daily', 'publish'],
    members: 1,
  };
  beforeEach(() => {
    access.listRoleMembers.mockResolvedValue({ ok: true, members: [] });
    customRoles.listCustomRoles.mockResolvedValue({
      roles: [EDITOR],
      available: true,
      canManage: true,
    });
  });
  const tab = (name: string) =>
    [...container.querySelectorAll<HTMLElement>('[role="tab"]')].find((t) =>
      t.textContent?.startsWith(name),
    );
  const permission = (name: string) => {
    const label = [...document.querySelectorAll<HTMLLabelElement>('label')].find(
      (l) => l.textContent === name,
    );
    return label ? document.getElementById(label.htmlFor)! : undefined;
  };

  it('shows the roles as cards with their base and holders, above the roles table', async () => {
    await render(false, true);
    await click(tab('Roles & permissions'));
    const card = container.querySelector('[data-slot="custom-role-card"]')!;
    expect(card.textContent).toContain('Content editor');
    expect(card.textContent).toContain('Based on Manager · 1 member');
    expect(card.querySelector('[data-role-dot="manager"]')).not.toBeNull();
    expect(container.querySelector('[data-mock="RolesPanel"]')).not.toBeNull();
  });

  it('makes a role from the permissions picked, view always on', async () => {
    customRoles.createCustomRole.mockResolvedValue({ role: { ...EDITOR, id: 'r2' } });
    await render(false, true);
    await click(tab('Roles & permissions'));
    await click(byText('New role'));
    const name = document.querySelector<HTMLInputElement>('#custom-role-name')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(
        name,
        'Publisher',
      );
      name.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(permission('See dashboards, prompts, citations and reports')).toHaveProperty(
      'disabled',
      true,
    );
    await click(permission('Publish and send external email'));
    await click(byText('Create role'));
    expect(customRoles.createCustomRole).toHaveBeenCalledWith({
      name: 'Publisher',
      description: '',
      baseRole: 'manager',
      permissions: ['view', 'daily', 'publish'],
    });
    expect(customRoles.listCustomRoles).toHaveBeenCalledTimes(2);
  });

  it('shows the plan’s lock instead, with no cards, on a plan without them', async () => {
    customRoles.listCustomRoles.mockResolvedValue({ roles: [], available: false, canManage: true });
    await render(false, true);
    await click(tab('Roles & permissions'));
    expect(container.querySelector('[data-slot="custom-roles-locked"]')?.textContent).toContain(
      'Custom roles come with Enterprise and agency plans.',
    );
    expect(byText('New role')).toBeUndefined();
  });

  it('names the custom role a member holds, in the picker and to everyone else', async () => {
    team.listMembers.mockResolvedValue([ME, { ...BOB, role: 'manager', customRoleId: 'r1' }]);
    await render(false, true);
    const picker = container
      .querySelector('[data-member="u2"]')!
      .querySelector('[aria-label="Role"]')!;
    expect(picker.textContent).toContain('Content editor');
  });
});

describe('TeamSection: teams (00670, 00672)', () => {
  const EMEA = {
    id: 't1',
    name: 'EMEA',
    brands: { scope: 'selected', brandIds: ['b1'] },
    memberIds: ['u2'],
    aiSharePct: null as number | null,
  };
  beforeEach(() => {
    aiUsage.usage = null;
    access.listRoleMembers.mockResolvedValue({ ok: true, members: [] });
    teams.listTeams.mockResolvedValue({ teams: [EMEA], available: true, canManage: true });
  });
  const tab = (name: string) =>
    [...container.querySelectorAll<HTMLElement>('[role="tab"]')].find((t) =>
      t.textContent?.startsWith(name),
    );

  it('lists the teams with their people and brands, and everyone without one', async () => {
    await render(false, true);
    expect(tab('Teams')?.textContent).toBe('Teams1');
    await click(tab('Teams'));
    const row = container.querySelector('[data-team="t1"]')!;
    expect(row.textContent).toContain('EMEA');
    expect(row.textContent).toContain('1 brand');
    expect(container.querySelector('[data-slot="teams"]')?.textContent).toContain(
      'People without a team1Their own brands',
    );
  });

  it('shows each member’s team in Members, an Admin’s picker for it', async () => {
    await render(false, true);
    const picker = container
      .querySelector('[data-member="u2"]')!
      .querySelector('[aria-label="Bob’s team"]');
    expect(picker?.textContent).toContain('EMEA');
  });

  it('makes a team with the brands picked', async () => {
    teams.createTeam.mockResolvedValue({
      team: { id: 't2', name: 'SEO', brands: { scope: 'all', brandIds: [] }, memberIds: [] },
    });
    await render(false, true);
    await click(tab('Teams'));
    await click(byText('New team'));
    const name = document.querySelector<HTMLInputElement>('#team-name')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(name, 'SEO');
      name.dispatchEvent(new Event('input', { bubbles: true }));
    });
    // Selected brands with none picked: nothing to save yet.
    expect(byText('Create team')).toHaveProperty('disabled', true);
    await click(
      [...document.querySelectorAll<HTMLElement>('[role="radio"]')].find((r) =>
        r.textContent?.startsWith('All brands'),
      ),
    );
    await click(byText('Create team'));
    expect(teams.createTeam).toHaveBeenCalledWith({
      name: 'SEO',
      brands: { scope: 'all', brandIds: [] },
      aiSharePct: null,
    });
    expect(teams.setMemberTeam).not.toHaveBeenCalled();
    expect(teams.listTeams).toHaveBeenCalledTimes(2);
  });

  it('opens the upgrade dialog for New team on a read-only workspace', async () => {
    await render(true, true);
    await click(tab('Teams'));
    await click(byText('New team'));
    expect(openUpgrade).toHaveBeenLastCalledWith('Changing teams needs a plan');
    expect(dialog()).toBeNull();
  });

  it('shows the plan’s lock, and no Team column, on a plan without teams', async () => {
    teams.listTeams.mockResolvedValue({ teams: [], available: false, canManage: true });
    await render(false, true);
    expect(container.querySelector('[aria-label="Bob’s team"]')).toBeNull();
    await click(tab('Teams'));
    expect(container.querySelector('[data-slot="teams-locked"]')?.textContent).toContain(
      'Teams come with Enterprise and agency plans.',
    );
    expect(byText('New team')).toBeUndefined();
  });

  it('shows each team’s AI share and how much of it is used, amber from 80%', async () => {
    teams.listTeams.mockResolvedValue({
      teams: [{ ...EMEA, aiSharePct: 20 }],
      available: true,
      canManage: true,
    });
    // The team used 17% of the allowance: 85% of its 20%; everyone else 3% of their 80%.
    aiUsage.usage = {
      unlimited: false,
      percentUsed: 20,
      features: [],
      byTeam: [{ teamId: 't1', percent: 17 }],
    };
    await render(false, true);
    await click(tab('Teams'));
    const row = container.querySelector('[data-team="t1"]')!;
    expect(row.textContent).toContain('20%');
    expect(row.textContent).toContain('85% of its share');
    expect(row.querySelector('[data-tone]')?.getAttribute('data-tone')).toBe('warning');
    const others = container.querySelector('[data-slot="teams"]')!.textContent;
    expect(others).toContain('Their own brands80%');
    expect(others).toContain('3.8% of its share');
  });

  it('shows no share, and no use, for a team without one', async () => {
    await render(false, true);
    await click(tab('Teams'));
    const row = container.querySelector('[data-team="t1"]')!;
    expect(row.textContent).toContain('None');
    expect(row.querySelector('[data-tone]')).toBeNull();
  });

  it('saves a share up to what the other teams leave free', async () => {
    teams.listTeams.mockResolvedValue({
      teams: [EMEA, { ...EMEA, id: 't2', name: 'SEO', memberIds: [], aiSharePct: 70 }],
      available: true,
      canManage: true,
    });
    teams.updateTeam.mockResolvedValue({ team: { ...EMEA, aiSharePct: 30 } });
    await render(false, true);
    await click(tab('Teams'));
    await click(
      container.querySelector('[data-team="t1"]')!.querySelector<HTMLElement>('button') ??
        undefined,
    );
    expect(dialog()?.textContent).toContain('Up to 30% is free');
    const share = document.querySelector<HTMLInputElement>('#team-share')!;
    const type = (value: string) =>
      act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(
          share,
          value,
        );
        share.dispatchEvent(new Event('input', { bubbles: true }));
      });
    await type('31');
    expect(byText('Save')).toHaveProperty('disabled', true);
    await type('30');
    await click(byText('Save'));
    expect(teams.updateTeam).toHaveBeenCalledWith('t1', {
      name: 'EMEA',
      brands: { scope: 'selected', brandIds: ['b1'] },
      aiSharePct: 30,
    });
  });
});
