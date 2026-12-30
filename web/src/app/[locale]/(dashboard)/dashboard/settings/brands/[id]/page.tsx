'use client';

import { use, useState, useEffect, useCallback } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { useRouter, Link } from '@/i18n/navigation';
import { useBrandStore } from '@/stores/use-brand-store';
import {
  updateBrand,
  deleteBrand,
  recountBrandMentions,
  setBrandShoppingMode,
  setBrandActive,
} from '@/lib/actions/brand';
import { syncDomains } from '@/lib/actions/brand-domain';
import { getCompetitors, addCompetitor, deleteCompetitor } from '@/lib/actions/competitor';
import { getFaviconUrl } from '@/lib/favicon';
import type { Competitor } from '@/types';
import { INDUSTRIES, type Brand, type BrandDomain } from '@/types';
import { US_STATES, US_STATE_ITEMS } from '@/config/prompt-options';
import { countryOptions, languageOptions } from '@/lib/market-options';
import { SearchSelect } from '@/components/dashboard/search-select';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Separator } from '@/components/ui/separator';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { toast } from 'sonner';
import {
  Check,
  Code,
  Copy,
  Globe,
  Loader2,
  Pause,
  Play,
  Plus,
  Save,
  ShoppingBag,
  Tag,
  Trash2,
} from 'lucide-react';
import { Checkbox } from '@/components/ui/checkbox';
import {
  CompetitorTypeBadge,
  CompetitorTypePicker,
  SetCompetitorTypeDialog,
  competitorTypeIsValid,
} from '@/components/competitors/competitor-type';
import { competitorTypeOptions } from '@/lib/competitor-types';
import { useUserRole } from '@/hooks/use-user-role';
import { useFeatureGate } from '@/hooks/use-feature-gate';
import { useUpgradeGate } from '@/components/providers/upgrade-gate';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { getPublicApiBaseUrl } from '@/config/api';
import { SITE_TYPES, guessSiteType, isSiteType, type SiteType } from '@/lib/content/page-types';
import { qualityPhase } from '@/lib/content/quality';
import { BrandFactsTab } from './_brand-facts-tab';
import { ContentRulesCard } from './_content-rules-card';
import { ConversionsCard } from './_conversions-card';
import { ClientLogoCard } from './_client-logo-card';
import { TrackingTimeCard } from './_tracking-time-card';
import { PeopleTab } from './_people-tab';
import { IntegrationsTab } from '@/components/integrations/brand-google-integrations';
import { BrandSettingsHeader } from './_brand-settings-header';
import { BRANDS_SETTINGS_PATH } from '@/lib/brand-path';
import { trackingSnippetTag } from '@/lib/conversion-tracking';
import { parseBrandAliases, sameBrandAliases } from '@/lib/brand-aliases';
import { useCaughtErrorText, useServerErrorText } from '@/hooks/use-server-error';

interface PageProps {
  params: Promise<{ id: string }>;
  /** `?tab=facts` opens Brand facts (the editor's to-do links there). */
  searchParams?: Promise<{ tab?: string }>;
}

const TABS = [
  'general',
  'domains',
  'tracking',
  'competitors',
  'facts',
  'integrations',
  'people',
  'danger',
];
/** No search params: one promise for every render, as use() needs. */
const NO_SEARCH: Promise<{ tab?: string }> = Promise.resolve({});

const INDUSTRY_ITEMS = INDUSTRIES.map((industry) => ({ value: industry, label: industry }));

