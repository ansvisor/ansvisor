import {
  BarChart3,
  Bot,
  FileBarChart,
  FileText,
  Gauge,
  Globe,
  LayoutDashboard,
  LineChart,
  Megaphone,
  MessageCircleMore,
  Quote,
  ShoppingBag,
  Sparkles,
  Target,
  Users,
  UserSearch,
  UserStar,
} from 'lucide-react';
import type { Feature } from '@/config/plans';

/**
 * A brand-level preference that, when present on a NavItem or a submenu
 * entry, must be `true` on the active brand for it to render at all.
 * Distinct from plan-level `requiredFeature` which downgrades an item to a
 * locked/disabled state when the plan doesn't include it — `requiresBrandPref`
 * hides it entirely so it doesn't appear as a "you could have this if you
 * paid more" hint when the active brand isn't supposed to see it in the first
 * place. `ecommerce`: the brand sells online (isEcommerceBrand: Shopping mode
 * on, or its site type is e-commerce).
 */
export type BrandPrefKey = 'ecommerce';

/** A submenu entry under a NavItem (PROMPT-001). */
export interface NavChild {
  title: string;
  href: string;
  /**
   * For an entry that is a menu section of its own (Brand Visibility's
   * Mentions and Citations, named by their routes): its icon where the
   * sections are listed (menu access). The submenu shows none.
   */
  icon?: React.ComponentType<{ className?: string }>;
  /** On one of its pages, it links to that page: the Editor stays on the draft open. */
  keepsPage?: boolean;
  /** A short tag after the label, e.g. "New". */
  badge?: string;
  /**
   * Where the menu's sections are listed (menu access), its section's name
   * when the menu's own is shorter: Visibility's Products is Product
   * Visibility there, as it was when it was an item of its own.
   */
  sectionTitle?: string;
  /**
   * Shown only on a plan with this feature and for a brand with this
   * preference: off either, the entry is off the menu, not locked
   * (Visibility's Products, as its tab).
   */
  requiredFeature?: Feature;
  requiresBrandPref?: BrandPrefKey;
  /**
   * Only with the new Chat on for the workspace (CHAT_AGENTIC), as an item's
   * flag of that name: off, the entry is on no menu and in no list of the
   * menu's sections. Action Center › Agents.
   */
  requiresChatAgentic?: boolean;
  /**
   * Pages of another address it is also the current entry on: History on
   * KPIs, one of its views; Site Audit's Issues on ?tab=opportunities.
   */
  currentOn?: string[];
}

export interface NavItem {
  title: string;
  href: string;
  /**
   * The area's pages: the tabs on the area's own page (SectionTabs and the
   * area tabs), and the entries under the item in the sidebar and the mobile
   * menu. Every one must be reachable from those tabs:
   * lib/nav-pages-reachable.test.ts checks it. A page's tab at its own query
   * (Site Audit's ?tab=pages) is an entry too, of the same page.
   */
  children?: NavChild[];
  icon: React.ComponentType<{ className?: string }>;
  badge?: string;
  disabled?: boolean;
  requiredFeature?: Feature;
  requiresBrandPref?: BrandPrefKey;
  /**
   * Only with the new Chat on for the workspace (CHAT_AGENTIC): off, the item
   * is on no menu and in no list of the menu's sections, as its pages aren't
   * there either.
   */
  requiresChatAgentic?: boolean;
  /**
   * Only with Ads on (ADS_ENABLED, lib/ads/flag.ts): off, the item is on no
   * menu and in no list of the menu's sections, as its page isn't there
   * either. Ads, while it is in development.
   */
  requiresAds?: boolean;
  /**
   * Only with the customer simulation on (SIMULATION_ENABLED,
   * lib/simulation/flag.ts): off, its section is among the hidden ones
   * (useHiddenMenuSections), so the item is on no menu and in no list of sections.
   */
  requiresSimulation?: boolean;
  /** An outlined "New" pill after the label (NewPill), for a new area: Ads. */
  newPill?: boolean;
}

export interface NavGroup {
  title?: string;
  items: NavItem[];
}

