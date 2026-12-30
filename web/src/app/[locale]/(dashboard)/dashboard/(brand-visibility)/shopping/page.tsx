'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import dynamic from 'next/dynamic';
const DynamicPlatformCardRateChart = dynamic(
  () => import('./shopping_charts').then((m) => m.PlatformCardRateChartView),
  {
    ssr: false,
    loading: () => <Skeleton className="h-[220px] w-full" />,
  },
);

// The Content Editor's Start, for a shelf of ideas' Create content: loaded
// when it opens.
const DynamicNewContentDialog = dynamic(
  () => import('@/components/content/new-content-dialog').then((m) => m.NewContentDialog),
  { ssr: false },
);

// The prompts suggested for a best seller's page (#4262), as AI Traffic's Pages offers them.
const DynamicPagePromptsDialog = dynamic(
  () => import('../../traffic/_page-prompts-dialog').then((m) => m.PagePromptsDialog),
  { ssr: false },
);

const DynamicShoppingTrendChart = dynamic(
  () => import('./shopping_charts').then((m) => m.ShoppingTrendChartView),
  {
    ssr: false,
    loading: () => <Skeleton className="h-[220px] w-full" />,
  },
);
import {
  ShoppingBag,
  Download,
  ExternalLink,
  Layers,
  AlertTriangle,
  HelpCircle,
  ImageDown,
} from 'lucide-react';
import { useBrandStore } from '@/stores/use-brand-store';
import { useFeatureGate } from '@/hooks/use-feature-gate';
import { useFirstRun } from '@/hooks/use-first-run';
import { useUserRole } from '@/hooks/use-user-role';
import type {
  ShoppingDatePreset,
  ShoppingFilters,
  ShoppingProduct,
  CompetitorShoppingSummary,
  ShoppingShelf,
} from '@/lib/actions/shopping';
import {
  getCompetitorProducts,
  getCompetitorSummary,
  getOwnProducts,
  getShoppingActionResults,
  getShoppingAiOrders,
  getShoppingAmazonShareDropAlert,
  getShoppingBestSellers,
  getShoppingCategories,
  getShoppingFilterOptions,
  getShoppingOverview,
  getShoppingProducts,
  getShoppingSearchAppearance,
  getShoppingShelf,
} from '@/lib/visibility-reads';
import {
  TabHeaderActions,
  useBrandVisibilityShell,
} from '@/components/brand-visibility/shell-context';
import { TabDateRange } from '@/components/brand-visibility/tab-date-range';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Badge } from '@/components/ui/badge';
import { Link } from '@/i18n/navigation';
import { CardImage, CardImageScope } from '@/components/card-image';
import { HeaderIconAction } from '@/components/layout/header-icon-action';
import { Button } from '@/components/ui/button';
import { UpgradeCard } from '@/components/billing/upgrade-card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from '@/components/ui/sheet';
import { CodeBlock, CodeBlockCode } from '@/components/ui/code-block';
import {
  AIProviderAvatar,
  resolveAIProvider,
  getAIProviderDisplayName,
} from '@/components/ai-provider-avatar';
import { noteExport } from '@/lib/activity-log/note-transfer';
import { toCsv } from '@/lib/csv';
import { PLATFORM_LABELS } from '@/config/platform-labels';
import { formatRegionDisplay } from '@/lib/region';
import { RECHECK_TARGETS } from '@/lib/shopping/recheck';
import { BEST_SELLER_DAYS, salesSourceConnected } from '@/lib/shopping/best-sellers';
import { catalogCountries } from '@/lib/shopping/catalog-countries';
import { readinessChecklist } from '@/lib/shopping/readiness';
import { formatNumber, intlLocaleOf } from '@/lib/format';
import { googleSourceStatus } from '@/lib/traffic-sources';
import { readUrlChoice, writeUrlParams } from '@/lib/url-state';
import { AddFeed } from './_add-feed';
import { CatalogNote } from './_catalog-note';
import { ProductDataStrip, useProductSources } from './_data-strip';
import { CategoriesTable } from './_categories-table';
import { ProductsTable } from './_products-table';
import { FeedCountriesCard } from './_feed-countries';
import { ReadinessTab } from './_readiness';
import { ProductImage } from './_product-image';
import { ShelfFailed, ShelfKpis, ShelfRows, type ShelfContentStart } from './_shelf';
import { siteTypeOf } from '@/lib/content/page-types';
import type { DialogPreset } from '@/components/content/new-content-dialog';
import { ShoppingMarketSwitch, useShoppingMarket } from './_market-switch';
import { ShoppingModeOff } from './_shopping-off';
import { WhyDialog } from './_why-dialog';
import { NoCardsYet } from './_no-cards-yet';
import { MerchantSplitCard } from './merchant_split_card';
import { OpenAiIndexCard } from './openai_index_card';
import { ProductMatchScores } from './product_match_scores';
import { PriceDifferencesCard } from './price_differences_card';
import { ResellerPriceAlerts } from './reseller_price_alerts';
import { SoldOutCard } from './sold_out_card';
import { useKeyedRead } from './use_keyed_read';
import { useChatPageContext } from '@/components/chat/panel/chat-panel-context';
import { rangeChipLabel } from '@/lib/chat/page-context';
import type { ChatPageView } from '@/lib/chat/page-view';
import { useMerchantDestinations } from './use_merchant_destinations';
import { useOpenAiIndex } from './use_openai_index';

const DATE_PRESETS: ShoppingDatePreset[] = ['7d', '30d', '90d', 'all'];

/** The tab's views, the one open in the URL (?tab=products). */
const SHOPPING_TABS = ['shelf', 'categories', 'products', 'readiness', 'competitors'] as const;
type ShoppingTab = (typeof SHOPPING_TABS)[number];

const NO_FILTER_OPTIONS: { platforms: string[]; regions: string[] } = {
  platforms: [],
  regions: [],
};
const NO_PRODUCTS: ShoppingProduct[] = [];
const NO_SUMMARIES: CompetitorShoppingSummary[] = [];

// Theme tokens in globals.css ship as full oklch values; reference them
// directly with var(--…). Wrapping in hsl() yields invalid CSS, so chart
// text turns black on dark mode (lesson learned from #138).

/**
 * Visibility's Product Visibility tab (owner, 2026-11-06; was the Product
 * Visibility page, which kept its address): which of the brand's products
 * AI shopping answers show, why, and what they sell. Its views (Shelf,
 * Categories, Products, Readiness, Competitors) are a second row, as the
 * Mentions tab's; "Why Ansvisor Product Visibility?" sits in the shared
 * header, beside Reports.
 *
 * Each view reads only what it shows, when it is opened, every read at once
 * through Visibility's read route (none waits for another, except what
 * needs the market first, and the market the brand had last is ready at
 * once). What a view read stays in Visibility's cache, by brand and
 * filters: a view or the tab opened again shows it at once.
 */
