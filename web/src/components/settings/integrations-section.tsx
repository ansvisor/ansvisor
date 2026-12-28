'use client';

import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import { useCaughtErrorText, useServerErrorText } from '@/hooks/use-server-error';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  AppWindow,
  BarChart3,
  CodeXml,
  Database,
  GitPullRequest,
  Globe,
  Layers,
  LayoutTemplate,
  Loader2,
  MessagesSquare,
  Newspaper,
  Package,
  Plug,
  Radar,
  Boxes,
  Rocket,
  Search,
  ShoppingBag,
  Slack,
  Store,
  Terminal,
  Unplug,
  Users,
  Workflow,
  type LucideIcon,
} from 'lucide-react';
import { useTranslations } from 'next-intl';
import {
  disconnectIntegration,
  getGscBrandMappings,
  setBrandGscProperty,
  getGaBrandMappings,
  setBrandGaProperty,
  type IntegrationProvider,
  type IntegrationStatus,
} from '@/lib/actions/integrations';
import {
  readGaProperties,
  readGscProperties,
  readIntegrationStatus,
  readIntegrationsConfig,
  isTimeout,
  withReadTimeout,
  type IntegrationFailure,
  type IntegrationResult,
} from '@/lib/integrations-client';
import { matchProperty } from '@/lib/property-match';
import { MERCHANT_CENTER_LABEL } from '@/lib/catalog';
import { siteConfig } from '@/config/site';
import {
  SOON_INTEGRATIONS,
  type IntegrationCategory,
  type SoonIntegration,
} from '@/config/integrations-soon';
import {
  INTEGRATION_FILTERS,
  addressWith,
  integrationReturnUrl,
  filterFromAddress,
  integrationFromAddress,
  isCategoryFilter,
  resolveIntegrationRequest,
  type IntegrationFilter,
} from '@/lib/integration-links';
import { AREA_TABS, areaTabClass } from '@/components/layout/area-tabs';
import {
  CatalogSourcesCard,
  type CatalogSourcesRead,
  type StoreConnectorsRead,
} from './catalog-sources-card';
import { CatalogCategoryPages } from './catalog-category-pages';
import { TopicCategories } from './topic-categories';
import { FramerCard } from './framer-card';
import { GhostCard } from './ghost-card';
import { ContentfulCard } from './contentful-card';
import { StrapiCard } from './strapi-card';
import { DirectusCard } from './directus-card';
import { PayloadCmsCard } from './payload-cms-card';
import { SanityCard } from './sanity-card';
import { GitHubCard } from './github-card';
import { HubspotCard } from './hubspot-card';
import { IndexNowCard } from './indexnow-card';
import { BingWebmasterCard } from './bing-webmaster-card';
import { GoogleAccountsOverview } from '@/components/settings/google-accounts-overview';
import { MerchantCenterAccounts } from './merchant-center-accounts';
import { WebflowCard } from './webflow-card';
import { BusinessHubCard, useBusinessHubSetup } from './business-hub-card';
import { SampleDataBadge } from './sample-data-badge';
import { SlackCard } from './slack-card';
import { WixCard } from './wix-card';
import { WordPressCard } from './wordpress-card';
import { WAREHOUSE_EXPORT_KEY, WarehouseExportCard } from './warehouse-export-card';
import { InfoTip } from './info-tip';
import {
  IntegrationReportContext,
  IntegrationStatusBadge,
  isConnectedReport,
  reportForInstall,
  useReportIntegration,
  useReportIntegrationMeta,
  type IntegrationReport,
  type IntegrationReporter,
} from './integration-status';
import { AiBuilderPanel } from './ai-builder-panel';
import { AiBuilderTile, BuiltInTile, IntegrationMark, IntegrationTile } from './integration-tile';
import { integrationLogo } from '@/config/integration-logos';
import { PLANS } from '@/config/plans';
import { AI_BUILDERS, aiBuilder } from '@/config/ai-builders';
import {
  GUIDE_INTEGRATIONS,
  REPO_TOOLS_URL,
  SEARCH_WORDS,
  guidePlan,
  type GuideIntegration,
  type GuideLine,
} from '@/config/integrations-guides';
import { BRANDS_SETTINGS_PATH, conversionsSettingsPath } from '@/lib/brand-path';
import { matchesSearch } from '@/lib/integration-search';
import { Input } from '@/components/ui/input';
import { SoonIntegrations } from './integrations-soon';
import { useIntegrationConnect } from '@/hooks/use-integration-connect';
import { useUpgradeGate } from '@/components/providers/upgrade-gate';
import { useDemoBrand } from '@/components/providers/demo-brand-provider';
import { usePlanContext } from '@/components/providers/plan-provider';
import { useBrandStore } from '@/stores/use-brand-store';
import type { Brand } from '@/types';
import {
  DEMO_ANALYTICS_PROPERTY_ID,
  demoIntegration,
  demoSearchConsoleProperty,
} from '@/lib/demo/integrations';

/**
 * Settings › Integrations (#577, Google Analytics added in #658), as cards
 * and a drawer (the redesign, 2026-11-30).
 *
 * The page lists every live integration as a card: its group, a line on what
 * it does, its state, a short meta line and an action word. Filter tabs pick
 * All, Connected, Built in, a group, or Soon (?filter=). A card opens its
 * panel in a drawer on the side: the panel each integration always had,
 * unchanged. ?integration=<key> opens one, and so do the older anchors
 * (#webflow, #product-catalog) that Chat's Connections, AI Traffic, Ads and
 * the tour link to; a card carries its anchor, which the tour outlines.
 *
 * Every panel stays mounted in the drawer, hidden but for the one shown, so
 * each reads its state on its own, once, as it always did (a slow or failing
 * one never holds up the rest), and reports it to its card
 * (integration-status.tsx): the card's state is the panel's.
 *
 * Every OAuth provider shares the same lifecycle — not configured (self-host
 * without Composio env) → not connected → connecting (OAuth popup open,
 * polling) → connected — so its panel and its state live in one place and
 * each provider only supplies its labels and any post-connection UI of its
 * own.
 *
 * Stores and marketplaces (#1270): Google Merchant Center connects the same
 * way, then each brand picks its account, whose products land in the
 * product catalog below it. Each store the API can connect has a card of its
 * own, opening the product catalog where it connects. Content management
 * systems: where Send to CMS puts a brand's pages. Alerts (#2139): the Slack
 * channel a brand's Pulse and alerts go to; CRM (#2140): HubSpot. ChatGPT
 * Business Hub, behind BUSINESS_HUB_ENABLED, is a manual setup since it has
 * no API.
 *
 * Below them: Built in (no setup), and Coming soon, whose cards take
 * requests (integrations-soon.tsx, 00571).
 *
 * On the demo brand, the panels show the demo's states (lib/demo/integrations):
 * the live ones connected with sample data, the ones still to come (Merchant
 * Center) in Coming soon.
 */

/** A live integration's card, and the panel its drawer shows. */
interface LiveIntegration {
  /** Its key: ?integration=, its card's anchor, and its report's. */
  key: string;
  name: string;
  category: IntegrationCategory;
  description: string;
  mark: ReactNode;
  /** A store: its panel is the product catalog's, where it connects. */
  store?: true;
}

/** A Built in integration: working with no setup. */
interface BuiltInIntegration {
  key: string;
  name: string;
  category: IntegrationCategory;
  mark: ReactNode;
  badge: 'included' | 'available';
  action: 'learnMore' | 'setUp';
  href: string;
  external?: true;
  /** Only on Ansvisor Cloud: a self-hosted server brings its own DataForSEO key. */
  cloudOnly?: true;
}

const ICON = 'h-4 w-4';

/** A click this soon after the page got the focus back is the one that brought it back. */
const RETURN_CLICK_MS = 500;

/** A More tools card's icon while its product has no logo here; else a globe. */
const GUIDE_ICONS: Partial<Record<GuideLine, LucideIcon>> = {
  channelRelay: MessagesSquare,
  workflowNodes: Workflow,
  editorCheck: CodeXml,
  browserCheck: AppWindow,
  terminal: Terminal,
};

