'use client';

import { useFormatter, useTranslations } from 'next-intl';
import { Check, CircleHelp, Minus, X, type LucideIcon } from 'lucide-react';
import { AIProviderAvatar, resolveAIProvider } from '@/components/ai-provider-avatar';
import { InfoTip } from '@/components/settings/info-tip';
import { platformLabel } from '@/config/platform-labels';
import { factsOn } from '@/lib/simulation/page-facts';
import { shortUrl, type PageSays, type ResultRow, type Tell } from '@/lib/simulation/results';
import { cn } from '@/lib/utils';
import { usePercent } from './_result-parts';

const TONES = {
  said: 'bg-green-100 text-green-900 dark:bg-green-950/60 dark:text-green-200',
  unmet: 'bg-red-100 text-red-900 dark:bg-red-950/60 dark:text-red-200',
  unsaid: 'bg-amber-100 text-amber-900 dark:bg-amber-950/60 dark:text-amber-200',
};

/** What a group of facts means, as a mark. */
const MARKS: Record<keyof typeof TONES, LucideIcon> = { said: Check, unmet: X, unsaid: Minus };
const SAYS_MARKS: Record<PageSays, LucideIcon> = {
  yes: Check,
  no: X,
  missing: Minus,
  unsure: CircleHelp,
};

/** The worst way to be described to the best. */
const TELLS: Tell[] = ['against', 'mentioned', 'reserved', 'recommended', 'best'];
const tellColor = (at: number) =>
  at === 0 ? 'bg-red-500' : at < 3 ? 'bg-amber-500' : 'bg-emerald-600 dark:bg-emerald-500';

/** More answers than this are a bar, not a box each. */
const MOST_BOXES = 20;
/** How many of the answers used the page. */
function AnswerBoxes({ count, total }: { count: number; total: number }) {
  if (total > MOST_BOXES)
    return (
      <span
        aria-hidden
        className="block h-2.5 w-40 max-w-full overflow-hidden rounded-full bg-muted"
      >
        <span
          className="block h-full rounded-full bg-emerald-600 dark:bg-emerald-500"
          style={{ width: `${(100 * count) / total}%` }}
        />
      </span>
    );
  return (
    <span aria-hidden className="flex flex-wrap gap-1">
      {Array.from({ length: total }, (_, i) => (
        <span
          key={i}
          className={cn(
            'h-5 w-4 rounded-sm',
            i < count ? 'bg-emerald-600 dark:bg-emerald-500' : 'bg-muted-foreground/20',
          )}
        />
      ))}
    </span>
  );
}

const CHIP = 'max-w-full rounded-full px-2.5 py-0.5 text-[13px] break-words';
const SAYS_TONES: Record<PageSays, string> = {
  yes: TONES.said,
  no: TONES.unmet,
  missing: TONES.unsaid,
  unsure: 'bg-muted text-muted-foreground',
};
const TONES_OFF = SAYS_TONES.unsure;

function Mark({ icon: Icon, tone }: { icon: LucideIcon; tone: string }) {
  return (
    <span
      aria-hidden
      className={cn('flex size-7 shrink-0 items-center justify-center rounded-full', tone)}
    >
      <Icon className="size-4" />
    </span>
  );
}

/**
 * The brand's own page in the answers to one prompt on one platform: whether
 * it was cited, what the answers say of the brand and leave out, and whether
 * the page itself says what they leave out.
 */
