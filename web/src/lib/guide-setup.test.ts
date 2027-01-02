import { expect, it } from 'vitest';
import { guideSetupSteps, guideTeamSteps } from './guide-setup';

const steps = (over: Partial<Parameters<typeof guideSetupSteps>[0]> = {}) =>
  guideSetupSteps({
    brandId: 'b1',
    sellsOnline: true,
    ...over,
  });
const keys = (list: ReturnType<typeof steps>) => list.map((step) => step.key);

it('lists the catalog for a store only', () => {
  expect(keys(steps())).toContain('feed');
  expect(keys(steps({ sellsOnline: false }))).not.toContain('feed');
});

it('opens each step where it is done, for the brand open', () => {
  const href = (key: string) => steps().find((step) => step.key === key)?.href;
  expect(href('gsc')).toBe('/dashboard/settings/integrations?integration=google-search-console');
  expect(href('rules')).toBe('/dashboard/settings/brands/b1#content-rules');
});

const team = (over: Partial<Parameters<typeof guideTeamSteps>[0]> = {}) =>
  guideTeamSteps({
    sections: new Set(['roles-access', 'menu-access', 'chat']),
    canUse: () => true,
    manyBrands: true,
    ...over,
  });

it('starts the team with the invite and menu access, and leaves out what the plan lacks', () => {
  expect(team().map((step) => step.key)).toEqual([
    'invite',
    'menu',
    'roles',
    'brands',
    'slack',
    'emails',
    'chat',
    'twoFactor',
    'sso',
    'ip',
  ]);
  const starter = team({
    canUse: (feature) => feature === 'slack_notifications',
    manyBrands: false,
  });
  expect(starter.map((step) => step.key)).toEqual([
    'invite',
    'menu',
    'slack',
    'emails',
    'chat',
    'twoFactor',
  ]);
});

it('opens the team where it is with the new Chat off, without the views it lacks', () => {
  const old = team({ sections: new Set(['team', 'menu-access']) });
  expect(old[0].href).toBe('/dashboard/settings/team');
  expect(old.map((step) => step.key)).not.toEqual(expect.arrayContaining(['roles']));
  expect(old.map((step) => step.key)).not.toEqual(expect.arrayContaining(['chat']));
  expect(team()[0].href).toBe('/dashboard/settings/roles-access');
});
