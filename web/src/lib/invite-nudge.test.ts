import { describe, expect, it } from 'vitest';
import {
  INVITE_NUDGE_FIRST_PAGE_MS,
  INVITE_NUDGE_KEY,
  INVITE_NUDGE_SNOOZE_DAYS,
  inviteNudgeHidden,
  inviteNudgeMayAsk,
  inviteNudgeSnoozeUntil,
  pickInviteFinding,
} from './invite-nudge';
import { isHiddenKey } from './user-brand-state';

/** "Share this with a teammate" (#3809): its key, timing and the finding it names. */

const NOW = new Date('2026-12-25T10:00:00.000Z');
const days = (n: number) => new Date(NOW.getTime() + n * 86_400_000).toISOString();

describe('invite nudge', () => {
  it('hides under a key user_brand_state accepts', () => {
    expect(isHiddenKey(INVITE_NUDGE_KEY)).toBe(true);
  });

  it('Not now keeps it away for 14 days', () => {
    expect(INVITE_NUDGE_SNOOZE_DAYS).toBe(14);
    expect(inviteNudgeSnoozeUntil(NOW).toISOString()).toBe(days(14));
  });

  it('is hidden for the person when any of their brands hides it, for good or still snoozed', () => {
    expect(inviteNudgeHidden([], NOW)).toBe(false);
    expect(inviteNudgeHidden([{}, { 'earned-card': null }], NOW)).toBe(false);
    expect(inviteNudgeHidden([{}, { [INVITE_NUDGE_KEY]: null }], NOW)).toBe(true);
    expect(inviteNudgeHidden([{ [INVITE_NUDGE_KEY]: days(3) }], NOW)).toBe(true);
    // The snooze ran out: it may show again.
    expect(inviteNudgeHidden([{ [INVITE_NUDGE_KEY]: days(-1) }], NOW)).toBe(false);
    expect(inviteNudgeHidden([null, 'junk'], NOW)).toBe(false);
  });

  it('is never asked for on the first page, only after moving on or staying a while', () => {
    expect(inviteNudgeMayAsk(1, 0)).toBe(false);
    expect(inviteNudgeMayAsk(1, INVITE_NUDGE_FIRST_PAGE_MS - 1)).toBe(false);
    expect(inviteNudgeMayAsk(1, INVITE_NUDGE_FIRST_PAGE_MS)).toBe(true);
    expect(inviteNudgeMayAsk(2, 0)).toBe(true);
  });

  it('names a competitor ahead first, then lost prompts, then an AI visit', () => {
    const rival = { name: ' Profound ', promptIds: ['p1', 'p2'] };
    const visit = { platform: 'chatgpt.com' };
    expect(pickInviteFinding({ topRival: rival, lostPrompts: 3, firstVisit: visit })).toEqual({
      kind: 'rival',
      rival: 'Profound',
      prompts: 2,
    });
    expect(pickInviteFinding({ topRival: null, lostPrompts: 3, firstVisit: visit })).toEqual({
      kind: 'lost',
      prompts: 3,
    });
    expect(pickInviteFinding({ topRival: null, lostPrompts: 0, firstVisit: visit })).toEqual({
      kind: 'visit',
      platform: 'chatgpt.com',
    });
    expect(pickInviteFinding({ topRival: null, lostPrompts: 0, firstVisit: null })).toBeNull();
    // A competitor with no prompt or no name is no finding.
    expect(
      pickInviteFinding({
        topRival: { name: ' ', promptIds: ['p1'] },
        lostPrompts: 0,
        firstVisit: null,
      }),
    ).toBeNull();
    expect(
      pickInviteFinding({
        topRival: { name: 'X', promptIds: [] },
        lostPrompts: 0,
        firstVisit: null,
      }),
    ).toBeNull();
  });
});