export function OwnPageFacts({
  row: { page, platform, share },
}: {
  row: Pick<ResultRow, 'page' | 'platform' | 'share'>;
}) {
  const t = useTranslations('simulation.results.page');
  const tFacts = useTranslations('simulation.results.facts');
  const tWhatIf = useTranslations('simulation.whatIf');
  const percent = usePercent();
  const format = useFormatter();
  const name = platformLabel(platform);
  const facts = factsOn(page.pages, [...page.unmet, ...page.unsaid]) ?? [];
  const at = page.tell ? TELLS.indexOf(page.tell) : -1;
  const has = (says: PageSays) => facts.some((f) => f.says === says);

  return (
    <div className="space-y-4">
      {page.pages.length ? (
        <ul className="space-y-1.5">
          {page.pages.map(({ url, answers, state }) => (
            <li
              key={url}
              className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border p-3"
            >
              <AIProviderAvatar provider={resolveAIProvider(platform)} className="size-9" />
              <div className="min-w-0 flex-[1_1_14rem]">
                <a
                  href={url}
                  target="_blank"
                  rel="noopener noreferrer"
                  dir="ltr"
                  className="font-medium break-all underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                >
                  {shortUrl(url)}
                </a>
                <p className="text-muted-foreground">
                  {t('cited', { platform: name, count: answers, total: page.answers })}
                </p>
                {(state === 'gone' || state === 'unread') && <p>{t(state)}</p>}
              </div>
              <AnswerBoxes count={answers} total={page.answers} />
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-muted-foreground">{t('notCited', { platform: name })}</p>
      )}
      {page.tell ? (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <span className="text-muted-foreground">{tFacts('how')}: </span>
          <span aria-hidden className="flex gap-1">
            {TELLS.map((id, i) => (
              <span
                key={id}
                className={cn(
                  'h-2.5 w-8 rounded-full',
                  i <= at ? tellColor(at) : 'bg-muted-foreground/20',
                )}
              />
            ))}
          </span>
          <span className="font-medium">{tFacts(`tell.${page.tell}`)}</span>
        </div>
      ) : (
        <p>{t('notNamed')}</p>
      )}
      <dl className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,13rem),1fr))] gap-3">
        {(['said', 'unmet', 'unsaid'] as const).map((key) => (
          <div key={key} className="space-y-3 rounded-lg border p-3">
            <dt className="flex items-center gap-2.5">
              <Mark icon={MARKS[key]} tone={page[key].length ? TONES[key] : TONES_OFF} />
              <span className="min-w-0 flex-1 text-[13px] text-muted-foreground">{t(key)}</span>
              <span className="text-2xl font-semibold tabular-nums">
                {format.number(page[key].length)}
              </span>
            </dt>
            <dd className="flex flex-wrap gap-1.5">
              {page[key].length ? (
                page[key].map((need) => (
                  <span key={need} className={cn(CHIP, TONES[key])}>
                    <bdi>{need}</bdi>
                  </span>
                ))
              ) : (
                <span className="text-muted-foreground">{t('nothing')}</span>
              )}
            </dd>
          </div>
        ))}
      </dl>
      {facts.length > 0 ? (
        <div className="space-y-1.5">
          <h4 className="flex items-center gap-1.5 text-[13px] text-muted-foreground">
            {t('read')}
            <InfoTip label={t('read')} text={t('readHelp')} />
          </h4>
          <ul className="divide-y">
            {facts.map(({ need, says, quote }) => (
              <li
                key={need}
                className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2.5 first:pt-0"
              >
                <Mark icon={SAYS_MARKS[says]} tone={SAYS_TONES[says]} />
                <div className="min-w-0 flex-[1_1_12rem]">
                  <p className="font-medium break-words">
                    <bdi>{need}</bdi>
                  </p>
                  {quote && (
                    <p className="text-[13px] break-words text-muted-foreground">
                      <q>
                        <bdi>{quote}</bdi>
                      </q>
                    </p>
                  )}
                </div>
                <span className={cn(CHIP, SAYS_TONES[says])}>{t(`says.${says}`)}</span>
              </li>
            ))}
          </ul>
          {has('missing') && <p>{t('add')}</p>}
          {has('yes') && <p>{t('clearer')}</p>}
        </div>
      ) : (
        page.unsaid.length > 0 && <p className="text-muted-foreground">{t('check')}</p>
      )}
      {page.best - share >= 1 && (
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-lg bg-muted px-3 py-2">
          <p className="flex min-w-0 flex-[1_1_14rem] items-center gap-1.5">
            <span>{t('best')}</span>
            <InfoTip label={t('best')} text={t('bestHelp')} />
          </p>
          <p className="font-semibold tabular-nums">
            {tWhatIf('fromTo', { from: percent(share), to: percent(page.best) })}
          </p>
        </div>
      )}
    </div>
  );
}
