// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Playbook's writes for MCP and Chat: Admins and Managers, only on a brand
 * the caller may see (an id from a model never reaches another
 * organization's brand), a refusal in words, and the playbook as it is now.
 */

const h = vi.hoisted(() => ({
  allowed: true,
  start: vi.fn(),
  assign: vi.fn(),
  write: vi.fn(),
  getPlaybook: vi.fn(),
}));
vi.mock('@/lib/supabase/admin', () => ({ supabaseAdmin: { admin: true } }));
vi.mock('./data', () => ({ brandAllowed: async () => h.allowed }));
vi.mock('./chat-facts', () => ({ asService: <T>(read: () => Promise<T>) => read() }));
vi.mock('./playbook-reads', () => ({ playbookRead: (view: unknown) => ({ read: view }) }));
vi.mock('@/lib/actions/playbooks', () => ({ getPlaybook: h.getPlaybook }));
vi.mock('@/lib/playbooks/store', () => ({
  startPlaybookWith: h.start,
  assignPlaybookStepWith: h.assign,
  writePlaybookStep: h.write,
}));

const { setPlaybookGoalFor, assignPlaybookStepFor, skipPlaybookStepFor } =
  await import('./playbook-writes');
const { RoleRequiredError } = await import('./role-gate');

const auth = (role: string, organizationId: string | null = 'org-1') =>
  ({ userId: 'u1', organizationId, role }) as never;
const BRAND = 'brand-1';

beforeEach(() => {
  vi.clearAllMocks();
  h.allowed = true;
  h.start.mockResolvedValue({ ok: true });
  h.assign.mockResolvedValue({ ok: true });
  h.write.mockResolvedValue({ ok: true });
  h.getPlaybook.mockResolvedValue({ started: true });
});

describe('Playbook writes over MCP and Chat', () => {
  it('sets the goal as its caller, and answers with the playbook as it is now', async () => {
    const result = await setPlaybookGoalFor(auth('manager'), { brandId: BRAND, goal: 'compare' });
    // The service role, once the role and the brand are checked.
    expect(h.start).toHaveBeenCalledWith({ admin: true }, BRAND, 'compare', 'u1');
    expect(h.getPlaybook).toHaveBeenCalledWith(BRAND);
    expect(result).toEqual({ ok: true, playbook: { read: { started: true } } });
  });

  it('gives a step to someone, or takes it back', async () => {
    await assignPlaybookStepFor(auth('admin'), {
      brandId: BRAND,
      step: 'google',
      assigneeId: 'u2',
    });
    await assignPlaybookStepFor(auth('admin'), {
      brandId: BRAND,
      step: 'google',
      assigneeId: null,
    });
    expect(h.assign.mock.calls.map((call) => call.slice(1))).toEqual([
      [BRAND, 'google', 'u2'],
      [BRAND, 'google', null],
    ]);
  });

  it('skips a step, and brings it back', async () => {
    await skipPlaybookStepFor(auth('admin'), { brandId: BRAND, step: 'google', skipped: true });
    await skipPlaybookStepFor(auth('admin'), { brandId: BRAND, step: 'google', skipped: false });
    expect(h.write.mock.calls[0].slice(1)).toEqual([
      BRAND,
      'google',
      { skipped_at: expect.any(String) },
    ]);
    expect(h.write.mock.calls[1].slice(1)).toEqual([BRAND, 'google', { skipped_at: null }]);
  });

  it('refuses an analyst or an agency partner before anything is read', async () => {
    for (const role of ['analyst', 'agency_partner']) {
      await expect(
        setPlaybookGoalFor(auth(role), { brandId: BRAND, goal: 'compare' }),
      ).rejects.toBeInstanceOf(RoleRequiredError);
    }
    expect(h.start).not.toHaveBeenCalled();
  });

  it("answers a brand the caller can't see, or a key with no organization, as not found", async () => {
    h.allowed = false;
    expect(
      await skipPlaybookStepFor(auth('admin'), { brandId: BRAND, step: 'google', skipped: true }),
    ).toBeNull();
    h.allowed = true;
    expect(
      await setPlaybookGoalFor(auth('admin', null), { brandId: BRAND, goal: 'compare' }),
    ).toBeNull();
    expect(h.write).not.toHaveBeenCalled();
    expect(h.start).not.toHaveBeenCalled();
  });

  it('says why a write was refused, in words a model can pass on', async () => {
    h.start.mockResolvedValue({ ok: false, failure: 'option' });
    h.assign.mockResolvedValue({ ok: false, failure: 'person' });
    h.write.mockResolvedValue({ ok: false, failure: 'step' });
    const goal = await setPlaybookGoalFor(auth('admin'), { brandId: BRAND, goal: 'nope' });
    const person = await assignPlaybookStepFor(auth('admin'), {
      brandId: BRAND,
      step: 'google',
      assigneeId: 'u9',
    });
    const step = await skipPlaybookStepFor(auth('admin'), {
      brandId: BRAND,
      step: 'nope',
      skipped: true,
    });
    expect(goal).toEqual({ error: expect.stringContaining('goals') });
    expect(person).toEqual({ error: expect.stringContaining("can't see this brand") });
    expect(step).toEqual({ error: expect.stringContaining('step key') });
    expect(h.getPlaybook).not.toHaveBeenCalled();
  });
});
