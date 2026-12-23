// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { PERMISSIONS } from '@/lib/permissions';
import { toolPermission } from './tool-permission';

vi.mock('@/lib/supabase/admin', () => ({ supabaseAdmin: {} }));
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => ({}) }));

/** Custom roles (00670): the permission each Chat tool needs. */
describe('toolPermission', () => {
  it('asks nothing of a read, publish of every EXECUTE', () => {
    expect(toolPermission({ name: 'x', class: 'read', area: 'prompts' })).toBeNull();
    expect(toolPermission({ name: 'publish_cms', class: 'execute', area: 'content' })).toBe(
      'publish',
    );
  });

  it('takes a WRITE’s area, or daily for an area it doesn’t name', () => {
    expect(toolPermission({ name: 'add_prompts', class: 'write', area: 'prompts' })).toBe(
      'prompts',
    );
    expect(toolPermission({ name: 'run_agent', class: 'write', area: 'agents' })).toBe('agents');
    expect(toolPermission({ name: 'create_schedule', class: 'write', area: 'scheduling' })).toBe(
      'drafts',
    );
    expect(toolPermission({ name: 'new_tool', class: 'write', area: 'navigation' })).toBe('daily');
  });

  it("leaves the person's own things open", () => {
    expect(toolPermission({ name: 'save_memory', class: 'write', area: 'memory' })).toBeNull();
    expect(toolPermission({ name: 'request_access', class: 'write', area: 'account' })).toBeNull();
  });

  it(
    'names a permission of v1 for every tool that changes something',
    { timeout: 120_000 },
    async () => {
      const { CHAT_TOOLS } = await import('./tools');
      const changes = CHAT_TOOLS.filter((tool) => tool.class !== 'read');
      expect(changes.length).toBeGreaterThan(20);
      for (const tool of changes) {
        const permission = toolPermission(tool);
        if (permission !== null) expect(PERMISSIONS, tool.name).toContain(permission);
      }
      const open = changes.filter((tool) => toolPermission(tool) === null).map((tool) => tool.name);
      expect(open.sort()).toEqual(['forget_memory', 'request_access', 'save_memory']);
    },
  );
});
