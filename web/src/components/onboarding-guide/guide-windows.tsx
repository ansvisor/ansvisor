'use client';

import type { ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import {
  Bell,
  Bot,
  BookOpen,
  FileText,
  Gauge,
  LayoutGrid,
  Lock,
  PenLine,
  Plug,
  Sparkles,
  Target,
  UserPlus,
  Users,
  type LucideIcon,
} from 'lucide-react';
import { useChatAgentic } from '@/components/providers/chat-agentic-provider';
import { useHiddenMenuSections } from '@/components/providers/menu-access-provider';
import { useSettingsNav } from '@/components/settings/settings-nav';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useFeatureGate } from '@/hooks/use-feature-gate';
import { useUserRole } from '@/hooks/use-user-role';
import { showsConnectAiApps } from '@/lib/menu-access';
import { cn } from '@/lib/utils';
import { useConnectAiAppsStore } from '@/stores/use-connect-ai-apps-store';

const TILE =
  'flex flex-col rounded-xl border p-3 text-start outline-none transition-colors hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring';

/** Where the work is done: pick one, and its page opens. */
const WORK = [
  { key: 'actionCenter', section: 'action-center', icon: Target, href: '/dashboard/action-center' },
  { key: 'content', section: 'content', icon: PenLine, href: '/dashboard/content' },
  { key: 'audit', section: 'audit', icon: Gauge, href: '/dashboard/audit' },
] as const;

