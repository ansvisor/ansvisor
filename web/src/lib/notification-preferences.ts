/**
 * A person's own e-mail choices (Settings › Notifications, "Your e-mails",
 * 00554): which e-mails Ansvisor sends them and how often, for All my brands
 * or one brand, and the rules shared by the page and its server actions.
 *
 * Until someone saves, every optional e-mail is off but the AI budget and
 * the trial's tips (owner 2026-12-25, #3817): people turn on what they want,
 * and the senders treat them the same (server notifications/choices.js and
 * pulse/audience.js). Saved choices always win.
 */

export const NOTIFICATION_FREQUENCIES = [
  'instant',
  'daily',
  'weekly',
  'notable',
  'on',
  'off',
] as const;
export type NotificationFrequency = (typeof NOTIFICATION_FREQUENCIES)[number];

export type NotificationDelivery = 'per_brand' | 'combined';

export const NOTIFICATION_GROUPS = [
  'visibility',
  'traffic',
  'actions',
  'agents',
  'audit',
  'content',
  'trial',
  'account',
] as const;
export type NotificationGroup = (typeof NOTIFICATION_GROUPS)[number];

export const NOTIFICATION_KINDS = [
  'daily_pulse',
  'visibility_threshold',
  'traffic_digest',
  'critical_action',
  'due_actions',
  'weekly_actions',
  'run_finished',
  'audit_finished',
  'score_dropped',
  'drafts_review',
  'ai_usage',
  'trial_tips',
  'monthly_summary',
  'change_alerts',
  'creators_week',
] as const;
export type NotificationKind = (typeof NOTIFICATION_KINDS)[number];

export interface NotificationKindSpec {
  kind: NotificationKind;
  group: NotificationGroup;
  /** The choices offered, in order. */
  options: readonly NotificationFrequency[];
  /** Which words the choices take on the page (messages settings.yourEmails.options). */
  labels: 'pulse' | 'instant' | 'digest' | 'weekly' | 'onoff';
  /** The choice of someone who hasn't saved: Off, but for the AI budget and the trial's tips. */
  fallback: NotificationFrequency;
  /** Set per brand (All my brands, or one brand); else the workspace's, Account e-mails. */
  brandScoped: boolean;
  /** No sender yet: saved, and sent once a later release adds it. */
  comingSoon: boolean;
}

const INSTANT = ['instant', 'daily', 'off'] as const;
const DIGEST = ['daily', 'weekly', 'off'] as const;
const WEEKLY = ['weekly', 'off'] as const;

/** The e-mails a person picks, in the page's order. */
export const NOTIFICATION_KIND_SPECS: readonly NotificationKindSpec[] = [
  {
    kind: 'daily_pulse',
    group: 'visibility',
    options: ['daily', 'weekly', 'notable', 'off'],
    labels: 'pulse',
    // Weekly comes in the brand's weekly e-mail, with the other Weekly ones.
    fallback: 'off',
    brandScoped: true,
    comingSoon: false,
  },
  {
    // The brand's Visibility score fell below the line its Admins and
    // Managers set (00607, Visibility score alerts). Each person turns it on.
    kind: 'visibility_threshold',
    group: 'visibility',
    options: ['on', 'off'],
    labels: 'onoff',
    fallback: 'off',
    brandScoped: true,
    comingSoon: false,
  },
  {
    // A brand's or a competitor's sharp change, held over 3 or 7 days (00691,
    // Change alerts; server notifications/change-alerts-send.js). At most
    // one a day per brand.
    kind: 'change_alerts',
    group: 'visibility',
    options: ['on', 'off'],
    labels: 'onoff',
    fallback: 'off',
    brandScoped: true,
    comingSoon: false,
  },
  {
    // Last month on one screen, for each brand, on the 1st (server
    // notifications/monthly-summary-send.js).
    kind: 'monthly_summary',
    group: 'visibility',
    options: ['on', 'off'],
    labels: 'onoff',
    fallback: 'off',
    brandScoped: true,
    comingSoon: false,
  },
  {
    kind: 'traffic_digest',
    group: 'traffic',
    options: WEEKLY,
    labels: 'weekly',
    fallback: 'off',
    brandScoped: true,
    comingSoon: false,
  },
  {
    kind: 'critical_action',
    group: 'actions',
    options: INSTANT,
    labels: 'instant',
    fallback: 'off',
    brandScoped: true,
    comingSoon: false,
  },
  {
    kind: 'due_actions',
    group: 'actions',
    options: DIGEST,
    labels: 'digest',
    fallback: 'off',
    brandScoped: true,
    comingSoon: false,
  },
  {
    kind: 'weekly_actions',
    group: 'actions',
    options: WEEKLY,
    labels: 'weekly',
    fallback: 'off',
    brandScoped: true,
    comingSoon: false,
  },
  {
    kind: 'run_finished',
    group: 'agents',
    options: INSTANT,
    labels: 'instant',
    fallback: 'off',
    brandScoped: true,
    comingSoon: false,
  },
  {
    kind: 'audit_finished',
    group: 'audit',
    options: INSTANT,
    labels: 'instant',
    fallback: 'off',
    brandScoped: true,
    comingSoon: false,
  },
  {
    kind: 'score_dropped',
    group: 'audit',
    options: INSTANT,
    labels: 'instant',
    fallback: 'off',
    brandScoped: true,
    comingSoon: false,
  },
  {
    kind: 'drafts_review',
    group: 'content',
    options: DIGEST,
    labels: 'digest',
    fallback: 'off',
    brandScoped: true,
    comingSoon: false,
  },
  {
    // Influencers (00839): the followed whose new piece AI answers cited, in
    // the Monday summary (server notifications/creators-week.js).
    kind: 'creators_week',
    group: 'content',
    options: WEEKLY,
    labels: 'weekly',
    fallback: 'off',
    brandScoped: true,
    comingSoon: false,
  },
  {
    kind: 'ai_usage',
    group: 'account',
    options: ['on', 'off'],
    labels: 'onoff',
    fallback: 'on',
    brandScoped: false,
    comingSoon: false,
  },
  {
    // The free trial's few e-mails (server lifecycle-emails), for everyone.
    kind: 'trial_tips',
    group: 'trial',
    options: ['on', 'off'],
    labels: 'onoff',
    fallback: 'on',
    brandScoped: false,
    comingSoon: false,
  },
];

