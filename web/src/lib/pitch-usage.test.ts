// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { PLANS } from '@/config/plans';
import { PITCH_PROMPT_CAP } from '@/lib/pitch-projects';
import { brandPromptRoom, pitchShareLinkExpiry } from './pitch-usage';

/**
 * Pitch projects (00677): a pitch's share link ends no later than the pitch
 * is deleted, and its prompts are measured against its own allowance.
 * Supabase is a stand-in.
 */

const client = (pitchExpiresAt: string | null, activePrompts = 0) =>
  ({
    from: (table: string) => {
      const chain = {
        select: () => chain,
        eq: () => chain,
        maybeSingle: async () => ({ data: { pitch_expires_at: pitchExpiresAt }, error: null }),
        then: (resolve: (value: unknown) => unknown) =>
          resolve({ count: table === 'prompts' ? activePrompts : 0, error: null }),
      };
      return chain;
    },
    rpc: async () => ({ data: [], error: null }),
  }) as never;

describe('pitchShareLinkExpiry', () => {
  const in30Days = new Date('2027-01-22T10:00:00Z');

  it('keeps the days picked on an ordinary brand', async () => {
    expect(await pitchShareLinkExpiry(client(null), 'b1', in30Days)).toEqual(in30Days);
  });

  it('ends a pitch’s link the day the pitch is deleted, 14 days after its end', async () => {
    const capped = await pitchShareLinkExpiry(client('2026-12-28T10:00:00Z'), 'b1', in30Days);
    expect(capped.toISOString()).toBe('2027-01-11T10:00:00.000Z');
    const short = new Date('2026-12-30T10:00:00Z');
    expect(await pitchShareLinkExpiry(client('2026-12-28T10:00:00Z'), 'b1', short)).toEqual(short);
  });
});

describe('brandPromptRoom', () => {
  it('measures a pitch against its own allowance and its own prompts', async () => {
    const room = await brandPromptRoom(
      client('2026-12-28T10:00:00Z', 12),
      PLANS.growth,
      'o1',
      'b1',
    );
    expect(room.pitch).toBe(true);
    expect(room.plan.limits.maxPrompts).toBe(PITCH_PROMPT_CAP);
    expect(room.usage.total).toBe(12);
  });
});