export default function ShoppingPage() {
  const t = useTranslations('shopping');
  const tCommon = useTranslations('common');
  const locale = useLocale();
  const { shown, isRunning } = useBrandVisibilityShell();
  const activeBrandId = useBrandStore((s) => s.activeBrandId);
  const activeBrand = useBrandStore((s) => s.brands.find((b) => b.id === s.activeBrandId));
  const { canUse } = useFeatureGate();
  const { canManage } = useUserRole();
  const hasFullAccess = canUse('shopping_analytics');

  const [datePreset, setDatePreset] = useState<ShoppingDatePreset>('30d');
  const [platform, setPlatform] = useState<string>('all');
  // A shelf of ideas' question the Content Editor's Start is open on.
  const [contentStart, setContentStart] = useState<ShelfContentStart | null>(null);
  // Or a best seller's page to improve (#4262).
  const [improvePage, setImprovePage] = useState<string | null>(null);
  const contentPreset = useMemo<DialogPreset | null>(
    () =>
      improvePage
        ? { kind: 'page', url: improvePage }
        : contentStart && {
            kind: 'prompt',
            id: contentStart.promptId,
            text: contentStart.promptText,
            method: 'create',
          },
    [contentStart, improvePage],
  );
  // A best seller's page prompts are suggested for, by its path, over the last 30 days.
  const [promptsPage, setPromptsPage] = useState<{
    path: string;
    window: { dateFrom: string };
  } | null>(null);
  const [region, setRegion] = useState<string>('all');
  const shoppingMarket = useShoppingMarket(activeBrandId, region);

  const [selectedProduct, setSelectedProduct] = useState<ShoppingProduct | null>(null);
  const [activeTab, setActiveTab] = useState<ShoppingTab>('shelf');
  // The view is read from the address after mount: no view reads before it,
  // so a link to Products doesn't read the Shelf first.
  const [urlRead, setUrlRead] = useState(false);
  const [whyOpen, setWhyOpen] = useState(false);
  const sources = useProductSources(activeBrandId);
  const primaryDomain =
    activeBrand?.domains?.find((d) => d.isPrimary)?.domain ?? activeBrand?.domains?.[0]?.domain;
  // Sales come from the tracking snippet (with the Shopify pixel) or GA.
  const salesConnected =
    !!sources.google &&
    (!!sources.google.snippetLastVisitAt || googleSourceStatus(sources.google.ga) === 'connected');
  // Connect Google Analytics in the Why popup: while GA isn't connected.
  const offerGa =
    canManage && !!sources.google && googleSourceStatus(sources.google.ga) === 'not_connected';

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one read of the URL after mount
    setActiveTab(readUrlChoice('tab', SHOPPING_TABS, 'shelf'));
    setUrlRead(true);
  }, []);
  const changeTab = (next: ShoppingTab) => {
    setActiveTab(next);
    writeUrlParams({ tab: next }, { tab: 'shelf' });
  };
  const view = urlRead ? activeTab : null;

  const filters = useMemo<ShoppingFilters>(
    () => ({
      datePreset,
      platforms: platform === 'all' ? undefined : [platform],
      regions: region === 'all' ? undefined : [region],
      chatgptMarket: shoppingMarket.filter,
    }),
    [datePreset, platform, region, shoppingMarket.filter],
  );
  // What a read is for: the brand and the filters. The window's reads wait
  // for the market (its ChatGPT Shopping regions are one of the filters).
  const filterKey = `${activeBrandId}:${JSON.stringify(filters)}`;
  const brandKey = activeBrandId ?? '';
  const hasBrand = !!activeBrandId;
  const marketReady = hasBrand && shoppingMarket.ready && urlRead;
  const canRead = marketReady && hasFullAccess;

  // ── Every view's: the filters' choices, the Amazon alert, the overview ──
  // The dropdowns show only platform / region values that actually appear in
  // this brand's data; read once per brand.
  const filterOptsRead = useKeyedRead(
    hasBrand,
    'filterOptions',
    brandKey,
    () => getShoppingFilterOptions(activeBrandId!),
    'the filter choices',
  );
  const filterOpts =
    filterOptsRead && filterOptsRead !== 'failed' ? filterOptsRead : NO_FILTER_OPTIONS;
  // This alert always evaluates five consecutive rolling seven-day windows
  // ending at query time, independently of display/platform/region filters.
  // Supplemental: a failed read must not break the tab.
  const alertRead = useKeyedRead(
    hasBrand,
    'amazonAlert',
    brandKey,
    () => getShoppingAmazonShareDropAlert(activeBrandId!),
    'the Amazon share alert',
  );
  const amazonShareDropAlert = alertRead && alertRead !== 'failed' ? alertRead : null;
  // The KPIs and charts: whether the window has any cards at all (every
  // view's empty state) and the Shelf's trends.
  const overviewRead = useKeyedRead(
    marketReady,
    'overview',
    filterKey,
    () => getShoppingOverview(activeBrandId!, filters),
    'the overview',
  );
  const overview = overviewRead && overviewRead !== 'failed' ? overviewRead : null;
  const loading = overviewRead === undefined;
  const charts = overview?.charts ?? null;
  // platformCardRate's data has card-rate built in, so the trend total is
  // sufficient as a "do we have any data at all?" check.
  const totalCards = (charts?.ownPresenceTrend ?? []).reduce((sum, p) => sum + p.totalCards, 0);
  const isEmpty = !!overview && overview.kpis.shoppingCardRateSampleSize === 0 && totalCards === 0;
  // No card yet: the brand's first run, while it goes on, says how far it is.
  const firstRun = useFirstRun({ enabled: isEmpty });
  // The catalog sources read, and none: "Add feed" where the catalog counts.
  const catalogMissing = sources.loaded && sources.catalog !== null && !sources.catalog.length;
  const hasCatalog = !!sources.catalog?.length;

  // ── Shelf (ECOM-006) ───────────────────────────────────────────────────────
  // Readiness reads it too, for its channel cards, with every channel shown.
  // Each "Try again" on a shelf that couldn't be read is a new read.
  const [shelfTry, setShelfTry] = useState(0);
  const shelfRead = useKeyedRead(
    canRead && (view === 'shelf' || (view === 'readiness' && platform === 'all')),
    'shelf',
    filterKey,
    () => getShoppingShelf(activeBrandId!, filters),
    'the shelves',
    shelfTry,
  );
  // Null while it reads.
  const shelf: ShoppingShelf | 'failed' | null = shelfRead ?? null;
  // Orders from AI visits, the last 30 days whatever the filters (ECOM-006),
  // kept by brand: another brand's never show while this one's are read.
  const ordersRead = useKeyedRead(
    hasBrand && hasFullAccess && view === 'shelf',
    'orders',
    brandKey,
    () => getShoppingAiOrders(activeBrandId!),
    'the orders from AI visits',
  );
  // Undefined while they're read, null when they couldn't be.
  const orders = ordersRead === 'failed' ? null : ordersRead;
  // Where AI sends shoppers and the cheaper resellers: the Shelf's cards and
  // a Readiness check.
  const destinations = useMerchantDestinations(
    activeBrandId,
    filters,
    canRead && (view === 'shelf' || view === 'readiness'),
  );
  const destinationsLoading = destinations.loading || !shoppingMarket.ready;

  // ── Products (ECOM-007) ────────────────────────────────────────────────────
  // The catalog's products with their shelves: the Products table, a
  // Readiness check, and on the Shelf "Why not you?", read there only once
  // the shelf is on screen and has a catalog and a shelf without the brand.
  const whyNotYou =
    view === 'shelf' &&
    !!shelf &&
    shelf !== 'failed' &&
    shelf.catalogProducts !== null &&
    shelf.rows.some((row) => row.ownRank === null);
  const productsRead = useKeyedRead(
    canRead && (view === 'products' || view === 'readiness' || whyNotYou),
    'products',
    filterKey,
    () => getShoppingProducts(activeBrandId!, filters),
    'the products',
  );
  const productsLoading = productsRead === undefined;
  // Null for a brand without a catalog, and while it reads.
  const catalogTable = productsRead ?? null;
  // The store's best sellers AI never shows (#4262): the last 30 days on every
  // platform, whatever the filters, so read once per brand, and again once
  // prompts were added for one.
  const [bestSellersTry, setBestSellersTry] = useState(0);
  const bestSellersRead = useKeyedRead(
    hasBrand && hasFullAccess && view === 'products' && hasCatalog,
    'bestSellers',
    brandKey,
    () => getShoppingBestSellers(activeBrandId!),
    'the best sellers AI never shows',
    bestSellersTry,
  );
  // No catalog: the products AI showed, by title, until one is connected.
  // Read beside the catalog's when the brand has no catalog source.
  const noCatalog =
    productsRead === null ||
    (sources.loaded && sources.catalog !== null && !sources.catalog.length);
  const ownRead = useKeyedRead(
    canRead && view === 'products' && noCatalog,
    'ownProducts',
    filterKey,
    () => getOwnProducts(activeBrandId!, filters),
    'the products AI showed',
  );
  const ownProducts = Array.isArray(ownRead) ? ownRead : NO_PRODUCTS;

  // ── Readiness (ECOM-015) ───────────────────────────────────────────────────
  // Readiness's channel cards look at every channel whatever the one chosen
  // (the Shelf's chips): with one chosen, the shelf read for it has only its
  // cards, and would show the others as not showing the brand's products.
  const channelFilters = useMemo<ShoppingFilters>(
    () => ({ ...filters, platforms: undefined }),
    [filters],
  );
  const channelShelfRead = useKeyedRead(
    canRead && view === 'readiness' && platform !== 'all',
    'shelf',
    `${activeBrandId}:${JSON.stringify(channelFilters)}`,
    () => getShoppingShelf(activeBrandId!, channelFilters),
    'the shelves of every channel',
  );
  // Null while it reads.
  const channelShelf = platform === 'all' ? shelf : (channelShelfRead ?? null);
  // Google's shopping results from Search Console (00377).
  const searchAppearance = useKeyedRead(
    canRead && view === 'readiness',
    'searchAppearance',
    brandKey,
    () => getShoppingSearchAppearance(activeBrandId!),
    "Search Console's shopping results",
  );
  // ChatGPT in the US (#1281): only while the market shown is the US.
  const showOpenAiIndex = shoppingMarket.shown === 'us';
  const openAiIndex = useOpenAiIndex(
    activeBrandId,
    datePreset,
    hasFullAccess && view === 'readiness' && showOpenAiIndex,
  );

  // ── Categories (ECOM-008) ──────────────────────────────────────────────────
  const categoriesRead = useKeyedRead(
    canRead && view === 'categories',
    'categories',
    filterKey,
    () => getShoppingCategories(activeBrandId!, filters),
    'the categories',
  );
  // Then their last done actions, 7 days on (ECOM-018): a table without them is still the table.
  const recheckTargets = useMemo(
    () =>
      Array.isArray(categoriesRead)
        ? categoriesRead
            .slice(0, RECHECK_TARGETS)
            .map((row) => ({ type: 'category' as const, id: row.id }))
        : [],
    [categoriesRead],
  );
  const categoryResultsRead = useKeyedRead(
    canRead && view === 'categories' && recheckTargets.length > 0,
    'categoryResults',
    `${activeBrandId}:${recheckTargets.map((target) => target.id).join(',')}`,
    () => getShoppingActionResults(activeBrandId!, recheckTargets),
    'the categories’ actions',
  );
  const categoryResults =
    categoryResultsRead && categoryResultsRead !== 'failed' ? categoryResultsRead : undefined;

  // ── Competitors ────────────────────────────────────────────────────────────
  const summaryRead = useKeyedRead(
    canRead && view === 'competitors',
    'competitorSummary',
    filterKey,
    () => getCompetitorSummary(activeBrandId!, filters),
    'the competitor summary',
  );
  const competitorRead = useKeyedRead(
    canRead && view === 'competitors',
    'competitorProducts',
    filterKey,
    () => getCompetitorProducts(activeBrandId!, filters),
    "the competitors' products",
  );
  const competitorSummary = Array.isArray(summaryRead) ? summaryRead : NO_SUMMARIES;
  const competitorProducts = Array.isArray(competitorRead) ? competitorRead : NO_PRODUCTS;

  // The open view's first figures are on screen: Visibility's other tabs are
  // prefetched then, not before, so they don't compete with its reads.
  const viewShown =
    !hasFullAccess ||
    (view === 'shelf' && shelf !== null) ||
    (view === 'categories' && categoriesRead !== undefined) ||
    (view === 'products' && !productsLoading) ||
    (view === 'readiness' && sources.loaded && !productsLoading) ||
    (view === 'competitors' && summaryRead !== undefined);
  useEffect(() => {
    if (viewShown && hasBrand) shown();
  }, [viewShown, hasBrand, shown]);

  // Chat's side panel sees the page (the owner's plan of 2026-11-16, step 9): its period,
  // platform and region, the view open, on Products the catalog's products on screen as the
  // table hands them up, and the product whose drawer is open, by its title.
  const tChatRange = useTranslations('chatPanel.range');
  const [tableView, setTableView] = useState<ChatPageView | null>(null);
  useChatPageContext(
    activeBrandId
      ? {
          pageName: t('title'),
          dateRange: {
            from: datePreset,
            to: null,
            label: rangeChipLabel(datePreset, {}, (key, values) => tChatRange(key, values)),
          },
          filters: [
            ...(platform !== 'all'
              ? [{ key: 'platform', label: PLATFORM_LABELS[platform] ?? platform, value: platform }]
              : []),
            ...(region !== 'all'
              ? [{ key: 'region', label: formatRegionDisplay(region, locale), value: region }]
              : []),
          ],
          view: {
            ...(view ? { tab: view } : {}),
            ...(view === 'products' && tableView ? tableView : {}),
            ...(selectedProduct ? { open: { label: selectedProduct.product_title } } : {}),
          },
        }
      : null,
  );

  // The cards' pictures: the period, and the platform and region picked.
  const periodLabel = rangeChipLabel(datePreset, {}, (key, values) => tChatRange(key, values));
  const regionLabel = region !== 'all' ? formatRegionDisplay(region, locale) : null;
  const imageRange = [
    periodLabel,
    platform !== 'all' ? (PLATFORM_LABELS[platform] ?? platform) : null,
    regionLabel,
  ]
    .filter(Boolean)
    .join(' · ');

  if (!activeBrandId) {
    return <EmptyState title={t('noBrandTitle')} description={t('noBrandDescription')} />;
  }

  return (
    <CardImageScope range={imageRange}>
      <div className="space-y-6">
        {/* "Why Ansvisor Product Visibility?" (ECOM-010), an icon named on hover
          beside Reports in the shared header. */}
        <TabHeaderActions>
          <HeaderIconAction label={t('why.button')}>
            <Button
              variant="ghost"
              size="icon"
              aria-label={t('why.button')}
              className="text-muted-foreground"
              onClick={() => setWhyOpen(true)}
            >
              <HelpCircle className="h-4 w-4" aria-hidden />
            </Button>
          </HeaderIconAction>
        </TabHeaderActions>
        <WhyDialog
          open={whyOpen}
          onOpenChange={setWhyOpen}
          offerGa={offerGa}
          onConnected={sources.reload}
        />

        {activeBrand && !activeBrand.shoppingModeEnabled && <ShoppingModeOff brand={activeBrand} />}

        <Tabs
          value={activeTab}
          onValueChange={(value) => changeTab(value as ShoppingTab)}
          className="space-y-6"
        >
          <TabsList variant="sub" aria-label={t('views')}>
            <TabsTrigger value="shelf">{t('tabShelf')}</TabsTrigger>
            <TabsTrigger value="categories">
              {t('tabCategories')}
              {Array.isArray(categoriesRead) && (
                <span className="ms-1.5 text-xs tabular-nums text-muted-foreground">
                  {categoriesRead.length}
                </span>
              )}
            </TabsTrigger>
            <TabsTrigger value="products">{t('tabProducts')}</TabsTrigger>
            <TabsTrigger value="readiness">{t('tabReadiness')}</TabsTrigger>
            <TabsTrigger value="competitors">{t('tabCompetitors')}</TabsTrigger>
          </TabsList>

          <FilterBar
            t={t}
            datePreset={datePreset}
            setDatePreset={setDatePreset}
            platform={platform}
            setPlatform={setPlatform}
            region={region}
            setRegion={setRegion}
            platformOpts={filterOpts.platforms}
            regionOpts={filterOpts.regions}
          />

          <ShoppingMarketSwitch
            state={shoppingMarket}
            onSelect={(market) => {
              shoppingMarket.select(market);
              setRegion('all');
            }}
          />

          <ProductDataStrip
            sources={sources}
            domain={primaryDomain}
            canConnect={canManage}
            onConnected={sources.reload}
          />

          {amazonShareDropAlert && (
            <div
              role="alert"
              className="flex items-start gap-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 dark:border-amber-900/50 dark:bg-amber-950/30"
            >
              <AlertTriangle
                className="mt-0.5 h-5 w-5 shrink-0 text-amber-600 dark:text-amber-500"
                aria-hidden="true"
              />
              <p className="text-sm text-amber-900 dark:text-amber-200">
                {t('amazonShareDropAlert', {
                  from: Math.round(amazonShareDropAlert.fromShare * 100),
                  to: Math.round(amazonShareDropAlert.toShare * 100),
                })}
              </p>
            </div>
          )}

          {isEmpty ? (
            // No shopping card in the period yet (a first run, say): what the
            // view will show, where the answers are, and "Add feed".
            <NoCardsYet
              view={activeTab}
              firstRun={firstRun}
              collecting={isRunning}
              catalogMissing={catalogMissing}
              canConnect={canManage}
            />
          ) : (
            <>
              <TabsContent value="shelf" className="space-y-6">
                {hasFullAccess ? (
                  <>
                    {shelf === 'failed' ? (
                      <ShelfFailed onRetry={() => setShelfTry((n) => n + 1)} />
                    ) : (
                      <ShelfKpis shelf={shelf} orders={orders} salesConnected={salesConnected} />
                    )}
                    <div className="grid gap-4 lg:grid-cols-2">
                      <MerchantSplitCard split={destinations.split} loading={destinationsLoading} />
                      <ResellerPriceAlerts
                        alerts={destinations.priceAlerts}
                        loading={destinationsLoading}
                      />
                    </div>
                    {/* The catalog beside the answers: nothing without a catalog.
                        One column where the page is narrow (Chat's panel open). */}
                    {hasCatalog && (
                      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,22rem),1fr))] gap-4">
                        <PriceDifferencesCard
                          differences={destinations.priceDifferences}
                          loading={destinationsLoading}
                        />
                        <SoldOutCard soldOut={destinations.soldOut} loading={destinationsLoading} />
                      </div>
                    )}
                    {shelf !== 'failed' && (
                      <ShelfRows
                        shelf={shelf}
                        platforms={filterOpts.platforms}
                        platform={platform}
                        onPlatform={setPlatform}
                        products={
                          catalogTable && catalogTable !== 'failed' ? catalogTable.rows : undefined
                        }
                        onCreateContent={setContentStart}
                      />
                    )}
                    <h2 className="pt-2 text-sm font-semibold">{t('shelf.trends')}</h2>
                    <div className="grid gap-4 lg:grid-cols-2">
                      <PlatformCardRateChart
                        t={t}
                        data={charts?.platformCardRate ?? []}
                        loading={loading}
                      />
                      <OwnPresenceTrendChart
                        t={t}
                        data={charts?.ownPresenceTrend ?? []}
                        loading={loading}
                      />
                    </div>
                  </>
                ) : (
                  <ShoppingUpgradeCard t={t} />
                )}
              </TabsContent>

              <TabsContent value="categories" className="space-y-6">
                {hasFullAccess && catalogMissing && <AddFeed canConnect={canManage} />}
                {hasFullAccess ? (
                  <CategoriesTable
                    brandId={activeBrandId}
                    categories={categoriesRead === 'failed' ? null : (categoriesRead ?? null)}
                    loading={categoriesRead === undefined}
                    failed={categoriesRead === 'failed'}
                    results={categoryResults}
                  />
                ) : (
                  <ShoppingUpgradeCard t={t} />
                )}
              </TabsContent>

              <TabsContent value="products" className="space-y-6">
                {hasFullAccess &&
                (productsLoading || (catalogTable && catalogTable !== 'failed')) ? (
                  <ProductsTable
                    products={catalogTable === 'failed' ? null : catalogTable}
                    loading={productsLoading}
                    bestSellers={{
                      read: bestSellersRead,
                      connected: salesSourceConnected(sources),
                      canManage,
                      domains: [
                        ...(primaryDomain ? [primaryDomain] : []),
                        ...(activeBrand?.domains ?? []).map((d) => d.domain),
                      ],
                      onImprove: setImprovePage,
                      onAddPrompts: (path) =>
                        setPromptsPage({
                          path,
                          window: {
                            dateFrom: new Date(
                              Date.now() - BEST_SELLER_DAYS * 86_400_000,
                            ).toISOString(),
                          },
                        }),
                    }}
                    onChatView={setTableView}
                  />
                ) : hasFullAccess ? (
                  <>
                    {/* No catalog yet: the products AI showed, by title, until one is connected. */}
                    {catalogTable === 'failed' ? (
                      <p className="rounded-lg border bg-muted/40 px-4 py-3 text-sm text-muted-foreground">
                        {t('products.failed')}
                      </p>
                    ) : (
                      <CatalogNote
                        sources={sources.loaded ? sources.catalog : null}
                        canConnect={canManage}
                      />
                    )}
                    <div data-card="box" className="space-y-6">
                      <div className="flex items-center justify-between gap-2">
                        <h2 className="text-lg font-semibold" data-card-image="skip">
                          {t('tabMyProducts')}
                        </h2>
                        <div className="flex items-center gap-1">
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => {
                              const headers = [
                                'product_title',
                                'product_brand',
                                'impressions',
                                'platforms',
                                'regions',
                                'last_price',
                                'price_currency',
                                'top_merchant',
                                'last_seen',
                              ];
                              const rows = ownProducts.map((p) => ({
                                product_title: p.product_title,
                                product_brand: p.product_brand || '',
                                impressions: p.impressions,
                                platforms: p.platforms.join('; '),
                                regions: p.regions.join('; '),
                                last_price:
                                  p.last_price !== null ? Math.round(p.last_price * 100) / 100 : '',
                                price_currency: p.price_currency || '',
                                top_merchant: p.top_merchant || '',
                                last_seen: p.last_seen,
                              }));
                              const csv = toCsv(rows, headers);
                              const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
                              const url = URL.createObjectURL(blob);
                              const link = document.createElement('a');
                              link.href = url;
                              const date = new Date().toISOString().slice(0, 10);
                              link.download = `my_products_${date}.csv`;
                              link.click();
                              URL.revokeObjectURL(url);
                              noteExport(activeBrandId, 'products', 'csv', rows.length);
                            }}
                          >
                            <Download className="me-2 h-4 w-4" />
                            {tCommon('exportCsv')}
                          </Button>
                          {ownProducts.length > 0 && (
                            <CardImage
                              card="my-products"
                              title={t('tabMyProducts')}
                              icon={ImageDown}
                            />
                          )}
                        </div>
                      </div>
                      <ProductTable
                        t={t}
                        products={ownProducts}
                        loading={ownRead === undefined}
                        onRowClick={setSelectedProduct}
                      />
                    </div>
                  </>
                ) : (
                  <ShoppingUpgradeCard t={t} />
                )}
              </TabsContent>

              <TabsContent value="readiness" className="space-y-6">
                {hasFullAccess ? (
                  // Every channel's, whatever platform the page shows.
                  <CardImageScope range={[periodLabel, regionLabel].filter(Boolean).join(' · ')}>
                    <ReadinessTab
                      market={shoppingMarket.shown ?? 'us'}
                      tracked={filterOpts.platforms}
                      ownSlots={
                        new Map(
                          (channelShelf && channelShelf !== 'failed'
                            ? channelShelf.stats.channels
                            : []
                          ).map((c) => [c.platform, c.ownSlots]),
                        )
                      }
                      channelsRead={
                        channelShelf === null
                          ? 'loading'
                          : channelShelf === 'failed'
                            ? 'failed'
                            : undefined
                      }
                      {...readinessChecklist({
                        market: shoppingMarket.shown ?? 'us',
                        catalog: sources.catalog,
                        merchantCenterOffered: sources.merchantCenterOffered,
                        searchAppearance:
                          searchAppearance && searchAppearance !== 'failed'
                            ? searchAppearance
                            : null,
                        products:
                          catalogTable && catalogTable !== 'failed' ? catalogTable.rows : null,
                        openAi: showOpenAiIndex ? openAiIndex.read : null,
                        cheaperResellers: destinationsLoading
                          ? null
                          : destinations.priceAlerts.length,
                        amazonDrop: amazonShareDropAlert
                          ? {
                              from: amazonShareDropAlert.fromShare,
                              to: amazonShareDropAlert.toShare,
                            }
                          : null,
                      })}
                      loading={!sources.loaded || productsLoading}
                      unread={[
                        ...(sources.loaded && sources.catalog === null
                          ? (['sources'] as const)
                          : []),
                        ...(catalogTable === 'failed' ? (['products'] as const) : []),
                      ]}
                      onProducts={() => changeTab('products')}
                    >
                      {/* Its own card, not a check of the score's (#3856). */}
                      {sources.catalog && catalogTable && catalogTable !== 'failed' && (
                        <FeedCountriesCard
                          read={catalogCountries(
                            catalogTable.rows.map((row) => row.product),
                            sources.catalog,
                          )}
                          capped={
                            catalogTable.total > catalogTable.rows.length
                              ? catalogTable.rows.length
                              : undefined
                          }
                        />
                      )}
                      {showOpenAiIndex && (
                        <OpenAiIndexCard
                          read={openAiIndex.read}
                          loading={openAiIndex.loading}
                          canManage={canManage}
                          onDirectFeedChange={openAiIndex.setDirectFeed}
                        />
                      )}
                    </ReadinessTab>
                  </CardImageScope>
                ) : (
                  <ShoppingUpgradeCard t={t} />
                )}
              </TabsContent>

              <TabsContent value="competitors" className="space-y-6">
                {hasFullAccess ? (
                  <>
                    <CompetitorSummaryList
                      t={t}
                      summaries={competitorSummary}
                      loading={summaryRead === undefined}
                    />

                    <div data-card="box" className="space-y-6">
                      <div className="flex items-center justify-between gap-2 pt-4">
                        <h2 className="text-lg font-semibold" data-card-image="skip">
                          {t('tabCompetitors')}
                        </h2>
                        <div className="flex items-center gap-1">
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => {
                              const headers = [
                                'competitor_name',
                                'product_title',
                                'product_brand',
                                'impressions',
                                'platforms',
                                'regions',
                                'last_price',
                                'price_currency',
                                'top_merchant',
                                'last_seen',
                              ];
                              const rows = competitorProducts.map((p) => ({
                                competitor_name: p.competitor_name || '',
                                product_title: p.product_title,
                                product_brand: p.product_brand || '',
                                impressions: p.impressions,
                                platforms: p.platforms.join('; '),
                                regions: p.regions.join('; '),
                                last_price:
                                  p.last_price !== null ? Math.round(p.last_price * 100) / 100 : '',
                                price_currency: p.price_currency || '',
                                top_merchant: p.top_merchant || '',
                                last_seen: p.last_seen,
                              }));
                              const csv = toCsv(rows, headers);
                              const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
                              const url = URL.createObjectURL(blob);
                              const link = document.createElement('a');
                              link.href = url;
                              const date = new Date().toISOString().slice(0, 10);
                              link.download = `competitor_products_${date}.csv`;
                              link.click();
                              URL.revokeObjectURL(url);
                              noteExport(activeBrandId, 'products', 'csv', rows.length);
                            }}
                          >
                            <Download className="me-2 h-4 w-4" />
                            {tCommon('exportCsv')}
                          </Button>
                          {competitorProducts.length > 0 && (
                            <CardImage
                              card="competitor-products"
                              title={t('tabCompetitors')}
                              icon={ImageDown}
                            />
                          )}
                        </div>
                      </div>
                      <ProductTable
                        t={t}
                        products={competitorProducts}
                        loading={competitorRead === undefined}
                        onRowClick={setSelectedProduct}
                        showCompetitorName
                      />
                    </div>
                  </>
                ) : (
                  <ShoppingUpgradeCard t={t} />
                )}
              </TabsContent>
            </>
          )}
        </Tabs>

        {hasFullAccess && (
          <CardImageScope
            range={[selectedProduct?.product_title, imageRange].filter(Boolean).join(' · ')}
          >
            <ProductAppearancesDrawer
              t={t}
              brandId={activeBrandId}
              filters={filters}
              product={selectedProduct}
              onOpenChange={(open) => {
                if (!open) setSelectedProduct(null);
              }}
            />
          </CardImageScope>
        )}

        {contentPreset && activeBrandId && (
          <DynamicNewContentDialog
            open
            onOpenChange={(open) => {
              if (open) return;
              setContentStart(null);
              setImprovePage(null);
            }}
            brandId={activeBrandId}
            siteType={siteTypeOf(activeBrand ?? {})}
            preset={contentPreset}
          />
        )}

        {promptsPage && activeBrandId && (
          <DynamicPagePromptsDialog
            brandId={activeBrandId}
            dateWindow={promptsPage.window}
            domain={primaryDomain}
            page={promptsPage.path}
            onClose={() => setPromptsPage(null)}
            onTracked={() => setBestSellersTry((n) => n + 1)}
          />
        )}
      </div>
    </CardImageScope>
  );
}

