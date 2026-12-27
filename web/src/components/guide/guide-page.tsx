'use client';

import { useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { ArrowRight, ExternalLink, MessageCircleQuestion, Play } from 'lucide-react';
import { Link } from '@/i18n/navigation';
import { dashboardNav } from '@/config/dashboard';
import { siteConfig } from '@/config/site';
import { HeaderWithAiUsage } from '@/components/ai-usage/ai-usage-meter';
import { GuideSetup } from '@/components/guide/guide-setup';
import { useChatPanel } from '@/components/chat/panel/chat-panel-context';
import { useExtensionNav } from '@/components/extensions/extension-slot';
import { useAdsOnMenu } from '@/components/providers/ads-provider';
import { useChatAgentic } from '@/components/providers/chat-agentic-provider';
import { useHiddenMenuSections } from '@/components/providers/menu-access-provider';
import { usePlanContext } from '@/components/providers/plan-provider';
import { useSettingsNav } from '@/components/settings/settings-nav';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useStartGuide } from '@/components/onboarding-guide/use-start-guide';
import { useFeatureGate } from '@/hooks/use-feature-gate';
import { useUserRole } from '@/hooks/use-user-role';
import { isEcommerceBrand } from '@/lib/brand-visibility';
import {
  GUIDE_SETTINGS_SECTIONS,
  GUIDE_SETUP_AREA,
  guideAreas,
  type GuideArea,
  type GuideRow,
} from '@/lib/guide';
import { guideSetupSteps } from '@/lib/guide-setup';
import { showsConnectAiApps } from '@/lib/menu-access';
import { hasPortfolio } from '@/lib/portfolio';
import { readUrlParam, writeUrlParams } from '@/lib/url-state';
import { cn } from '@/lib/utils';
import { useBrandStore } from '@/stores/use-brand-store';
import { useConnectAiAppsStore } from '@/stores/use-connect-ai-apps-store';

const ROLES = ['admin', 'manager', 'analyst', 'agency_partner'] as const;

const LINK =
  'rounded-sm font-medium underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring';

/**
 * Guide: the menu's areas on the left, in the menu's order, and the one open
 * on the right: what each of its tabs shows, what to do there, and the way
 * in. The area open is in the address, so a link opens on it.
 */
