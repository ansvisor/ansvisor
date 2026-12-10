import { describe, expect, it } from 'vitest';
import type { KeptEntity } from '@/lib/action-center/affected';
import {
  liveChangeTypeOf,
  livePageOf,
  livePromptCount,
  liveTargetPrompts,
  localDay,
} from './went-live';

const entity = (type: string, key: string, removed = false): KeptEntity => ({
  type,
  key,
  label: null,
  removed,
});

describe('liveChangeTypeOf', () => {
  it('takes the kind most tasks are, content on a tie or with none', () => {
    expect(liveChangeTypeOf(['technical', 'technical', 'content'])).toBe('technical');
    expect(liveChangeTypeOf(['outreach', 'pr', 'on_page'])).toBe('outreach');
    expect(liveChangeTypeOf(['on_page', 'product', 'technical'])).toBe('content');
    expect(liveChangeTypeOf(['technical', 'content'])).toBe('content');
    expect(liveChangeTypeOf([null, undefined])).toBe('content');
    expect(liveChangeTypeOf([])).toBe('content');
  });
});

describe('livePageOf', () => {
  it('takes the first kept page that is a full address, else a task’s', () => {
    expect(
      livePageOf(
        [
          entity('pages', 'https://old.example/a', true),
          entity('pages', '/pricing'),
          entity('pages', 'https://acme.example/pricing'),
        ],
        ['https://acme.example/task'],
      ),
    ).toBe('https://acme.example/pricing');
    expect(livePageOf(null, ['/path', ' https://acme.example/task '])).toBe(
      'https://acme.example/task',
    );
    expect(livePageOf([], [])).toBe('');
  });
});

describe('livePromptCount', () => {
  it('counts the prompts it still has; null before the drawer read them', () => {
    expect(
      livePromptCount([
        entity('prompts', 'p1'),
        entity('prompts', 'p2'),
        entity('prompts', 'p3', true),
        entity('pages', 'https://acme.example'),
      ]),
    ).toBe(2);
    expect(livePromptCount(null)).toBeNull();
  });
});

describe('liveTargetPrompts', () => {
  const topics = [entity('topics', 't1'), entity('topics', 't2')];

  it("counts a topic action's topics' prompts, not the topics it kept", () => {
    expect(liveTargetPrompts({ targetEntity: 'topics' }, topics, 10)).toBe(10);
    expect(liveTargetPrompts({ targetEntity: 'topics' }, topics, 2)).toBe(2);
  });

  it("is null for a topic action until its topics' prompts are read", () => {
    expect(liveTargetPrompts({ targetEntity: 'topics' }, topics, null)).toBeNull();
    expect(liveTargetPrompts({ targetEntity: 'topics' }, topics, undefined)).toBeNull();
  });

  it('counts the prompts any other action kept', () => {
    const kept = [entity('prompts', 'p1'), entity('prompts', 'p2', true)];
    expect(liveTargetPrompts({ targetEntity: 'prompts' }, kept, 10)).toBe(1);
    expect(liveTargetPrompts(null, kept, null)).toBe(1);
    expect(liveTargetPrompts(null, null, null)).toBeNull();
  });
});

describe('localDay', () => {
  it('is the local day, or one some days back', () => {
    const now = new Date(2026, 11, 10, 23, 30);
    expect(localDay(now)).toBe('2026-12-10');
    expect(localDay(now, 30)).toBe('2026-11-10');
    expect(localDay(new Date(2026, 0, 3), 5)).toBe('2025-12-29');
  });
});