/** Keys whose panel is a part of the catalog's: the catalog, Merchant Center, the stores. */
const CATALOG_PART = 'product-catalog';

const BUILT_IN: readonly BuiltInIntegration[] = [
  {
    key: 'dataforseo',
    name: 'DataForSEO',
    category: 'data',
    mark: <IntegrationMark logo="/dataforseo.svg" name="DataForSEO" />,
    badge: 'included',
    action: 'learnMore',
    href: `${siteConfig.links.docs}/guides/prompts`,
    external: true,
    cloudOnly: true,
  },
  {
    key: 'keyword-planner',
    name: 'Google Keyword Planner',
    category: 'data',
    mark: <IntegrationMark name="Google Keyword Planner" {...integrationLogo('keyword-planner')} />,
    badge: 'included',
    action: 'learnMore',
    href: `${siteConfig.links.docs}/guides/prompts`,
    external: true,
    cloudOnly: true,
  },
  {
    key: 'mcp',
    name: 'MCP Server',
    category: 'workflow',
    mark: <IntegrationMark name="MCP Server" icon={<Plug className={ICON} />} />,
    badge: 'available',
    action: 'setUp',
    href: '/dashboard/settings/api-keys',
  },
];

/** The keys a card never takes from a store connector: the panels' own. */
const STATIC_KEYS = new Set([
  'google-search-console',
  'google-analytics',
  'google-sheets',
  'google-docs',
  'notion',
  'chatgpt-business-hub',
  'merchant-center',
  CATALOG_PART,
  'webflow',
  'wordpress',
  'framer',
  'wix',
  'github',
  'ghost',
  'contentful',
  'strapi',
  'directus',
  'payload',
  'sanity',
  'indexnow',
  'bing-webmaster-tools',
  'slack',
  'hubspot',
]);

