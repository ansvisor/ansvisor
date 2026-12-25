'use client';

import { useEffect, useId, useState, type FormEvent, type ReactNode } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import {
  CircleCheck,
  CircleHelp,
  Clock,
  EyeOff,
  Globe,
  Link as LinkIcon,
  Loader2,
  TriangleAlert,
} from 'lucide-react';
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
import type { ReadinessLevelKey } from '@/lib/public-tools/agent-readiness';
import { keepCheckedSite } from '@/lib/public-tools/checked-site';
import {
  checkedBetween,
  compareReadiness,
  fixPlan,
  isRead,
  openComparison,
  type CompareAnswer,
  type Comparison,
  type ReadSide,
  type Side,
} from '@/lib/public-tools/compare-readiness';
import { COMPARISON_PARAM, publicToolPath } from '@/lib/public-tools/tools';
import { cn } from '@/lib/utils';

/** Where a site's owner asks for its result to be left out (readiness_hide_site, 00712). */
const CONTACT = 'hello@ansvisor.com';

/** Each check, in the levels' order (server agent-readiness.json), by the code that says it passed. */
export const CHECKS: Record<ReadinessLevelKey, [key: string, passed: string][]> = {
  reachable: [
    ['robots', 'robots_ok'],
    ['answers', 'answers_ok'],
  ],
  findable: [
    ['sitemap', 'sitemap_ok'],
    ['indexable', 'index_ok'],
    ['links', 'links_ok'],
    ['key-pages', 'key_ok'],
  ],
  readable: [
    ['main-text', 'text_ok'],
    ['wall', 'wall_ok'],
    ['embeds', 'embeds_ok'],
  ],
  usable: [
    ['form-fields', 'fields_ok'],
    ['control-names', 'names_ok'],
    ['next-step', 'step_ok'],
    ['contact', 'contact_ok'],
  ],
  buyable: [
    ['price', 'price_ok'],
    ['stock', 'stock_ok'],
    ['delivery', 'delivery_ok'],
    ['returns', 'returns_ok'],
    ['buy-button', 'buy_ok'],
  ],
};

/** The address bar's part that opens the comparison on screen, without a page load. */
function setAddress(id: string | undefined) {
  const query = id ? `?${new URLSearchParams({ [COMPARISON_PARAM]: id })}` : '';
  window.history.replaceState(null, '', `${window.location.pathname}${query}`);
}

function SiteField({
  label,
  placeholder,
  value,
  onChange,
  invalid,
  note,
  disabled,
}: {
  label: string;
  placeholder: string;
  value: string;
  onChange: (value: string) => void;
  invalid: boolean;
  note: string;
  disabled: boolean;
}) {
  const id = useId();
  return (
    <div className="min-w-0 flex-1 space-y-1">
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      <div className="relative" dir="ltr">
        <Globe
          className="absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
          aria-hidden
        />
        <Input
          id={id}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          aria-invalid={invalid || undefined}
          aria-describedby={note}
          disabled={disabled}
          maxLength={300}
          inputMode="url"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          className="h-11 bg-card ps-9"
        />
      </div>
    </div>
  );
}

