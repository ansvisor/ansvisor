'use client';

import { useTranslations } from 'next-intl';
import { InfoTip } from '@/components/settings/info-tip';
import { platformLabel } from '@/config/platform-labels';
import { factsOn } from '@/lib/simulation/page-facts';
import { shortUrl, type PageSays, type ResultRow } from '@/lib/simulation/results';
import { cn } from '@/lib/utils';
import { usePercent } from './_result-parts';

const TONES = {
  said: 'bg-green-100 text-green-900 dark:bg-green-950/60 dark:text-green-200',
  unmet: 'bg-red-100 text-red-900 dark:bg-red-950/60 dark:text-red-200',
  unsaid: 'bg-amber-100 text-amber-900 dark:bg-amber-950/60 dark:text-amber-200',
};

const CHIP = 'max-w-full rounded-full px-2.5 py-0.5 text-[13px] break-words';
const SAYS_TONES: Record<PageSays, string> = {
  yes: TONES.said,
  no: TONES.unmet,
  missing: TONES.unsaid,
  unsure: 'bg-muted text-muted-foreground',
};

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
  const name = platformLabel(platform);
  const facts = factsOn(page.pages, [...page.unmet, ...page.unsaid]) ?? [];
  const has = (says: PageSays) => facts.some((f) => f.says === says);

  return (
    <div className="space-y-4">
      {page.pages.length ? (
        <ul className="space-y-1.5">
          {page.pages.map(({ url, answers, state }) => (
            <li key={url}>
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
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-muted-foreground">{t('notCited', { platform: name })}</p>
      )}
      <p>
        {page.tell ? (
          <>
            <span className="text-muted-foreground">{tFacts('how')}: </span>
            {tFacts(`tell.${page.tell}`)}
          </>
        ) : (
          t('notNamed')
        )}
      </p>
      <dl className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,13rem),1fr))] gap-4">
        {(['said', 'unmet', 'unsaid'] as const).map((key) => (
          <div key={key} className="space-y-1.5">
            <dt className="text-[13px] text-muted-foreground">{t(key)}</dt>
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
                className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1 py-2 first:pt-0"
              >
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
