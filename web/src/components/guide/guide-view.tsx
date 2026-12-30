'use client';

import { useRef, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { ArrowRight, Check, ExternalLink, MessageCircleQuestion } from 'lucide-react';
import { GuideTopics, type GuideLink } from '@/components/guide/guide-topics';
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
import { topicsFor, topicsOf } from '@/lib/guide-topics';
import { cn } from '@/lib/utils';

// Every way out of the Guide looks alike: a small outlined button.
const BUTTON = buttonVariants({ variant: 'outline', size: 'sm' });

const NONE: ReadonlySet<string> = new Set();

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
  clientSending,
  done = NONE,
  onDo,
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
  /** Whether the topics on sending to clients show (clientSendingOffered). */
  clientSending: boolean;
  /** The topics done together to the end, for the counts and ticks. */
  done?: ReadonlySet<string>;
  /** Does a topic together on its page; none where there is nothing to do it on. */
  onDo?: (topic: string, href: string) => void;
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
  // The pages the person can open: a topic is done on no other.
  const pages = new Set(
    areas.flatMap((each) =>
      each.rows.flatMap((row) =>
        lockedLabel(row) ? [] : [...(row.href ? [pathOf(row.href)] : []), ...(row.pages ?? [])],
      ),
    ),
  );

  const groups: { group: GuideArea['group']; areas: GuideArea[] }[] = [];
  for (const each of areas) {
    const last = groups.at(-1);
    if (last && last.group === each.group) last.areas.push(each);
    else groups.push({ group: each.group, areas: [each] });
  }
  /** How far the person is in an area's topics; none for an area without any. */
  const progress = (each: GuideArea) => {
    const topics = topicsFor(
      topicsOf(each.rows.map((row) => row.id)).map(({ topic }) => topic),
      clientSending,
    ).map((topic) => topic.id);
    const count = topics.filter((id) => done.has(id)).length;
    return topics.length > 0 ? { count, total: topics.length } : null;
  };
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
                  const so = progress(each);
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
                        {so && (
                          <span
                            role="img"
                            aria-label={t('walk.doneCount', { done: so.count, total: so.total })}
                            className="shrink-0 text-xs text-muted-foreground tabular-nums"
                          >
                            {so.count === so.total ? (
                              <Check className="size-3.5" aria-hidden />
                            ) : (
                              `${so.count}/${so.total}`
                            )}
                          </span>
                        )}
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

          {area.rows.length > 0 && (
            <GuideTopics
              key={area.id}
              area={area}
              areaName={name}
              lockedLabel={lockedLabel}
              OpenLink={OpenLink}
              pages={pages}
              canManage={canManage}
              clientSending={clientSending}
              done={done}
              onDo={onDo}
              ask={ask}
              inAddress={inAddress}
            />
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
