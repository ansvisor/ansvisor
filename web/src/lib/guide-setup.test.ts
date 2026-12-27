import { expect, it } from 'vitest';
import { guideSetupSteps } from './guide-setup';

const steps = (over: Partial<Parameters<typeof guideSetupSteps>[0]> = {}) =>
  guideSetupSteps({
    brandId: 'b1',
    sellsOnline: true,
    canInvite: true,
    teamSection: 'team',
    ...over,
  });
const keys = (list: ReturnType<typeof steps>) => list.map((step) => step.key);

it('lists the catalog for a store only, and the invite for an admin only', () => {
  expect(keys(steps())).toEqual(expect.arrayContaining(['feed', 'team']));
  expect(keys(steps({ sellsOnline: false }))).not.toContain('feed');
  expect(keys(steps({ canInvite: false }))).not.toContain('team');
});

it('opens each step where it is done, for the brand open', () => {
  const href = (key: string) => steps().find((step) => step.key === key)?.href;
  expect(href('gsc')).toBe('/dashboard/settings/integrations?integration=google-search-console');
  expect(href('rules')).toBe('/dashboard/settings/brands/b1#content-rules');
  expect(href('team')).toBe('/dashboard/settings/team');
});
