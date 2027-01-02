import type { Feature } from '@/config/plans';
import { CATALOG_SETTINGS_PATH } from '@/lib/content/feed-match';

/**
 * The Guide's "Recommended setup" (the owner, 27 Dec 2026): what every brand
 * gains from connecting or filling in, each with where it's done and whether
 * it already is. The state is read from the brand's data
 * (lib/actions/guide-setup.ts), so nothing here is ticked by hand; the first
 * four use the same facts as Today's "Finish setting up".
 */

export const GUIDE_SETUP_KEYS = [
  'snippet',
  'gsc',
  'ga',
  'feed',
  'keywords',
  'rules',
  'audit',
  'cms',
  'bots',
  'alerts',
] as const;
export type GuideSetupKey = (typeof GUIDE_SETUP_KEYS)[number];

/** A list's steps, as read from the data. */
export interface GuideListState<Key extends string> {
  /** The steps already done. */
  done: Key[];
  /** The steps the workspace's plan doesn't have. */
  locked: Key[];
}
export type GuideSetupState = GuideListState<GuideSetupKey>;

export interface GuideListStep<Key extends string> {
  key: Key;
  /** Its name: a full key of the messages. */
  label: string;
  href: string;
  /** What it gains: a full key of the messages. */
  gain: string;
  /** Its button's word: `guide.setup.actions.{action}`. */
  action: 'connect' | 'add' | 'invite' | 'run' | 'choose' | 'set' | 'turnOn';
}
export type GuideSetupStep = GuideListStep<GuideSetupKey>;

const integration = (key: string) => `/dashboard/settings/integrations?integration=${key}`;

/** The steps a person gets, in order: the feed for a store only. */
export function guideSetupSteps({
  brandId,
  sellsOnline,
}: {
  brandId: string;
  sellsOnline: boolean;
}): GuideSetupStep[] {
  const steps: Record<GuideSetupKey, Pick<GuideSetupStep, 'href' | 'action'>> = {
    snippet: { href: '/dashboard/traffic', action: 'add' },
    gsc: { href: integration('google-search-console'), action: 'connect' },
    ga: { href: integration('google-analytics'), action: 'connect' },
    feed: { href: CATALOG_SETTINGS_PATH, action: 'add' },
    keywords: { href: '/dashboard/prompts/suggestions?keywords=1', action: 'add' },
    rules: { href: `/dashboard/settings/brands/${brandId}#content-rules`, action: 'add' },
    audit: { href: '/dashboard/audit', action: 'run' },
    cms: { href: '/dashboard/settings/integrations?filter=cms', action: 'connect' },
    bots: { href: '/dashboard/traffic?tab=bots', action: 'connect' },
    alerts: { href: '/dashboard/settings/notifications', action: 'choose' },
  };
  return GUIDE_SETUP_KEYS.filter((key) => key !== 'feed' || sellsOnline).map((key) => ({
    key,
    label: `guide.setup.steps.${key}.title`,
    gain: `guide.setup.steps.${key}.gain`,
    ...steps[key],
  }));
}

/**
 * "For your team" (the owner, 2 Jan 2027): the settings that make working
 * together easier, for Admins, under the recommended setup and behind a
 * button of the finished first week. All of it is optional; what the plan
 * doesn't have isn't listed.
 */
export const GUIDE_TEAM_KEYS = [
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
] as const;
export type GuideTeamKey = (typeof GUIDE_TEAM_KEYS)[number];
export type GuideTeamState = GuideListState<GuideTeamKey>;

/** The Guide on "For your team". */
export const GUIDE_TEAM_HREF = '/dashboard/guide?area=team';

/** Asks a Guide already open to go to the area its address now names. */
export const GUIDE_AREA_EVENT = 'ansvisor:guide-area';

export function guideTeamSteps({
  sections,
  canUse,
  manyBrands,
}: {
  /** The Settings sections the person has, by id. */
  sections: ReadonlySet<string>;
  canUse: (feature: Feature) => boolean;
  /** The plan can have more than one brand, or there are more already. */
  manyBrands: boolean;
}): GuideListStep<GuideTeamKey>[] {
  // Team, or Team & access with the new Chat on; its views are only there.
  const views = !sections.has('team');
  const team = `/dashboard/settings/${views ? 'roles-access' : 'team'}`;
  const steps: Record<
    GuideTeamKey,
    Pick<GuideListStep<GuideTeamKey>, 'href' | 'action'> & { shown?: boolean }
  > = {
    invite: { href: team, action: 'invite' },
    menu: { href: '/dashboard/settings/menu-access', action: 'set' },
    roles: {
      href: `${team}?view=roles`,
      action: 'add',
      shown: views && canUse('custom_roles'),
    },
    brands: { href: team, action: 'choose', shown: manyBrands },
    slack: { href: integration('slack'), action: 'connect', shown: canUse('slack_notifications') },
    emails: { href: '/dashboard/settings/notifications', action: 'choose' },
    chat: { href: '/dashboard/settings/chat', action: 'choose', shown: sections.has('chat') },
    twoFactor: { href: '/dashboard/settings/account', action: 'turnOn' },
    sso: { href: `${team}?view=sso`, action: 'connect', shown: views && canUse('sso_saml') },
    ip: { href: `${team}?view=sso`, action: 'set', shown: views && canUse('ip_allowlist') },
  };
  return GUIDE_TEAM_KEYS.filter((key) => steps[key].shown !== false).map((key) => ({
    key,
    label: `guide.team.steps.${key}.title`,
    gain: `guide.team.steps.${key}.gain`,
    href: steps[key].href,
    action: steps[key].action,
  }));
}