export function IntegrationsSection() {
  const t = useTranslations('settings');
  const tCards = useTranslations('settings.integrationCards');
  const sheets = useTranslations('sheets');
  const docs = useTranslations('docs');
  const notion = useTranslations('notion');
  const tWarehouse = useTranslations('settings.warehouseExport');
  const tCatalog = useTranslations('settings.catalog');
  const { isDemo } = useDemoBrand();
  const { isCloud, ownPlanId } = usePlanContext();
  const activeBrandId = useBrandStore((s) => s.activeBrandId);
  // Merchant Center's card shows only where this server offers it (its Composio auth config),
  // as the API's config says: env only, read at once and never behind a status. Until it
  // says so the card isn't there, with no skeleton; a config that can't be read (an older
  // API, or one that is down) offers nothing.
  const [merchantCenterOffered, setMerchantCenterOffered] = useState(false);
  const [configRead, setConfigRead] = useState(false);
  useEffect(() => {
    let cancelled = false;
    void readIntegrationsConfig().then((config) => {
      if (cancelled) return;
      setMerchantCenterOffered(config?.googleMerchantCenter === true);
      setConfigRead(true);
    });
    return () => {
      cancelled = true;
    };
  }, []);
  // On the demo brand Merchant Center is still to come (lib/demo/integrations): in Coming soon.
  const merchantCenterSoonOnDemo = isDemo && demoIntegration('google-merchant-center') === 'soon';
  const merchantCenterLive = merchantCenterOffered && !merchantCenterSoonOnDemo;
  // Bumped when a brand adds a Merchant Center account, so the catalog card lists it.
  const [catalogReads, setCatalogReads] = useState(0);
  // The catalog's sources as its card read them, for the picker to mark the accounts added.
  const [catalogSources, setCatalogSources] = useState<CatalogSourcesRead | null>(null);
  // Bumped on each read of a brand's sources after its first (a feed added or synced, a
  // file uploaded, a store connected or removed), so the category pages count their
  // products again. A brand's first read comes with the category pages' own.
  const [categoryReads, setCategoryReads] = useState(0);
  const lastSourcesRead = useRef<CatalogSourcesRead | null>(null);
  const onCatalogSources = useCallback((read: CatalogSourcesRead | null) => {
    setCatalogSources(read);
    const last = lastSourcesRead.current;
    if (!read || read === last) return;
    if (last?.brandId === read.brandId) setCategoryReads((n) => n + 1);
    lastSourcesRead.current = read;
  }, []);
  // The stores the API can connect, as the catalog card read them: a card each.
  const [stores, setStores] = useState<{ read: boolean; value: StoreConnectorsRead }>({
    read: false,
    value: null,
  });
  const onStores = useCallback(
    (value: StoreConnectorsRead) => setStores({ read: true, value }),
    [],
  );
  // ChatGPT Business Hub's card shows only where the server has BUSINESS_HUB_ENABLED on.
  const businessHub = useBusinessHubSetup();

  // What each panel reports for its card (integration-status.tsx).
  const [reports, setReports] = useState<Readonly<Record<string, IntegrationReport>>>({});
  const [metas, setMetas] = useState<Readonly<Record<string, string>>>({});
  const reporter = useMemo<IntegrationReporter>(
    () => ({
      report: (key, report) =>
        setReports((now) => {
          const was = now[key];
          if (
            report
              ? was?.state === report.state &&
                (was.label ?? null) === (report.label ?? null) &&
                (was.meta ?? null) === (report.meta ?? null)
              : !was
          ) {
            return now;
          }
          const next = { ...now };
          if (report) next[key] = report;
          else delete next[key];
          return next;
        }),
      meta: (key, meta) =>
        setMetas((now) => {
          if ((now[key] ?? null) === meta) return now;
          const next = { ...now };
          if (meta) next[key] = meta;
          else delete next[key];
          return next;
        }),
    }),
    [],
  );

  // The product catalog's and each store's state, from the catalog card's own reads.
  const sources =
    catalogSources && catalogSources.brandId === activeBrandId ? catalogSources.sources : undefined;
  const catalogReport: IntegrationReport = !activeBrandId
    ? { state: 'no_brand' }
    : sources === undefined
      ? { state: 'checking' }
      : sources === null
        ? { state: 'unavailable' }
        : sources.length === 0
          ? { state: 'empty' }
          : {
              state: 'connected',
              meta: tCards('meta.catalog', {
                sources: sources.length,
                products: sources.reduce((sum, source) => sum + source.products, 0),
              }),
            };
  const storeReport = (kind: string): IntegrationReport => {
    if (!activeBrandId) return { state: 'no_brand' };
    if (sources === undefined) return { state: 'checking' };
    if (sources === null) return { state: 'unavailable' };
    const own = sources.filter((source) => source.kind === kind);
    if (own.some((source) => source.lastStatus === 'auth_failed')) {
      return { state: 'attention', label: tCatalog('status.auth_failed') };
    }
    if (own.some((source) => source.lastStatus === 'disconnected')) {
      return { state: 'attention', label: tCatalog('status.disconnected') };
    }
    if (own.length > 0) {
      return {
        state: 'connected',
        meta:
          own
            .map((source) => source.account ?? source.label)
            .filter(Boolean)
            .join(', ') || null,
      };
    }
    if (stores.value && !stores.value.ready) return { state: 'not_configured' };
    return { state: 'not_connected' };
  };

  const storeConnectors = stores.value?.connectors ?? [];
  const live: LiveIntegration[] = [
    {
      // Each brand's day in the workspace's own bucket (00645, Enterprise; others see it locked).
      key: WAREHOUSE_EXPORT_KEY,
      name: tWarehouse('name'),
      category: 'data',
      description: tCards('items.warehouse-export'),
      mark: <IntegrationMark icon={<Database className={ICON} />} name={tWarehouse('name')} />,
    },
    {
      key: 'google-search-console',
      name: 'Google Search Console',
      category: 'data',
      description: tCards('items.google-search-console'),
      mark: (
        <IntegrationMark
          logo="/google-search-console.svg"
          icon={<Search className={ICON} />}
          name="Google Search Console"
        />
      ),
    },
    {
      key: 'google-analytics',
      name: 'Google Analytics',
      category: 'data',
      description: tCards('items.google-analytics'),
      mark: (
        <IntegrationMark
          logo="/google-analytics.svg"
          icon={<BarChart3 className={ICON} />}
          name="Google Analytics"
        />
      ),
    },
    {
      key: 'google-sheets',
      name: sheets('name'),
      category: 'workflow',
      description: sheets('description'),
      mark: <IntegrationMark name={sheets('name')} {...integrationLogo('google-sheets')} />,
    },
    {
      key: 'google-docs',
      name: docs('name'),
      category: 'workflow',
      description: docs('description'),
      mark: <IntegrationMark name={docs('name')} {...integrationLogo('google-docs')} />,
    },
    {
      key: 'notion',
      name: notion('name'),
      category: 'workflow',
      description: notion('description'),
      mark: <IntegrationMark name={notion('name')} {...integrationLogo('notion')} />,
    },
    ...(businessHub.enabled
      ? [
          {
            key: 'chatgpt-business-hub',
            name: t('businessHub.title'),
            category: 'data' as const,
            description: tCards('items.chatgpt-business-hub'),
            mark: (
              <IntegrationMark
                name="ChatGPT"
                {...integrationLogo('chatgpt')}
                icon={<Store className={ICON} />}
              />
            ),
          },
        ]
      : []),
    ...(merchantCenterLive
      ? [
          {
            key: 'merchant-center',
            name: MERCHANT_CENTER_LABEL,
            category: 'stores' as const,
            description: tCards('items.merchant-center'),
            mark: (
              <IntegrationMark
                name={MERCHANT_CENTER_LABEL}
                icon={<ShoppingBag className={ICON} />}
              />
            ),
          },
        ]
      : []),
    {
      key: CATALOG_PART,
      name: tCatalog('title'),
      category: 'stores',
      description: tCards('items.product-catalog'),
      mark: <IntegrationMark name={tCatalog('title')} icon={<Package className={ICON} />} />,
    },
    ...storeConnectors
      .filter((connector) => !STATIC_KEYS.has(connector.kind))
      .map((connector) => ({
        key: connector.kind,
        name: connector.label,
        category: 'stores' as const,
        description: tCards('items.store', { store: connector.label }),
        mark: (
          <IntegrationMark
            name={connector.label}
            {...integrationLogo(connector.kind)}
            icon={<Store className={ICON} />}
          />
        ),
        store: true as const,
      })),
    {
      key: 'webflow',
      name: 'Webflow',
      category: 'cms',
      description: tCards('items.webflow'),
      mark: (
        <IntegrationMark
          name="Webflow"
          {...integrationLogo('webflow')}
          icon={<Globe className={ICON} />}
        />
      ),
    },
    {
      key: 'wordpress',
      name: 'WordPress',
      category: 'cms',
      description: tCards('items.wordpress'),
      mark: (
        <IntegrationMark
          name="WordPress"
          {...integrationLogo('wordpress')}
          icon={<Newspaper className={ICON} />}
        />
      ),
    },
    {
      key: 'framer',
      name: 'Framer',
      category: 'cms',
      description: tCards('items.framer'),
      mark: (
        <IntegrationMark
          name="Framer"
          {...integrationLogo('framer')}
          icon={<LayoutTemplate className={ICON} />}
        />
      ),
    },
    {
      key: 'wix',
      name: 'Wix',
      category: 'cms',
      description: tCards('items.wix'),
      mark: (
        <IntegrationMark name="Wix" {...integrationLogo('wix')} icon={<Globe className={ICON} />} />
      ),
    },
    {
      key: 'github',
      name: 'GitHub',
      category: 'cms',
      description: tCards('items.github'),
      mark: (
        <IntegrationMark
          name="GitHub"
          {...integrationLogo('github')}
          icon={<GitPullRequest className={ICON} />}
        />
      ),
    },
    {
      key: 'ghost',
      name: 'Ghost',
      category: 'cms',
      description: tCards('items.ghost'),
      mark: (
        <IntegrationMark
          name="Ghost"
          {...integrationLogo('ghost')}
          icon={<Newspaper className={ICON} />}
        />
      ),
    },
    {
      key: 'contentful',
      name: 'Contentful',
      category: 'cms',
      description: tCards('items.contentful'),
      mark: (
        <IntegrationMark
          name="Contentful"
          {...integrationLogo('contentful')}
          icon={<LayoutTemplate className={ICON} />}
        />
      ),
    },
    {
      key: 'strapi',
      name: 'Strapi',
      category: 'cms',
      description: tCards('items.strapi'),
      mark: (
        <IntegrationMark
          name="Strapi"
          {...integrationLogo('strapi')}
          icon={<Rocket className={ICON} />}
        />
      ),
    },
    {
      key: 'directus',
      name: 'Directus',
      category: 'cms',
      description: tCards('items.directus'),
      mark: (
        <IntegrationMark
          name="Directus"
          {...integrationLogo('directus')}
          icon={<Boxes className={ICON} />}
        />
      ),
    },
    {
      key: 'payload',
      name: 'Payload',
      category: 'cms',
      description: tCards('items.payload'),
      mark: (
        <IntegrationMark
          name="Payload"
          {...integrationLogo('payload')}
          icon={<Layers className={ICON} />}
        />
      ),
    },
    {
      key: 'sanity',
      name: 'Sanity',
      category: 'cms',
      description: tCards('items.sanity'),
      mark: (
        <IntegrationMark
          name="Sanity"
          {...integrationLogo('sanity')}
          icon={<Layers className={ICON} />}
        />
      ),
    },
    {
      key: 'indexnow',
      name: 'IndexNow',
      category: 'cms',
      description: tCards('items.indexnow'),
      mark: (
        <IntegrationMark
          name="IndexNow"
          {...integrationLogo('indexnow')}
          icon={<Radar className={ICON} />}
        />
      ),
    },
    {
      key: 'bing-webmaster-tools',
      name: 'Bing Webmaster Tools',
      category: 'cms',
      description: tCards('items.bing-webmaster-tools'),
      mark: (
        <IntegrationMark
          name="Bing Webmaster Tools"
          {...integrationLogo('bing-webmaster-tools')}
          icon={<Search className={ICON} />}
        />
      ),
    },
    {
      key: 'slack',
      name: 'Slack',
      category: 'alerts',
      description: tCards('items.slack'),
      mark: (
        <IntegrationMark
          name="Slack"
          {...integrationLogo('slack')}
          icon={<Slack className={ICON} />}
        />
      ),
    },
    {
      key: 'hubspot',
      name: 'HubSpot',
      category: 'alerts',
      description: tCards('items.hubspot'),
      mark: (
        <IntegrationMark
          name="HubSpot"
          {...integrationLogo('hubspot')}
          icon={<Users className={ICON} />}
        />
      ),
    },
  ];

  /** A card's state: the catalog's and the stores' from its reads, the rest as each panel reports. */
  const readReport = (item: LiveIntegration): IntegrationReport | null => {
    if (item.key === CATALOG_PART) return catalogReport;
    if (item.store) return storeReport(item.key);
    if (item.key === 'chatgpt-business-hub') return { state: 'manual' };
    return reports[item.key] ?? null;
  };
  const reportOf = (item: LiveIntegration) => reportForInstall(readReport(item), isCloud);

  const builtIn = BUILT_IN.filter((item) => isCloud || !item.cloudOnly);
  // Merchant Center is in Coming soon on the demo brand, and on Ansvisor Cloud where the
  // server doesn't offer it (once its config is read); on a self-hosted server without it,
  // it's for that server to set up, so it isn't listed.
  const soon = SOON_INTEGRATIONS.filter(
    (item) =>
      !item.whereNotOffered ||
      merchantCenterSoonOnDemo ||
      (isCloud && configRead && !merchantCenterOffered),
  );

  // The filter tab, kept in the address (?filter=).
  const [filter, setFilter] = useState<IntegrationFilter>('all');
  // The search looks through every card, so typing goes back to All, and a tab clears it.
  const [query, setQuery] = useState('');
  const searching = query.trim() !== '';
  const pickFilter = (next: IntegrationFilter) => {
    setQuery('');
    setFilter(next);
    window.history.replaceState(
      window.history.state,
      '',
      addressWith(window.location.href, { filter: next }),
    );
  };

  // The drawer: open, and the panel it shows (kept while it slides closed).
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [shown, setShown] = useState<string | null>(null);
  // An integration an address asked for, opened once its card is on the page.
  const [requested, setRequested] = useState<string | null>(null);
  const openPanel = useCallback((key: string) => {
    setShown(key);
    setDrawerOpen(true);
    window.history.replaceState(
      window.history.state,
      '',
      addressWith(window.location.href, { integration: key }),
    );
  }, []);
  // When the page last got the focus back: a click that only returns to it, from a sign-in's
  // window or another app, isn't one to close the panel.
  const focusedAt = useRef(-Infinity);
  useEffect(() => {
    const onFocus = () => {
      focusedAt.current = performance.now();
    };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, []);
  const closePanel = () => {
    setDrawerOpen(false);
    window.history.replaceState(
      window.history.state,
      '',
      addressWith(window.location.href, { integration: null }),
    );
  };

  // The address's filter and integration; a link to an integration's anchor on this page
  // (Chat's Connections in the side panel) changes the address without a hashchange, so the
  // link itself is read as it is clicked.
  useEffect(() => {
    const here = new URL(window.location.href);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the address, read once it's there
    setFilter(filterFromAddress(here));
    const named = integrationFromAddress(here);
    if (named) setRequested(named);
    const onAddress = () => {
      const asked = integrationFromAddress(new URL(window.location.href));
      if (asked) setRequested(asked);
    };
    const onClick = (event: MouseEvent) => {
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
        return;
      }
      const link = (event.target as Element | null)?.closest?.('a[href]');
      if (!(link instanceof HTMLAnchorElement) || link.target === '_blank') return;
      const url = new URL(link.href, window.location.href);
      if (url.origin !== window.location.origin || url.pathname !== window.location.pathname) {
        return;
      }
      const asked = integrationFromAddress(url);
      if (asked) setRequested(asked);
    };
    window.addEventListener('hashchange', onAddress);
    window.addEventListener('popstate', onAddress);
    document.addEventListener('click', onClick);
    return () => {
      window.removeEventListener('hashchange', onAddress);
      window.removeEventListener('popstate', onAddress);
      document.removeEventListener('click', onClick);
    };
  }, []);

  const liveKeys = live.map((item) => item.key).join('|');
  useEffect(() => {
    if (!requested) return;
    const withPanel = [...liveKeys.split('|'), ...AI_BUILDERS.map((builder) => builder.key)];
    const key = resolveIntegrationRequest(requested, new Set(withPanel), stores.read);
    if (!key) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- an address's integration opens once its card is there
    setRequested(null);
    openPanel(key);
  }, [requested, liveKeys, stores.read, openPanel]);

  const shownItem = live.find((item) => item.key === shown) ?? null;
  const shownBuilder = aiBuilder(shown);
  // On its way (cloud): a line in place of its panel, which would name the server's settings.
  // A store's panel is the whole product catalog, so it stays.
  const shownSoon = shownItem !== null && !shownItem.store && reportOf(shownItem)?.state === 'soon';
  /** Whether the drawer shows a part: the panel open is one of its keys. */
  const showing = (...keys: string[]) => shown !== null && !shownSoon && keys.includes(shown);
  const storeKeys = live.filter((item) => item.store).map((item) => item.key);

  const found = (key: string, name: string, category: IntegrationCategory, line: string) =>
    matchesSearch(query.trim(), [name, line, tCards(`categories.${category}`), SEARCH_WORDS[key]]);

  // What each filter shows, of what the search holds.
  const visibleLive = (
    filter === 'all'
      ? live
      : filter === 'connected'
        ? live.filter((item) => isConnectedReport(reportOf(item)))
        : isCategoryFilter(filter)
          ? live.filter((item) => item.category === filter)
          : []
  ).filter((item) => found(item.key, item.name, item.category, item.description));
  const visibleBuiltIn = (
    filter === 'all' || filter === 'builtin'
      ? builtIn
      : isCategoryFilter(filter)
        ? builtIn.filter((item) => item.category === filter)
        : []
  ).filter((item) =>
    found(item.key, item.name, item.category, tCards(`builtIn.items.${item.key}`)),
  );
  // One with a live card of its own (Shopify, where the server has its app) isn't listed twice.
  const guides = GUIDE_INTEGRATIONS.filter((item) => !live.some((card) => card.key === item.key));
  /** Where a More tools card leads: the docs, the repository, or a page of the app. */
  const guideHref = (item: GuideIntegration) => {
    if (item.guide) return `${siteConfig.links.docs}${item.guide}`;
    if (item.repo) return `${REPO_TOOLS_URL}/${item.repo}`;
    if (item.conversions) {
      return activeBrandId ? conversionsSettingsPath(activeBrandId) : BRANDS_SETTINGS_PATH;
    }
    return item.href ?? '';
  };
  const visibleGuides = guides.filter(
    (item) =>
      (filter === 'all' || item.category === filter) &&
      found(item.key, item.name, item.category, tCards(`guides.items.${item.line}`)),
  );
  const visibleSoon = (
    filter === 'all' || filter === 'soon'
      ? soon
      : isCategoryFilter(filter)
        ? soon.filter((item) => item.category === filter)
        : []
  ).filter((item) => found(item.key, item.name, item.category, tCards(`soon.items.${item.key}`)));
  // "Don't see yours?": under All and Soon, after the Coming soon cards.
  const showOther = filter === 'all' || filter === 'soon';
  const counts: Partial<Record<IntegrationFilter, number>> = {
    all: live.length + builtIn.length + guides.length,
    connected: live.filter((item) => isConnectedReport(reportOf(item))).length,
    builtin: builtIn.length,
    soon: soon.length,
  };
  const nothing =
    visibleLive.length === 0 &&
    visibleBuiltIn.length === 0 &&
    visibleGuides.length === 0 &&
    visibleSoon.length === 0 &&
    (searching || !showOther);

  const builtInHeading = useId();
  const guidesHeading = useId();
  const soonHeading = useId();

  return (
    <IntegrationReportContext.Provider value={reporter}>
      <div className="space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-0 space-y-1.5">
            <h2 className="flex items-center gap-2 text-lg font-semibold">
              <Plug className="h-4 w-4" aria-hidden />
              {t('integrations')}
            </h2>
            <p className="flex flex-wrap items-center gap-1.5 text-sm text-muted-foreground">
              <span>{t('integrations_description')}</span>
              <InfoTip label={tCards('howItWorks')} text={tCards('about')} />
            </p>
          </div>
          <div className="relative w-full sm:w-60">
            <Search
              aria-hidden
              className="pointer-events-none absolute start-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground"
            />
            <Input
              type="search"
              value={query}
              onChange={(e) => {
                if (filter !== 'all') pickFilter('all');
                setQuery(e.target.value);
              }}
              placeholder={tCards('search.placeholder')}
              aria-label={tCards('search.placeholder')}
              className="h-8 ps-8 text-sm"
            />
          </div>
        </div>

        <div role="group" aria-label={tCards('filters.label')} className={AREA_TABS}>
          {INTEGRATION_FILTERS.map((option) => (
            <button
              key={option}
              type="button"
              data-filter={option}
              aria-pressed={filter === option}
              onClick={() => pickFilter(option)}
              className={areaTabClass(filter === option, 'text-sm')}
            >
              {tCards(`filters.${option}`)}
              {counts[option] !== undefined && (
                <span className="text-xs text-muted-foreground tabular-nums">{counts[option]}</span>
              )}
            </button>
          ))}
        </div>

        {visibleLive.length > 0 && (
          <section
            aria-label={t('integrations')}
            className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3"
          >
            {visibleLive.map((item) => (
              <IntegrationTile
                key={item.key}
                id={item.key}
                name={item.name}
                category={item.category}
                description={item.description}
                mark={item.mark}
                report={reportOf(item)}
                partMeta={metas[item.key] ?? null}
                selected={drawerOpen && shown === item.key}
                onOpen={() => openPanel(item.key)}
              />
            ))}
          </section>
        )}

        {filter === 'connected' && visibleLive.length === 0 && (
          <p className="text-sm text-muted-foreground">{tCards('emptyConnected')}</p>
        )}
        {filter !== 'connected' && nothing && (
          <p role={searching ? 'status' : undefined} className="text-sm text-muted-foreground">
            {searching ? tCards('search.none', { query: query.trim() }) : tCards('empty')}
          </p>
        )}

        {visibleBuiltIn.length > 0 && (
          <section aria-labelledby={builtInHeading} className="space-y-3">
            <SectionHeading
              id={builtInHeading}
              title={tCards('builtIn.title')}
              tag={tCards('builtIn.tag')}
              line={tCards('builtIn.line')}
            />
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {visibleBuiltIn.map((item) => (
                <BuiltInTile
                  key={item.key}
                  id={item.key}
                  name={item.name}
                  category={item.category}
                  description={tCards(`builtIn.items.${item.key}`)}
                  mark={item.mark}
                  badge={tCards(`builtIn.${item.badge}`)}
                  action={tCards(`builtIn.${item.action}`)}
                  href={item.href}
                  external={item.external}
                />
              ))}
            </div>
          </section>
        )}

        {visibleGuides.length > 0 && (
          <section aria-labelledby={guidesHeading} className="space-y-3">
            <SectionHeading
              id={guidesHeading}
              title={tCards('guides.title')}
              tag={tCards('guides.tag')}
              line={tCards('guides.line')}
            />
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {visibleGuides.map((item) => {
                const GuideIcon = GUIDE_ICONS[item.line] ?? Globe;
                const external = item.guide !== undefined || item.repo !== undefined;
                const plan = isCloud ? guidePlan(item) : null;
                const needsPlan = plan !== null && ownPlanId !== plan && ownPlanId !== 'enterprise';
                const mark = (
                  <IntegrationMark
                    name={item.name}
                    icon={<GuideIcon className={ICON} />}
                    {...integrationLogo(item.key)}
                  />
                );
                const builder = item.panel && aiBuilder(item.key);
                if (builder) {
                  return (
                    <AiBuilderTile
                      key={item.key}
                      id={item.key}
                      name={item.name}
                      category={item.category}
                      description={tCards(`guides.items.${item.line}`)}
                      mark={mark}
                      badge={
                        builder.plan.kind === 'from'
                          ? tCards('builder.plan.from', { plan: builder.plan.plan })
                          : tCards(`builder.plan.${builder.plan.kind}`)
                      }
                      action={tCards('builtIn.setUp')}
                      selected={drawerOpen && shown === item.key}
                      onOpen={() => openPanel(item.key)}
                    />
                  );
                }
                return (
                  <BuiltInTile
                    key={item.key}
                    id={item.key}
                    name={item.name}
                    category={item.category}
                    description={tCards(`guides.items.${item.line}`)}
                    mark={mark}
                    badge={
                      needsPlan
                        ? tCards('status.planNeeded', { plan: PLANS[plan].name })
                        : tCards('builtIn.available')
                    }
                    quiet={needsPlan}
                    action={tCards(external ? 'builtIn.openGuide' : 'builtIn.setUp')}
                    href={guideHref(item)}
                    external={external}
                  />
                );
              })}
            </div>
          </section>
        )}

        {(visibleSoon.length > 0 || showOther) && (
          <section aria-labelledby={soonHeading} className="space-y-3">
            <SectionHeading
              id={soonHeading}
              title={tCards('soon.title')}
              tag={tCards('soon.tag')}
              line={isCloud ? tCards('soon.line') : tCards('soon.lineSelfHosted')}
            />
            <SoonIntegrations
              items={visibleSoon as readonly SoonIntegration[]}
              cloud={isCloud}
              brandId={activeBrandId ?? null}
              showOther={showOther}
            />
          </section>
        )}
      </div>

      {/* Every panel, kept mounted: each reads on its own and reports to its card. */}
      <Sheet
        open={drawerOpen}
        onOpenChange={(open, { reason }) => {
          if (open) return;
          const returning = performance.now() - focusedAt.current < RETURN_CLICK_MS;
          if (reason === 'outside-press' && returning) return;
          closePanel();
        }}
      >
        <SheetContent
          keepMounted
          className="flex flex-col gap-0 p-0 data-[side=right]:w-full data-[side=right]:sm:max-w-xl"
        >
          <SheetHeader className="border-b px-5 py-4 pe-12">
            <div className="flex items-center gap-3">
              {shownItem?.mark}
              {shownBuilder && (
                <IntegrationMark name={shownBuilder.name} {...integrationLogo(shownBuilder.key)} />
              )}
              <div className="min-w-0 space-y-0.5">
                <div className="flex flex-wrap items-center gap-2">
                  <SheetTitle>
                    {shownItem?.name ?? shownBuilder?.name ?? t('integrations')}
                  </SheetTitle>
                  {shownItem && <IntegrationStatusBadge report={reportOf(shownItem)} />}
                </div>
                <SheetDescription className="text-xs">
                  {shownBuilder ? tCards('guides.items.builder') : shownItem?.description}
                </SheetDescription>
              </div>
            </div>
          </SheetHeader>

          <div
            className="flex-1 space-y-4 overflow-y-auto px-5 py-4"
            data-slot="integration-panels"
          >
            {shownItem && shownSoon && (
              <p className="text-sm text-muted-foreground">
                {tCards('soonHere', { name: shownItem.name })}
              </p>
            )}
            {shownBuilder && drawerOpen && (
              <AiBuilderPanel key={shownBuilder.key} builder={shownBuilder} cloud={isCloud} />
            )}
            {shownItem?.store && (
              <p className="text-sm text-muted-foreground">
                {tCards('storeHint', { store: shownItem.name })}
              </p>
            )}

            {/* Data warehouse export (00645): daily files in the workspace's own bucket. */}
            <Panel keys={[WAREHOUSE_EXPORT_KEY]} showing={showing}>
              <WarehouseExportCard />
            </Panel>

            <Panel keys={['google-search-console']} showing={showing}>
              <IntegrationCard
                reportKey="google-search-console"
                provider="google-search-console"
                label="Google Search Console"
                description={t('integrations_gscDescription')}
                icon={<Search className="h-5 w-5 text-muted-foreground" />}
                authConfigEnv="COMPOSIO_GSC_AUTH_CONFIG_ID"
              >
                <GscPropertyMapping />
              </IntegrationCard>
            </Panel>

            <Panel keys={['google-analytics']} showing={showing}>
              <IntegrationCard
                reportKey="google-analytics"
                provider="google-analytics"
                label="Google Analytics"
                description={t('integrations_gaDescription')}
                icon={<BarChart3 className="h-5 w-5 text-muted-foreground" />}
                authConfigEnv="COMPOSIO_GA_AUTH_CONFIG_ID"
              >
                <GaPropertyMapping />
              </IntegrationCard>
            </Panel>

            <Panel keys={['google-sheets']} showing={showing}>
              <IntegrationCard
                reportKey="google-sheets"
                provider="google-sheets"
                label={sheets('name')}
                description={sheets('description')}
                icon={
                  <IntegrationMark name={sheets('name')} {...integrationLogo('google-sheets')} />
                }
                authConfigEnv="COMPOSIO_SHEETS_AUTH_CONFIG_ID"
                disconnectDescription={sheets('disconnectDescription')}
              />
            </Panel>

            <Panel keys={['google-docs']} showing={showing}>
              <IntegrationCard
                reportKey="google-docs"
                provider="google-docs"
                label={docs('name')}
                description={docs('description')}
                icon={<IntegrationMark name={docs('name')} {...integrationLogo('google-docs')} />}
                authConfigEnv="COMPOSIO_DOCS_AUTH_CONFIG_ID"
                disconnectDescription={docs('disconnectDescription')}
              >
                <p className="text-xs text-muted-foreground">{docs('access')}</p>
              </IntegrationCard>
            </Panel>

            <Panel keys={['notion']} showing={showing}>
              <IntegrationCard
                reportKey="notion"
                provider="notion"
                label={notion('name')}
                description={notion('description')}
                icon={<IntegrationMark name={notion('name')} {...integrationLogo('notion')} />}
                authConfigEnv="COMPOSIO_NOTION_AUTH_CONFIG_ID"
                disconnectDescription={notion('disconnectDescription')}
              >
                <p className="text-xs text-muted-foreground">{notion('access')}</p>
              </IntegrationCard>
            </Panel>

            {/* Which Google account each brand uses: changed in the brand's own settings. */}
            {!isDemo && (
              <Panel
                name="google-accounts"
                keys={['google-search-console', 'google-analytics']}
                showing={showing}
              >
                <GoogleAccountsOverview />
              </Panel>
            )}

            {merchantCenterLive && (
              <Panel keys={['merchant-center', CATALOG_PART]} showing={showing}>
                <IntegrationCard
                  reportKey="merchant-center"
                  provider="google-merchant-center"
                  label={MERCHANT_CENTER_LABEL}
                  description={t('merchantCenter.description')}
                  icon={<ShoppingBag className="h-5 w-5 text-muted-foreground" />}
                  authConfigEnv="COMPOSIO_GMC_AUTH_CONFIG_ID"
                >
                  <MerchantCenterAccounts
                    sources={catalogSources}
                    onConnected={() => setCatalogReads((n) => n + 1)}
                  />
                </IntegrationCard>
              </Panel>
            )}

            {/* The product catalog, with Merchant Center above it (its accounts land in
                it), as the stores' group always was; each store's card opens it too (its
                sign-in form is in it). */}
            <Panel keys={[CATALOG_PART, 'merchant-center', ...storeKeys]} showing={showing}>
              <div className="space-y-4">
                <CatalogSourcesCard
                  refreshKey={catalogReads}
                  onSources={onCatalogSources}
                  onStores={onStores}
                />
                <CatalogCategoryPages refreshKey={categoryReads} />
                <TopicCategories refreshKey={categoryReads} />
              </div>
            </Panel>

            {/* Send to CMS destinations. */}
            <Panel keys={['webflow']} showing={showing}>
              <WebflowCard />
            </Panel>
            <Panel keys={['wordpress']} showing={showing}>
              <WordPressCard />
            </Panel>
            <Panel keys={['framer']} showing={showing}>
              <FramerCard />
            </Panel>
            <Panel keys={['github']} showing={showing}>
              <GitHubCard />
            </Panel>
            <Panel keys={['ghost']} showing={showing}>
              <GhostCard />
            </Panel>
            <Panel keys={['contentful']} showing={showing}>
              <ContentfulCard />
            </Panel>
            <Panel keys={['strapi']} showing={showing}>
              <StrapiCard />
            </Panel>
            <Panel keys={['directus']} showing={showing}>
              <DirectusCard />
            </Panel>
            <Panel keys={['payload']} showing={showing}>
              <PayloadCmsCard />
            </Panel>
            <Panel keys={['sanity']} showing={showing}>
              <SanityCard />
            </Panel>
            <Panel keys={['wix']} showing={showing}>
              <WixCard />
            </Panel>
            {/* Pages that go live through Send to CMS, announced to search engines (#2142). */}
            <Panel keys={['indexnow']} showing={showing}>
              <IndexNowCard />
            </Panel>
            {/* The same pages submitted to Bing Webmaster Tools with the brand's own key (#2381). */}
            <Panel keys={['bing-webmaster-tools']} showing={showing}>
              <BingWebmasterCard />
            </Panel>

            {/* Where a brand's alerts go (#2139). */}
            <Panel keys={['slack']} showing={showing}>
              <SlackCard />
            </Panel>

            {/* CRM (#2140): HubSpot, per brand, with consent before any write. */}
            <Panel keys={['hubspot']} showing={showing}>
              <HubspotCard />
            </Panel>

            {/* ChatGPT Business Hub: no API, so a manual setup; off, its card isn't there. */}
            {businessHub.enabled && (
              <Panel keys={['chatgpt-business-hub']} showing={showing}>
                <BusinessHubCard setup={businessHub.setup} />
              </Panel>
            )}
          </div>
        </SheetContent>
      </Sheet>
    </IntegrationReportContext.Provider>
  );
}