// ── Filter bar ────────────────────────────────────────────────────────────────

function FilterBar({
  t,
  datePreset,
  setDatePreset,
  platform,
  setPlatform,
  region,
  setRegion,
  platformOpts,
  regionOpts,
}: {
  t: ReturnType<typeof useTranslations<'shopping'>>;
  datePreset: ShoppingDatePreset;
  setDatePreset: (v: ShoppingDatePreset) => void;
  platform: string;
  setPlatform: (v: string) => void;
  region: string;
  setRegion: (v: string) => void;
  platformOpts: string[];
  regionOpts: string[];
}) {
  const locale = useLocale();
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-lg border bg-card p-3 text-sm">
      {/* The date range's buttons sit on Visibility's tabs row (the redesign). */}
      <TabDateRange
        value={datePreset}
        presets={DATE_PRESETS}
        onChange={setDatePreset}
        label={t('filterDateRange')}
      />

      <FilterField label={t('filterPlatform')}>
        <Select value={platform} onValueChange={(v) => setPlatform(v ?? 'all')}>
          <SelectTrigger className="h-8 w-40">
            <SelectValue>
              {(value) =>
                value === 'all' || !value
                  ? t('page.allPlatforms')
                  : (PLATFORM_LABELS[String(value)] ?? String(value))
              }
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{t('page.allPlatforms')}</SelectItem>
            {platformOpts.map((p) => (
              <SelectItem key={p} value={p}>
                {PLATFORM_LABELS[p] ?? p}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </FilterField>

      <FilterField label={t('filterRegion')}>
        <Select value={region} onValueChange={(v) => setRegion(v ?? 'all')}>
          <SelectTrigger className="h-8 w-32">
            <SelectValue>
              {(value) =>
                value === 'all' || !value
                  ? t('page.allRegions')
                  : formatRegionDisplay(String(value), locale)
              }
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{t('page.allRegions')}</SelectItem>
            {regionOpts.map((r) => (
              <SelectItem key={r} value={r}>
                {formatRegionDisplay(r, locale)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </FilterField>
    </div>
  );
}

function FilterField({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="flex items-center gap-2">
      <span className="text-xs font-medium text-muted-foreground">{label}</span>
      {children}
    </label>
  );
}

// ── Charts ────────────────────────────────────────────────────────────────────

function PlatformCardRateChart({
  t,
  data,
  loading,
}: {
  t: ReturnType<typeof useTranslations<'shopping'>>;
  data: Array<{ platform: string; cardRate: number; totalResults: number }>;
  loading: boolean;
}) {
  const chartData = data.map((d) => ({ platform: d.platform, rate: Math.round(d.cardRate * 100) }));
  const chartRef = useRef<HTMLDivElement>(null);
  return (
    <Card>
      <CardHeader className="pb-2">
        <div className="flex items-center justify-between gap-2">
          <CardTitle className="text-sm font-medium">{t('platformBreakdownTitle')}</CardTitle>
          {!loading && data.length > 0 && (
            <CardImage card="shopping-card-rate" chartRef={chartRef} />
          )}
        </div>
      </CardHeader>
      <CardContent ref={chartRef}>
        {loading ? (
          <Skeleton className="h-[220px] w-full" />
        ) : (
          <ResponsiveBarChart data={chartData} label={t('seriesCardRate')} />
        )}
      </CardContent>
    </Card>
  );
}

function ResponsiveBarChart({
  data,
  label,
}: {
  data: Array<{ platform: string; rate: number }>;
  label: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => setWidth(el.clientWidth);
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return (
    <div ref={ref} style={{ width: '100%', height: 220 }}>
      {width > 0 && <DynamicPlatformCardRateChart width={width} data={data} label={label} />}
    </div>
  );
}

function OwnPresenceTrendChart({
  t,
  data,
  loading,
}: {
  t: ReturnType<typeof useTranslations<'shopping'>>;
  data: Array<{ date: string; ownCards: number; totalCards: number }>;
  loading: boolean;
}) {
  const chartRef = useRef<HTMLDivElement>(null);
  return (
    <Card>
      <CardHeader className="pb-2">
        <div className="flex items-center justify-between gap-2">
          <CardTitle className="text-sm font-medium">{t('trendTitle')}</CardTitle>
          {!loading && data.length > 0 && <CardImage card="shopping-trend" chartRef={chartRef} />}
        </div>
      </CardHeader>
      <CardContent ref={chartRef}>
        {loading ? (
          <Skeleton className="h-[220px] w-full" />
        ) : (
          <ResponsiveLineChart
            data={data}
            labels={{ own: t('seriesOwnCards'), all: t('seriesAllCards') }}
          />
        )}
      </CardContent>
    </Card>
  );
}

function ResponsiveLineChart({
  data,
  labels,
}: {
  data: Array<{ date: string; ownCards: number; totalCards: number }>;
  labels: { own: string; all: string };
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => setWidth(el.clientWidth);
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return (
    <div ref={ref} style={{ width: '100%', height: 220 }}>
      {width > 0 && <DynamicShoppingTrendChart width={width} data={data} labels={labels} />}
    </div>
  );
}

// ── States ────────────────────────────────────────────────────────────────────

function EmptyState({ title, description }: { title: string; description: string }) {
  return (
    <div className="rounded-xl border border-dashed py-12 text-center">
      <ShoppingBag className="mx-auto h-10 w-10 text-muted-foreground/40" />
      <h3 className="mt-3 text-sm font-medium">{title}</h3>
      <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">{description}</p>
    </div>
  );
}

/** Full shopping analytics, locked: Growth and up (the shared UpgradeCard). */
function ShoppingUpgradeCard({ t }: { t: ReturnType<typeof useTranslations<'shopping'>> }) {
  return (
    <UpgradeCard
      feature="shopping_analytics"
      source="shopping"
      title={t('lockedTitle')}
      description={t('lockedDescription')}
    />
  );
}

function formatPercent(value: number): string {
  if (!Number.isFinite(value) || value === 0) return '0%';
  if (value < 0.01) return '<1%';
  return `${Math.round(value * 100)}%`;
}

// ── Product table component ────────────────────────────────────────────────────

interface ProductTableProps {
  t: ReturnType<typeof useTranslations<'shopping'>>;
  products: ShoppingProduct[];
  loading: boolean;
  onRowClick: (p: ShoppingProduct) => void;
  showCompetitorName?: boolean;
}

function ProductTable({
  t,
  products,
  loading,
  onRowClick,
  showCompetitorName = false,
}: ProductTableProps) {
  const locale = intlLocaleOf(useLocale());

  if (loading) {
    return (
      <div className="space-y-2">
        {Array.from({ length: 5 }).map((_, i) => (
          <Skeleton key={i} className="h-16 w-full" />
        ))}
      </div>
    );
  }

  if (products.length === 0) {
    return (
      <div className="rounded-xl border border-dashed py-8 text-center bg-card">
        <Layers className="mx-auto h-8 w-8 text-muted-foreground/30" />
        <p className="mt-2 text-sm text-muted-foreground">{t('page.noProducts')}</p>
      </div>
    );
  }

  // Ensure default sorting: impressions descending
  const sortedProducts = [...products].sort((a, b) => b.impressions - a.impressions);

  return (
    <div className="overflow-x-auto rounded-lg border bg-card">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="w-[60px]"></TableHead>
            <TableHead>{t('colProductTitle')}</TableHead>
            {showCompetitorName && <TableHead>{t('competitorName')}</TableHead>}
            <TableHead>{t('colPlatforms')}</TableHead>
            <TableHead>{t('colRegions')}</TableHead>
            <TableHead className="text-end">{t('colImpressions')}</TableHead>
            <TableHead className="text-end">{t('colLastPrice')}</TableHead>
            <TableHead>{t('colTopMerchant')}</TableHead>
            <TableHead className="text-end">{t('colLastSeen')}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {sortedProducts.map((p, idx) => {
            const formattedPrice =
              p.last_price !== null
                ? new Intl.NumberFormat('en-US', {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  }).format(p.last_price)
                : '';
            const lastPriceStr =
              p.last_price !== null ? `${formattedPrice} ${p.price_currency || ''}` : '—';
            const formattedDate = p.last_seen
              ? new Date(p.last_seen).toLocaleDateString(locale, {
                  month: 'short',
                  day: 'numeric',
                })
              : '—';

            return (
              <TableRow
                key={idx}
                className="cursor-pointer hover:bg-muted/40 transition-colors"
                onClick={() => onRowClick(p)}
              >
                <TableCell>
                  <ProductImage
                    src={p.image_url}
                    title={p.product_title}
                    className="h-10 w-10 rounded-md border"
                    imgClassName="p-0.5"
                  />
                </TableCell>
                <TableCell className="font-medium max-w-[240px] truncate">
                  <div>
                    <span className="block truncate text-sm" title={p.product_title}>
                      {p.product_title}
                    </span>
                    {p.product_brand && (
                      <span className="block truncate text-xs text-muted-foreground">
                        {p.product_brand}
                      </span>
                    )}
                  </div>
                </TableCell>
                {showCompetitorName && (
                  <TableCell className="max-w-[120px] truncate">
                    <span className="font-medium text-xs">{p.competitor_name || '—'}</span>
                  </TableCell>
                )}
                <TableCell>
                  <div className="flex items-center gap-1">
                    {p.platforms.map((plat) => (
                      <AIProviderAvatar
                        key={plat}
                        provider={resolveAIProvider(plat)}
                        className="h-5 w-5 border"
                      />
                    ))}
                  </div>
                </TableCell>
                <TableCell>
                  <div className="flex flex-wrap gap-1 max-w-[120px]">
                    {p.regions.map((reg) => (
                      <Badge key={reg} variant="outline" className="text-[10px] py-0 px-1.5">
                        {reg}
                      </Badge>
                    ))}
                  </div>
                </TableCell>
                <TableCell className="text-end font-semibold tabular-nums">
                  {formatNumber(p.impressions)}
                </TableCell>
                <TableCell className="text-end font-medium tabular-nums">{lastPriceStr}</TableCell>
                <TableCell className="max-w-[140px] truncate text-xs text-muted-foreground">
                  {p.top_merchant || '—'}
                </TableCell>
                <TableCell className="text-end text-xs text-muted-foreground tabular-nums">
                  {formattedDate}
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}

// ── Competitor summary list component ──────────────────────────────────────────

interface CompetitorSummaryListProps {
  t: ReturnType<typeof useTranslations<'shopping'>>;
  summaries: CompetitorShoppingSummary[];
  loading: boolean;
}

function CompetitorSummaryList({ t, summaries, loading }: CompetitorSummaryListProps) {
  if (loading) {
    return (
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <Skeleton key={i} className="h-24 w-full" />
        ))}
      </div>
    );
  }

  if (summaries.length === 0) {
    return null;
  }

  return (
    <div data-card="box" className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <h3
          className="text-xs uppercase tracking-wide text-muted-foreground font-semibold"
          data-card-image="skip"
        >
          {t('compSummaryTitle')}
        </h3>
        <CardImage card="competitor-summary" title={t('compSummaryTitle')} />
      </div>
      <p className="text-xs text-muted-foreground">{t('compSummaryNote')}</p>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {summaries.map((s) => (
          <Card key={s.competitor_id} className="relative overflow-hidden bg-card">
            <CardContent className="p-4 space-y-2">
              <div className="flex items-center justify-between min-w-0">
                <span className="font-semibold text-sm truncate block" title={s.name}>
                  {s.name}
                </span>
                <span className="text-[10px] text-muted-foreground truncate ms-1 max-w-[100px]">
                  {s.domain}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2 text-xs">
                <div>
                  <span className="text-muted-foreground text-[10px] block">
                    {t('compDistinctProducts')}
                  </span>
                  <span className="font-bold text-sm tabular-nums">
                    {s.distinct_products_count}
                  </span>
                </div>
                <div className="text-end">
                  <span className="text-muted-foreground text-[10px] block">{t('compSov')}</span>
                  <span className="font-bold text-sm tabular-nums">{formatPercent(s.sov)}</span>
                </div>
              </div>
              {/* Shopping SOV progress bar */}
              <div className="h-1.5 w-full bg-muted rounded-full overflow-hidden">
                <div
                  className="h-full bg-orange-400 transition-all rounded-full"
                  style={{ width: `${Math.round(s.sov * 100)}%` }}
                />
              </div>
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}

// ── Product appearances side drawer ─────────────────────────────────────────────

interface ProductAppearancesDrawerProps {
  t: ReturnType<typeof useTranslations<'shopping'>>;
  product: ShoppingProduct | null;
  onOpenChange: (open: boolean) => void;
  brandId: string;
  filters: ShoppingFilters;
}

function ProductAppearancesDrawer({
  t,
  product,
  onOpenChange,
  brandId,
  filters,
}: ProductAppearancesDrawerProps) {
  const locale = intlLocaleOf(useLocale());
  const isOpen = product !== null;

  return (
    <Sheet open={isOpen} onOpenChange={onOpenChange}>
      <SheetContent className="data-[side=right]:w-full data-[side=right]:sm:max-w-xl flex flex-col gap-0 p-0 h-full">
        <SheetHeader className="border-b px-5 py-4 shrink-0">
          <SheetTitle className="text-base truncate" title={product?.product_title}>
            {product?.product_title}
          </SheetTitle>
          <SheetDescription className="text-xs">
            {product?.product_brand
              ? t('page.brandAppearances', {
                  brand: product.product_brand,
                  count: product.impressions,
                })
              : t('page.appearances', { count: product?.impressions || 0 })}
          </SheetDescription>
        </SheetHeader>

        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {/* The brand's own products only: a competitor's text isn't the brand's to change. */}
          {product && !product.competitor_name && (
            <ProductMatchScores brandId={brandId} filters={filters} product={product} />
          )}
          {product?.appearances.map((app) => {
            const dateStr = new Date(app.created_at).toLocaleDateString(locale, {
              month: 'short',
              day: 'numeric',
              hour: '2-digit',
              minute: '2-digit',
            });

            return (
              <Card key={app.id} className="border hover:shadow-xs transition-shadow">
                <CardContent className="p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-2">
                    <div className="flex items-center gap-2 flex-wrap">
                      <div className="flex items-center gap-1.5 font-medium text-foreground text-xs">
                        <AIProviderAvatar
                          provider={resolveAIProvider(app.platform)}
                          className="h-4.5 w-4.5"
                        />
                        <span>{getAIProviderDisplayName(resolveAIProvider(app.platform))}</span>
                      </div>
                      {app.region && (
                        <Badge variant="outline" className="text-[10px] py-0 px-1.5">
                          {app.region}
                        </Badge>
                      )}
                      <span className="text-[10px] text-muted-foreground tabular-nums">
                        {dateStr}
                      </span>
                    </div>

                    {app.merchant_url && (
                      <a
                        href={app.merchant_url}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-[10px] font-medium text-primary hover:underline"
                      >
                        {t('appearanceMerchant')}
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                  </div>

                  <div className="space-y-1">
                    <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wide">
                      {t('appearancePrompt')}
                    </span>
                    <div>
                      {app.prompt_id ? (
                        <Link
                          href={`/dashboard/prompts/${app.prompt_id}`}
                          className="text-sm text-foreground font-medium hover:text-primary hover:underline line-clamp-3 block leading-relaxed"
                          title={t('page.viewPrompt')}
                          onClick={() => onOpenChange(false)}
                        >
                          &quot;{app.prompt_text}&quot;
                        </Link>
                      ) : (
                        <p className="text-sm font-medium text-foreground italic leading-relaxed">
                          &quot;{app.prompt_text}&quot;
                        </p>
                      )}
                    </div>
                  </div>

                  <details className="text-xs border rounded-md group">
                    <summary className="cursor-pointer font-medium p-2 text-muted-foreground hover:text-foreground select-none flex items-center justify-between">
                      <span>{t('appearanceRaw')}</span>
                      <span className="transition-transform group-open:rotate-180">↓</span>
                    </summary>
                    <div className="border-t p-2 bg-muted/20 overflow-x-auto max-h-[220px]">
                      <CodeBlock>
                        <CodeBlockCode
                          code={JSON.stringify(app.raw, null, 2)}
                          language="json"
                          theme="github-light"
                        />
                      </CodeBlock>
                    </div>
                  </details>
                </CardContent>
              </Card>
            );
          })}
        </div>
      </SheetContent>
    </Sheet>
  );
}
