'use client';

import { useTranslations } from 'next-intl';
import { InfoTip } from '@/components/settings/info-tip';
import { platformLabel } from '@/config/platform-labels';
import { shortUrl, type ResultRow } from '@/lib/simulation/results';
import { cn } from '@/lib/utils';
import { usePercent } from './_result-parts';

const TONES = {
  said: 'bg-green-100 text-green-900 dark:bg-green-950/60 dark:text-green-200',
  unmet: 'bg-red-100 text-red-900 dark:bg-red-950/60 dark:text-red-200',
  unsaid: 'bg-amber-100 text-amber-900 dark:bg-amber-950/60 dark:text-amber-200',
};

/**
 * The brand's own page in the answers to one prompt on one platform: whether
 * it was cited, and what the answers say of the brand and leave out. All of it
 * is read from the answers: the page is only opened, to say when it can't be.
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
                  <span
                    key={need}
                    className={cn(
                      'max-w-full rounded-full px-2.5 py-0.5 text-[13px] break-words',
                      TONES[key],
                    )}
                  >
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
      {page.unsaid.length > 0 && <p className="text-muted-foreground">{t('check')}</p>}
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