/** A part of the drawer, shown while the panel open is one of its keys. */
function Panel({
  name,
  keys,
  showing,
  children,
}: {
  /** What it is, when it isn't its first key's panel (google-accounts). */
  name?: string;
  keys: string[];
  showing: (...keys: string[]) => boolean;
  children: ReactNode;
}) {
  return (
    <div data-integration-panel={name ?? keys[0]} hidden={!showing(...keys)}>
      {children}
    </div>
  );
}

/** Built in's and Coming soon's heading: its name, a tag, and a line beside it. */
function SectionHeading({
  id,
  title,
  tag,
  line,
}: {
  id: string;
  title: string;
  tag: string;
  line: string;
}) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
      <h3 id={id} className="flex items-center gap-2 text-sm font-medium">
        {title}
        <Badge variant="secondary" className="font-normal">
          {tag}
        </Badge>
      </h3>
      <span className="text-xs text-muted-foreground">{line}</span>
    </div>
  );
}

/**
 * One integration's panel: status badge, Connect / Disconnect, and whatever
 * the provider wants to render once connected (`children`). It reports its
 * state to its card on the page (`reportKey`).
 *
 * Its status is read on its own (lib/integrations-client.ts): one that is
 * slow or fails leaves the other cards be, and after its timeout the card
 * says it couldn't check, with Try again in place of the skeleton.
 *
 * On the demo brand, its state comes from the demo's list instead of the
 * API: connected (with "Sample data"; Disconnect opens the plan dialog), or
 * Coming soon. No set-up line there.
 */