/** From the results to the work: the three areas that raise them. */
export function GuideExecution({
  progress,
  onPick,
  onBack,
  onNext,
  onSkip,
}: {
  progress: string;
  onPick: (href: string) => void;
  onBack: () => void;
  onNext: () => void;
  onSkip: () => void;
}) {
  const t = useTranslations('onboardingGuide');
  const tNav = useTranslations('nav');
  const hidden = useHiddenMenuSections();
  return (
    <Dialog open onOpenChange={(open) => !open && onSkip()}>
      <DialogContent data-slot="guide-execution" className="sm:max-w-2xl">
        <DialogHeader>
          <p className="text-xs text-muted-foreground tabular-nums">{progress}</p>
          <DialogTitle className="pe-8 text-lg leading-snug">{t('execution.title')}</DialogTitle>
          <DialogDescription>{t('execution.body')}</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 sm:grid-cols-3">
          {WORK.filter((area) => !hidden.has(area.section)).map(({ key, icon: Icon, href }) => (
            <button key={key} type="button" className={TILE} onClick={() => onPick(href)}>
              <Icon className="size-5 text-amber-600 dark:text-amber-400" aria-hidden />
              <span className="mt-2 font-semibold">{tNav(key)}</span>
              <span className="mt-0.5 text-xs text-muted-foreground">{t(`execution.${key}`)}</span>
            </button>
          ))}
        </div>
        <DialogFooter className="flex-row justify-between sm:justify-between">
          <Button variant="ghost" onClick={onBack}>
            {t('back')}
          </Button>
          <Button onClick={onNext}>{t('next')}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

interface MoreItem {
  key:
    | 'team'
    | 'integrations'
    | 'competitors'
    | 'reports'
    | 'dashboards'
    | 'alerts'
    | 'agents'
    | 'skills'
    | 'mcp'
    | 'guide';
  icon: LucideIcon;
  href?: string;
  onClick?: () => void;
  locked?: boolean;
}

/**
 * The guide's end: what Ansvisor is for in one sentence, and where to go
 * from here, the teammates first. What the plan doesn't have yet has a lock.
 */
export function GuideFinish({
  brandName,
  onOpen,
  onClose,
}: {
  brandName: string;
  onOpen: (href: string) => void;
  onClose: () => void;
}) {
  const t = useTranslations('onboardingGuide.finish');
  const hidden = useHiddenMenuSections();
  const chatAgentic = useChatAgentic();
  const { canUse } = useFeatureGate();
  const { canAdmin, canManage } = useUserRole();
  const settings = new Set(useSettingsNav().flatMap((group) => group.items.map((item) => item.id)));
  const openApps = useConnectAiAppsStore((s) => s.setOpen);
  const shows = (section: string) => !hidden.has(section);
  const more: MoreItem[] = [
    ...(canAdmin
      ? [
          {
            key: 'team' as const,
            icon: UserPlus,
            href: `/dashboard/settings/${settings.has('team') ? 'team' : 'roles-access'}`,
          },
        ]
      : []),
    ...(canManage
      ? [
          {
            key: 'integrations' as const,
            icon: Plug,
            href: '/dashboard/settings/integrations',
          },
        ]
      : []),
    ...(shows('competitors')
      ? [{ key: 'competitors' as const, icon: Users, href: '/dashboard/competitors' }]
      : []),
    ...(shows('reports')
      ? [{ key: 'reports' as const, icon: FileText, href: '/dashboard/reports' }]
      : []),
    ...(shows('dashboards')
      ? [{ key: 'dashboards' as const, icon: LayoutGrid, href: '/dashboard/dashboards' }]
      : []),
    { key: 'alerts', icon: Bell, href: '/dashboard/settings/notifications' },
    ...(chatAgentic && shows('agents')
      ? [
          {
            key: 'agents' as const,
            icon: Bot,
            href: '/dashboard/agents',
            locked: !canUse('ai_agent'),
          },
        ]
      : []),
    ...(chatAgentic && shows('chat')
      ? [{ key: 'skills' as const, icon: Sparkles, href: '/dashboard/chat/skills' }]
      : []),
    ...(showsConnectAiApps(hidden)
      ? [
          {
            key: 'mcp' as const,
            icon: Plug,
            onClick: () => openApps(true),
            locked: !canUse('api_access'),
          },
        ]
      : []),
    { key: 'guide', icon: BookOpen, href: '/dashboard/guide' },
  ];
  const chain = ['data', 'agents', 'action', 'goal'] as const;
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        data-slot="guide-finish"
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-3xl"
      >
        <DialogHeader>
          <DialogTitle className="pe-8 text-xl leading-snug font-bold">
            {t('title', { brand: brandName })}
          </DialogTitle>
          <DialogDescription>{t('body')}</DialogDescription>
        </DialogHeader>
        <ol className="flex flex-wrap items-center gap-x-2 gap-y-1.5 text-xs font-medium">
          {chain.map((part, i) => (
            <li key={part} className="flex items-center gap-2">
              {i > 0 && (
                <span aria-hidden className="text-muted-foreground rtl:rotate-180">
                  →
                </span>
              )}
              <Chip gold={part === 'goal'}>{t(`chain.${part}`)}</Chip>
            </li>
          ))}
        </ol>
        <div>
          <h3 className="text-sm font-semibold">{t('more')}</h3>
          <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
            {more.map(({ key, icon: Icon, href, onClick, locked }) => (
              <button
                key={key}
                type="button"
                data-item={key}
                className={cn(TILE, key === 'team' && 'border-gold/70 bg-gold/10')}
                onClick={() => {
                  if (href) onOpen(href);
                  else onClose();
                  onClick?.();
                }}
              >
                <span className="flex w-full items-center gap-1.5 font-medium">
                  <Icon className="size-4 shrink-0" aria-hidden />
                  <span className="min-w-0 flex-1">{t(`items.${key}.title`)}</span>
                  {locked && (
                    <Lock
                      role="img"
                      aria-label={t('locked')}
                      className="size-3.5 shrink-0 text-muted-foreground"
                    />
                  )}
                </span>
                <span className="mt-1 text-xs text-muted-foreground">{t(`items.${key}.hint`)}</span>
              </button>
            ))}
          </div>
          {more.some((item) => item.locked) && (
            <p className="mt-2 flex items-center gap-1.5 text-xs text-muted-foreground">
              <Lock className="size-3" aria-hidden />
              {t('locked')}
            </p>
          )}
        </div>
        <DialogFooter>
          <Button onClick={() => onOpen('/dashboard/action-center')}>{t('nextStep')}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Chip({ gold, children }: { gold: boolean; children: ReactNode }) {
  return (
    <span
      className={cn(
        'rounded-full border px-2.5 py-1',
        gold ? 'border-gold/70 bg-gold/15' : 'bg-muted/60',
      )}
    >
      {children}
    </span>
  );
}
