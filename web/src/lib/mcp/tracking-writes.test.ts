// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The tracking setup's writes over MCP: Admins and Managers, only on a brand
 * (or a topic's brand) the caller may see, with the service role once that
 * is checked; a refusal in words, and what changed without its `ok`.
 */

const h = vi.hoisted(() => ({
  allowed: new Set<string>(['brand-1']),
  addTopic: vi.fn(),
  renameTopic: vi.fn(),
  readTopic: vi.fn(),
  addCompetitors: vi.fn(),
  removeCompetitor: vi.fn(),
  pause: vi.fn(),
}));
vi.mock('@/lib/supabase/admin', () => ({ supabaseAdmin: { admin: true } }));
vi.mock('./data', () => ({
  brandAllowed: async (_auth: unknown, brandId: string) => h.allowed.has(brandId),
}));
vi.mock('@/lib/topics/store', () => ({
  addTopicWith: h.addTopic,
  renameTopicWith: h.renameTopic,
  readActiveTopic: h.readTopic,
}));
vi.mock('@/lib/competitors/store', () => ({
  addCompetitorsWith: h.addCompetitors,
  removeCompetitorWith: h.removeCompetitor,
}));
vi.mock('@/lib/prompt-pause', () => ({ pausePromptsWith: h.pause }));

const { addTopicFor, renameTopicFor, addCompetitorsFor, removeCompetitorFor, pausePromptsFor } =
  await import('./tracking-writes');
const { RoleRequiredError } = await import('./role-gate');

const auth = (role: string, organizationId: string | null = 'org-1') =>
  ({ userId: 'u1', organizationId, role }) as never;
const ADMIN = { admin: true };
const TOPIC = { id: 'topic-1', name: 'Pricing', brandId: 'brand-1' };

beforeEach(() => {
  vi.clearAllMocks();
  h.allowed = new Set(['brand-1']);
  h.addTopic.mockResolvedValue({ ok: true, topic: TOPIC });
  h.renameTopic.mockResolvedValue({ ok: true, topic: { ...TOPIC, name: 'Plans' } });
  h.readTopic.mockResolvedValue({ id: 'topic-1', brand_id: 'brand-1', name: 'Pricing' });
  h.addCompetitors.mockResolvedValue({ ok: true, code: 'ok', added: [], skipped: [] });
  h.removeCompetitor.mockResolvedValue({ ok: true, removed: { id: 'c1' } });
  h.pause.mockResolvedValue({ ok: true, paused: ['p1'] });
});

describe('tracking writes over MCP', () => {
  it('writes with the service role once the role and the brand are checked', async () => {
    expect(await addTopicFor(auth('manager'), { brandId: 'brand-1', name: 'Pricing' })).toEqual({
      topic: TOPIC,
    });
    expect(h.addTopic).toHaveBeenCalledWith(ADMIN, 'brand-1', 'Pricing');

    const competitors = [{ name: 'Rival', domain: 'rival.example' }];
    expect(await addCompetitorsFor(auth('admin'), { brandId: 'brand-1', competitors })).toEqual({
      code: 'ok',
      added: [],
      skipped: [],
    });
    expect(h.addCompetitors).toHaveBeenCalledWith(ADMIN, 'brand-1', competitors);

    await removeCompetitorFor(auth('admin'), { brandId: 'brand-1', competitorId: 'c1' });
    expect(h.removeCompetitor).toHaveBeenCalledWith(ADMIN, 'brand-1', 'c1');

    expect(await pausePromptsFor(auth('admin'), { brandId: 'brand-1', promptIds: ['p1'] })).toEqual(
      { paused: ['p1'] },
    );
    expect(h.pause).toHaveBeenCalledWith(ADMIN, 'brand-1', ['p1']);
  });

  it("renames a topic only when its brand is the caller's", async () => {
    expect(await renameTopicFor(auth('admin'), { topicId: 'topic-1', name: 'Plans' })).toEqual({
      topic: { ...TOPIC, name: 'Plans' },
    });
    expect(h.renameTopic).toHaveBeenCalledWith(ADMIN, 'topic-1', 'Plans');

    h.readTopic.mockResolvedValue({ id: 'topic-9', brand_id: 'other-brand', name: 'X' });
    expect(await renameTopicFor(auth('admin'), { topicId: 'topic-9', name: 'Y' })).toBeNull();
    h.readTopic.mockResolvedValue(null);
    expect(await renameTopicFor(auth('admin'), { topicId: 'nope', name: 'Y' })).toBeNull();
    expect(h.renameTopic).toHaveBeenCalledTimes(1);
  });

  it("answers a brand the caller can't see, or a key with no organization, as not found", async () => {
    expect(await addTopicFor(auth('admin'), { brandId: 'other-brand', name: 'X' })).toBeNull();
    expect(
      await pausePromptsFor(auth('admin', null), { brandId: 'brand-1', promptIds: ['p1'] }),
    ).toBeNull();
    expect(await renameTopicFor(auth('admin', null), { topicId: 'topic-1', name: 'Y' })).toBeNull();
    expect(h.addTopic).not.toHaveBeenCalled();
    expect(h.pause).not.toHaveBeenCalled();
    expect(h.readTopic).not.toHaveBeenCalled();
  });

  it('refuses an analyst or an agency partner before anything is read', async () => {
    for (const role of ['analyst', 'agency_partner']) {
      await expect(
        removeCompetitorFor(auth(role), { brandId: 'brand-1', competitorId: 'c1' }),
      ).rejects.toBeInstanceOf(RoleRequiredError);
      await expect(
        renameTopicFor(auth(role), { topicId: 'topic-1', name: 'Y' }),
      ).rejects.toBeInstanceOf(RoleRequiredError);
    }
    expect(h.removeCompetitor).not.toHaveBeenCalled();
    expect(h.readTopic).not.toHaveBeenCalled();
  });

  it('passes a refusal on in its own words', async () => {
    h.addTopic.mockResolvedValue({
      ok: false,
      reason: 'duplicate',
      message: 'The brand already has the topic “Pricing”.',
    });
    expect(await addTopicFor(auth('admin'), { brandId: 'brand-1', name: 'pricing' })).toEqual({
      error: 'The brand already has the topic “Pricing”.',
    });
  });
});