function IntegrationCard({
  reportKey,
  provider,
  label,
  description,
  icon,
  authConfigEnv,
  disconnectDescription,
  children,
}: {
  /** Its card's key on the page (google-analytics), which Chat's Connections opens it by. */
  reportKey: string;
  provider: IntegrationProvider;
  label: string;
  description: string;
  icon: ReactNode;
  authConfigEnv: string;
  /** What Disconnect removes, when it isn't the workspace's connection (Sheets: the person's own). */
  disconnectDescription?: string;
  children?: ReactNode;
}) {
  const t = useTranslations('settings');
  const { isDemo } = useDemoBrand();
  const demo = isDemo ? demoIntegration(provider) : null;
  const { openUpgrade } = useUpgradeGate();
  const tActions = useTranslations('readOnly.actions');
  const caughtError = useCaughtErrorText();
  const [readStatus, setStatus] = useState<IntegrationStatus | null>(null);
  // Why the last read of the status didn't come back, while there's no status.
  const [failure, setFailure] = useState<IntegrationFailure | null>(null);
  // The demo's state, else the API's.
  const status: IntegrationStatus | null =
    demo === 'connected' ? 'connected' : demo === 'soon' ? 'not_configured' : readStatus;
  const [disconnecting, setDisconnecting] = useState(false);
  const { connecting, connect: handleConnect } = useIntegrationConnect(provider, {
    label,
    callbackUrl: () => integrationReturnUrl(reportKey),
    onStatus: setStatus,
  });

  const load = useCallback(async () => {
    setFailure(null);
    const result = await readIntegrationStatus(provider);
    if (result.ok) setStatus(result.value);
    else setFailure(result.reason);
  }, [provider]);

  useEffect(() => {
    if (demo) return;
    void load();
  }, [load, demo]);

  const handleDisconnect = async () => {
    setDisconnecting(true);
    try {
      await disconnectIntegration(provider);
      setStatus('not_connected');
      toast.success(t('integrations_disconnected', { label }));
    } catch (err) {
      toast.error(caughtError(err, t('integrations_disconnectFailed')));
    } finally {
      setDisconnecting(false);
    }
  };

  const soon = demo === 'soon';

  // Its state for its card on the page, from the same status as the panel's.
  const tCards = useTranslations('settings.integrationCards');
  useReportIntegration(
    reportKey,
    demo === 'connected'
      ? { state: 'connected', meta: tCards('meta.sampleData') }
      : status === null
        ? { state: failure ? 'unavailable' : 'checking' }
        : status === 'not_configured'
          ? { state: 'not_configured' }
          : status === 'connected'
            ? { state: 'connected' }
            : { state: 'not_connected' },
  );

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-4 rounded-lg border bg-card p-4">
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md border bg-muted/50">
            {icon}
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <p className="text-sm font-medium">{label}</p>
              {status === 'connected' && (
                <Badge
                  variant="outline"
                  className="border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                >
                  {t('integrations_connected')}
                </Badge>
              )}
              {demo === 'connected' && <SampleDataBadge />}
              {soon && (
                <Badge variant="secondary" className="bg-muted text-muted-foreground">
                  {t('integrations_comingSoon')}
                </Badge>
              )}
            </div>
            <p className="text-xs text-muted-foreground truncate">{description}</p>
          </div>
        </div>

        {soon ? null : status === null && failure ? (
          <Button variant="outline" size="sm" className="shrink-0" onClick={() => void load()}>
            {t('integrations_retry')}
          </Button>
        ) : status === null ? (
          <Skeleton className="h-8 w-24" />
        ) : status === 'not_configured' ? (
          <Badge variant="outline" className="text-muted-foreground shrink-0">
            {t('integrations_notConfigured')}
          </Badge>
        ) : status === 'connected' && demo ? (
          // Sample data: there is nothing to disconnect.
          <Button
            variant="outline"
            size="sm"
            className="gap-2 shrink-0"
            onClick={() => openUpgrade(tActions('disconnectIntegrations'))}
          >
            <Unplug className="h-3.5 w-3.5" />
            {t('integrations_disconnect')}
          </Button>
        ) : status === 'connected' ? (
          <Dialog>
            <DialogTrigger
              render={<Button variant="outline" size="sm" className="gap-2 shrink-0" />}
            >
              <Unplug className="h-3.5 w-3.5" />
              {t('integrations_disconnect')}
            </DialogTrigger>
            <DialogContent className="sm:max-w-sm">
              <DialogHeader>
                <DialogTitle>
                  {t('integrations_disconnect')} {label}
                </DialogTitle>
                <DialogDescription>
                  {disconnectDescription ?? t('integrations_disconnectDescription')}
                </DialogDescription>
              </DialogHeader>
              <DialogFooter>
                <DialogClose render={<Button variant="outline" />}>
                  {t('integrations_cancel')}
                </DialogClose>
                <DialogClose
                  render={
                    <Button
                      variant="destructive"
                      onClick={handleDisconnect}
                      disabled={disconnecting}
                    />
                  }
                >
                  {t('integrations_disconnect')}
                </DialogClose>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        ) : (
          <Button
            size="sm"
            className="gap-2 shrink-0"
            onClick={handleConnect}
            disabled={connecting}
          >
            {connecting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            {connecting ? t('integrations_connecting') : t('integrations_connect')}
          </Button>
        )}
      </div>

      {status === null && failure && (
        <p role="status" className="text-xs text-muted-foreground">
          {t(failure === 'timeout' ? 'integrations_statusTimedOut' : 'integrations_statusFailed', {
            label,
          })}
        </p>
      )}

      {status === 'not_configured' && !soon && (
        <p className="text-xs text-muted-foreground">
          {t.rich('integrations_notConfiguredHint', {
            label,
            env: authConfigEnv,
            code: (chunks) => <code className="rounded bg-muted px-1">{chunks}</code>,
          })}
        </p>
      )}

      {status === 'connected' && children}
    </div>
  );
}

