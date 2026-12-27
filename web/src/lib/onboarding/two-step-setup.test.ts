import { afterEach, describe, expect, it, vi } from 'vitest';
import { inTwoStepHalf, setsUpInTwoSteps } from './two-step-setup';

afterEach(() => vi.unstubAllEnvs());

const EVEN = '6f1c2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4e';
const ODD = '6f1c2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4b';
const base = { userId: EVEN, planActive: true, bringsPrompts: false, hasPrompts: false };

describe('setsUpInTwoSteps', () => {
  it('is for one half of the people on the cloud, the same half every time', () => {
    vi.stubEnv('NEXT_PUBLIC_IS_CLOUD', 'true');
    expect([inTwoStepHalf(EVEN), inTwoStepHalf(ODD)]).toEqual([true, false]);
    expect(setsUpInTwoSteps(base)).toBe(true);
    expect(setsUpInTwoSteps({ ...base, userId: ODD })).toBe(false);
    // Without a plan, setup ends on the plan step: it needs prompts saved before.
    expect(setsUpInTwoSteps({ ...base, planActive: false })).toBe(false);
  });

  it('is for everyone self-hosted', () => {
    vi.stubEnv('NEXT_PUBLIC_IS_CLOUD', 'false');
    expect(setsUpInTwoSteps({ ...base, userId: ODD, planActive: false })).toBe(true);
  });

  it('is not for prompts saved already or brought from another tool', () => {
    vi.stubEnv('NEXT_PUBLIC_IS_CLOUD', 'false');
    expect(setsUpInTwoSteps({ ...base, hasPrompts: true })).toBe(false);
    expect(setsUpInTwoSteps({ ...base, bringsPrompts: true })).toBe(false);
  });
});
