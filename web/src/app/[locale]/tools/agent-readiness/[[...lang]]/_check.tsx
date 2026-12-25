'use client';

import { useId, useState, type FormEvent } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Clock, Columns2, Globe, Loader2, TriangleAlert } from 'lucide-react';
import {
  Fix,
  FiveLevels,
  LEVELS,
  LevelStrip,
  Notice,
  unreadableKey,
} from '@/components/public-tools/readiness-parts';
import { TOOL_CARD } from '@/components/public-tools/tool-page';
import { Button } from '@/components/ui/button';
import { buttonVariants } from '@/components/ui/button-variants';
import { GoalCard, goalMainButton } from '@/components/ui/goal-card';
import { Input } from '@/components/ui/input';
import {
  checkAgentReadiness,
  type ReadinessAnswer,
  type SiteReadiness,
} from '@/lib/public-tools/agent-readiness';
import type { UiLocale } from '@/i18n/locales';
import { keepCheckedSite } from '@/lib/public-tools/checked-site';
import { publicToolPath } from '@/lib/public-tools/tools';
import { cn } from '@/lib/utils';

function Reading({ site }: { site: string }) {
  const t = useTranslations('readinessTool');
  return (
    <section className={cn(TOOL_CARD, '@container space-y-5 p-5')}>
      <div className="flex gap-3">
        <Loader2
          className="mt-0.5 size-4 shrink-0 animate-spin motion-reduce:animate-none"
          aria-hidden
        />
        <div className="min-w-0 text-sm">
          <p className="font-semibold break-words">{t('reading.title', { domain: site })}</p>
          <p className="text-muted-foreground">{t('reading.text')}</p>
        </div>
      </div>
      <LevelStrip />
      <div className="space-y-5" aria-hidden>
        {[0, 1, 2].map((i) => (
          <div key={i} className="flex gap-3">
            <span className="size-5 shrink-0 rounded-full bg-muted" />
            <div className="flex-1 space-y-2">
              <span className="block h-3.5 w-1/2 rounded bg-muted" />
              <span className="block h-3 w-4/5 rounded bg-muted" />
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

function Result({ site, result }: { site: string; result: SiteReadiness }) {
  const t = useTranslations('readinessTool');
  const tReadiness = useTranslations('auditReadiness');
  const locale = useLocale() as UiLocale;
  const { level, of, levels, fixes, more, pages } = result;
  const applying = levels.filter((l) => l.status !== 'na');
  const last = applying[level - 1];
  const summary = level < of ? `${level}` : of === LEVELS.length ? '5' : 'all';
  const holds = fixes.some((f) => f.holds);
  return (
    <section className={cn(TOOL_CARD, '@container space-y-4 p-5')}>
      <div>
        <div className="flex flex-wrap justify-between gap-x-3 text-xs text-muted-foreground">
          <h2 className="min-w-0 text-sm font-semibold break-all text-foreground">{site}</h2>
          <span>{t('checked')}</span>
        </div>
        <p className="mt-2 flex flex-wrap items-baseline gap-x-2.5">
          <span className="text-2xl font-semibold tabular-nums">
            {tReadiness('level', { level, of })}
          </span>
          <span className="font-medium">
            {last ? tReadiness(`levels.${last.key}.name`) : tReadiness('none')}
          </span>
        </p>
        <p className="text-sm text-muted-foreground">{t(`summary.${summary}`)}</p>
      </div>
      <LevelStrip result={result} />
      <div className="border-t pt-4">
        <h3 className="font-semibold">
          {fixes.length === 0 ? t('nothing.title') : t(holds ? 'fixFirst' : 'improve')}
        </h3>
        {fixes.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('nothing.text')}</p>
        ) : (
          <ol className="divide-y">
            {fixes.map((fix, i) => (
              <Fix key={fix.code} fix={fix} number={i + 1} />
            ))}
          </ol>
        )}
        {more > 0 && <p className="text-sm text-muted-foreground">{t('more', { count: more })}</p>}
      </div>
      <a
        href={publicToolPath('compare-agent-readiness', locale)}
        className={buttonVariants({ variant: 'outline', className: 'max-sm:w-full' })}
      >
        <Columns2 aria-hidden />
        {t('compare')}
      </a>
      <GoalCard className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 flex-1 basis-60">
          <h3 className="flex items-center gap-2 text-sm font-semibold">
            <span
              aria-hidden
              className="size-[7px] shrink-0 rounded-full bg-gold shadow-[0_0_10px_rgb(227_182_106/80%)]"
            />
            {t('cta.title')}
          </h3>
          <p className="mt-0.5 text-sm text-muted-foreground">{t('cta.text')}</p>
        </div>
        {/* A plain link: the page after it loads whole, as ToolPage's do. */}
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
        <a
          href="/sign-up"
          onClick={() => keepCheckedSite(site)}
          onAuxClick={() => keepCheckedSite(site)}
          className={buttonVariants({ className: cn(goalMainButton, 'max-sm:w-full') })}
        >
          {t('cta.button')}
        </a>
      </GoalCard>
      <p className="text-xs break-all text-muted-foreground">
        {t('pages', { pages: pages.join(', ') })}
      </p>
    </section>
  );
}

function Answer({ answer }: { answer: ReadinessAnswer }) {
  const t = useTranslations('readinessTool');
  switch (answer.code) {
    case 'ready':
      return <Result site={answer.domain} result={answer.result} />;
    case 'unreadable':
      if (answer.reason === 'moved') {
        return (
          <Notice icon={TriangleAlert} title={t('moved.title')}>
            <p>{t('moved.text', { domain: answer.to ?? '' })}</p>
          </Notice>
        );
      }
      return (
        <Notice icon={TriangleAlert} title={t('unreadable.title')}>
          <p>{t(unreadableKey(answer.reason))}</p>
          <p>{t('unreadable.again')}</p>
        </Notice>
      );
    case 'visitor_limit':
      return (
        <Notice icon={Clock} title={t('limit.title')}>
          <p>{t('limit.text', { minutes: Math.max(1, Math.ceil(answer.retryAfter / 60)) })}</p>
        </Notice>
      );
    case 'daily_limit':
      return (
        <Notice icon={Clock} title={t('daily.title')}>
          <p>{t('daily.text')}</p>
        </Notice>
      );
    case 'busy':
      return (
        <Notice icon={Clock} title={t('busy.title')}>
          <p>{t('busy.text')}</p>
        </Notice>
      );
    default:
      return (
        <Notice icon={TriangleAlert} title={t('error.title')}>
          <p>{t('error.text')}</p>
        </Notice>
      );
  }
}

export function ReadinessCheck() {
  const t = useTranslations('readinessTool');
  const [typed, setTyped] = useState('');
  const [reading, setReading] = useState<string | null>(null);
  const [answer, setAnswer] = useState<ReadinessAnswer | null>(null);
  const field = useId();
  const note = useId();
  // A private address is refused before it is read, or once its name is looked up.
  const refused =
    answer?.code === 'invalid' || (answer?.code === 'unreadable' && answer.reason === 'refused');

  async function check(event: FormEvent) {
    event.preventDefault();
    const site = typed.trim();
    if (!site || reading !== null) return;
    setReading(site);
    setAnswer(null);
    const result = await checkAgentReadiness(site);
    setAnswer(result);
    setReading(null);
  }

  return (
    <div className="space-y-6">
      <form onSubmit={check} className="space-y-2" noValidate>
        <div className="flex gap-2">
          <div className="relative min-w-0 flex-1">
            <Globe
              className="absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden
            />
            <Input
              id={field}
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              placeholder={t('placeholder')}
              aria-label={t('field')}
              aria-invalid={refused || undefined}
              aria-describedby={note}
              disabled={reading !== null}
              maxLength={300}
              inputMode="url"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              className="h-11 bg-card ps-9"
            />
          </div>
          <Button type="submit" disabled={reading !== null || !typed.trim()} className="h-11 px-5">
            {t('check')}
          </Button>
        </div>
        <p
          id={note}
          role={refused ? 'alert' : undefined}
          className={cn('text-sm', refused ? 'text-destructive' : 'text-muted-foreground')}
        >
          {refused ? t('invalid') : t('note')}
        </p>
      </form>
      <div aria-live="polite" aria-busy={reading !== null}>
        {reading !== null ? (
          <Reading site={reading} />
        ) : answer && !refused ? (
          <Answer answer={answer} />
        ) : (
          <FiveLevels title={t('five.title')} text={t('five.text')} />
        )}
      </div>
    </div>
  );
}
