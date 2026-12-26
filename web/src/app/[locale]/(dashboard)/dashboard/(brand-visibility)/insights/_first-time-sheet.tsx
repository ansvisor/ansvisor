'use client';

import { useState, type ReactNode } from 'react';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import { Link2 } from 'lucide-react';
import { Link } from '@/i18n/navigation';
import {
  AIProviderAvatar,
  getAIProviderDisplayName,
  resolveAIProvider,
} from '@/components/ai-provider-avatar';
import { buttonVariants } from '@/components/ui/button-variants';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { BOT_TYPES, botName, type BotType } from '@/lib/ai-bot-names';
import { markName, plainQuote, type FirstTime, type FirstTimeKind } from '@/lib/first-times';
import { regionLabel } from '@/lib/region';
import { getPlatformName } from '@/lib/traffic-platforms';

/** A day as the card writes it: in UTC, as the day count is, with its year unless it's this one. */
export function useFirstTimeDay() {
  const format = useFormatter();
  return (at: string) => {
    const date = new Date(at);
    return format.dateTime(date, {
      day: 'numeric',
      month: 'long',
      timeZone: 'UTC',
      ...(date.getUTCFullYear() === new Date().getUTCFullYear() ? {} : { year: 'numeric' }),
    });
  };
}

/** The name of what a first time came through: the engine, or the assistant visited from. */
export function firstTimePlatform(kind: FirstTimeKind, time: FirstTime): string | null {
  const { platform, model } = time.proof;
  if (kind === 'visit')
    return platform && platform !== 'unknown' ? getPlatformName(platform) : null;
  if (!platform && !model) return null;
  return getAIProviderDisplayName(resolveAIProvider(model ?? '', platform ?? undefined));
}

/**
 * A first time's proof (#3849), from what was kept when it was found: the
 * answer's words around the brand's name, the page it cites, the bot's
 * request or the visit, with the way to the whole of it. An answer whose
 * prompt was deleted since has no such way, and says so.
 */
export function FirstTimeSheet({
  kind,
  time,
  brandName,
  onClose,
}: {
  kind: FirstTimeKind | null;
  time: FirstTime | null;
  brandName: string;
  onClose: () => void;
}) {
  // What it showed stays while the sheet slides away.
  const [shown, setShown] = useState<{ kind: FirstTimeKind; time: FirstTime } | null>(null);
  if (kind && time && (shown?.kind !== kind || shown.time !== time)) setShown({ kind, time });
  return (
    <Sheet open={Boolean(kind && time)} onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="gap-0 data-[side=left]:w-full data-[side=right]:w-full data-[side=left]:sm:max-w-md data-[side=right]:sm:max-w-md">
        {shown && <Proof kind={shown.kind} time={shown.time} brandName={brandName} />}
      </SheetContent>
    </Sheet>
  );
}

