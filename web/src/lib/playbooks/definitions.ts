/**
 * Playbooks (Action Center's first tab, owner 2026-12-01 and 12-04): for
 * each site type, one goal (its outcome, owner 2026-12-22: more sales,
 * demos, customers or sign-ups from AI) and three routes to it a brand can
 * pick; each route is a 14-day road map in four phases. Setup and the data
 * phase are the same for every route of a type; the last two phases are the
 * route's own, and end in the type's `convert` steps, which turn the new AI
 * visits into the outcome. In the code and the records a route is an
 * "option" (brand_playbooks.option).
 *
 * Every step does work, it isn't text (owner, 12-04): its actions open the
 * screen or flow that does it (connect, add the suggestions, the Content
 * Editor with a brief, an agent, give it to a person), and its rule ticks it
 * from the brand's data, never by hand (lib/playbooks/state.ts). The words
 * are the messages' (playbooks.*), keyed by the option and step keys here.
 *
 * Step keys are unique across every playbook: a brand's records
 * (brand_playbook_steps, 00584) are keyed by them, and switching the goal
 * keeps the steps done.
 */

import type { SiteType } from '@/lib/content/page-types';
import type { PageType } from '@/lib/content/drafts';
import { CATALOG_SETTINGS_PATH } from '@/lib/content/feed-match';
import { CONVERSION_SETUP_HREF } from '@/lib/conversion-setup';
import { sectionFor } from '@/lib/prompts-routes';
import { ACTION_CENTER_KPIS } from '@/lib/action-center/tabs';

export type PlaybookPhase = 'setup' | 'data' | 'win' | 'grow';
export const PLAYBOOK_PHASES: readonly PlaybookPhase[] = ['setup', 'data', 'win', 'grow'];

/** Who does the step: the Action Center's roles, and Ansvisor for a wait. */
export type StepOwner = 'manager' | 'content' | 'tech' | 'auto';

/** A page whose first visit ticks a step (Getting started's page records, getting_started_page_opened). */
export type PlaybookPage = 'products' | 'competitors' | 'citations' | 'mentions';

/**
 * How the brand's data shows a step done. Counts of drafts, audits and agent
 * runs are since the playbook started; the setup's are the brand's as they
 * stand, as Getting started's.
 */
export type DoneRule =
  | { kind: 'catalog' }
  | { kind: 'snippet' }
  /**
   * A way of measuring customers from AI visits is ready (00617). Listed only
   * where conversion setup is pointed to (lib/conversion-setup.ts).
   */
  | { kind: 'conversions' }
  | { kind: 'google' }
  | { kind: 'hubspot' }
  /** Prompt locations used, as a share of the plan's (a brand's 25 where it has no limit). */
  | { kind: 'prompts_quota'; share: number }
  | { kind: 'competitors'; min: number }
  /** A KPI saved (Getting started's rule: one set before it started counts). */
  | { kind: 'kpis' }
  /** Active topics tracked. */
  | { kind: 'topics'; min: number }
  /** Days since the brand's first answer. */
  | { kind: 'data_days'; days: number }
  | { kind: 'opened'; page: PlaybookPage }
  /** Content Editor drafts made ready or published, of a page type when given. */
  | { kind: 'drafts'; method: 'create' | 'optimize'; min: number; pageTypes?: readonly string[] }
  | { kind: 'audit' }
  | { kind: 'agent_run' }
  /** Active prompts more than when the playbook started. */
  | { kind: 'prompts_added'; min: number }
  /** The day's come and the step was opened from the playbook on or after it (the report). */
  | { kind: 'day'; day: number };

/**
 * What a step's button does. `label` keys playbooks.actions.*; `primary`
 * is the step's main button (one per step).
 */
export type StepAction = { label: string; primary?: boolean } & (
  | { kind: 'link'; href: string }
  | { kind: 'editor'; method: 'create' | 'optimize'; pageType?: PageType }
  /** The ready agent the step sets up (Agent Center › Ready to use). */
  | { kind: 'agent'; preset: string }
  | { kind: 'connect'; provider: 'google' | 'hubspot' }
  | { kind: 'add_prompts' }
  | { kind: 'add_competitors' }
  | { kind: 'assign' }
);

export interface PlaybookStepDef {
  key: string;
  phase: PlaybookPhase;
  owner: StepOwner;
  /** About how long the step takes a person, in minutes (a wait: its days in `done`). */
  minutes: number;
  done: DoneRule;
  actions: readonly StepAction[];
}