export default function BrandSettingsPage({ params, searchParams }: PageProps) {
  const { id } = use(params);
  const { tab } = use(searchParams ?? NO_SEARCH);
  // Brand facts with Quality's second phase (CE-047).
  const factsOn = qualityPhase() >= 2;
  const opened = tab && TABS.includes(tab) && (tab !== 'facts' || factsOn) ? tab : 'general';
  const t = useTranslations('brands');
  const router = useRouter();
  const { brands, updateBrand: updateBrandStore, removeBrand } = useBrandStore();

  const brand = brands.find((b) => b.id === id);

  if (!brand) {
    return (
      <div className="flex flex-col items-center justify-center py-20 text-center">
        <h2 className="text-lg font-semibold">{t('settings.notFound.title')}</h2>
        <p className="text-muted-foreground text-sm mt-1">{t('settings.notFound.description')}</p>
        <Link href={BRANDS_SETTINGS_PATH} className="mt-4">
          <Button variant="outline">{t('settings.notFound.back')}</Button>
        </Link>
      </div>
    );
  }

  // In Settings › Brands (2026-12-01): the Settings menu on the left, "Brands ›
  // <name>" and the brand switcher on top. Topics and Prompts are in Prompts.
  return (
    <div className="space-y-6">
      <BrandSettingsHeader brand={brand} />
      <Tabs defaultValue={opened} className="space-y-4">
        <TabsList>
          <TabsTrigger value="general">{t('settings.generalTab')}</TabsTrigger>
          <TabsTrigger value="domains">{t('settings.domainsTab')}</TabsTrigger>
          <TabsTrigger value="tracking">{t('settings.trackingTab')}</TabsTrigger>
          <TabsTrigger value="competitors">{t('settings.competitorsTab')}</TabsTrigger>
          {factsOn && <TabsTrigger value="facts">{t('settings.facts.tab')}</TabsTrigger>}
          <TabsTrigger value="integrations">{t('settings.integrations.tab')}</TabsTrigger>
          <TabsTrigger value="people">{t('settings.people.tab')}</TabsTrigger>
          <TabsTrigger
            value="danger"
            className="text-destructive data-[state=active]:text-destructive"
          >
            {t('settings.dangerTab')}
          </TabsTrigger>
        </TabsList>

        <TabsContent value="general" className="space-y-6">
          <GeneralTab brand={brand} onUpdate={(updated) => updateBrandStore(brand.id, updated)} />
          <ClientLogoCard
            brand={brand}
            onUpdate={(updated) => updateBrandStore(brand.id, updated)}
          />
          <ShoppingModeCard
            brand={brand}
            onUpdate={(updated) => updateBrandStore(brand.id, updated)}
          />
          <div id="content-rules" className="scroll-mt-20">
            <ContentRulesCard brandId={brand.id} />
          </div>
          <TrackingTimeCard
            brand={brand}
            onUpdate={(updated) => updateBrandStore(brand.id, updated)}
          />
          <PauseBrandCard
            brand={brand}
            onUpdate={(updated) => updateBrandStore(brand.id, updated)}
          />
        </TabsContent>

        <TabsContent value="domains">
          <DomainsTab brand={brand} onUpdate={(updated) => updateBrandStore(brand.id, updated)} />
        </TabsContent>

        <TabsContent value="tracking" className="space-y-6">
          <TrackingTab brand={brand} />
          <ConversionsCard
            brand={brand}
            onUpdate={(updated) => updateBrandStore(brand.id, updated)}
          />
        </TabsContent>

        <TabsContent value="competitors">
          <CompetitorsTab brandId={brand.id} />
        </TabsContent>

        {factsOn && (
          <TabsContent value="facts">
            <BrandFactsTab brandId={brand.id} />
          </TabsContent>
        )}

        <TabsContent value="integrations">
          <IntegrationsTab brand={brand} />
        </TabsContent>

        <TabsContent value="people">
          <PeopleTab brandId={brand.id} />
        </TabsContent>

        <TabsContent value="danger">
          <DangerTab
            brand={brand}
            onDelete={async (pending) => {
              removeBrand(brand.id);
              toast.success(pending ? t('settings.deleting') : t('settings.deleted'));
              router.push(BRANDS_SETTINGS_PATH);
            }}
          />
        </TabsContent>
      </Tabs>
    </div>
  );
}

// ─── General Tab ──────────────────────────────────────────────────────────────

