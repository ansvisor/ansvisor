import { describe, expect, it } from 'vitest';
import messages from '../../../messages/en.json';
import { PLAYBOOKS, allPlaybookKeys } from './definitions';
import { stepActionHref } from './links';

/**
 * Every playbook's words are the messages' (playbooks.*): each option, goal,
 * step, button and rule has its English text, so no step shows a raw key.
 */

const copy = messages.playbooks as unknown as Record<string, Record<string, unknown>>;
const every = Object.values(PLAYBOOKS).flatMap((pb) => [
  ...pb.shared,
  ...pb.options.flatMap((o) => o.steps),
]);

describe('the playbooks’ words', () => {
  it('name every site type, option and goal', () => {
    for (const pb of Object.values(PLAYBOOKS)) {
      expect(copy.types[pb.type], pb.type).toEqual(expect.any(String));
      for (const o of pb.options) {
        expect(copy.options[o.key], o.key).toMatchObject({
          name: expect.any(String),
          about: expect.any(String),
        });
        expect(copy.goals[o.goal], o.goal).toEqual(expect.any(String));
      }
    }
  });

  it('give every step its title and why, and every rule its line', () => {
    for (const key of allPlaybookKeys().steps) {
      expect(copy.steps[key], key).toMatchObject({
        title: expect.any(String),
        why: expect.any(String),
      });
    }
    for (const s of every) {
      expect(copy.doneWhen[s.done.kind], s.done.kind).toEqual(expect.any(String));
      expect(copy.owners[s.owner], s.owner).toEqual(expect.any(String));
    }
  });

  it('label every button', () => {
    for (const s of every)
      for (const a of s.actions) expect(copy.actions[a.label], a.label).toEqual(expect.any(String));
  });
});

describe('stepActionHref', () => {
  it('opens a link’s page, and the page doing the work for the other kinds', () => {
    expect(stepActionHref({ label: 'x', kind: 'link', href: '/dashboard/shopping' })).toBe(
      '/dashboard/shopping',
    );
    expect(stepActionHref({ label: 'x', kind: 'editor', method: 'create' })).toBe(
      '/dashboard/content/library?new=1',
    );
    expect(stepActionHref({ label: 'x', kind: 'agent' })).toBe('/dashboard/agents');
    expect(stepActionHref({ label: 'x', kind: 'connect', provider: 'google' })).toBe(
      '/dashboard/settings/integrations',
    );
    expect(stepActionHref({ label: 'x', kind: 'add_competitors' })).toBe('/dashboard/competitors');
    expect(stepActionHref({ label: 'x', kind: 'add_prompts' })).toMatch(/^\/dashboard\/prompts/);
  });

  it('has no page for giving a step to a person, and every other step has a button', () => {
    expect(stepActionHref({ label: 'assign', kind: 'assign' })).toBeNull();
    for (const s of every) {
      if (s.owner === 'auto') continue;
      expect(
        s.actions.some((a) => stepActionHref(a) !== null),
        s.key,
      ).toBe(true);
    }
  });
});