/** The measure a goal moves (its value read in lib/playbooks/goal.ts). */
export type GoalMetric =
  | 'shelf_share'
  | 'category_visibility'
  | 'prompts_won'
  | 'comparison_visibility'
  | 'lists_present'
  | 'recommend_rank'
  | 'positive_share'
  | 'feature_visibility'
  | 'alternative_visibility';

export interface PlaybookOptionDef {
  key: string;
  goal: GoalMetric;
  /** The goal's own steps: phases win and grow. */
  steps: readonly PlaybookStepDef[];
}

/** The one goal of a site type's playbook: the outcome every route leads to (playbooks.outcomes.*). */
export type PlaybookOutcome = 'ai_sales' | 'ai_leads' | 'ai_customers' | 'ai_signups';

export interface PlaybookDef {
  type: SiteType;
  outcome: PlaybookOutcome;
  /** Setup and data phases, the same for every option. */
  shared: readonly PlaybookStepDef[];
  /** The routes to the outcome; each one's last phase ends in the type's convert steps. */
  options: readonly PlaybookOptionDef[];
}

// ---- Links: the pages a step opens ----
const INTEGRATIONS = '/dashboard/settings/integrations';
const CATALOG = CATALOG_SETTINGS_PATH;
const TRAFFIC = '/dashboard/traffic';
const SUGGESTIONS = sectionFor('all', 'suggestions').href;
const COMPETITORS = '/dashboard/competitors';
const SHELF = '/dashboard/shopping';
const READINESS = '/dashboard/shopping?tab=readiness';
const CITATIONS = '/dashboard/citations';
const MENTIONS = '/dashboard/mentions';
const REPORTS = '/dashboard/reports';
const AUDIT = '/dashboard/audit';
const ACTIONS = '/dashboard/action-center/actions';
const KPIS = ACTION_CENTER_KPIS;
const TOPICS = sectionFor('topics', 'tracked').href;

const assign: StepAction = { label: 'assign', kind: 'assign' };
const link = (label: string, href: string, primary = false): StepAction => ({
  label,
  kind: 'link',
  href,
  ...(primary ? { primary } : {}),
});
const editor = (
  method: 'create' | 'optimize',
  pageType?: PageType,
  primary = true,
): StepAction => ({
  label: method === 'optimize' ? 'open_in_editor' : 'start_in_editor',
  kind: 'editor',
  method,
  ...(pageType ? { pageType } : {}),
  ...(primary ? { primary } : {}),
});
/** Let an agent do it: the ready agent `preset` (lib/chat/agents/catalog.json), set up for the brand. */
const agent = (preset: string, primary = false): StepAction => ({
  label: 'agent',
  kind: 'agent',
  preset,
  ...(primary ? { primary } : {}),
});

// ---- Shared steps ----
const step = (
  key: string,
  phase: PlaybookPhase,
  owner: StepOwner,
  minutes: number,
  done: DoneRule,
  actions: readonly StepAction[],
): PlaybookStepDef => ({ key, phase, owner, minutes, done, actions });

const FEED = step('feed', 'setup', 'tech', 5, { kind: 'catalog' }, [
  link('connect_store', CATALOG, true),
  assign,
]);
const SNIPPET = step('snippet', 'setup', 'tech', 10, { kind: 'snippet' }, [
  link('copy_snippet', TRAFFIC, true),
  assign,
]);
// Once AI visits come in, for admins and managers until a source is ready (owner 2026-12-13).
const CONVERSIONS = step('conversions', 'setup', 'manager', 3, { kind: 'conversions' }, [
  link('set_up_conversions', CONVERSION_SETUP_HREF, true),
  assign,
]);
const GOOGLE = step('google', 'setup', 'manager', 2, { kind: 'google' }, [
  { label: 'connect_google', kind: 'connect', provider: 'google', primary: true },
  assign,
]);
const HUBSPOT = step('hubspot', 'setup', 'tech', 10, { kind: 'hubspot' }, [
  { label: 'connect_hubspot', kind: 'connect', provider: 'hubspot', primary: true },
  link('see_integrations', INTEGRATIONS),
]);
const PROMPTS = step('prompts', 'setup', 'manager', 5, { kind: 'prompts_quota', share: 0.8 }, [
  { label: 'add_prompts', kind: 'add_prompts', primary: true },
  link('review_first', SUGGESTIONS),
]);
const competitors = (min: number) =>
  step('competitors', 'setup', 'manager', 2, { kind: 'competitors', min }, [
    { label: 'add_competitors', kind: 'add_competitors', primary: true },
    link('choose', COMPETITORS),
  ]);
