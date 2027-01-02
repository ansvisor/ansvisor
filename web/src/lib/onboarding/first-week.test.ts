import messages from '../../../messages/en.json';
import { describe, expect, it } from 'vitest';
import {
  FIRST_WEEK_STEPS,
  firstWeekDone,
  firstWeekRecordKey,
  firstWeekSteps,
  inFirstWeek,
  nextOpenStep,
  onStepHome,
  onWeekPage,
  stepsUnderMore,
  WEEK_PLACES,
  type FirstWeekFacts,
} from './first-week';

const NOTHING: FirstWeekFacts = {
  tracked: 0,
  goal: 50,
  keywords: false,
  explored: false,
  optimized: false,
  created: false,
  faq: false,
  audited: false,
  gsc: false,
  ga: false,
  visits: false,
  catalog: true,
  team: false,
  marked: [],
};
const TRIAL = { onTrial: true };

describe('the first week', () => {
  it('lasts seven days from the brand being added', () => {
    const now = Date.parse('2026-12-29T12:00:00Z');
    expect(inFirstWeek('2026-12-23T12:00:00Z', now)).toBe(true);
    expect(inFirstWeek('2026-12-22T11:00:00Z', now)).toBe(false);
    expect(inFirstWeek(undefined, now)).toBe(false);
  });

  it("leaves the plan and the team to an admin, and the plan out where there's none", () => {
    expect(firstWeekSteps({ canAdmin: true, isCloud: true, hasChat: true })).toHaveLength(12);
    expect(firstWeekSteps({ canAdmin: true, isCloud: false, hasChat: true })).not.toContain('plan');
    expect(firstWeekSteps({ canAdmin: false, isCloud: true, hasChat: true })).toEqual(
      FIRST_WEEK_STEPS.filter((step) => step !== 'plan' && step !== 'team'),
    );
  });

  it('leaves Chat out where it does not open beside the pages', () => {
    const steps = firstWeekSteps({ canAdmin: true, isCloud: true, hasChat: false });
    expect(steps).not.toContain('chat');
    expect(steps.slice(-3)).toEqual(['menu', 'plan', 'team']);
  });

  it('puts what the bar has no room for under More, never the step they are on', () => {
    const widths = [100, 100, 100, 100, 100];
    expect(stepsUnderMore(widths, 500, 0, 80)).toEqual([]);
    expect(stepsUnderMore(widths, 400, 0, 80)).toEqual([3, 4]);
    expect(stepsUnderMore(widths, 400, 4, 80)).toEqual([2, 3]);
    // Once two are only ticks, all of them fit.
    expect(stepsUnderMore([30, 30, 100, 100, 100], 400, 2, 80)).toEqual([]);
    // Nothing drawn yet.
    expect(stepsUnderMore([0, 0, 0], 0, 0, 80)).toEqual([]);
  });

  it('ticks what the data shows', () => {
    expect([...firstWeekDone(NOTHING, [], TRIAL)]).toEqual([]);
    // Setup's own 25 leave as many to add; with them, a keyword list is no longer asked for.
    expect(firstWeekDone({ ...NOTHING, tracked: 25 }, [], TRIAL)).toEqual(new Set());
    for (const picked of [{ tracked: 50 }, { tracked: 25, goal: 25 }])
      expect(firstWeekDone({ ...NOTHING, ...picked }, [], TRIAL)).toEqual(
        new Set(['keywords', 'suggestions']),
      );
    expect(firstWeekDone({ ...NOTHING, optimized: true, created: true }, [], TRIAL)).toEqual(
      new Set(),
    );
    expect(
      firstWeekDone({ ...NOTHING, optimized: true, created: true, faq: true }, [], TRIAL),
    ).toEqual(new Set(['content']));
    const connected = { ...NOTHING, gsc: true, ga: true, visits: true };
    expect(firstWeekDone(connected, [], TRIAL)).toEqual(new Set(['connect']));
    expect(firstWeekDone({ ...connected, catalog: false }, [], TRIAL)).toEqual(new Set());
    expect(firstWeekDone(NOTHING, [], { onTrial: false })).toEqual(new Set(['plan']));
  });

  it('ticks a mark only where the data shows nothing or the step can be skipped', () => {
    const marked = { ...NOTHING, marked: ['tracked', 'audit'] as FirstWeekFacts['marked'] };
    expect(firstWeekDone(marked, ['connect', 'content'], TRIAL)).toEqual(
      new Set(['tracked', 'connect']),
    );
  });

  it('keeps marks under keys the table takes', () => {
    for (const step of FIRST_WEEK_STEPS) expect(firstWeekRecordKey(step)).toMatch(/^[a-z_]{1,40}$/);
  });

  it('goes to the next open step, then back to one left open', () => {
    const steps = firstWeekSteps({ canAdmin: true, isCloud: true, hasChat: true });
    expect(nextOpenStep(steps, new Set(), null)).toBe('tracked');
    expect(nextOpenStep(steps, new Set(['suggestions']), 'tracked')).toBe('keywords');
    expect(nextOpenStep(steps, new Set(steps.slice(1)), 'team')).toBe('tracked');
    expect(nextOpenStep(steps, new Set(steps), 'team')).toBeNull();
    expect(nextOpenStep(steps, new Set(steps.slice(1)), 'tracked')).toBeNull();
  });

  it("knows a step's page, its address's query left out", () => {
    expect(onWeekPage('keywords', '/dashboard/prompts/suggestions')).toBe(true);
    expect(onWeekPage('tracked', '/dashboard/prompts')).toBe(true);
    expect(onWeekPage('content', '/dashboard/content/faqs')).toBe(false);
    // An audit's result is one of the audit step's pages, though not its own.
    expect(onWeekPage('audit', '/dashboard/audit/a1')).toBe(true);
    expect(onStepHome('audit', '/dashboard/audit/a1')).toBe(false);
    expect(onWeekPage('audit', '/dashboard/audits')).toBe(false);
    // Chat's own page too.
    expect(onWeekPage('chat', '/dashboard/chat')).toBe(true);
    expect(onStepHome('chat', '/dashboard/chat')).toBe(false);
    expect(onWeekPage('chat', '/dashboard/chats')).toBe(false);
    // The team's page has another address with the new Chat on.
    expect(onWeekPage('team', '/dashboard/settings/roles-access')).toBe(true);
    expect(onWeekPage('plan', '/dashboard/settings/roles-access')).toBe(false);
  });

  it('has words for every card in English', () => {
    const words = messages.firstWeek.stops as Record<string, Record<string, unknown>>;
    for (const step of FIRST_WEEK_STEPS)
      for (const stop of WEEK_PLACES[step].stops)
        for (const key of [stop.key, ...(stop.instead ? [stop.instead.key] : [])])
          expect(words[step]?.[key], `${step}.${key}`).toBeTruthy();
  });
});
