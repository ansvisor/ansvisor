import { describe, expect, it } from 'vitest';
import { planEndOf, trackingStoppedPage } from './tracking-stopped';

describe('trackingStoppedPage', () => {
  it.each([
    ['/dashboard/insights', 'insights'],
    ['/dashboard/mentions', 'insights'],
    ['/dashboard/citations/page-1', 'insights'],
    ['/dashboard/shopping', 'insights'],
    ['/dashboard/prompts', 'prompts'],
    ['/dashboard/prompts/p1', 'prompts'],
    ['/dashboard/competitors/', 'competitors'],
    ['/dashboard/action-center', 'actionCenter'],
    ['/dashboard/action-center/today', 'actionCenter'],
    ['/dashboard/content', 'content'],
  ])('names %s a data page (%s)', (path, page) => {
    expect(trackingStoppedPage(path)).toBe(page);
  });

  it.each([
    '/dashboard',
    '/dashboard/settings',
    '/dashboard/settings/billing',
    '/dashboard/settings/brands/b1',
    '/dashboard/help',
    '/dashboard/chat',
    '/dashboard/insightsx',
  ])('leaves %s open', (path) => {
    expect(trackingStoppedPage(path)).toBeNull();
  });
});

describe('planEndOf', () => {
  const NOW = Date.parse('2026-12-12T12:00:00Z');

  it('reads a free trial without a card that ended with none saved as the trial, with its day', () => {
    expect(
      planEndOf(
        {
          no_card_trial_started_at: '2026-12-01T12:00:00Z',
          subscription_ends_at: '2026-12-08T12:00:00Z',
        },
        NOW,
      ),
    ).toEqual({ trial: true, at: '2026-12-08T12:00:00Z' });
  });

  it('reads one that had a card saved, or ran past its days, as the plan', () => {
    expect(
      planEndOf(
        {
          no_card_trial_started_at: '2026-10-01T12:00:00Z',
          no_card_trial_card_at: '2026-10-03T12:00:00Z',
          subscription_ends_at: '2026-12-01T12:00:00Z',
        },
        NOW,
      ),
    ).toEqual({ trial: false, at: '2026-12-01T12:00:00Z' });
    expect(
      planEndOf(
        {
          no_card_trial_started_at: '2026-10-01T12:00:00Z',
          subscription_ends_at: '2026-11-01T12:00:00Z',
        },
        NOW,
      ).trial,
    ).toBe(false);
  });

  it('reads any other workspace as the plan', () => {
    expect(planEndOf({ subscription_ends_at: '2026-12-01T12:00:00Z' }, NOW)).toEqual({
      trial: false,
      at: '2026-12-01T12:00:00Z',
    });
    expect(planEndOf(null, NOW)).toEqual({ trial: false, at: null });
  });

  it('leaves out a day still ahead, as for a trial canceled at once', () => {
    expect(
      planEndOf(
        {
          no_card_trial_started_at: '2026-12-10T12:00:00Z',
          subscription_ends_at: '2026-12-17T12:00:00Z',
        },
        NOW,
      ),
    ).toEqual({ trial: true, at: null });
  });
});