function Proof({
  kind,
  time,
  brandName,
}: {
  kind: FirstTimeKind;
  time: FirstTime;
  brandName: string;
}) {
  const t = useTranslations('insights.firstTimes');
  const tFacts = useTranslations('insights.firstTimes.proof');
  const locale = useLocale();
  const format = useFormatter();
  const day = useFirstTimeDay();
  const { proof } = time;
  const platform = firstTimePlatform(kind, time);
  const isAnswer = kind === 'mention' || kind === 'citation';
  const when = time.dayOnly
    ? day(time.at)
    : tFacts('utc', {
        time: format.dateTime(new Date(time.at), {
          dateStyle: 'medium',
          timeStyle: 'short',
          timeZone: 'UTC',
        }),
      });
  const quote = kind === 'mention' ? plainQuote(proof) : null;
  const botType = BOT_TYPES.includes(proof.botType as BotType) ? (proof.botType as BotType) : null;

  const rows: [string, ReactNode][] = [];
  const add = (label: string, value: ReactNode) => {
    if (value !== null && value !== undefined && value !== '') rows.push([label, value]);
  };
  const path = (page: string | null) => page && <span dir="ltr">{page}</span>;
  if (kind === 'mention' && proof.position) {
    add(
      tFacts('rank'),
      proof.of && proof.of >= proof.position
        ? tFacts('rankOf', { position: proof.position, total: proof.of })
        : tFacts('rankOnly', { position: proof.position }),
    );
  }
  if (kind === 'citation' && proof.position) {
    add(tFacts('sourceRank'), tFacts('rankOnly', { position: proof.position }));
  }
  if (isAnswer) add(tFacts('region'), proof.region && regionLabel(proof.region, locale));
  if (kind === 'bot') {
    add(tFacts('bot'), botName(proof.bot ?? ''));
    add(tFacts('botType'), botType && tFacts(`botTypes.${botType}`));
    add(tFacts('page'), path(proof.page));
    add(tFacts('when'), when);
    add(tFacts('status'), proof.status);
    add(tFacts('verified'), tFacts('verifiedBy'));
  }
  if (kind === 'visit') {
    add(tFacts('from'), platform);
    add(tFacts('landed'), path(proof.page));
    add(tFacts('when'), when);
    add(tFacts('seenBy'), proof.source && tFacts(`sources.${proof.source}`));
  }

  const href = isAnswer
    ? proof.resultId && `/dashboard/insights/${proof.resultId}`
    : `/dashboard/traffic?tab=${kind === 'bot' ? 'bots' : 'visits'}`;

  return (
    <>
      <SheetHeader className="border-b pe-12">
        <SheetDescription className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
          {t(`steps.${kind}`)} · {day(time.at)}
        </SheetDescription>
        <SheetTitle className="break-words" dir="auto">
          {isAnswer
            ? proof.prompt
            : kind === 'bot'
              ? tFacts('botTitle', { bot: botName(proof.bot ?? '') })
              : tFacts('visitTitle', { platform: platform ?? 'AI' })}
        </SheetTitle>
      </SheetHeader>
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
        {isAnswer && (
          <div className="rounded-xl border p-3.5">
            <div className="flex flex-wrap items-center gap-2">
              <AIProviderAvatar
                plain
                className="size-5"
                provider={resolveAIProvider(proof.model ?? '', proof.platform ?? undefined)}
              />
              <span className="font-medium">{platform}</span>
              <span className="ms-auto text-xs text-muted-foreground">{when}</span>
            </div>
            {quote && (
              <blockquote
                dir="auto"
                className="mt-3 rounded-e-lg border-s-[3px] border-gold bg-muted px-3.5 py-3 leading-6 break-words"
              >
                {markName(quote, brandName).map((part, i) =>
                  part.marked ? (
                    <mark
                      key={i}
                      className="rounded bg-emerald-100 px-1 font-semibold text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200"
                    >
                      {part.text}
                    </mark>
                  ) : (
                    <span key={i}>{part.text}</span>
                  ),
                )}
              </blockquote>
            )}
            {kind === 'citation' && proof.url && (
              <>
                <p className="mt-3 text-xs text-muted-foreground">{tFacts('citedPage')}</p>
                <p className="mt-1 flex items-start gap-1.5 font-medium">
                  <Link2 className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" aria-hidden />
                  <span className="min-w-0 break-all" dir="ltr">
                    {proof.url.replace(/^https?:\/\/(?:www\.)?/, '')}
                  </span>
                </p>
              </>
            )}
          </div>
        )}
        {rows.length > 0 && (
          <dl className="divide-y rounded-xl border px-3.5">
            {rows.map(([label, value]) => (
              <div key={label} className="flex items-start justify-between gap-4 py-2.5">
                <dt className="shrink-0 text-muted-foreground">{label}</dt>
                <dd className="min-w-0 text-end font-medium break-words">{value}</dd>
              </div>
            ))}
          </dl>
        )}
        {kind === 'visit' && (
          <p className="text-xs text-muted-foreground">{tFacts('visitPrivacy')}</p>
        )}
        {isAnswer && !href && (
          <p className="text-xs text-muted-foreground">{tFacts('answerGone')}</p>
        )}
      </div>
      {href && (
        <SheetFooter className="flex-row justify-end border-t">
          <Link href={href} className={buttonVariants()}>
            {tFacts(isAnswer ? 'openAnswer' : kind === 'bot' ? 'openBots' : 'openVisits')}
          </Link>
        </SheetFooter>
      )}
    </>
  );
}