const SPEC_BY_KIND = new Map(NOTIFICATION_KIND_SPECS.map((spec) => [spec.kind, spec]));

export function kindSpec(kind: NotificationKind): NotificationKindSpec {
  return SPEC_BY_KIND.get(kind)!;
}

/** Account e-mails: only Admins pick them. */
export const ADMIN_ONLY_KINDS: readonly NotificationKind[] = ['ai_usage'];

export interface NotificationChoices {
  /** Each kind's choice for All my brands (and the Account e-mails). */
  all: Record<NotificationKind, NotificationFrequency>;
  /** A brand's choices where they differ from All my brands: brand id → kind → choice. */
  brands: Record<string, Partial<Record<NotificationKind, NotificationFrequency>>>;
  delivery: NotificationDelivery;
}

/** A saved row, as notification_preferences holds it. */
export interface NotificationPreferenceRow {
  kind: string;
  brand_id: string | null;
  frequency: string;
  delivery?: string | null;
}

export function isNotificationKind(value: unknown): value is NotificationKind {
  return typeof value === 'string' && SPEC_BY_KIND.has(value as NotificationKind);
}

/** Whether `frequency` is one of the kind's choices. */
export function fitsKind(
  kind: NotificationKind,
  frequency: unknown,
): frequency is NotificationFrequency {
  return kindSpec(kind).options.includes(frequency as NotificationFrequency);
}

/** The choices of someone who hasn't saved: each kind's fallback, whatever their role. */
export function defaultChoices(): NotificationChoices {
  return {
    all: Object.fromEntries(
      NOTIFICATION_KIND_SPECS.map((spec) => [spec.kind, spec.fallback]),
    ) as NotificationChoices['all'],
    brands: {},
    delivery: 'per_brand',
  };
}

/** Saved rows as choices: kinds a row doesn't name keep their default. */
export function choicesFromRows(rows: NotificationPreferenceRow[]): NotificationChoices {
  const choices = defaultChoices();
  for (const row of rows) {
    if (!isNotificationKind(row.kind) || !fitsKind(row.kind, row.frequency)) continue;
    if (row.delivery === 'combined' || row.delivery === 'per_brand')
      choices.delivery = row.delivery;
    if (row.brand_id === null) {
      choices.all[row.kind] = row.frequency;
    } else if (kindSpec(row.kind).brandScoped) {
      choices.brands[row.brand_id] = { ...choices.brands[row.brand_id], [row.kind]: row.frequency };
    }
  }
  return choices;
}

/** A kind's choice for a brand: the brand's own, else All my brands. */
export function choiceFor(
  choices: NotificationChoices,
  kind: NotificationKind,
  brandId: string | null,
): NotificationFrequency {
  return (brandId && choices.brands[brandId]?.[kind]) || choices.all[kind];
}

/**
 * The rows to save for `choices`, checked: every kind's All my brands row,
 * a brand's row only where it differs and only for `brandIds` (the brands
 * the person may use), Account e-mails only for Admins. Delivery is
 * 'per_brand' until one combined e-mail can be sent.
 */
export function rowsFromChoices(
  choices: NotificationChoices,
  { brandIds, isAdmin }: { brandIds: string[]; isAdmin: boolean },
): NotificationPreferenceRow[] {
  const delivery: NotificationDelivery = 'per_brand';
  const allowed = new Set(brandIds);
  const rows: NotificationPreferenceRow[] = [];
  for (const spec of NOTIFICATION_KIND_SPECS) {
    if (!isAdmin && ADMIN_ONLY_KINDS.includes(spec.kind)) continue;
    const all = choices.all?.[spec.kind];
    const frequency = fitsKind(spec.kind, all) ? all : spec.fallback;
    rows.push({ kind: spec.kind, brand_id: null, frequency, delivery });
    if (!spec.brandScoped) continue;
    for (const [brandId, own] of Object.entries(choices.brands ?? {})) {
      const value = own?.[spec.kind];
      if (!allowed.has(brandId) || !fitsKind(spec.kind, value) || value === frequency) continue;
      rows.push({ kind: spec.kind, brand_id: brandId, frequency: value, delivery });
    }
  }
  return rows;
}