// Getting started's set-up steps the setup phase took over (owner 2026-12-04, decision 1).
const KPI_STEP = step('kpis', 'setup', 'manager', 3, { kind: 'kpis' }, [
  link('set_kpis', KPIS, true),
  assign,
]);
const TOPIC_STEP = step('topics', 'setup', 'manager', 5, { kind: 'topics', min: 3 }, [
  link('track_topics', TOPICS, true),
  assign,
]);
const FIRST_WEEK = step('first_week', 'data', 'auto', 0, { kind: 'data_days', days: 7 }, []);
const SEE_SHELF = step('see_shelf', 'data', 'manager', 3, { kind: 'opened', page: 'products' }, [
  link('open_shelf', SHELF, true),
]);
const report = (key: string) =>
  step(key, 'grow', 'manager', 5, { kind: 'day', day: 14 }, [link('plan_report', REPORTS, true)]);

// Recommendation questions: B2C's first route, and B2B's third (owner 2026-12-22).
const RECOMMEND: PlaybookOptionDef = {
  key: 'recommend',
  goal: 'recommend_rank',
  steps: [
    step('recommend_pages', 'win', 'content', 120, { kind: 'drafts', method: 'optimize', min: 3 }, [
      editor('optimize'),
      agent('aeo-operator'),
    ]),
    step('recommend_sources', 'win', 'manager', 60, { kind: 'opened', page: 'citations' }, [
      link('see_differences', CITATIONS, true),
    ]),
    report('recommend_measure'),
  ],
};

// B2B's convert steps (its "Demos & sign-ups" goal until 2026-12-22): every
// B2B route ends in them, before its day-14 report.
const B2B_CONVERT: readonly PlaybookStepDef[] = [
  step('demand_bridges', 'grow', 'tech', 60, { kind: 'drafts', method: 'optimize', min: 3 }, [
    link('see_pages', ACTIONS, true),
    assign,
  ]),
  step(
    'demand_landing',
    'grow',
    'content',
    60,
    {
      kind: 'drafts',
      method: 'optimize',
      min: 1,
      pageTypes: ['feature_page', 'solution_page'],
    },
    [editor('optimize', 'solution_page')],
  ),
];

/** A route with the type's convert steps put in front of its day-14 report (its last step). */
const withConvert = (
  option: PlaybookOptionDef,
  convert: readonly PlaybookStepDef[],
): PlaybookOptionDef => ({
  ...option,
  steps: [...option.steps.slice(0, -1), ...convert, ...option.steps.slice(-1)],
});