/**
 * Brand → property mapping (#642, generalised for Analytics in #694).
 *
 * The connection is org-level; each brand picks exactly one property from it.
 * Search Console and Analytics differ only in where a property's site URLs
 * come from — a GSC property *is* a URL, a GA4 property is a numeric id whose
 * URLs live on its web data streams — so both providers render this component
 * and supply their own loaders. Brands whose domain matches exactly one
 * property are premapped automatically; the picker always overrides.
 */
const NONE_VALUE = '__none__';

interface PropertyOption {
  /** Value persisted on the brand row. */
  value: string;
  /** Plain-text label — the trigger renders the selected item's text. */
  label: string;
  /** URLs this property covers, used for the domain auto-match. */
  siteUrls: string[];
}

interface BrandPropertyRow {
  brandId: string;
  brandName: string;
  value: string | null;
  domains: string[];
}

/**
 * Google answered that the connection lacks access to this product: the
 * account was connected, but a box on Google's consent screen was left
 * unticked (403 ACCESS_TOKEN_SCOPE_INSUFFICIENT). Connecting again, with
 * every box ticked, gives it.
 */
export function isGoogleAccessMissing(message: string): boolean {
  return /ACCESS_TOKEN_SCOPE_INSUFFICIENT|insufficient authentication scopes|insufficientPermissions/i.test(
    message,
  );
}

