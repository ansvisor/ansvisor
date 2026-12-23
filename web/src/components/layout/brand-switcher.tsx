'use client';

import { useState } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Link, usePathname, useRouter } from '@/i18n/navigation';
import { BRANDS_SETTINGS_PATH, brandPagePath, brandSettingsPath } from '@/lib/brand-path';
import { PORTFOLIO_PATH, accountBrands, hasPortfolio } from '@/lib/portfolio';
import type { Brand } from '@/types';
import { useBrandStore } from '@/stores/use-brand-store';
import { useUserRole } from '@/hooks/use-user-role';
import { useBrandShine } from '@/hooks/use-brand-shine';
import { useUpgradeGate } from '@/components/providers/upgrade-gate';
import { useDemoBrand } from '@/components/providers/demo-brand-provider';
import { usePlanContext } from '@/components/providers/plan-provider';
import { getBrandById, getBrandRoom } from '@/lib/actions/brand';
import type { BrandRoom } from '@/lib/brand-room';
import { getPitchRoom, type PitchRoom } from '@/lib/actions/pitch-projects';
import { pitchState } from '@/lib/pitch-projects';
import { AddBrandLimitDialog } from './add-brand-limit-dialog';
import { setDemoHidden } from '@/lib/demo/demo-client';
import { useExploreDemo } from '@/hooks/use-explore-demo';
import { DemoSetupDialog } from '@/components/demo/demo-setup-dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { BrandAvatar } from '@/components/brand-avatar';
import { cn } from '@/lib/utils';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import {
  Briefcase,
  Check,
  ChevronsUpDown,
  Eye,
  EyeOff,
  LayoutGrid,
  Plus,
  Presentation,
  Settings,
} from 'lucide-react';

interface BrandSwitcherProps {
  collapsed?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** Called when it leaves for another page (the mobile menu closes then). */
  onNavigate?: () => void;
}

/**
 * The brand switcher at the top of the menu. Beside the selected brand, its
 * settings (a separate button, so the switcher still opens on the name and
 * the chevron), in Settings › Brands; in the list, every brand to switch to,
 * then all brands (Settings › Brands) and a new one.
 * The demo brand (sample data) is listed as one; once an admin or a manager
 * hides it (after buying a plan), the menu's last item shows it again. A
 * workspace without one (set up before it, or never chose it) gets the same
 * item, which makes the demo brand and opens it.
 * With two brands or more, All brands heads the list and opens Portfolio
 * (development plan, item 06), and names the switcher while it's open.
 */