// ---- The four playbooks ----
export const PLAYBOOKS: Record<SiteType, PlaybookDef> = {
  ecommerce: {
    type: 'ecommerce',
    outcome: 'ai_sales',
    shared: [
      FEED,
      SNIPPET,
      CONVERSIONS,
      GOOGLE,
      PROMPTS,
      competitors(8),
      TOPIC_STEP,
      KPI_STEP,
      FIRST_WEEK,
      SEE_SHELF,
    ],
    options: [
      {
        key: 'shelf',
        goal: 'shelf_share',
        steps: [
          step(
            'shelf_product_pages',
            'win',
            'content',
            120,
            { kind: 'drafts', method: 'optimize', min: 5, pageTypes: ['product_page'] },
            [editor('optimize', 'product_page'), agent('product-answer-pages'), assign],
          ),
          step('shelf_feed_gaps', 'win', 'tech', 60, { kind: 'opened', page: 'products' }, [
            link('list_products', READINESS, true),
            assign,
          ]),
          step(
            'shelf_product_post',
            'win',
            'content',
            60,
            { kind: 'drafts', method: 'create', min: 1, pageTypes: ['blog_post', 'guide'] },
            [editor('create', 'blog_post'), agent('product-answer-pages')],
          ),
          step(
            'shelf_category_guide',
            'win',
            'content',
            60,
            { kind: 'drafts', method: 'create', min: 1, pageTypes: ['buying_guide'] },
            [editor('create', 'buying_guide')],
          ),
          step(
            'shelf_why_not',
            'grow',
            'content',
            30,
            { kind: 'drafts', method: 'optimize', min: 8, pageTypes: ['product_page'] },
            [link('go_to_shelves', SHELF, true)],
          ),
          step('shelf_agent', 'grow', 'manager', 2, { kind: 'agent_run' }, [
            agent('shopping-feed-advisor', true),
          ]),
          report('shelf_measure'),
        ],
      },
      {
        key: 'category',
        goal: 'category_visibility',
        steps: [
          step(
            'category_pages',
            'win',
            'content',
            120,
            {
              kind: 'drafts',
              method: 'optimize',
              min: 3,
              pageTypes: ['category_page', 'collection_page'],
            },
            [editor('optimize', 'category_page'), agent('aeo-operator')],
          ),
          step(
            'category_guides',
            'win',
            'content',
            120,
            { kind: 'drafts', method: 'create', min: 2, pageTypes: ['buying_guide'] },
            [editor('create', 'buying_guide')],
          ),
          step(
            'category_bridges',
            'win',
            'tech',
            30,
            { kind: 'drafts', method: 'optimize', min: 1, pageTypes: ['blog_post', 'guide'] },
            [link('see_links', ACTIONS, true), assign],
          ),
          step('category_prompts', 'grow', 'manager', 3, { kind: 'prompts_added', min: 30 }, [
            { label: 'add_prompts', kind: 'add_prompts', primary: true },
          ]),
          report('category_measure'),
        ],
      },
      {
        key: 'rival',
        goal: 'prompts_won',
        steps: [
          step('rival_close', 'win', 'content', 60, { kind: 'opened', page: 'competitors' }, [
            link('open_prompts', COMPETITORS, true),
            agent('competitor-watch'),
          ]),
          step(
            'rival_compare',
            'win',
            'content',
            60,
            { kind: 'drafts', method: 'create', min: 1, pageTypes: ['comparison', 'alternatives'] },
            [editor('create', 'comparison')],
          ),
          step('rival_sources', 'win', 'manager', 60, { kind: 'opened', page: 'citations' }, [
            link('see_sources', CITATIONS, true),
          ]),
          step('rival_agent', 'grow', 'manager', 2, { kind: 'agent_run' }, [
            agent('competitor-watch', true),
          ]),
          report('rival_measure'),
        ],
      },
    ],
  },

  b2b: {
    type: 'b2b',
    outcome: 'ai_leads',
    shared: [
      SNIPPET,
      CONVERSIONS,
      GOOGLE,
      HUBSPOT,
      PROMPTS,
      competitors(6),
      TOPIC_STEP,
      KPI_STEP,
      FIRST_WEEK,
    ],
    options: (
      [
        {
          key: 'compare',
          goal: 'comparison_visibility',
          steps: [
            step(
              'compare_pages',
              'win',
              'content',
              120,
              { kind: 'drafts', method: 'create', min: 2, pageTypes: ['comparison'] },
              [editor('create', 'comparison'), agent('alternatives-comparison-pages')],
            ),
            step(
              'compare_alternatives',
              'win',
              'content',
              60,
              { kind: 'drafts', method: 'create', min: 1, pageTypes: ['alternatives'] },
              [editor('create', 'alternatives')],
            ),
            step('compare_schema', 'win', 'tech', 60, { kind: 'audit' }, [
              link('run_audit', AUDIT, true),
              assign,
            ]),
            step('compare_reviews', 'grow', 'manager', 60, { kind: 'opened', page: 'citations' }, [
              link('see_sources', CITATIONS, true),
            ]),
            report('compare_measure'),
          ],
        },
        {
          key: 'lists',
          goal: 'lists_present',
          steps: [
            step(
              'lists_own',
              'win',
              'content',
              120,
              { kind: 'drafts', method: 'create', min: 1, pageTypes: ['best_of', 'guide'] },
              [editor('create', 'best_of'), agent('content-plan-builder')],
            ),
            step('lists_outreach', 'win', 'manager', 60, { kind: 'opened', page: 'citations' }, [
              link('see_lists', CITATIONS, true),
            ]),
            report('lists_measure'),
          ],
        },
        RECOMMEND,
      ] satisfies PlaybookOptionDef[]
    ).map((option) => withConvert(option, B2B_CONVERT)),
  },

  b2c: {
    type: 'b2c',
    outcome: 'ai_customers',
    shared: [
      SNIPPET,
      CONVERSIONS,
      GOOGLE,
      PROMPTS,
      competitors(5),
      TOPIC_STEP,
      KPI_STEP,
      FIRST_WEEK,
    ],
    options: [
      RECOMMEND,
      {
        key: 'trust',
        goal: 'positive_share',
        steps: [
          step('trust_mentions', 'win', 'manager', 60, { kind: 'opened', page: 'mentions' }, [
            link('open_sources', MENTIONS, true),
          ]),
          step(
            'trust_about',
            'win',
            'content',
            60,
            { kind: 'drafts', method: 'optimize', min: 1 },
            [editor('optimize')],
          ),
          report('trust_measure'),
        ],
      },
      {
        key: 'consumer_rival',
        goal: 'prompts_won',
        steps: [
          step(
            'consumer_rival_close',
            'win',
            'content',
            60,
            { kind: 'opened', page: 'competitors' },
            [link('open_prompts', COMPETITORS, true)],
          ),
          report('consumer_rival_measure'),
        ],
      },
    ],
  },

  app: {
    type: 'app',
    outcome: 'ai_signups',
    shared: [
      SNIPPET,
      CONVERSIONS,
      GOOGLE,
      PROMPTS,
      competitors(6),
      TOPIC_STEP,
      KPI_STEP,
      FIRST_WEEK,
    ],
    options: [
      {
        key: 'best',
        goal: 'lists_present',
        steps: [
          step(
            'best_posts',
            'win',
            'content',
            120,
            { kind: 'drafts', method: 'create', min: 1, pageTypes: ['best_of'] },
            [editor('create', 'best_of'), agent('content-plan-builder')],
          ),
          step(
            'best_store_copy',
            'win',
            'content',
            30,
            { kind: 'drafts', method: 'optimize', min: 1, pageTypes: ['feature_page'] },
            [editor('optimize', 'feature_page')],
          ),
          report('best_measure'),
        ],
      },
      {
        key: 'features',
        goal: 'feature_visibility',
        steps: [
          step(
            'features_pages',
            'win',
            'content',
            180,
            { kind: 'drafts', method: 'create', min: 4, pageTypes: ['feature_page', 'help_faq'] },
            [editor('create', 'feature_page')],
          ),
          report('features_measure'),
        ],
      },
      {
        key: 'alt',
        goal: 'alternative_visibility',
        steps: [
          step(
            'alt_page',
            'win',
            'content',
            120,
            { kind: 'drafts', method: 'create', min: 1, pageTypes: ['alternatives', 'comparison'] },
            [editor('create', 'alternatives')],
          ),
          report('alt_measure'),
        ],
      },
    ],
  },
};