function PropertyMapping({
  reportKey,
  sourceName,
  description,
  emptyMessage,
  loadOptions,
  loadRows,
  save,
}: {
  /** Its integration's card on the page, which shows how many brands are mapped. */
  reportKey: string;
  sourceName: string;
  description: string;
  emptyMessage: string;
  loadOptions: () => Promise<IntegrationResult<PropertyOption[]>>;
  loadRows: () => Promise<BrandPropertyRow[]>;
  save: (brandId: string, value: string | null) => Promise<void>;
}) {
  const t = useTranslations('settings');
  const [options, setOptions] = useState<PropertyOption[] | null>(null);
  const [rows, setRows] = useState<BrandPropertyRow[] | null>(null);
  // Why the properties couldn't be read: they took too long, or the API's words.
  const [loadFailed, setLoadFailed] = useState<'timeout' | { message: string } | null>(null);
  const [savingBrandId, setSavingBrandId] = useState<string | null>(null);
  const autoMatched = useRef(false);
  // A read-only workspace (plan not active): picking a property opens the
  // upgrade dialog instead, and nothing is matched by itself.
  const { guard, isLocked } = useUpgradeGate();
  const tActions = useTranslations('readOnly.actions');
  const caughtError = useCaughtErrorText();
  const serverError = useServerErrorText();

  const load = useCallback(async () => {
    setLoadFailed(null);
    try {
      const [properties, brands] = await Promise.all([loadOptions(), withReadTimeout(loadRows())]);
      if (!properties.ok) {
        setLoadFailed(
          properties.reason === 'timeout'
            ? 'timeout'
            : {
                message: serverError(
                  properties,
                  properties.error ?? t('integrations_propertiesLoadFailed'),
                ),
              },
        );
        return;
      }
      setOptions(properties.value);
      setRows(brands);
    } catch (err) {
      setLoadFailed(
        isTimeout(err)
          ? 'timeout'
          : { message: caughtError(err, t('integrations_propertiesLoadFailed')) },
      );
    }
  }, [loadOptions, loadRows, serverError, caughtError, t]);

  useEffect(() => {
    load();
  }, [load]);

  // Auto-match: premap unmapped brands whose domains match exactly one
  // property. Runs once per mount; a failed save (e.g. member role) just
  // leaves the brand unmapped for a manual pick by an admin.
  useEffect(() => {
    if (!options || !rows || autoMatched.current || isLocked) return;
    autoMatched.current = true;
    (async () => {
      for (const row of rows) {
        if (row.value) continue;
        const match = matchProperty(options, row.domains);
        if (!match) continue;
        try {
          await save(row.brandId, match);
          setRows((prev) =>
            (prev ?? []).map((r) => (r.brandId === row.brandId ? { ...r, value: match } : r)),
          );
        } catch (err) {
          console.error(`${sourceName} auto-map failed:`, err);
          return; // likely a permissions error — no point retrying the rest
        }
      }
    })();
  }, [options, rows, save, sourceName, isLocked]);

  const handlePick = async (brandId: string, picked: string) => {
    const value = picked === NONE_VALUE ? null : picked;
    const previous = rows;
    setSavingBrandId(brandId);
    setRows((prev) => (prev ?? []).map((r) => (r.brandId === brandId ? { ...r, value } : r)));
    try {
      await save(brandId, value);
    } catch (err) {
      setRows(previous);
      toast.error(caughtError(err, t('integrations_propertySaveFailed')));
    } finally {
      setSavingBrandId(null);
    }
  };

  // "2 of 5 brands mapped", for its card on the page.
  const tCards = useTranslations('settings.integrationCards');
  useReportIntegrationMeta(
    reportKey,
    rows && !loadFailed
      ? tCards('meta.mapped', {
          mapped: rows.filter((r) => r.value).length,
          total: rows.length,
        })
      : null,
  );

  if (loadFailed) {
    return (
      <div className="rounded-lg border bg-card p-4 text-sm">
        <p className="text-muted-foreground">
          {t('integrations_propertiesFailed', { source: sourceName })}
        </p>
        <p className="mt-1 text-xs text-muted-foreground" data-load-failed>
          {loadFailed === 'timeout'
            ? t('integrations_propertiesTimedOut')
            : isGoogleAccessMissing(loadFailed.message)
              ? t('integrations_propertiesNoAccess', { source: sourceName })
              : loadFailed.message}
        </p>
        <Button variant="outline" size="sm" className="mt-3" onClick={load}>
          {t('integrations_retry')}
        </Button>
      </div>
    );
  }

  if (!options || !rows) {
    return <Skeleton className="h-24 w-full" />;
  }

  const mappedCount = rows.filter((r) => r.value).length;
  // The trigger renders the *value* unless the Select knows the value → label
  // mapping. Search Console values are the label (a URL), but a GA4 value is a
  // numeric id, which would otherwise show as a bare number once picked.
  const selectItems = [
    { value: NONE_VALUE, label: t('integrations_notMapped') },
    ...options.map((option) => ({ value: option.value, label: option.label })),
  ];

  return (
    <div className="rounded-lg border bg-card p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-medium">{t('integrations_propertyMapping')}</p>
        <span className="text-xs text-muted-foreground">
          {tCards('meta.mapped', { mapped: mappedCount, total: rows.length })}
        </span>
      </div>
      <p className="text-xs text-muted-foreground">{description}</p>
      <div data-guide="property-rows" className="space-y-2">
        {rows.map((row) => (
          <div key={row.brandId} className="flex items-center justify-between gap-3">
            <span className="truncate text-sm">{row.brandName}</span>
            <div className="flex items-center gap-2">
              {savingBrandId === row.brandId && (
                <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" />
              )}
              <Select
                items={selectItems}
                value={row.value ?? null}
                onValueChange={guard(
                  (v: string | null) => void handlePick(row.brandId, v ?? NONE_VALUE),
                  { action: tActions('mapProperties') },
                )}
              >
                <SelectTrigger className="h-8 w-64 text-xs">
                  <SelectValue placeholder={t('integrations_selectProperty')} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE_VALUE}>{t('integrations_notMapped')}</SelectItem>
                  {options.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
        ))}
      </div>
      {options.length === 0 && <p className="text-xs text-muted-foreground">{emptyMessage}</p>}
    </div>
  );
}