/**
 * The left menu (the owner's decisions of 2026-11-17, from the mockup,
 * replacing 2026-11-11's order). Chat first, in no group. EXECUTION before
 * ANALYTICS (owner, 2026-12-29): what to do, then the numbers behind it.
 * EXECUTION: the Action Center first, as a group of its own tabs (Actions,
 * which holds Today, Playbook and All, owner 2026-12-27; Signals; Agents, at
 * its own address so its menu section, links and Chat's routes stay, only
 * with the new Chat on and a plan with agents), then Simulation (only with
 * SIMULATION_ENABLED), Content, Influencers and Site Audit.
 * ANALYTICS: Prompts (the way in, where a brand with no answers lands:
 * config/home.ts), Visibility, Competitors, AI Referral Traffic, Ads (only
 * with ADS_ENABLED), Reports and Dashboards.
 *
 * The brands page has no item here: the brand switcher above the menu opens
 * it ("Show My All Brands") and the selected brand's settings.
 */
export const dashboardNav: NavGroup[] = [
  /**
   * Chat first, above the groups and in none of them: it is where you ask
   * about anything below, or let the agent do the work. The route stays
   * /dashboard/agent: renaming the URL would break every existing link for a
   * label change, and the sidebar's "Set up" badge keys off that href.
   */
  {
    items: [
      {
        title: 'Chat',
        href: '/dashboard/agent',
        icon: Sparkles,
        requiredFeature: 'ai_agent',
      },
    ],
  },
  {
    title: 'Execution',
    items: [
      // The Action Center first: where the work is, on every menu.
      {
        title: 'Action Center',
        href: '/dashboard/action-center',
        icon: Target,
        children: [
          {
            title: 'Actions',
            // Opens on Today; Playbook and All are its other views (lib/action-center/tabs.ts).
            href: '/dashboard/action-center/today',
            currentOn: [
              '/dashboard/action-center/playbook',
              '/dashboard/action-center/actions',
              // KPIs opens from Actions › Summary (History moved into Actions, PR 6b).
              '/dashboard/action-center/kpis',
            ],
          },
          { title: 'Signals', href: '/dashboard/action-center/signals' },
          {
            title: 'Agents',
            href: '/dashboard/agents',
            icon: Bot,
            // Where menu access lists the sections: under the Action Center's row.
            sectionTitle: 'Agents · in Action Center',
            requiredFeature: 'ai_agent',
            requiresChatAgentic: true,
          },
        ],
      },
      // Customer simulation, new: a test to act on, so in Execution, right after
      // the Action Center (owner, 2027-01-01). The menu says "Simulation"; its
      // page's title keeps the full name. Only with SIMULATION_ENABLED on.
      {
        title: 'Simulation',
        href: '/dashboard/simulation',
        icon: UserSearch,
        requiresSimulation: true,
        newPill: true,
      },
      // Content Editor (CE-001): a group, like Prompts, and new as a whole.
      // Its pages in the order the work goes: Opportunities (today's page,
      // keeping /dashboard/content) finds what to write, the Plan says what
      // to do next (CE-014), the Editor goes back to the draft last opened,
      // else starts a new page, and the Library lists every page written or
      // changed in Ansvisor.
      {
        title: 'Content',
        href: '/dashboard/content',
        icon: FileText,
        requiredFeature: 'content_optimization',
        children: [
          { title: 'Opportunities', href: '/dashboard/content' },
          { title: 'Plan', href: '/dashboard/content/plan' },
          // What is planned and published, week by week (#3478).
          { title: 'Calendar', href: '/dashboard/content/calendar' },
          // A draft open in the editor (CE-004) is under it.
          { title: 'Editor', href: '/dashboard/content/editor', keepsPage: true },
          // Buyers' questions answered on many pages at once (#3867).
          { title: 'FAQs', href: '/dashboard/content/faqs' },
          { title: 'Library', href: '/dashboard/content/library' },
        ],
      },
      {
        title: 'Site Audit',
        href: '/dashboard/audit',
        icon: Gauge,
        requiredFeature: 'content_optimization',
        // Its tabs, one page with each tab at its own address (?tab=), the
        // menu's entries too (owner, 2026-12-16). Issues is the address
        // Opportunities had (?tab=opportunities) too.
        children: [
          { title: 'Overview', href: '/dashboard/audit' },
          { title: 'Pages', href: '/dashboard/audit?tab=pages' },
          {
            title: 'Issues',
            href: '/dashboard/audit?tab=issues',
            currentOn: ['/dashboard/audit?tab=opportunities'],
          },
        ],
      },
      // The people and communities AI answers cite (00838).
      { title: 'Influencers', href: '/dashboard/influencers', icon: UserStar, newPill: true },
      // Ads (ADS-01): earn the AI answer, pay for it, or both. Last of
      // Execution (owner, 2027-01-02; before, last of Analytics' areas), new.
      // With ADS_ENABLED on, or on the cloud in early access. No
      // requiredFeature: Starter opens the page and sees what Growth adds
      // there (DECISIONS J), so the item isn't locked here.
      {
        title: 'Ads',
        href: '/dashboard/ads',
        icon: Megaphone,
        requiresAds: true,
        newPill: true,
      },
    ],
  },
  {
    title: 'Analytics',
    items: [
      // Prompts, then Visibility (owner, 2026-12-29; the other way round since
      // 2026-12-06): what is asked, then where the brand stands in the answers.
      {
        title: 'Prompts',
        href: '/dashboard/prompts',
        icon: Globe,
        children: [
          { title: 'Tracked Prompts', href: '/dashboard/prompts/tracked' },
          { title: 'Prompt Suggestions', href: '/dashboard/prompts/suggestions' },
          // Was the Topics page (/dashboard/topics, which redirects here).
          { title: 'Topics', href: '/dashboard/prompts/topics' },
          { title: 'Query Fan-outs', href: '/dashboard/prompts/fan-outs' },
          // Volumes (/dashboard/prompts/insights) was removed on 2026-12-14:
          // users see a Demand level on Tracked instead, and its address opens Tracked.
        ],
      },
      // Brand Visibility (the owner's mockup): one page with its tabs, a
      // group like Prompts and Content. Each tab keeps its page's address
      // (Mentions & Sentiment, Citations and Product Visibility were items
      // of their own), so every link to them still opens them and each
      // stays a menu section of its own (menu access). Lost prompts left the
      // menu and the tabs (owner, 2026-12-21): Overview's Lost/Won card opens
      // it. Products is Product
      // Visibility (ECOM-spec), for brands that sell online on a plan with
      // it (owner, 2026-11-06), as its tab.
      {
        title: 'Visibility',
        href: '/dashboard/insights',
        icon: BarChart3,
        requiredFeature: 'basic_insights',
        children: [
          { title: 'Overview', href: '/dashboard/insights' },
          { title: 'Mentions', href: '/dashboard/mentions', icon: MessageCircleMore },
          { title: 'Citations', href: '/dashboard/citations', icon: Quote },
          {
            title: 'Products',
            href: '/dashboard/shopping',
            icon: ShoppingBag,
            sectionTitle: 'Product Visibility',
            requiredFeature: 'shopping_analytics',
            requiresBrandPref: 'ecommerce',
          },
        ],
      },
      // The head-to-head with each competitor, after Visibility and Prompts;
      // Visibility's Leaderboard still opens it.
      {
        title: 'Competitors',
        href: '/dashboard/competitors',
        icon: Users,
        requiredFeature: 'competitor_tracking',
      },
      {
        title: 'AI Referral Traffic',
        href: '/dashboard/traffic',
        icon: LineChart,
        requiredFeature: 'advanced_analytics',
      },
      // Reports beside Dashboards (owner, 2026-12-27): both are for
      // showing results to someone else. Brand Visibility's header also opens
      // it, on each of its tabs.
      {
        title: 'Reports',
        href: '/dashboard/reports',
        icon: FileBarChart,
      },
      // Dashboards (#3643): a brand's own views built from the cards above.
      // Last, after the areas they draw on, every plan.
      {
        title: 'Dashboards',
        href: '/dashboard/dashboards',
        icon: LayoutDashboard,
      },
    ],
  },
];