/** The playbook of a site type. */
export function playbookFor(type: SiteType): PlaybookDef {
  return PLAYBOOKS[type];
}

/** The option of a site type's playbook by its key, or null for one it doesn't have. */
export function optionFor(
  type: SiteType,
  key: string | null | undefined,
): PlaybookOptionDef | null {
  return PLAYBOOKS[type].options.find((o) => o.key === key) ?? null;
}

/** Every option and step key of every playbook, for the copy's and the records' checks. */
export function allPlaybookKeys(): { options: string[]; steps: string[] } {
  const options: string[] = [];
  const steps = new Set<string>();
  for (const pb of Object.values(PLAYBOOKS)) {
    for (const s of pb.shared) steps.add(s.key);
    for (const o of pb.options) {
      options.push(o.key);
      for (const s of o.steps) steps.add(s.key);
    }
  }
  // A route can serve two types (Recommendations: B2C and B2B): its key once.
  return { options: [...new Set(options)], steps: [...steps] };
}

/**
 * The messages of a phase's name and line (playbooks.*): a type whose
 * routes end in convert steps (B2B) names its last phase for them.
 */
export function phaseMessages(
  type: SiteType,
  phase: PlaybookPhase,
): { name: string; about: string } {
  const outcome = PLAYBOOKS[type].outcome;
  return phase === 'grow' && outcome === 'ai_leads'
    ? { name: `outcomes.${outcome}.grow`, about: `outcomes.${outcome}.growAbout` }
    : { name: `phases.${phase}.name`, about: `phases.${phase}.about` };
}