// Loaders live at module scope so their identity is stable across renders —
// PropertyMapping's effects depend on them.

async function loadGscOptions(): Promise<IntegrationResult<PropertyOption[]>> {
  const result = await readGscProperties();
  if (!result.ok) return result;
  return {
    ok: true,
    value: result.value.map((p) => ({ value: p.siteUrl, label: p.siteUrl, siteUrls: [p.siteUrl] })),
  };
}

async function loadGscRows(): Promise<BrandPropertyRow[]> {
  const mappings = await getGscBrandMappings();
  return mappings.map((m) => ({
    brandId: m.brandId,
    brandName: m.brandName,
    value: m.gscProperty,
    domains: m.domains,
  }));
}

/**
 * The demo brand's mapping: its own row, mapped to its sample property. Its
 * picker opens the plan dialog, as the workspace is locked on the demo brand.
 */
function useDemoMapping(property: (brand: Brand) => PropertyOption) {
  const brand = useBrandStore((s) => s.brands.find((b) => b.id === s.activeBrandId) ?? null);
  const option = brand ? property(brand) : null;
  const row: BrandPropertyRow | null =
    brand && option
      ? {
          brandId: brand.id,
          brandName: brand.name,
          value: option.value,
          domains: brand.domains.map((d) => d.domain),
        }
      : null;
  // Stable while the sample property is: the mapping reads again when its loaders change.
  const key = row ? `${row.brandId}|${row.brandName}|${option?.label}` : '';
  const [loaders, setLoaders] = useState({ key: '', loadOptions: noOptions, loadRows: noRows });
  if (loaders.key !== key) {
    setLoaders({
      key,
      loadOptions: async (): Promise<IntegrationResult<PropertyOption[]>> => ({
        ok: true,
        value: option ? [option] : [],
      }),
      loadRows: async () => (row ? [row] : []),
    });
  }
  return loaders;
}

const noOptions = async (): Promise<IntegrationResult<PropertyOption[]>> => ({
  ok: true,
  value: [],
});
const noRows = async (): Promise<BrandPropertyRow[]> => [];
const saveNothing = async () => {};

function primaryDomain(brand: Brand): string {
  return (brand.domains.find((d) => d.isPrimary) ?? brand.domains[0])?.domain ?? brand.slug;
}

function demoGscProperty(brand: Brand): PropertyOption {
  const url = demoSearchConsoleProperty(primaryDomain(brand));
  return { value: url, label: url, siteUrls: [url] };
}

function demoGaProperty(brand: Brand): PropertyOption {
  return {
    value: DEMO_ANALYTICS_PROPERTY_ID,
    label: `${brand.name} · GA4 (${DEMO_ANALYTICS_PROPERTY_ID})`,
    siteUrls: [`https://${primaryDomain(brand)}`],
  };
}

function GscPropertyMapping() {
  const t = useTranslations('settings');
  const { isDemo } = useDemoBrand();
  const demo = useDemoMapping(demoGscProperty);
  return (
    <PropertyMapping
      key={isDemo ? 'demo' : 'live'}
      reportKey="google-search-console"
      sourceName="Search Console"
      description={t('integrations_gscMappingDescription')}
      emptyMessage={t('integrations_gscNoProperties')}
      loadOptions={isDemo ? demo.loadOptions : loadGscOptions}
      loadRows={isDemo ? demo.loadRows : loadGscRows}
      save={isDemo ? saveNothing : setBrandGscProperty}
    />
  );
}

async function loadGaOptions(): Promise<IntegrationResult<PropertyOption[]>> {
  const result = await readGaProperties();
  if (!result.ok) return result;
  return {
    ok: true,
    value: result.value.map((p) => ({
      value: p.propertyId,
      // Display names repeat across accounts ("GA4"), so the id disambiguates.
      label: p.accountName
        ? `${p.displayName} · ${p.accountName} (${p.propertyId})`
        : `${p.displayName} (${p.propertyId})`,
      siteUrls: p.siteUrls,
    })),
  };
}

async function loadGaRows(): Promise<BrandPropertyRow[]> {
  const mappings = await getGaBrandMappings();
  return mappings.map((m) => ({
    brandId: m.brandId,
    brandName: m.brandName,
    value: m.gaPropertyId,
    domains: m.domains,
  }));
}

function GaPropertyMapping() {
  const t = useTranslations('settings');
  const { isDemo } = useDemoBrand();
  const demo = useDemoMapping(demoGaProperty);
  return (
    <PropertyMapping
      key={isDemo ? 'demo' : 'live'}
      reportKey="google-analytics"
      sourceName="Analytics"
      description={t('integrations_gaMappingDescription')}
      emptyMessage={t('integrations_gaNoProperties')}
      loadOptions={isDemo ? demo.loadOptions : loadGaOptions}
      loadRows={isDemo ? demo.loadRows : loadGaRows}
      save={isDemo ? saveNothing : setBrandGaProperty}
    />
  );
}