export function BrandSwitcher({ collapsed = false, onOpenChange, onNavigate }: BrandSwitcherProps) {
  const t = useTranslations('brands');
  const router = useRouter();
  const pathname = usePathname();
  const {
    brands,
    loaded,
    activeBrandId,
    setActiveBrand,
    addBrand: addToList,
    removeBrand: removeFromList,
  } = useBrandStore();
  // Only admins and managers add a brand (brands: admin/manager insert).
  const { canManage } = useUserRole();

  const activeBrand = brands.find((b) => b.id === activeBrandId) ?? null;
  const portfolio = hasPortfolio(brands);
  const onPortfolio = portfolio && pathname === PORTFOLIO_PATH;
  // Your brand, not Portfolio's "All brands", gets the light.
  const shine = useBrandShine('sidebar', Boolean(activeBrand) && !onPortfolio);

  const go = (href: string) => {
    onNavigate?.();
    router.push(href);
  };
  // A read-only workspace (plan not active): Add brand opens the upgrade
  // dialog instead of the new brand's page, the mobile menu closed first so
  // the dialog isn't left behind it. A plan whose brands are full says so
  // before the form (UX-09), with the way to more; when the check itself
  // fails, the form opens and createBrand still enforces the limit.
  const { isLocked, openUpgrade } = useUpgradeGate();
  const tActions = useTranslations('readOnly.actions');
  const [checkingRoom, setCheckingRoom] = useState(false);
  const [fullRoom, setFullRoom] = useState<Extract<BrandRoom, { full: true }> | null>(null);
  const addBrand = async () => {
    if (isLocked) {
      onNavigate?.();
      openUpgrade(tActions('addBrands'));
      return;
    }
    if (checkingRoom) return;
    setCheckingRoom(true);
    const room = await getBrandRoom().catch((): BrandRoom => ({ full: false }));
    setCheckingRoom(false);
    if (room.full) setFullRoom(room);
    else go('/dashboard/brands/new');
  };
  // Pitch projects (00677): offered on a plan that has them, to whoever adds
  // brands, with what is left, read each time the menu opens.
  const tPitch = useTranslations('pitchProjects.switcher');
  const [pitchRoom, setPitchRoom] = useState<PitchRoom | null>(null);
  const openChange = (open: boolean) => {
    onOpenChange?.(open);
    if (open && canManage && !isLocked) {
      getPitchRoom()
        .then(setPitchRoom)
        .catch(() => setPitchRoom(null));
    }
  };
  const pitchOffered = pitchRoom !== null && pitchRoom.refusal !== 'not_offered';
  const pitchLine = pitchRoom
    ? tPitch(
        pitchRoom.refusal === 'running_full'
          ? 'runningFull'
          : pitchRoom.refusal === 'month_full'
            ? 'monthFull'
            : 'room',
        {
          running: pitchRoom.usage.running,
          atOnce: pitchRoom.limits.atOnce,
          started: pitchRoom.usage.startedThisMonth,
          perMonth: pitchRoom.limits.perMonth,
        },
      )
    : '';
  const activePitch = pitchState(activeBrand?.pitchExpiresAt);
  const limitDialog = (
    <AddBrandLimitDialog
      room={fullRoom}
      onClose={() => setFullRoom(null)}
      onNavigate={onNavigate}
    />
  );
  // The demo brand, hidden from the list or shown in it again: never deleted.
  const tDemo = useTranslations('demo.switcher');
  const { demoBrand } = useDemoBrand();
  const [togglingDemo, setTogglingDemo] = useState(false);
  const toggleDemo = async () => {
    if (!demoBrand || togglingDemo) return;
    const hide = !demoBrand.hidden;
    setTogglingDemo(true);
    const result = await setDemoHidden(hide);
    // Shown again: into the list now, and on screen, before the layout reads the brands.
    const shown = result.ok && !hide ? await getBrandById(demoBrand.id).catch(() => null) : null;
    setTogglingDemo(false);
    if (!result.ok) {
      toast.error(tDemo('failed'));
      return;
    }
    if (hide) {
      removeFromList(demoBrand.id);
    } else if (shown) {
      if (!brands.some((b) => b.id === shown.id)) addToList(shown);
      setActiveBrand(shown.id);
    }
    router.refresh();
  };
  // No demo brand yet: the same item makes it and opens it, with the setup
  // screen onboarding uses while it's being built.
  const { explore, opening: openingDemo, setupDialog } = useExploreDemo();
  const openNewDemo = () => {
    onNavigate?.();
    void explore();
  };
  // On a brand's own page (its settings, prompts or topics), the same page
  // of the brand picked; elsewhere the page stays.
  const select = (brandId: string) => {
    setActiveBrand(brandId);
    // From Portfolio, a brand opens on its Visibility, as its row does.
    const next = onPortfolio ? '/dashboard/insights' : brandPagePath(pathname, brandId);
    if (next) go(next);
  };

  if (brands.length === 0) {
    // Before the brands are loaded, none listed isn't none at all.
    if (!loaded || !canManage) return null;
    // A person who sees no brand may still be at the organization's limit.
    return (
      <>
        <button
          onClick={() => void addBrand()}
          disabled={checkingRoom}
          className={cn(
            'flex w-full items-center gap-2 rounded-md border border-dashed px-2 py-2 text-sm text-muted-foreground transition-colors hover:border-primary hover:text-primary',
            collapsed && 'justify-center px-0',
          )}
          title={collapsed ? t('addBrand') : undefined}
        >
          <Plus className="h-4 w-4 shrink-0" />
          {!collapsed && <span className="truncate text-xs">{t('addBrand')}</span>}
        </button>
        {limitDialog}
      </>
    );
  }

  return (
    <div className="flex items-center gap-1">
      <DropdownMenu onOpenChange={openChange}>
        <DropdownMenuTrigger
          className={cn(
            'brand-shine flex min-w-0 flex-1 items-center gap-2 rounded-md px-2 py-2 text-sm transition-colors hover:bg-sidebar-accent focus-visible:outline-none',
            collapsed && 'justify-center px-0',
          )}
          aria-label={t('switchBrand')}
          {...shine}
        >
          {onPortfolio ? (
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md border bg-background">
              <Briefcase className="h-3.5 w-3.5" />
            </span>
          ) : activeBrand ? (
            <BrandAvatar
              logoUrl={activeBrand.logoUrl}
              name={activeBrand.name}
              domains={activeBrand.domains}
              className="h-6 w-6 shrink-0 rounded-md bg-zinc-50 dark:bg-zinc-100"
            />
          ) : (
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-muted text-xs font-semibold">
              ?
            </span>
          )}

          {!collapsed && (
            <>
              <span className="flex min-w-0 flex-1 flex-col text-start">
                <span className="truncate text-sm font-medium">
                  {onPortfolio ? t('portfolio.allBrands') : (activeBrand?.name ?? t('selectBrand'))}
                </span>
                {/* A pitch project says so under its name, never cutting it short. */}
                {!onPortfolio && activePitch.kind !== 'brand' && (
                  <span
                    data-slot="pitch-active-badge"
                    className={cn(
                      'truncate text-[11px] font-medium',
                      activePitch.kind === 'running'
                        ? 'text-sky-700 dark:text-sky-400'
                        : 'text-amber-700 dark:text-amber-400',
                    )}
                  >
                    {activePitch.kind === 'running'
                      ? tPitch('activeRunning', { count: activePitch.daysLeft })
                      : tPitch('ended')}
                  </span>
                )}
              </span>
              <ChevronsUpDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
            </>
          )}
        </DropdownMenuTrigger>

        <DropdownMenuContent className="w-56" align="start" side="bottom" sideOffset={4}>
          <DropdownMenuGroup>
            <DropdownMenuLabel className="text-xs text-muted-foreground">
              {t('switchBrand')}
            </DropdownMenuLabel>
          </DropdownMenuGroup>
          <DropdownMenuSeparator />

          {portfolio && (
            <DropdownMenuItem
              data-portfolio
              onClick={() => go(PORTFOLIO_PATH)}
              className="flex items-center gap-2"
            >
              <div className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md border">
                <Briefcase className="h-3 w-3" />
              </div>
              <div className="flex-1 overflow-hidden">
                <p className="truncate text-sm font-medium">{t('portfolio.allBrands')}</p>
                <p className="truncate text-xs text-muted-foreground">
                  {t('portfolio.allBrandsSub', { count: accountBrands(brands).length })}
                </p>
              </div>
              {onPortfolio && <Check className="h-3.5 w-3.5 shrink-0 text-primary" />}
            </DropdownMenuItem>
          )}
          <BrandSwitchItems
            brands={brands}
            currentId={onPortfolio ? null : activeBrandId}
            onSelect={select}
          />

          <DropdownMenuSeparator />

          <DropdownMenuItem
            onClick={() => go(BRANDS_SETTINGS_PATH)}
            className="flex items-center gap-2 text-muted-foreground"
          >
            <div className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md border">
              <LayoutGrid className="h-3 w-3" />
            </div>
            <span className="text-sm">{t('showAllBrands')}</span>
          </DropdownMenuItem>
          {canManage && (
            <DropdownMenuItem
              onClick={() => void addBrand()}
              disabled={checkingRoom}
              className="flex items-center gap-2 text-muted-foreground"
            >
              <div className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md border">
                <Plus className="h-3 w-3" />
              </div>
              <span className="text-sm">{t('addBrand')}</span>
            </DropdownMenuItem>
          )}
          {canManage && pitchOffered && (
            <DropdownMenuItem
              data-action="pitch.new"
              onClick={() => go('/dashboard/brands/new?pitch=1')}
              disabled={pitchRoom?.refusal !== null}
              className="flex items-center gap-2 text-muted-foreground"
            >
              <div className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md border">
                <Presentation className="h-3 w-3" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-sm">{tPitch('new')}</p>
                <p className="truncate text-[11px]">{pitchLine}</p>
              </div>
            </DropdownMenuItem>
          )}
          {canManage && demoBrand && (
            <DropdownMenuItem
              onClick={() => void toggleDemo()}
              disabled={togglingDemo}
              className="flex items-center gap-2 text-muted-foreground"
            >
              <div className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md border">
                {demoBrand.hidden ? <Eye className="h-3 w-3" /> : <EyeOff className="h-3 w-3" />}
              </div>
              <span className="text-sm">{demoBrand.hidden ? tDemo('show') : tDemo('hide')}</span>
            </DropdownMenuItem>
          )}
          {canManage && !demoBrand && (
            <DropdownMenuItem
              onClick={openNewDemo}
              disabled={openingDemo}
              className="flex items-center gap-2 text-muted-foreground"
            >
              <div className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md border">
                <Eye className="h-3 w-3" />
              </div>
              <span className="text-sm">{tDemo('show')}</span>
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      {limitDialog}
      <DemoSetupDialog {...setupDialog} />
      {/* The selected brand's settings; too narrow beside the logo when collapsed. */}
      {activeBrand && !collapsed && (
        <Tooltip>
          <TooltipTrigger
            render={
              <Link
                href={brandSettingsPath(activeBrand.id)}
                onClick={onNavigate}
                aria-label={t('visitBrandSettings')}
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
              />
            }
          >
            <Settings className="h-3.5 w-3.5" />
          </TooltipTrigger>
          <TooltipContent side="right">{t('visitBrandSettings')}</TooltipContent>
        </Tooltip>
      )}
    </div>
  );
}

/**
 * The brands to switch to, the current one checked; under each its domain,
 * or what it is: the demo brand's sample data, or a brand of a workspace that
 * never had a plan, not tracked yet.
 */
export function BrandSwitchItems({
  brands,
  currentId,
  onSelect,
}: {
  brands: Brand[];
  currentId: string | null;
  onSelect: (brandId: string) => void;
}) {
  const t = useTranslations('brands');
  const tDemo = useTranslations('demo.switcher');
  const tPitch = useTranslations('pitchProjects.switcher');
  const format = useFormatter();
  const { neverSubscribed } = useDemoBrand();
  const { subscriptionActive } = usePlanContext();
  const untracked = neverSubscribed && !subscriptionActive;
  return brands.map((brand) => {
    const isActive = brand.id === currentId;
    const domain = brand.domains.find((d) => d.isPrimary)?.domain;
    // A pitch project (00677): its days left, or the day it is deleted.
    const pitch = pitchState(brand.pitchExpiresAt);
    const subline = brand.isDemo
      ? tDemo('sampleData')
      : untracked
        ? tDemo('notTracked')
        : pitch.kind === 'running'
          ? tPitch('runningSub', { count: pitch.daysLeft, domain: domain ?? '' })
          : pitch.kind === 'ended'
            ? tPitch('endedSub', {
                date: format.dateTime(pitch.deletesAt, { month: 'short', day: 'numeric' }),
              })
            : domain;

    return (
      <DropdownMenuItem
        key={brand.id}
        onClick={() => onSelect(brand.id)}
        className="flex items-center gap-2"
      >
        <BrandAvatar
          logoUrl={brand.logoUrl}
          name={brand.name}
          domains={brand.domains}
          className="h-5 w-5 shrink-0 rounded-md bg-zinc-50 dark:bg-zinc-100"
          fallbackClassName="rounded-md bg-sidebar-accent text-foreground text-xs font-semibold dark:bg-primary/10 dark:text-primary"
        />
        <div className="flex-1 overflow-hidden">
          <p className="flex items-center gap-1.5 truncate text-sm font-medium">
            <span className="truncate">{brand.name}</span>
            {pitch.kind === 'running' && (
              <span className="shrink-0 rounded bg-sky-500/15 px-1 py-px text-[9px] font-medium uppercase tracking-wide text-sky-700 dark:text-sky-400">
                {tPitch('badge')}
              </span>
            )}
            {pitch.kind === 'ended' && (
              <span className="shrink-0 rounded bg-amber-500/15 px-1 py-px text-[9px] font-medium uppercase tracking-wide text-amber-700 dark:text-amber-400">
                {tPitch('ended')}
              </span>
            )}
            {!brand.isActive && pitch.kind === 'brand' && (
              <span className="shrink-0 rounded bg-amber-500/15 px-1 py-px text-[9px] font-medium uppercase tracking-wide text-amber-700 dark:text-amber-400">
                {t('paused')}
              </span>
            )}
          </p>
          {subline && <p className="truncate text-xs text-muted-foreground">{subline}</p>}
        </div>
        {isActive && <Check className="h-3.5 w-3.5 shrink-0 text-primary" />}
      </DropdownMenuItem>
    );
  });
}
