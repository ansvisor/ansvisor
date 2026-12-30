'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Play } from 'lucide-react';
import { Link, useRouter } from '@/i18n/navigation';
import { dashboardNav } from '@/config/dashboard';
import { HeaderWithAiUsage } from '@/components/ai-usage/ai-usage-meter';
import { GuideSetup } from '@/components/guide/guide-setup';
import { GuideView } from '@/components/guide/guide-view';
import { useChatPanel } from '@/components/chat/panel/chat-panel-context';
import { useExtensionNav } from '@/components/extensions/extension-slot';
import { useAdsOnMenu } from '@/components/providers/ads-provider';
import { useChatAgentic } from '@/components/providers/chat-agentic-provider';
import { useHiddenMenuSections } from '@/components/providers/menu-access-provider';
import { useClientSending, usePlanContext } from '@/components/providers/plan-provider';
import { useSettingsNav } from '@/components/settings/settings-nav';
import { Button } from '@/components/ui/button';
import { buttonVariants } from '@/components/ui/button-variants';
import { useStartGuide } from '@/components/onboarding-guide/use-start-guide';
import { useFeatureGate } from '@/hooks/use-feature-gate';
import { useUserRole } from '@/hooks/use-user-role';
import { track } from '@/lib/analytics';
import { isEcommerceBrand } from '@/lib/brand-visibility';
import {
  GUIDE_SETTINGS_SECTIONS,
  GUIDE_SETUP_AREA,
  guideAreas,
  type GuideArea,
  type GuideRow,
} from '@/lib/guide';
import { guideSetupSteps } from '@/lib/guide-setup';
import { topicsOf } from '@/lib/guide-topics';
import { setWalk, useTopicsDone } from '@/lib/guide-walk';
import { showsConnectAiApps } from '@/lib/menu-access';
import { hasPortfolio } from '@/lib/portfolio';
import { readUrlParam, writeUrlParams } from '@/lib/url-state';
import { useBrandStore } from '@/stores/use-brand-store';
import { useConnectAiAppsStore } from '@/stores/use-connect-ai-apps-store';

const ROLES = ['admin', 'manager', 'analyst', 'agency_partner'] as const;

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
  const clientSending = useClientSending();
  const tour = useStartGuide();
  const router = useRouter();
  const done = useTopicsDone();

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

  // Back in the Guide, a topic left halfway is over: its card would cover the clips.
  useEffect(() => setWalk(null), []);

  const [openId, setOpenId] = useState('');
  useEffect(() => {
    // The address is read after mount, as the other pages do (lib/url-state).
    const named = readUrlParam('area');
    const topic = readUrlParam('topic');
    const of = areas.find((each) =>
      topicsOf(each.rows.map((row) => row.id)).some((one) => one.topic.id === topic),
    );
    setOpenId(named || (of?.id ?? ''));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on opening
  }, []);
  const pick = (id: string) => {
    setOpenId(id);
    writeUrlParams({ area: id, tab: '', topic: '' }, { area: areas[0]?.id ?? '' });
  };

  const index = Math.max(
    0,
    areas.findIndex((area) => area.id === openId),
  );
  const area = areas[index] as GuideArea | undefined;
  if (!area) return null;
  const lockedLabel = (row: GuideRow) =>
    isCloud && !!row.feature && !canUse(row.feature)
      ? noCardTrial
        ? t('trial')
        : t('plan')
      : null;
  const otherSettings = settingsItems.filter((item) => !GUIDE_SETTINGS_SECTIONS.has(item.id));
  const name = tAll(area.label);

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

      <GuideView
        areas={areas}
        area={area}
        onPick={pick}
        lockedLabel={lockedLabel}
        OpenLink={Link}
        openArea={
          area.id === 'setup' ? null : area.href ? (
            <Button size="sm" nativeButton={false} render={<Link href={area.href} />}>
              {t('openArea', { area: name })}
            </Button>
          ) : (
            <Button size="sm" onClick={() => openApps(true)}>
              {t('openArea', { area: name })}
            </Button>
          )
        }
        ask={
          chatPanel?.available
            ? (question) => {
                chatPanel.fill(question);
                chatPanel.show();
              }
            : undefined
        }
        canManage={canManage}
        clientSending={clientSending}
        done={done}
        onDo={(topic, href) => {
          track('guide_walk', { topic, how: 'start' });
          setWalk({ topic, stop: 0 });
          router.push(href);
        }}
      >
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
                <ul className="mt-2 flex flex-wrap gap-2">
                  {otherSettings.map((item) => (
                    <li key={item.id}>
                      <Link
                        href={`/dashboard/settings/${item.id}`}
                        className={buttonVariants({ variant: 'outline', size: 'sm' })}
                      >
                        {item.label}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </GuideView>
    </div>
  );
}
