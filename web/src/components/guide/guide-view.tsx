'use client';

import { useRef, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { ArrowRight, ExternalLink, MessageCircleQuestion } from 'lucide-react';
import { GuideTopics, type GuideLink } from '@/components/guide/guide-topics';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { buttonVariants } from '@/components/ui/button-variants';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { siteConfig } from '@/config/site';
import type { GuideArea, GuideRow } from '@/lib/guide';
import { GUIDE_TOPICS } from '@/lib/guide-topics';
import { cn } from '@/lib/utils';

// Every way out of the Guide looks alike: a small outlined button.
const BUTTON = buttonVariants({ variant: 'outline', size: 'sm' });

const pathOf = (href: string) => href.split('?')[0];

/**
 * The Guide itself: the areas on the left, the one open on the right. It
 * reads nothing, so the public demo shows the same one: what differs (the
 * plan, how a page opens, Chat) is handed to it.
 */
export function GuideView({
  areas,
  area,
  onPick,
  lockedLabel,
  OpenLink,
  openArea,
  ask,
  canManage,
  inAddress = true,
  children,
}: {
  areas: GuideArea[];
  area: GuideArea;
  onPick: (id: string) => void;
  /** Why a tab can't be opened on this plan; null when it can. */
  lockedLabel: (row: GuideRow) => string | null;
  OpenLink: GuideLink;
  /** The area's own Open button. */
  openArea: ReactNode;
  /** Puts a question in Chat; none where Chat isn't there. */
  ask?: (question: string) => void;
  canManage: boolean;
  /** Whether the tab and the topic open are kept in the address. */
  inAddress?: boolean;
  /** What an area has besides its tabs (the setup, Settings' roles). */
  children?: ReactNode;
}) {
  const tAll = useTranslations();
  const t = useTranslations('guide');
  const heading = useRef<HTMLHeadingElement>(null);
  const next = areas[areas.indexOf(area) + 1] as GuideArea | undefined;
  const name = tAll(area.label);
  const Icon = area.icon;
  const hasTopics = area.rows.some((row) => GUIDE_TOPICS[row.id]);
  // The pages the person can open: a topic's "Try it" goes to no other.
  const pages = new Set(
    areas.flatMap((each) =>
      each.rows.flatMap((row) => (row.href && !lockedLabel(row) ? [pathOf(row.href)] : [])),
    ),
  );

  const groups: { group: GuideArea['group']; areas: GuideArea[] }[] = [];
  for (const each of areas) {
    const last = groups.at(-1);
    if (last && last.group === each.group) last.areas.push(each);
    else groups.push({ group: each.group, areas: [each] });
  }
  const groupLabel = (group: NonNullable<GuideArea['group']>) =>
    group === 'more' ? t('more') : tAll(`nav.${group}`);

  return (
    <>
      {/* Narrow (a phone, or Chat open beside the page): the areas as one list to pick from. */}
      <div className="@3xl:hidden">
        <Select value={area.id} onValueChange={(id) => id && onPick(id)}>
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
                        onClick={() => onPick(each.id)}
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
            {openArea}
          </div>

          {hasTopics ? (
            <GuideTopics
              key={area.id}
              area={area}
              areaName={name}
              lockedLabel={lockedLabel}
              OpenLink={OpenLink}
              pages={pages}
              canManage={canManage}
              ask={ask}
              inAddress={inAddress}
            />
          ) : (
            area.rows.length > 0 && (
              <div className="mt-5">
                <div
                  aria-hidden
                  className="hidden gap-4 border-b pb-2 text-xs font-medium text-muted-foreground @3xl:grid @3xl:grid-cols-[9rem_1fr_1fr_auto]"
                >
                  <span>{t('tab')}</span>
                  <span>{t('see')}</span>
                  <span>{t('do')}</span>
                  <span className={cn(BUTTON, 'invisible h-0')}>{t('open')}</span>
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
                        {lockedLabel(row) && (
                          <Badge variant="outline" className="ms-2 @3xl:ms-0 @3xl:mt-1">
                            {lockedLabel(row)}
                          </Badge>
                        )}
                      </span>
                      <span className="col-span-2 text-muted-foreground @3xl:col-span-1">
                        {t(`rows.${row.id}.see`)}
                      </span>
                      <span className="col-span-2 @3xl:col-span-1">{t(`rows.${row.id}.do`)}</span>
                      <span className="col-start-2 row-start-1 text-end @3xl:col-start-4">
                        {row.href && !lockedLabel(row) ? (
                          <OpenLink
                            href={row.href}
                            aria-label={t('openArea', { area: tAll(row.label) })}
                            className={cn(BUTTON, '-my-1')}
                          >
                            {t('open')}
                          </OpenLink>
                        ) : (
                          <span aria-hidden className={cn(BUTTON, 'invisible -my-1')}>
                            {t('open')}
                          </span>
                        )}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )
          )}

          {children}

          <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-3 border-t pt-4">
            {ask && area.id !== 'setup' && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => ask(t('question', { area: name }))}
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
                className={BUTTON}
              >
                {t('docs')}
                <ExternalLink aria-hidden />
              </a>
            )}
            {next && (
              <Button
                variant="ghost"
                size="sm"
                className="ms-auto"
                onClick={() => {
                  onPick(next.id);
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
    </>
  );
}
