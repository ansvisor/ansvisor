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
  'team',
  'keywords',
  'rules',
  'audit',
  'cms',
  'bots',
  'alerts',
] as const;
export type GuideSetupKey = (typeof GUIDE_SETUP_KEYS)[number];

export interface GuideSetupState {
  /** The steps already done. */
  done: GuideSetupKey[];
  /** The steps the workspace's plan doesn't have. */
  locked: GuideSetupKey[];
}

export interface GuideSetupStep {
  key: GuideSetupKey;
  /** Its name: a full key of the messages. */
  label: string;
  href: string;
  /** Its button's word: `guide.setup.actions.{action}`. */
  action: 'connect' | 'add' | 'invite' | 'run' | 'choose';
}

const integration = (key: string) => `/dashboard/settings/integrations?integration=${key}`;

/** The steps a person gets, in order: the feed for a store, the invite for an admin. */
export function guideSetupSteps({
  brandId,
  sellsOnline,
  canInvite,
  teamSection,
}: {
  brandId: string;
  sellsOnline: boolean;
  canInvite: boolean;
  /** Where the team is in Settings: Team, or Team & access with the new Chat on. */
  teamSection: string;
}): GuideSetupStep[] {
  const steps: Record<GuideSetupKey, Omit<GuideSetupStep, 'key' | 'label'>> = {
    snippet: { href: '/dashboard/traffic', action: 'add' },
    gsc: { href: integration('google-search-console'), action: 'connect' },
    ga: { href: integration('google-analytics'), action: 'connect' },
    feed: { href: CATALOG_SETTINGS_PATH, action: 'add' },
    team: { href: `/dashboard/settings/${teamSection}`, action: 'invite' },
    keywords: { href: '/dashboard/prompts/suggestions?keywords=1', action: 'add' },
    rules: { href: `/dashboard/settings/brands/${brandId}#content-rules`, action: 'add' },
    audit: { href: '/dashboard/audit', action: 'run' },
    cms: { href: '/dashboard/settings/integrations?filter=cms', action: 'connect' },
    bots: { href: '/dashboard/traffic?tab=bots', action: 'connect' },
    alerts: { href: '/dashboard/settings/notifications', action: 'choose' },
  };
  return GUIDE_SETUP_KEYS.filter(
    (key) => (key !== 'feed' || sellsOnline) && (key !== 'team' || canInvite),
  ).map((key) => ({ key, label: `guide.setup.steps.${key}.title`, ...steps[key] }));
}