function GeneralTab({
  brand,
  onUpdate,
}: {
  brand: Brand;
  onUpdate: (updates: Partial<Brand>) => void;
}) {
  const t = useTranslations('brands');
  const caughtError = useCaughtErrorText();
  const { canManage } = useUserRole();
  // A read-only workspace (plan not active): the settings show; Save opens
  // the upgrade dialog instead.
  const { guard } = useUpgradeGate();
  const tActions = useTranslations('readOnly.actions');
  const tMarket = useTranslations('marketPicker');
  const locale = useLocale();
  const [name, setName] = useState(brand.name);
  // Other names (00575), one comma-separated field.
  const [otherNames, setOtherNames] = useState((brand.aliases ?? []).join(', '));
  const [industry, setIndustry] = useState(brand.industry ?? '');
  const [description, setDescription] = useState(brand.description ?? '');
  const [region, setRegion] = useState(brand.region ?? 'US');
  const [usState, setUsState] = useState(brand.state ?? '');
  // The language suggestions and content are written in (brands.language).
  // Set at setup only before: a brand saved in the wrong one had no way back.
  const [language, setLanguage] = useState(brand.language || 'en');
  // Null until someone picks one: the guess follows the industry meanwhile.
  const [siteType, setSiteType] = useState<SiteType | null>(
    isSiteType(brand.siteType) ? brand.siteType : null,
  );
  const [isSaving, setIsSaving] = useState(false);
  const stateItems = [{ value: 'nationwide', label: t('settings.nationwide') }, ...US_STATE_ITEMS];
  const siteTypeItems = SITE_TYPES.map((value) => ({ value, label: t(`siteTypes.${value}`) }));
  const guessedSiteType = guessSiteType({
    industry,
    shoppingModeEnabled: brand.shoppingModeEnabled,
  });

  const handleSave = async () => {
    if (!name.trim()) return;
    // Sent only when changed: a save that leaves them alone works before 00575 too.
    const aliases = parseBrandAliases(otherNames);
    const aliasesChanged = !sameBrandAliases(aliases, brand.aliases ?? []);
    setIsSaving(true);
    try {
      const updated = await updateBrand(brand.id, {
        name: name.trim(),
        ...(aliasesChanged ? { aliases } : {}),
        industry: industry || null,
        description: description || null,
        region,
        state: region === 'US' ? usState || null : null,
        language,
        ...(siteType ? { siteType } : {}),
      });
      onUpdate({
        name: updated.name,
        slug: updated.slug,
        aliases: updated.aliases,
        industry: updated.industry,
        description: updated.description,
        region: updated.region,
        state: updated.state,
        language: updated.language,
        siteType: updated.siteType,
        updatedAt: updated.updatedAt,
      });
      setOtherNames((updated.aliases ?? []).join(', '));
      // A new name counts only new answers: the stored ones are counted again
      // in the background, and the Visibility pages follow in a few minutes.
      if (updated.name !== brand.name || aliasesChanged) {
        const recount = await recountBrandMentions(brand.id).catch(() => null);
        if (recount && 'started' in recount) toast.success(t('settings.recounting'));
        else toast.warning(t('settings.recountFailed'));
      } else {
        toast.success(t('settings.saved'));
      }
    } catch (err) {
      toast.error(caughtError(err, t('settings.errors.save')));
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('settings.generalTab')}</CardTitle>
        <CardDescription>{t('settings.generalDescription')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {/* Admins and managers write the brand (RLS); others read it. */}
        <fieldset disabled={!canManage} className="min-w-0 space-y-4">
          <div className="space-y-2">
            <Label htmlFor="name">{t('brandName')} *</Label>
            <Input
              id="name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t('brandNamePlaceholder')}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="other-names">{t('settings.otherNames')}</Label>
            <Input
              id="other-names"
              value={otherNames}
              onChange={(e) => setOtherNames(e.target.value)}
              placeholder={t('settings.otherNamesPlaceholder')}
            />
            <p className="text-xs text-muted-foreground">{t('settings.otherNamesHint')}</p>
          </div>

          <div className="space-y-2">
            <Label htmlFor="industry">{t('industry')}</Label>
            <Select
              items={INDUSTRY_ITEMS}
              value={industry}
              onValueChange={(v) => setIndustry(v ?? '')}
            >
              <SelectTrigger id="industry">
                <SelectValue placeholder={t('industryPlaceholder')} />
              </SelectTrigger>
              <SelectContent>
                {INDUSTRIES.map((ind) => (
                  <SelectItem key={ind} value={ind}>
                    {ind}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-2">
            <Label htmlFor="site-type">{t('siteType')}</Label>
            <Select
              items={siteTypeItems}
              value={siteType ?? guessedSiteType}
              onValueChange={(v) => {
                if (isSiteType(v)) setSiteType(v);
              }}
            >
              <SelectTrigger id="site-type">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {siteTypeItems.map((item) => (
                  <SelectItem key={item.value} value={item.value}>
                    {item.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground">
              {t('settings.siteTypeHint')}
              {siteType === null && ` ${t('settings.siteTypeGuessed')}`}
              {siteType !== null &&
                siteType === brand.siteType &&
                brand.siteTypeSource === 'auto' &&
                ` ${t('settings.siteTypeDetected')}`}
            </p>
          </div>

          <div className="space-y-2">
            <Label htmlFor="description">{t('description_field')}</Label>
            <Textarea
              id="description"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={t('descriptionPlaceholder')}
              rows={3}
            />
          </div>

          <div className="space-y-2">
            <Label>{t('settings.region')}</Label>
            <SearchSelect
              options={countryOptions(locale, region)}
              value={region}
              onChange={(v) => {
                setRegion(v);
                if (v !== 'US') setUsState('');
              }}
              searchPlaceholder={tMarket('searchCountries')}
              emptyText={tMarket('empty')}
              aria-label={t('settings.region')}
            />
          </div>

          {region === 'US' && (
            <div className="space-y-2">
              <Label>{t('settings.stateOptional')}</Label>
              <Select
                items={stateItems}
                value={usState || 'nationwide'}
                onValueChange={(v) => setUsState(!v || v === 'nationwide' ? '' : v)}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="nationwide">{t('settings.nationwide')}</SelectItem>
                  {US_STATES.map((s) => (
                    <SelectItem key={s.code} value={s.code}>
                      {s.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">{t('settings.stateHint')}</p>
            </div>
          )}

          <div className="space-y-2">
            <Label>{t('settings.contentLanguage')}</Label>
            <SearchSelect
              options={languageOptions(locale, language)}
              value={language}
              onChange={setLanguage}
              searchPlaceholder={tMarket('searchLanguages')}
              emptyText={tMarket('empty')}
              slot="brand-language"
              aria-label={t('settings.contentLanguage')}
            />
            <p className="text-xs text-muted-foreground">{t('settings.contentLanguageHint')}</p>
          </div>

          <Button
            onClick={guard(handleSave, { action: tActions('saveBrandSettings') })}
            disabled={isSaving || !name.trim()}
            className="gap-2"
          >
            {isSaving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
            {t('settings.saveChanges')}
          </Button>
        </fieldset>
        {!canManage && (
          <p className="text-xs text-muted-foreground">{t('settings.managersOnlyEdit')}</p>
        )}
      </CardContent>
    </Card>
  );
}

// ─── Shopping mode (#155) ────────────────────────────────────────────────────

function ShoppingModeCard({
  brand,
  onUpdate,
}: {
  brand: Brand;
  onUpdate: (updates: Partial<Brand>) => void;
}) {
  const t = useTranslations('brands');
  const caughtError = useCaughtErrorText();
  // Admins and managers, as the brands, prompts and brand_platforms writes allow.
  const { canManage } = useUserRole();
  // ChatGPT Shopping is tracked only on plans with the Shopping page (#1212):
  // on others the prompts still carry it, but nothing runs it.
  const { canUse, requiredPlanFor } = useFeatureGate();
  const tracked = canUse('shopping_analytics');
  const [enabled, setEnabled] = useState(brand.shoppingModeEnabled);
  const [saving, setSaving] = useState(false);
  // A read-only workspace (plan not active): the box opens the upgrade dialog instead.
  const { guard } = useUpgradeGate();
  const tActions = useTranslations('readOnly.actions');

  async function handleToggle(next: boolean) {
    if (!canManage) return;
    const previous = enabled;
    setEnabled(next);
    setSaving(true);
    try {
      const { promptsUpdated } = await setBrandShoppingMode(brand.id, next);
      onUpdate({ shoppingModeEnabled: next });
      if (next && promptsUpdated > 0) {
        toast.success(t('settings.shopping.onWithPrompts', { count: promptsUpdated }));
      } else {
        toast.success(next ? t('settings.shopping.on') : t('settings.shopping.off'));
      }
    } catch (err) {
      setEnabled(previous);
      toast.error(caughtError(err, t('settings.shopping.saveFailed')));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <ShoppingBag className="h-4 w-4" />
          {t('settings.shopping.title')}
        </CardTitle>
        <CardDescription>{t('settings.shopping.description')}</CardDescription>
      </CardHeader>
      <CardContent>
        <div className="flex items-start gap-3">
          <Checkbox
            id="shopping-mode"
            checked={enabled}
            disabled={saving || !canManage}
            onCheckedChange={guard((v: boolean) => void handleToggle(v === true), {
              action: tActions('changeShoppingMode'),
            })}
          />
          <div className="space-y-1">
            <Label htmlFor="shopping-mode" className="font-medium">
              {t('settings.shopping.label')}
            </Label>
            <p className="text-xs text-muted-foreground">
              {t.rich('settings.shopping.help', {
                code: (chunks) => (
                  <code className="rounded bg-muted px-1 py-0.5 text-[11px]">{chunks}</code>
                ),
              })}
            </p>
            {!tracked && (
              <p className="text-xs text-amber-700 dark:text-amber-400">
                {t('settings.shopping.planNote', { plan: requiredPlanFor('shopping_analytics') })}
              </p>
            )}
            {!canManage && (
              <p className="text-xs text-muted-foreground">{t('settings.shopping.managersOnly')}</p>
            )}
          </div>
          {saving && <Loader2 className="ms-auto h-4 w-4 animate-spin text-muted-foreground" />}
        </div>
      </CardContent>
    </Card>
  );
}

// ─── Pause / resume tracking (#286) ──────────────────────────────────────────

function PauseBrandCard({
  brand,
  onUpdate,
}: {
  brand: Brand;
  onUpdate: (updates: Partial<Brand>) => void;
}) {
  const { canAdmin } = useUserRole();
  const paused = !brand.isActive;
  // Ansvisor staff stopped the brand (00624): it stays paused, and only
  // Ansvisor starts it again, so there is no Resume here.
  const stopped = Boolean(brand.staffStoppedAt);
  const [saving, setSaving] = useState(false);
  // A read-only workspace (plan not active): Pause and Resume open the
  // upgrade dialog instead. Nothing runs for it meanwhile: there is no cost
  // for Pause to stop.
  const { guard } = useUpgradeGate();
  const tActions = useTranslations('readOnly.actions');
  const caughtError = useCaughtErrorText();
  const tErrors = useTranslations('brands.settings.errors');
  const tPause = useTranslations('brands.settings.pause');
  const tWaiting = useTranslations('prompts.waiting.banner');

  async function handleToggle(nextActive: boolean) {
    if (!canAdmin) return;
    setSaving(true);
    try {
      const { waiting } = await setBrandActive(brand.id, nextActive);
      onUpdate({ isActive: nextActive });
      toast.success(
        nextActive ? tPause('resumedToast') : tPause('pausedToast'),
        // The plan's room was taken meanwhile: some of its prompts wait.
        waiting > 0 ? { description: tWaiting('title', { count: waiting }) } : undefined,
      );
    } catch (err) {
      toast.error(caughtError(err, tErrors('save')));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card
      id="pause-tracking"
      className={stopped ? 'border-red-500/40' : paused ? 'border-amber-500/40' : undefined}
    >
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          {paused ? (
            <Pause className="h-4 w-4 text-amber-600 dark:text-amber-400" />
          ) : (
            <Play className="h-4 w-4" />
          )}
          {tPause('title')}
          {stopped ? (
            <Badge
              variant="secondary"
              data-slot="brand-stopped"
              className="gap-1 border-red-500/30 bg-red-500/10 text-[10px] text-red-700 dark:text-red-400"
            >
              {tPause('stopped')}
            </Badge>
          ) : (
            paused && (
              <Badge
                variant="secondary"
                className="gap-1 border-amber-500/30 bg-amber-500/15 text-[10px] text-amber-700 dark:text-amber-400"
              >
                {tPause('paused')}
              </Badge>
            )
          )}
        </CardTitle>
        <CardDescription>
          {stopped
            ? tPause('stoppedDescription')
            : paused
              ? tPause('pausedDescription')
              : tPause('activeDescription')}
        </CardDescription>
      </CardHeader>
      {!stopped && (
        <CardContent>
          <div className="flex items-center gap-3">
            <Button
              variant={paused ? 'default' : 'outline'}
              disabled={saving || !canAdmin}
              onClick={guard(() => void handleToggle(paused), {
                action: tActions(paused ? 'resumeBrands' : 'pauseBrands'),
              })}
              className="gap-2"
            >
              {saving ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : paused ? (
                <Play className="h-4 w-4" />
              ) : (
                <Pause className="h-4 w-4" />
              )}
              {paused ? tPause('resume') : tPause('pause')}
            </Button>
            {!canAdmin && <p className="text-xs text-muted-foreground">{tPause('adminsOnly')}</p>}
          </div>
        </CardContent>
      )}
    </Card>
  );
}

// ─── Domains Tab ──────────────────────────────────────────────────────────────

function DomainsTab({
  brand,
  onUpdate,
}: {
  brand: Brand;
  onUpdate: (updates: Partial<Brand>) => void;
}) {
  const t = useTranslations('brands');
  const caughtError = useCaughtErrorText();
  const { canManage } = useUserRole();
  // A read-only workspace (plan not active): Save opens the upgrade dialog instead.
  const { guard } = useUpgradeGate();
  const tActions = useTranslations('readOnly.actions');
  const [domains, setDomains] = useState<BrandDomain[]>(brand.domains);
  const [isSaving, setIsSaving] = useState(false);
  const [newDomain, setNewDomain] = useState('');
  const [newCountry, setNewCountry] = useState('');

  const addDomain = () => {
    if (!newDomain.trim()) return;
    const entry: BrandDomain = {
      id: crypto.randomUUID(),
      brandId: brand.id,
      domain: newDomain.trim(),
      country: newCountry.trim() || undefined,
      isPrimary: domains.length === 0,
    };
    setDomains((prev) => [...prev, entry]);
    setNewDomain('');
    setNewCountry('');
  };

  const removeDomainLocal = (id: string) => {
    setDomains((prev) => {
      const updated = prev.filter((d) => d.id !== id);
      if (prev.find((d) => d.id === id)?.isPrimary && updated.length > 0) {
        updated[0] = { ...updated[0], isPrimary: true };
      }
      return updated;
    });
  };

  const setPrimary = (id: string) => {
    setDomains((prev) => prev.map((d) => ({ ...d, isPrimary: d.id === id })));
  };

  const handleSave = async () => {
    setIsSaving(true);
    try {
      const savedDomains = await syncDomains(
        brand.id,
        domains.map((d) => ({
          domain: d.domain,
          country: d.country,
          isPrimary: d.isPrimary,
        })),
      );
      setDomains(savedDomains);

      // logo_url is never written here. BrandAvatar derives the favicon at
      // render time (Google → /favicon.ico → initials), so there is nothing
      // to store. Keeping logo_url = null for new brands ensures the chain runs.
      onUpdate({
        domains: savedDomains,
        updatedAt: new Date().toISOString(),
      });
      toast.success(t('settings.saved'));
    } catch (err) {
      toast.error(caughtError(err, t('settings.errors.saveDomains')));
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('settings.domainsTab')}</CardTitle>
        <CardDescription>{t('settings.domainsDescription')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {/* Admins and managers write the brand (RLS); others read it. */}
        <fieldset disabled={!canManage} className="min-w-0 space-y-4">
          <div data-guide="brand-domains" className="space-y-2">
            {domains.map((d) => (
              <div key={d.id} className="flex items-center gap-3 rounded-lg border px-3 py-2.5">
                <Globe className="h-4 w-4 shrink-0 text-muted-foreground" />
                <div className="flex-1 overflow-hidden">
                  <p className="truncate text-sm font-medium">{d.domain}</p>
                  {d.country && <p className="text-xs text-muted-foreground">{d.country}</p>}
                </div>
                {d.isPrimary && (
                  <Badge variant="secondary" className="text-xs shrink-0">
                    {t('primaryDomain')}
                  </Badge>
                )}
                {!d.isPrimary && (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-7 text-xs shrink-0"
                    onClick={() => setPrimary(d.id)}
                  >
                    {t('setPrimary')}
                  </Button>
                )}
                {domains.length > 1 && (
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-7 w-7 shrink-0 text-destructive hover:text-destructive"
                    onClick={() => removeDomainLocal(d.id)}
                    aria-label={t('removeDomain')}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                )}
              </div>
            ))}
          </div>

          <Separator />

          <div className="space-y-2">
            <Label className="text-sm font-medium">{t('addDomain')}</Label>
            <div data-guide="add-domain" className="flex gap-2">
              <Input
                placeholder={t('domainPlaceholder')}
                value={newDomain}
                onChange={(e) => setNewDomain(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && addDomain()}
                className="flex-1"
              />
              <Input
                placeholder={t('countryPlaceholder')}
                value={newCountry}
                onChange={(e) => setNewCountry(e.target.value)}
                className="w-28"
              />
              <Button
                type="button"
                variant="outline"
                size="icon"
                onClick={addDomain}
                disabled={!newDomain.trim()}
                aria-label={t('addDomain')}
              >
                <Plus className="h-4 w-4" />
              </Button>
            </div>
          </div>

          <Button
            onClick={guard(handleSave, { action: tActions('saveDomains') })}
            disabled={isSaving || domains.length === 0}
            className="gap-2"
          >
            {isSaving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
            {t('settings.saveChanges')}
          </Button>
        </fieldset>
        {!canManage && (
          <p className="text-xs text-muted-foreground">{t('settings.managersOnlyEdit')}</p>
        )}
      </CardContent>
    </Card>
  );
}

// ─── Competitors Tab ──────────────────────────────────────────────────────────

function CompetitorsTab({ brandId }: { brandId: string }) {
  const t = useTranslations('brands');
  const caughtError = useCaughtErrorText();
  const serverError = useServerErrorText();
  const { canManage } = useUserRole();
  // A read-only workspace (plan not active): Add and Remove (before its
  // confirm) open the upgrade dialog instead.
  const { guard } = useUpgradeGate();
  const tActions = useTranslations('readOnly.actions');
  const tc = useTranslations('brands.settings.competitors');
  const [competitors, setCompetitors] = useState<Competitor[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isAdding, setIsAdding] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [newName, setNewName] = useState('');
  const [newDomain, setNewDomain] = useState('');
  // Competitor types (00542): the new one's, and the one whose type is being set.
  const tType = useTranslations('competitors.type');
  const [newType, setNewType] = useState<string | null>(null);
  const [newTypeKey, setNewTypeKey] = useState(0);
  const [typeFor, setTypeFor] = useState<Competitor | null>(null);
  const typeOptions = competitorTypeOptions(competitors);

  const load = useCallback(
    async (isCancelled?: () => boolean) => {
      setIsLoading(true);
      try {
        const data = await getCompetitors(brandId);
        if (isCancelled?.()) return;
        setCompetitors(data);
      } catch (err) {
        if (isCancelled?.()) return;
        toast.error(serverError(err, t('settings.errors.loadCompetitors')));
      } finally {
        if (!isCancelled?.()) setIsLoading(false);
      }
    },
    [brandId, serverError, t],
  );

  useEffect(() => {
    let cancelled = false;
    load(() => cancelled);
    return () => {
      cancelled = true;
    };
  }, [load]);

  const handleAdd = async () => {
    if (!newName.trim() || !competitorTypeIsValid(newType)) return;
    setIsAdding(true);
    try {
      const added = await addCompetitor(brandId, {
        name: newName.trim(),
        domain: newDomain.trim(),
        type: newType?.trim() || null,
      });
      setCompetitors((prev) => [...prev, added]);
      setNewName('');
      setNewDomain('');
      setNewType(null);
      setNewTypeKey((k) => k + 1);
      toast.success(tc('added', { name: added.name }));
    } catch (err) {
      toast.error(caughtError(err, t('settings.errors.addCompetitor')));
    } finally {
      setIsAdding(false);
    }
  };
  const submitAdd = guard(handleAdd, { action: tActions('addCompetitors') });

  const handleDelete = async (id: string) => {
    try {
      await deleteCompetitor(id);
      setCompetitors((prev) => prev.filter((c) => c.id !== id));
      setDeletingId(null);
      toast.success(tc('removed'));
    } catch (err) {
      toast.error(serverError(err, t('settings.errors.removeCompetitor')));
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>{tc('title')}</CardTitle>
        <CardDescription>{tc('description')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {/* Admins and managers write the brand (RLS); others read it. */}
        <fieldset disabled={!canManage} className="min-w-0 space-y-4">
          {isLoading ? (
            <div className="flex items-center justify-center py-8">
              <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
            </div>
          ) : (
            <>
              {competitors.length > 0 && (
                <div data-guide="brand-rivals" className="space-y-2">
                  {competitors.map((c) => (
                    <div
                      key={c.id}
                      className="flex items-center gap-3 rounded-lg border px-3 py-2.5"
                    >
                      {c.domain ? (
                        /* eslint-disable-next-line @next/next/no-img-element */
                        <img
                          src={getFaviconUrl(c.domain, 64)}
                          alt={c.name}
                          className="h-8 w-8 shrink-0 rounded-full bg-white object-contain"
                        />
                      ) : (
                        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white text-xs font-bold">
                          {c.name.charAt(0).toUpperCase()}
                        </div>
                      )}
                      <div className="flex-1 overflow-hidden">
                        <p className="truncate text-sm font-medium">{c.name}</p>
                        <div className="flex min-w-0 items-center gap-1.5">
                          {c.domain && (
                            <p className="truncate text-xs text-muted-foreground">{c.domain}</p>
                          )}
                          <CompetitorTypeBadge type={c.type} className="shrink-0" />
                        </div>
                      </div>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7 shrink-0 text-muted-foreground"
                        onClick={guard(() => setTypeFor(c), {
                          action: tActions('setCompetitorTypes'),
                        })}
                        aria-label={tType('setFor', { name: c.name })}
                        title={tType('setFor', { name: c.name })}
                      >
                        <Tag className="h-3.5 w-3.5" />
                      </Button>
                      <Dialog
                        open={deletingId === c.id}
                        onOpenChange={(open) => !open && setDeletingId(null)}
                      >
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7 shrink-0 text-destructive hover:text-destructive"
                          onClick={guard(() => setDeletingId(c.id), {
                            action: tActions('deleteCompetitors'),
                          })}
                          aria-label={tc('deleteAria')}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                        <DialogContent>
                          <DialogHeader>
                            <DialogTitle>{tc('removeTitle', { name: c.name })}</DialogTitle>
                            <DialogDescription>{tc('removeDescription')}</DialogDescription>
                          </DialogHeader>
                          <DialogFooter>
                            <Button variant="outline" onClick={() => setDeletingId(null)}>
                              {tc('cancel')}
                            </Button>
                            <Button variant="destructive" onClick={() => handleDelete(c.id)}>
                              {tc('remove')}
                            </Button>
                          </DialogFooter>
                        </DialogContent>
                      </Dialog>
                    </div>
                  ))}
                </div>
              )}

              {competitors.length === 0 && (
                <div className="rounded-lg border border-dashed py-8 text-center">
                  <p className="text-sm text-muted-foreground">{tc('empty')}</p>
                </div>
              )}

              <Separator />

              <div className="space-y-2">
                <Label className="text-sm font-medium">{tc('addLabel')}</Label>
                <div className="flex flex-col gap-2 sm:flex-row sm:items-start">
                  <Input
                    placeholder={tc('namePlaceholder')}
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && newName.trim() && submitAdd()}
                    className="sm:flex-1"
                  />
                  <Input
                    placeholder="domain.com"
                    value={newDomain}
                    onChange={(e) => setNewDomain(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && newName.trim() && submitAdd()}
                    className="sm:w-40"
                  />
                  <div className="sm:w-48">
                    <Label htmlFor="new-competitor-type" className="sr-only">
                      {tType('label')}
                    </Label>
                    <CompetitorTypePicker
                      key={newTypeKey}
                      id="new-competitor-type"
                      value={newType}
                      options={typeOptions}
                      onChange={setNewType}
                      disabled={isAdding}
                    />
                  </div>
                  <Button
                    variant="outline"
                    onClick={submitAdd}
                    disabled={isAdding || !newName.trim() || !competitorTypeIsValid(newType)}
                    className="gap-1.5 shrink-0"
                  >
                    {isAdding ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Plus className="h-4 w-4" />
                    )}
                    {tc('add')}
                  </Button>
                </div>
              </div>
            </>
          )}
        </fieldset>
        {!canManage && (
          <p className="text-xs text-muted-foreground">{t('settings.managersOnlyEdit')}</p>
        )}
        <SetCompetitorTypeDialog
          brandId={brandId}
          competitor={typeFor}
          options={typeOptions}
          onOpenChange={(open) => {
            if (!open) setTypeFor(null);
          }}
          onSaved={(changed) =>
            setCompetitors((prev) => prev.map((c) => changed.find((n) => n.id === c.id) ?? c))
          }
        />
      </CardContent>
    </Card>
  );
}

// ─── Tracking Tab ────────────────────────────────────────────────────────

function TrackingTab({ brand }: { brand: Brand }) {
  const t = useTranslations('brands.settings.traffic');
  const [copied, setCopied] = useState<'code' | 'snippet' | null>(null);
  const apiUrl = getPublicApiBaseUrl();
  // With conversions on, the tag that follows AI visitors to them (CE-017),
  // and asks the thank-you survey when that's on too (00613).
  const snippet =
    trackingSnippetTag(
      apiUrl,
      brand.trackingCode,
      brand.conversionsEnabled ? (brand.conversionsConsent ?? 'wait') : null,
      brand.surveyEnabled === true,
    ) ?? '';

  const copyToClipboard = (text: string, key: 'code' | 'snippet') => {
    navigator.clipboard.writeText(text);
    setCopied(key);
    setTimeout(() => setCopied(null), 2000);
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Code className="h-4 w-4" />
          {t('title')}
        </CardTitle>
        <CardDescription>{t('description')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        {brand.trackingCode ? (
          <>
            {!apiUrl && (
              <div className="rounded-lg border border-yellow-500/30 bg-yellow-500/5 px-4 py-3 text-sm">
                <p className="font-medium text-yellow-700 dark:text-yellow-400">
                  {t('serverUrlTitle')}
                </p>
                <p className="text-xs text-muted-foreground mt-0.5">
                  {t.rich('serverUrlBody', {
                    name: 'NEXT_PUBLIC_API_URL',
                    file: '.env',
                    url: 'https://api.yourdomain.com',
                    c: (chunks) => (
                      <code className="text-[11px] bg-muted px-1 py-0.5 rounded">{chunks}</code>
                    ),
                  })}
                </p>
              </div>
            )}

            {/* Tracking Code */}
            <div className="space-y-2">
              <Label className="text-sm font-medium">{t('code')}</Label>
              <div className="flex items-center gap-2">
                <Input value={brand.trackingCode} readOnly className="font-mono text-sm" />
                <Button
                  variant="outline"
                  size="icon"
                  className="shrink-0"
                  onClick={() => copyToClipboard(brand.trackingCode!, 'code')}
                  aria-label={t('copyCode')}
                >
                  {copied === 'code' ? (
                    <Check className="h-4 w-4 text-green-500" />
                  ) : (
                    <Copy className="h-4 w-4" />
                  )}
                </Button>
              </div>
            </div>

            {/* Snippet */}
            {apiUrl && (
              <div className="space-y-2">
                <Label className="text-sm font-medium">{t('snippet')}</Label>
                <p className="text-xs text-muted-foreground">
                  {t.rich('snippetHint', {
                    tag: '</head>',
                    c: (chunks) => <code className="text-[11px]">{chunks}</code>,
                  })}
                </p>
                <div className="relative">
                  <pre className="text-[12px] bg-muted rounded-md px-4 py-3 overflow-x-auto font-mono leading-relaxed">
                    {snippet}
                  </pre>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="absolute top-2 end-2 h-7 w-7"
                    onClick={() => copyToClipboard(snippet, 'snippet')}
                    aria-label={t('copyScript')}
                  >
                    {copied === 'snippet' ? (
                      <Check className="h-3.5 w-3.5 text-green-500" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                  </Button>
                </div>
              </div>
            )}

            {/* How it works */}
            <div className="rounded-lg border p-4 space-y-2">
              <p className="text-sm font-medium">{t('howTitle')}</p>
              <ul className="text-xs text-muted-foreground space-y-1 list-disc ps-4">
                <li>{t('how1')}</li>
                <li>{t('how2')}</li>
                <li>{t('how3')}</li>
                <li>{t('how4')}</li>
              </ul>
            </div>
          </>
        ) : (
          <div className="rounded-lg border border-dashed py-8 text-center">
            <Code className="h-8 w-8 mx-auto text-muted-foreground/50" />
            <p className="text-sm text-muted-foreground mt-2">{t('none')}</p>
            <p className="text-xs text-muted-foreground mt-1">{t('noneHint')}</p>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

// ─── Danger Tab ───────────────────────────────────────────────────────────────

function DangerTab({
  brand,
  onDelete,
}: {
  brand: Brand;
  onDelete: (pending: boolean) => Promise<void>;
}) {
  const t = useTranslations('brands');
  const caughtError = useCaughtErrorText();
  const serverError = useServerErrorText();
  const { canAdmin } = useUserRole();
  const [confirmValue, setConfirmValue] = useState('');
  const [isDeleting, setIsDeleting] = useState(false);
  // Delete stays open on a read-only workspace (plan not active): it only
  // removes what the person gave us (Ansvisor, 2026-10-27). The demo brand
  // is never deleted, only hidden from the brand menu.
  const demo = brand.isDemo === true;

  const canDelete = confirmValue === brand.name;

  const handleDelete = async () => {
    if (!canDelete) return;
    setIsDeleting(true);
    try {
      const result = await deleteBrand(brand.id);
      if ('error' in result) {
        toast.error(serverError(result, result.error));
        setIsDeleting(false);
        return;
      }
      await onDelete(Boolean(result.pending));
    } catch (err) {
      toast.error(caughtError(err, t('settings.errors.deleteBrand')));
      setIsDeleting(false);
    }
  };

  return (
    <Card className="border-destructive/30">
      <CardHeader>
        <CardTitle className="text-destructive">{t('settings.dangerTab')}</CardTitle>
        <CardDescription>{t('settings.deleteWarning')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {/* Only an admin deletes a brand (the server's rule). */}
        <fieldset disabled={!canAdmin || demo} className="min-w-0 space-y-4">
          {demo ? (
            <p data-slot="demo-cant-delete" className="text-sm text-muted-foreground">
              {t('settings.demoCantDelete')}
            </p>
          ) : (
            <div className="space-y-2">
              <Label className="text-sm">
                {t('settings.confirmDelete')} <span className="font-semibold">{brand.name}</span>
              </Label>
              <Input
                placeholder={t('settings.deleteConfirmPlaceholder')}
                value={confirmValue}
                onChange={(e) => setConfirmValue(e.target.value)}
              />
            </div>
          )}
          <Button
            variant="destructive"
            disabled={demo || !canDelete || isDeleting}
            onClick={handleDelete}
            className="gap-2"
          >
            {isDeleting ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Trash2 className="h-4 w-4" />
            )}
            {t('settings.deleteButton')}
          </Button>
        </fieldset>
        {!canAdmin && !demo && (
          <p className="text-xs text-muted-foreground">{t('settings.adminsOnlyDelete')}</p>
        )}
      </CardContent>
    </Card>
  );
}
