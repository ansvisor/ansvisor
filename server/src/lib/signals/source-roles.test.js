import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * A cited site's role (00579): kept reads first, the model for the rest,
 * one site a call, the address alone, and what it read kept for everyone.
 */

const db = vi.hoisted(() => ({
  kept: [],
  upserts: [],
  asked: [],
  fail: new Set(),
  spent: vi.fn(async () => false),
  blocked: vi.fn(async () => null),
}));

// The workspace's automatic job settings (automation-jobs.js, scale plan PR 6): every job on, nothing counted.
vi.mock('../automation-jobs.js', () => ({
  automationJobBlocked: (orgId, job) => db.blocked(orgId, job),
  recordJobUnits: async () => {},
}));
vi.mock('../../config/supabase.js', () => ({
  default: {
    from: () => {
      const chain = {
        select: () => chain,
        in: () => chain,
        gte: async () => ({ data: db.kept, error: null }),
        upsert: async (rows) => (db.upserts.push(...rows), { error: null }),
      };
      return chain;
    },
  },
}));
vi.mock('../logger.js', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock('../ai-provider.js', () => ({ resolveModel: (id) => id }));
vi.mock('../plan-guard.js', () => ({
  aiBudgetSpent: (orgId) => db.spent(orgId),
  reserveAiBudget: async () => ({ charge: vi.fn(), keep: vi.fn(), release: vi.fn() }),
}));
vi.mock('ai', () => ({
  NoObjectGeneratedError: { isInstance: () => false },
  generateObject: async ({ prompt, system }) => {
    db.asked.push({ prompt, system });
    const site = prompt.replace('Site: ', '');
    if (db.fail.has(site)) throw new Error('model down');
    return { object: { role: site.startsWith('shop') ? 'commerce' : 'community' }, usage: {} };
  },
}));

const { readSiteRoles, EARNABLE_ROLES } = await import('./source-roles.js');

const recent = new Date().toISOString();

beforeEach(() => {
  db.kept = [];
  db.upserts = [];
  db.asked = [];
  db.fail = new Set();
  db.spent = vi.fn(async () => false);
  db.blocked = vi.fn(async () => null);
});

describe('readSiteRoles', () => {
  it('reads a kept role without asking the model', async () => {
    db.kept = [{ host: 'shop.example', role: 'commerce', classified_at: recent }];
    const roles = await readSiteRoles({ orgId: 'o1', sites: ['shop.example'] });
    expect(roles.get('shop.example')).toBe('commerce');
    expect(db.asked).toEqual([]);
  });

  it('asks the model for the rest, one site a call, the address alone, and keeps the answers', async () => {
    const roles = await readSiteRoles({ orgId: 'o1', sites: ['shop.example', 'forum.example'] });
    expect(roles.get('shop.example')).toBe('commerce');
    expect(roles.get('forum.example')).toBe('community');
    expect(db.asked.map((a) => a.prompt).sort()).toEqual([
      'Site: forum.example',
      'Site: shop.example',
    ]);
    expect(db.upserts.map((r) => [r.host, r.role]).sort()).toEqual([
      ['forum.example', 'community'],
      ['shop.example', 'commerce'],
    ]);
  });

  it('asks again about a site the model didn’t know a day ago', async () => {
    db.kept = [{ host: 'new.example', role: 'unknown', classified_at: '2020-01-01T00:00:00Z' }];
    await readSiteRoles({ orgId: 'o1', sites: ['new.example'] });
    expect(db.asked.map((a) => a.prompt)).toEqual(['Site: new.example']);
  });

  it('leaves a site whose read failed out, and keeps the others', async () => {
    db.fail.add('forum.example');
    const roles = await readSiteRoles({ orgId: 'o1', sites: ['shop.example', 'forum.example'] });
    expect(roles.has('forum.example')).toBe(false);
    expect(roles.get('shop.example')).toBe('commerce');
  });

  it('asks the model nothing while the AI budget is used up, checking it once', async () => {
    db.kept = [{ host: 'shop.example', role: 'commerce', classified_at: recent }];
    db.spent = vi.fn(async () => true);
    const roles = await readSiteRoles({
      orgId: 'o1',
      sites: ['shop.example', 'forum.example', 'blog.example'],
    });
    expect(roles.get('shop.example')).toBe('commerce');
    expect(roles.has('forum.example')).toBe(false);
    expect(db.asked).toEqual([]);
    expect(db.spent.mock.calls).toEqual([['o1']]);
  });

  it('asks the model nothing for a workspace whose Action Center job is off, nor reads its budget', async () => {
    db.blocked = vi.fn(async () => 'off');
    const roles = await readSiteRoles({ orgId: 'o1', sites: ['forum.example'] });
    expect(roles.size).toBe(0);
    expect(db.asked).toEqual([]);
    expect(db.blocked.mock.calls).toEqual([['o1', 'action_center']]);
    expect(db.spent).not.toHaveBeenCalled();
  });

  it('asks nothing when the budget cannot be read', async () => {
    db.spent = vi.fn(async () => {
      throw new Error('database down');
    });
    const roles = await readSiteRoles({ orgId: 'o1', sites: ['forum.example'] });
    expect(roles.size).toBe(0);
    expect(db.asked).toEqual([]);
  });

  it('never asks about an address that isn’t a public site name', async () => {
    await readSiteRoles({ orgId: 'o1', sites: ['localhost', '10.0.0.1'] });
    expect(db.asked).toEqual([]);
  });

  it('counts a store as not earnable, a forum as earnable', () => {
    expect(EARNABLE_ROLES.has('commerce')).toBe(false);
    expect(EARNABLE_ROLES.has('unknown')).toBe(false);
    expect(EARNABLE_ROLES.has('community')).toBe(true);
  });
});