function CopyLink({ id }: { id: string }) {
  const t = useTranslations('compareTool.link');
  const [copied, setCopied] = useState<boolean | null>(null);
  // A shared link opens in English; its language menu has the others.
  const address = `${publicToolPath('compare-agent-readiness')}?${COMPARISON_PARAM}=${id}`;
  async function copy() {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}${address}`);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }
  return (
    <div className="flex flex-wrap items-center gap-2" aria-live="polite">
      {copied === false && <span className="text-sm text-muted-foreground">{t('failed')}</span>}
      <Button variant="outline" onClick={copy}>
        <LinkIcon aria-hidden />
        {copied ? t('copied') : t('copy')}
      </Button>
    </div>
  );
}

function SidePanel({ who, side }: { who: string; side: Side }) {
  const t = useTranslations('compareTool');
  const tReadiness = useTranslations('auditReadiness');
  const tTool = useTranslations('readinessTool');
  let body: ReactNode;
  if (isRead(side)) {
    const { level, of, levels } = side;
    const last = levels.filter((l) => l.status !== 'na')[level - 1];
    const summary = level < of ? `${level}` : of === LEVELS.length ? '5' : 'all';
    body = (
      <>
        <p className="mt-2 flex flex-wrap items-baseline gap-x-2">
          <span className="text-2xl font-semibold tabular-nums">
            {tReadiness('level', { level, of })}
          </span>
          <span className="text-sm font-medium">
            {last ? tReadiness(`levels.${last.key}.name`) : tReadiness('none')}
          </span>
        </p>
        <div className="mt-3">
          <LevelStrip result={side} />
        </div>
        <p className="mt-2 text-sm text-muted-foreground">
          {t(`summary.${summary}` as 'summary.0')}
        </p>
      </>
    );
  } else {
    const moved = side.reason === 'moved';
    body = (
      <div className="mt-2 flex gap-2 text-sm">
        <TriangleAlert className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
        <div className="min-w-0 space-y-1 break-words text-muted-foreground">
          <p className="font-medium text-foreground">
            {tTool(moved ? 'moved.title' : 'unreadable.title')}
          </p>
          <p>
            {moved
              ? tTool('moved.text', { domain: side.to ?? '' })
              : tTool(unreadableKey(side.reason))}
          </p>
          {!moved && <p>{tTool('unreadable.again')}</p>}
        </div>
      </div>
    );
  }
  return (
    <div className="min-w-0 p-5">
      <p className="text-xs text-muted-foreground">{who}</p>
      <h2 className="font-semibold break-all">
        <bdi dir="ltr">{side.domain}</bdi>
      </h2>
      {body}
    </div>
  );
}

function Fixes({ site, rival }: { site: ReadSide; rival: Side }) {
  const t = useTranslations('compareTool');
  const plan = fixPlan(site, rival);
  if (!plan) {
    return (
      <section className={cn(TOOL_CARD, 'p-5')}>
        <h2 className="font-semibold">{t('done.title')}</h2>
        <p className="text-sm text-muted-foreground">{t('done.text')}</p>
      </section>
    );
  }
  const { goal, now, level, fixes } = plan;
  const count = fixes.length;
  const brings = now === 'ahead' || now === 'even' ? now : 'result';
  return (
    <section className={cn(TOOL_CARD, 'p-5')}>
      <h2 className="font-semibold">{t(`fixes.${goal}`, { count, level })}</h2>
      {/* For its own next level alone, the heading has said it. */}
      {(brings !== 'result' || goal !== 'level') && (
        <p className="text-sm text-muted-foreground">{t(`fixes.${brings}`, { count, level })}</p>
      )}
      <ol className="mt-1 divide-y">
        {fixes.map((fix, i) => (
          <Fix key={fix.code} fix={fix} number={i + 1} />
        ))}
      </ol>
    </section>
  );
}

const STATES = {
  pass: { icon: CircleCheck, word: 'ok', color: 'text-emerald-700 dark:text-emerald-400' },
  fail: {
    icon: TriangleAlert,
    word: 'fix',
    color: 'font-medium text-amber-700 dark:text-amber-400',
  },
  warn: { icon: TriangleAlert, word: 'improve', color: 'text-muted-foreground' },
  na: { icon: CircleHelp, word: 'unknown', color: 'text-muted-foreground' },
} as const;

type State = keyof typeof STATES;

/** What a check found on a site: `na` when it couldn't be told, or the site not read. */
const stateOf = (side: Side, key: string): State =>
  (isRead(side) && side.checks.find((c) => c.key === key)?.status) || 'na';

/** Not for a level that isn't for this site, nor for forms or buttons it has none of (`…_none`). */
function applies(side: Side, level: ReadinessLevelKey, key: string): boolean {
  if (!isRead(side)) return true;
  if (side.levels.find((l) => l.key === level)?.status === 'na') return false;
  const check = side.checks.find((c) => c.key === key);
  return !(check?.status === 'na' && check.code?.endsWith('_none'));
}

function Cell({ state, applying }: { state: State; applying: boolean }) {
  const t = useTranslations('compareTool.checks');
  const tReadiness = useTranslations('auditReadiness');
  const { icon: Icon, word, color } = STATES[state];
  if (!applying) {
    return (
      <span className="text-xs text-muted-foreground">
        <span aria-hidden className="sm:hidden">
          –
        </span>
        <span className="max-sm:sr-only">{tReadiness('na')}</span>
      </span>
    );
  }
  return (
    <span className={cn('inline-flex items-center gap-1 text-xs', color)}>
      <Icon className="size-4 shrink-0" aria-hidden />
      <span className="max-sm:sr-only">{t(word)}</span>
    </span>
  );
}

const cell = 'px-2 py-2.5 align-middle first:ps-5 last:pe-5';

function AllChecks({ site, rival }: { site: Side; rival: Side }) {
  const t = useTranslations('compareTool.checks');
  const tReadiness = useTranslations('auditReadiness');
  return (
    <section className={cn(TOOL_CARD, 'overflow-hidden')}>
      <table className="w-full table-fixed text-start text-sm">
        <thead>
          <tr className="border-b text-xs">
            <th scope="col" className={cn(cell, 'text-start')}>
              <h2 className="text-base font-semibold">{t('title')}</h2>
            </th>
            {[['you', site] as const, ['them', rival] as const].map(([who, side]) => (
              <th
                key={who}
                scope="col"
                title={side.domain}
                className={cn(cell, 'w-18 text-start font-medium break-words sm:w-36')}
              >
                {t(who)}
              </th>
            ))}
          </tr>
        </thead>
        {LEVELS.map((level, i) => (
          <tbody key={level} className="border-b last:border-b-0">
            <tr className="border-b bg-muted/40">
              <th
                scope="rowgroup"
                colSpan={3}
                className="px-5 py-1.5 text-start text-xs font-medium text-muted-foreground"
              >
                {i + 1} · {tReadiness(`levels.${level}.name`)}
              </th>
            </tr>
            {CHECKS[level].map(([key, passed]) => {
              const own = stateOf(site, key);
              const other = stateOf(rival, key);
              const behind = own === 'fail' && other === 'pass';
              return (
                <tr key={key} className={cn('border-b last:border-b-0', behind && 'bg-gold/5')}>
                  <th scope="row" className={cn(cell, 'text-start font-normal break-words')}>
                    {tReadiness(`codes.${passed}.title` as 'codes.robots_ok.title')}
                  </th>
                  <td className={cell}>
                    <Cell state={own} applying={applies(site, level, key)} />
                  </td>
                  <td className={cell}>
                    <Cell state={other} applying={applies(rival, level, key)} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        ))}
      </table>
    </section>
  );
}

function Result({ comparison, own }: { comparison: Comparison; own: boolean }) {
  const t = useTranslations('compareTool');
  const tTool = useTranslations('readinessTool');
  const format = useFormatter();
  const { id, keptUntil, site, rival } = comparison;
  // One date for everyone who opens the link, wherever they are.
  const day = { dateStyle: 'long', timeZone: 'UTC' } as const;
  const [from, to] = checkedBetween(comparison);
  const keep = own ? () => keepCheckedSite(site.domain) : undefined;
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <p className="min-w-0 flex-1 basis-60 text-sm text-muted-foreground">
          {t('checked', { date: format.dateTimeRange(from, to, day) })}
          {keptUntil && (
            <> · {t('link.until', { date: format.dateTime(new Date(keptUntil), day) })}</>
          )}
        </p>
        {id && <CopyLink id={id} />}
      </div>
      <section className={cn(TOOL_CARD, 'grid divide-y sm:grid-cols-2 sm:divide-x sm:divide-y-0')}>
        <SidePanel who={t('yours')} side={site} />
        <SidePanel who={t('rival')} side={rival} />
      </section>
      {isRead(site) && <Fixes site={site} rival={rival} />}
      {(isRead(site) || isRead(rival)) && <AllChecks site={site} rival={rival} />}
      <GoalCard className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 flex-1 basis-60">
          <h2 className="flex items-center gap-2 text-sm font-semibold">
            <span
              aria-hidden
              className="size-[7px] shrink-0 rounded-full bg-gold shadow-[0_0_10px_rgb(227_182_106/80%)]"
            />
            {t('cta.title')}
          </h2>
          <p className="mt-0.5 text-sm text-muted-foreground">{t('cta.text')}</p>
        </div>
        {/* A plain link: the page after it loads whole, as ToolPage's do. */}
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
        <a
          href="/sign-up"
          onClick={keep}
          onAuxClick={keep}
          className={buttonVariants({ className: cn(goalMainButton, 'max-sm:w-full') })}
        >
          {tTool('cta.button')}
        </a>
      </GoalCard>
      <p className="text-xs text-muted-foreground">
        {t.rich('removal', {
          link: (words) => (
            <a
              href={`mailto:${CONTACT}`}
              className="underline underline-offset-4 hover:text-foreground"
            >
              {words}
            </a>
          ),
        })}
      </p>
    </div>
  );
}

function Waiting({ title, text }: { title: string; text?: string }) {
  return (
    <section className={cn(TOOL_CARD, 'flex gap-3 p-5')}>
      <Loader2
        className="mt-0.5 size-4 shrink-0 animate-spin motion-reduce:animate-none"
        aria-hidden
      />
      <div className="min-w-0 text-sm">
        <p className="font-semibold">{title}</p>
        {text && <p className="text-muted-foreground">{text}</p>}
      </div>
    </section>
  );
}

function Answer({ answer, own }: { answer: CompareAnswer; own: boolean }) {
  const t = useTranslations('compareTool');
  const tTool = useTranslations('readinessTool');
  switch (answer.code) {
    case 'ready':
      return <Result comparison={answer} own={own} />;
    case 'hidden':
      return (
        <Notice icon={EyeOff} title={t('hidden.title')}>
          <p>{t('hidden.text', { domain: answer.domain })}</p>
        </Notice>
      );
    case 'gone':
      return (
        <Notice icon={Clock} title={t('gone.title')}>
          <p>{t('gone.text')}</p>
        </Notice>
      );
    case 'visitor_limit':
      return (
        <Notice icon={Clock} title={tTool('limit.title')}>
          <p>{t('limit', { minutes: Math.max(1, Math.ceil(answer.retryAfter / 60)) })}</p>
        </Notice>
      );
    case 'daily_limit':
    case 'busy': {
      const which = answer.code === 'busy' ? 'busy' : 'daily';
      return (
        <Notice icon={Clock} title={tTool(`${which}.title`)}>
          <p>{tTool(`${which}.text`)}</p>
        </Notice>
      );
    }
    default:
      return (
        <Notice icon={TriangleAlert} title={tTool('error.title')}>
          <p>{tTool('error.text')}</p>
        </Notice>
      );
  }
}

/** `opened`: the comparison the address opens, '' for one that can't be; null for none. */
export function CompareSites({ opened }: { opened: string | null }) {
  const t = useTranslations('compareTool');
  const tTool = useTranslations('readinessTool');
  const [site, setSite] = useState('');
  const [rival, setRival] = useState('');
  const [waiting, setWaiting] = useState<'opening' | 'reading' | null>(
    opened === null ? null : 'opening',
  );
  const [answer, setAnswer] = useState<CompareAnswer | null>(null);
  const [own, setOwn] = useState(false);
  const note = useId();
  const refused = answer?.code === 'invalid' || answer?.code === 'same' ? answer : null;
  const wrong = (field: 'site' | 'rival') =>
    refused?.code === 'same' || (refused?.code === 'invalid' && refused.field === field);

  useEffect(() => {
    if (opened === null) return;
    let left = false;
    void openComparison(opened).then((found) => {
      if (left) return;
      if (found.code === 'ready') {
        setSite(found.site.domain);
        setRival(found.rival.domain);
      }
      setAnswer(found);
      setWaiting(null);
    });
    return () => {
      left = true;
    };
  }, [opened]);

  async function compare(event: FormEvent) {
    event.preventDefault();
    const pair = [site.trim(), rival.trim()] as const;
    if (!pair[0] || !pair[1] || waiting) return;
    setWaiting('reading');
    setAnswer(null);
    setOwn(true);
    setAddress(undefined);
    const found = await compareReadiness(...pair);
    if (found.code === 'ready') setAddress(found.id);
    setAnswer(found);
    setWaiting(null);
  }

  return (
    <div className="space-y-6">
      <form onSubmit={compare} className="space-y-2" noValidate>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <SiteField
            label={t('yours')}
            placeholder={tTool('placeholder')}
            value={site}
            onChange={setSite}
            invalid={wrong('site')}
            note={note}
            disabled={waiting !== null}
          />
          <SiteField
            label={t('rival')}
            placeholder={t('rivalPlaceholder')}
            value={rival}
            onChange={setRival}
            invalid={wrong('rival')}
            note={note}
            disabled={waiting !== null}
          />
          <Button
            type="submit"
            disabled={waiting !== null || !site.trim() || !rival.trim()}
            className="h-11 px-5"
          >
            {t('compare')}
          </Button>
        </div>
        <p
          id={note}
          role={refused ? 'alert' : undefined}
          className={cn('text-sm', refused ? 'text-destructive' : 'text-muted-foreground')}
        >
          {refused ? (refused.code === 'same' ? t('same') : tTool('invalid')) : tTool('note')}
        </p>
      </form>
      <div aria-live="polite" aria-busy={waiting !== null}>
        {waiting === 'reading' ? (
          <Waiting title={t('reading.title')} text={t('reading.text')} />
        ) : waiting === 'opening' ? (
          <Waiting title={t('opening')} />
        ) : answer && !refused ? (
          <Answer
            key={answer.code === 'ready' ? answer.id : answer.code}
            answer={answer}
            own={own}
          />
        ) : (
          <FiveLevels title={t('five.title')} text={t('five.text')} />
        )}
      </div>
    </div>
  );
}
