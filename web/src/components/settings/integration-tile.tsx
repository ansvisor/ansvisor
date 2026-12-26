'use client';

import { useState, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { ArrowUpRight, ChevronRight } from 'lucide-react';
import { Link } from '@/i18n/navigation';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import type { IntegrationCategory } from '@/config/integrations-soon';
import {
  IntegrationStatusBadge,
  metaOf,
  presentReport,
  type IntegrationReport,
} from './integration-status';

/**
 * An integration's mark on its card: its logo where the app has one (an
 * image that falls back to the icon), else its icon, else its initial.
 */
export function IntegrationMark({
  logo,
  icon,
  name,
  className,
  invertInDark = false,
}: {
  logo?: string;
  icon?: ReactNode;
  name: string;
  className?: string;
  /** A near-black logo, shown white in the dark theme (config/integration-logos.ts). */
  invertInDark?: boolean;
}) {
  const [failed, setFailed] = useState(false);
  return (
    <span
      aria-hidden
      className={cn(
        'flex h-9 w-9 shrink-0 items-center justify-center rounded-md border bg-muted/50 text-sm font-semibold text-muted-foreground',
        className,
      )}
    >
      {logo && !failed ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={logo}
          alt=""
          className={cn('h-5 w-5 object-contain', invertInDark && 'dark:brightness-0 dark:invert')}
          onError={() => setFailed(true)}
        />
      ) : (
        (icon ?? name.charAt(0).toUpperCase())
      )}
    </span>
  );
}

/** The name, with its group's label under it in small capitals. */
function NameAndGroup({ name, category }: { name: string; category: IntegrationCategory }) {
  const t = useTranslations('settings.integrationCards.categories');
  return (
    <span className="flex min-w-0 flex-col">
      <span className="truncate text-sm font-medium text-foreground">{name}</span>
      <span className="text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
        {t(category)}
      </span>
    </span>
  );
}

/**
 * A live integration's card: its mark, name and group, a line on what it
 * does, its state as its panel read it, a short meta line and the action
 * word. The whole card is the button that opens its panel in the drawer.
 * `id` is its old anchor (#webflow), which a link scrolls to.
 */
export function IntegrationTile({
  id,
  name,
  category,
  description,
  mark,
  report,
  partMeta,
  selected,
  onOpen,
}: {
  id: string;
  name: string;
  category: IntegrationCategory;
  description: string;
  mark: ReactNode;
  report: IntegrationReport | null;
  partMeta: string | null;
  selected: boolean;
  onOpen: () => void;
}) {
  const t = useTranslations('settings.integrationCards');
  const { action } = presentReport(report);
  const meta =
    report?.state === 'not_configured' ? t('meta.onThisServer') : metaOf(report, partMeta);
  return (
    <button
      type="button"
      id={id}
      data-integration-tile={id}
      aria-haspopup="dialog"
      aria-expanded={selected}
      onClick={onOpen}
      className={cn(
        'group flex min-h-36 scroll-mt-4 flex-col gap-2 rounded-xl border bg-card p-3.5 text-start transition-colors hover:border-foreground/25 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
        selected && 'border-foreground/40 bg-muted/40',
      )}
    >
      <span className="flex items-center gap-2.5">
        {mark}
        <NameAndGroup name={name} category={category} />
      </span>
      <span className="line-clamp-2 text-xs text-muted-foreground">{description}</span>
      <span className="mt-auto flex min-w-0 items-center gap-2 pt-1">
        <IntegrationStatusBadge report={report} />
        {meta && (
          <span
            data-slot="integration-meta"
            title={meta}
            className="min-w-0 truncate text-xs text-muted-foreground"
          >
            {meta}
          </span>
        )}
        <span className="ms-auto flex shrink-0 items-center gap-0.5 text-xs font-medium text-foreground">
          {t(`actions.${action}`)}
          <ChevronRight className="h-3.5 w-3.5 rtl:rotate-180" aria-hidden />
        </span>
      </span>
    </button>
  );
}

/** A Built in or More tools card: its link opens in the app, or in a new tab when it's outside it. */
export function BuiltInTile({
  id,
  name,
  category,
  description,
  mark,
  badge,
  quiet = false,
  action,
  href,
  external,
}: {
  id: string;
  name: string;
  category: IntegrationCategory;
  description: string;
  mark: ReactNode;
  badge: string;
  /** A muted badge (the plan it needs) in place of the green one. */
  quiet?: boolean;
  action: string;
  href: string;
  external?: boolean;
}) {
  const linkClass =
    'ms-auto inline-flex shrink-0 items-center gap-0.5 rounded-sm text-xs font-medium text-foreground underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none';
  return (
    <div
      data-built-in={id}
      className="flex min-h-36 flex-col gap-2 rounded-xl border bg-card p-3.5"
    >
      <span className="flex items-center gap-2.5">
        {mark}
        <NameAndGroup name={name} category={category} />
      </span>
      <span className="line-clamp-2 text-xs text-muted-foreground">{description}</span>
      <span className="mt-auto flex items-center gap-2 pt-1">
        <Badge
          variant="outline"
          className={
            quiet
              ? 'bg-muted text-muted-foreground'
              : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400'
          }
        >
          {badge}
        </Badge>
        {external ? (
          <a href={href} target="_blank" rel="noopener noreferrer" className={linkClass}>
            {action}
            <ArrowUpRight className="h-3.5 w-3.5 rtl:-scale-x-100" aria-hidden />
          </a>
        ) : (
          <Link href={href} className={linkClass}>
            {action}
            <ChevronRight className="h-3.5 w-3.5 rtl:rotate-180" aria-hidden />
          </Link>
        )}
      </span>
    </div>
  );
}

/** An AI builder's card: like BuiltInTile, but the whole card opens its panel. */
export function AiBuilderTile({
  id,
  name,
  category,
  description,
  mark,
  badge,
  action,
  selected,
  onOpen,
}: {
  id: string;
  name: string;
  category: IntegrationCategory;
  description: string;
  mark: ReactNode;
  /** The builder's plans that can connect. */
  badge: string;
  action: string;
  selected: boolean;
  onOpen: () => void;
}) {
  return (
    <button
      type="button"
      id={id}
      data-built-in={id}
      aria-haspopup="dialog"
      aria-expanded={selected}
      onClick={onOpen}
      className={cn(
        'flex min-h-36 scroll-mt-4 flex-col gap-2 rounded-xl border bg-card p-3.5 text-start transition-colors hover:border-foreground/25 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
        selected && 'border-foreground/40 bg-muted/40',
      )}
    >
      <span className="flex items-center gap-2.5">
        {mark}
        <NameAndGroup name={name} category={category} />
      </span>
      <span className="line-clamp-2 text-xs text-muted-foreground">{description}</span>
      <span className="mt-auto flex min-w-0 items-center gap-2 pt-1">
        <Badge variant="outline" className="min-w-0 bg-muted text-muted-foreground">
          <span className="truncate">{badge}</span>
        </Badge>
        <span className="ms-auto flex shrink-0 items-center gap-0.5 text-xs font-medium text-foreground">
          {action}
          <ChevronRight className="h-3.5 w-3.5 rtl:rotate-180" aria-hidden />
        </span>
      </span>
    </button>
  );
}