export function GuidePage() {
  const tAll = useTranslations();
  const t = useTranslations('guide');
  const nav = useExtensionNav(dashboardNav);
  const chatAgentic = useChatAgentic();
  const ads = useAdsOnMenu();
  const hiddenSections = useHiddenMenuSections();
  const { canUse, isCloud } = useFeatureGate();
  const { noCardTrial } = usePlanContext();
  const brands = useBrandStore((s) => s.brands);
  const activeBrandId = useBrandStore((s) => s.activeBrandId);
  const activeBrand = brands.find((b) => b.id === activeBrandId) ?? null;
  const settingsItems = useSettingsNav().flatMap((group) => group.items);
  const chatPanel = useChatPanel();
  const openApps = useConnectAiAppsStore((s) => s.setOpen);

  const { canManage, canAdmin } = useUserRole();
  const tour = useStartGuide();

  const menuAreas = guideAreas(nav, {
    brandPrefs: { ecommerce: isEcommerceBrand(activeBrand) },
    hiddenSections,
    chatAgentic,
    canUse,
    ads,
    portfolio: hasPortfolio(brands),
    mcp: showsConnectAiApps(hiddenSections),
    settings: new Set(settingsItems.map((item) => item.id)),
  });

  // Connecting and filling in are an admin's or a manager's to do.
  const areas = activeBrandId && canManage ? [GUIDE_SETUP_AREA, ...menuAreas] : menuAreas;

  const [openId, setOpenId] = useState('');
  useEffect(() => {
    // The address is read after mount, as the other pages do (lib/url-state).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setOpenId(readUrlParam('area'));
  }, []);
  const heading = useRef<HTMLHeadingElement>(null);
  const pick = (id: string) => {
    setOpenId(id);
    writeUrlParams({ area: id }, { area: areas[0]?.id ?? '' });
  };

  const index = Math.max(
    0,
    areas.findIndex((area) => area.id === openId),
  );
  const area = areas[index] as GuideArea | undefined;
  if (!area) return null;
  const next = areas[index + 1] as GuideArea | undefined;
  const name = tAll(area.label);
  const Icon = area.icon;
  const locked = (row: GuideRow) => isCloud && !!row.feature && !canUse(row.feature);
  const otherSettings = settingsItems.filter((item) => !GUIDE_SETTINGS_SECTIONS.has(item.id));

  const groups: { group: GuideArea['group']; areas: GuideArea[] }[] = [];
  for (const each of areas) {
    const last = groups.at(-1);
    if (last && last.group === each.group) last.areas.push(each);
    else groups.push({ group: each.group, areas: [each] });
  }
  const groupLabel = (group: NonNullable<GuideArea['group']>) =>
    group === 'more' ? t('more') : tAll(`nav.${group}`);

  return (
    <div className="@container space-y-4">
      <HeaderWithAiUsage>
        <div>
          <h1 className="text-2xl font-bold tracking-tight">{t('title')}</h1>
          <p className="text-muted-foreground">{t('description')}</p>
          {activeBrandId && (
            <Button
              size="sm"
              variant="outline"
              className="mt-3"
              disabled={tour.starting}
              onClick={() => void tour.start('guide')}
            >
              <Play />
              {t('takeTour')}
            </Button>
          )}
        </div>
      </HeaderWithAiUsage>

      {/* Narrow (a phone, or Chat open beside the page): the areas as one list to pick from. */}
      <div className="@3xl:hidden">
        <Select value={area.id} onValueChange={(id) => id && pick(id)}>
          <SelectTrigger className="w-full" aria-label={t('areas')}>
            <SelectValue>{name}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            {areas.map((each) => (
              <SelectItem key={each.id} value={each.id}>
                {tAll(each.label)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="flex items-start gap-6">
        <nav aria-label={t('areas')} className="hidden w-52 shrink-0 space-y-4 @3xl:block">
          {groups.map(({ group, areas: listed }) => (
            <div key={group ?? 'top'}>
              {group && (
                <p className="mb-1 px-2 text-xs font-medium text-muted-foreground">
                  {groupLabel(group)}
                </p>
              )}
              <ul className="space-y-0.5">
                {listed.map((each) => {
                  const EachIcon = each.icon;
                  return (
                    <li key={each.id}>
                      <button
                        type="button"
                        data-guide-area={each.id}
                        aria-current={each.id === area.id ? 'true' : undefined}
                        onClick={() => pick(each.id)}
                        className={cn(
                          'flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-start text-sm outline-none transition-colors hover:bg-card focus-visible:ring-2 focus-visible:ring-ring',
                          each.id === area.id
                            ? 'bg-card font-medium text-foreground ring-1 ring-border'
                            : 'text-muted-foreground',
                        )}
                      >
                        <EachIcon className="h-4 w-4 shrink-0" />
                        <span className="min-w-0 flex-1">{tAll(each.label)}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </nav>

        <section
          aria-labelledby="guide-area"
          className="min-w-0 flex-1 rounded-xl border bg-card p-4 @3xl:p-6"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex min-w-0 items-start gap-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-muted">
                <Icon className="h-4.5 w-4.5" />
              </span>
              <div className="min-w-0">
                <h2
                  id="guide-area"
                  ref={heading}
                  tabIndex={-1}
                  className="scroll-mt-20 text-lg font-semibold outline-none"
                >
                  {name}
                </h2>
                <p className="text-sm text-muted-foreground">{t(`questions.${area.id}`)}</p>
              </div>
            </div>
            {area.id === 'setup' ? null : area.href ? (
              <Button size="sm" nativeButton={false} render={<Link href={area.href} />}>
                {t('openArea', { area: name })}
              </Button>
            ) : (
              <Button size="sm" onClick={() => openApps(true)}>
                {t('openArea', { area: name })}
              </Button>
            )}
          </div>

          {area.id === 'setup' && activeBrandId && (
            <GuideSetup
              brandId={activeBrandId}
              steps={guideSetupSteps({
                brandId: activeBrandId,
                sellsOnline: isEcommerceBrand(activeBrand),
                canInvite: canAdmin,
                teamSection: settingsItems.some((item) => item.id === 'team')
                  ? 'team'
                  : 'roles-access',
              })}
              lockedLabel={noCardTrial ? t('trial') : t('plan')}
            />
          )}

          {area.rows.length > 0 && (
            <div className="mt-5">
              <div
                aria-hidden
                className="hidden gap-4 border-b pb-2 text-xs font-medium text-muted-foreground @3xl:grid @3xl:grid-cols-[9rem_1fr_1fr_auto]"
              >
                <span>{t('tab')}</span>
                <span>{t('see')}</span>
                <span>{t('do')}</span>
                <span className="invisible">{t('open')}</span>
              </div>
              <ul className="divide-y" data-slot="guide-rows">
                {area.rows.map((row) => (
                  <li
                    key={row.label}
                    data-guide-row={row.id}
                    className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 py-3 text-sm @3xl:grid-cols-[9rem_1fr_1fr_auto]"
                  >
                    <span className="font-medium">
                      {tAll(row.label)}
                      {locked(row) && (
                        <Badge variant="outline" className="ms-2 @3xl:ms-0 @3xl:mt-1">
                          {noCardTrial ? t('trial') : t('plan')}
                        </Badge>
                      )}
                    </span>
                    <span className="col-span-2 text-muted-foreground @3xl:col-span-1">
                      {t(`rows.${row.id}.see`)}
                    </span>
                    <span className="col-span-2 @3xl:col-span-1">{t(`rows.${row.id}.do`)}</span>
                    <span className="col-start-2 row-start-1 text-end @3xl:col-start-4">
                      {row.href && !locked(row) ? (
                        <Link
                          href={row.href}
                          aria-label={t('openArea', { area: tAll(row.label) })}
                          className={LINK}
                        >
                          {t('open')}
                        </Link>
                      ) : (
                        <span aria-hidden className="invisible">
                          {t('open')}
                        </span>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {area.id === 'settings' && (
            <div className="mt-5 space-y-5">
              <div data-slot="guide-roles">
                <h3 className="text-sm font-semibold">{t('rolesTitle')}</h3>
                <dl className="mt-2 grid gap-2 @xl:grid-cols-2">
                  {ROLES.map((role) => (
                    <div key={role} className="rounded-lg border p-3 text-sm">
                      <dt className="font-medium">{tAll(`chatAccess.roleNames.${role}`)}</dt>
                      <dd className="mt-0.5 text-muted-foreground">{t(`roles.${role}`)}</dd>
                    </div>
                  ))}
                </dl>
              </div>
              {otherSettings.length > 0 && (
                <div data-slot="guide-more-settings">
                  <h3 className="text-sm font-semibold">{t('andMore')}</h3>
                  <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1.5 text-sm">
                    {otherSettings.map((item) => (
                      <li key={item.id}>
                        <Link href={`/dashboard/settings/${item.id}`} className={LINK}>
                          {item.label}
                        </Link>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}

          <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-3 border-t pt-4">
            {chatPanel?.available && area.id !== 'setup' && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => chatPanel.fill(t('question', { area: name }))}
              >
                <MessageCircleQuestion aria-hidden />
                {t('ask', { area: name })}
              </Button>
            )}
            {area.docs && (
              <a
                href={`${siteConfig.links.docs}/guides/${area.docs}`}
                target="_blank"
                rel="noopener noreferrer"
                className={cn(LINK, 'inline-flex items-center gap-1.5 text-sm')}
              >
                {t('docs')}
                <ExternalLink className="h-3.5 w-3.5" aria-hidden />
              </a>
            )}
            {next && (
              <Button
                variant="ghost"
                size="sm"
                className="ms-auto"
                onClick={() => {
                  pick(next.id);
                  heading.current?.focus();
                }}
              >
                {t('next', { area: tAll(next.label) })}
                <ArrowRight className="rtl:rotate-180" aria-hidden />
              </Button>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
