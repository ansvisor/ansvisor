'use client';

import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentType,
  type ReactNode,
} from 'react';
import { useTranslations } from 'next-intl';
import { ChevronDown, ChevronRight, Eye, MousePointer2, Pause, Play, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { GuideClipId } from '@/lib/guide-topics';
import { cn } from '@/lib/utils';

/**
 * The Guide's short clips (the owner, 27 Dec 2026): a small copy of the screen
 * with a pointer that does the steps written beside it. They are drawn, not
 * filmed, so they speak the reader's language, follow the theme and need no
 * file. The brand in them is the demo's made-up one.
 */

interface Beat {
  ms: number;
  /** The step of the topic it shows, from 1. */
  step: number;
  /** What the pointer goes to and presses: the `data-at` of a part of the scene. */
  at?: string;
}

type Scene = ComponentType<{ beat: number }>;

function Line({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div
      className={cn(
        'grid grid-cols-[14px_minmax(0,1fr)_auto_64px_14px] items-center gap-2 border-t px-2.5 py-2 first:border-t-0',
        className,
      )}
    >
      {children}
    </div>
  );
}

function Box({ on, at }: { on?: boolean; at?: string }) {
  return (
    <span
      data-at={at}
      className={cn('size-3 rounded-[4px] border border-muted-foreground', on && 'bg-foreground')}
    />
  );
}

function Pill({ children, tone = 'green' }: { children: ReactNode; tone?: 'green' | 'grey' }) {
  return (
    <span
      className={cn(
        'rounded-full px-1.5 py-px text-[10px] whitespace-nowrap',
        tone === 'green'
          ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
          : 'bg-muted text-muted-foreground',
      )}
    >
      {children}
    </span>
  );
}

function Key({ children, main, at }: { children: ReactNode; main?: boolean; at?: string }) {
  return (
    <span
      data-at={at}
      className={cn(
        'inline-flex items-center gap-1 rounded-md px-2 py-1 font-medium whitespace-nowrap',
        main ? 'bg-primary text-primary-foreground' : 'border bg-muted text-foreground',
      )}
    >
      {children}
    </span>
  );
}

const Mark = (chunks: ReactNode) => (
  <mark className="rounded-sm bg-emerald-100 px-0.5 text-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-300">
    {chunks}
  </mark>
);

function PromptLines({
  rows,
}: {
  rows: {
    text: string;
    score: number | null;
    state?: 'paused' | 'new';
    on?: boolean;
    id?: string;
  }[];
}) {
  const t = useTranslations('prompts');
  const tCommon = useTranslations('common');
  return (
    <div className="overflow-hidden rounded-lg border bg-card">
      <Line className="text-muted-foreground">
        <Box />
        <span>{tCommon('prompt')}</span>
        <span />
        <span className="truncate">{t('columns.labels.visibility')}</span>
        <span />
      </Line>
      {rows.map((row) => (
        <Line key={row.text}>
          <Box on={row.on} at={row.id && `${row.id}-box`} />
          <span className="truncate">{row.text}</span>
          <Pill tone={row.state === 'paused' ? 'grey' : 'green'}>
            {t(`status.${row.state ?? 'active'}`)}
          </Pill>
          {row.score === null ? (
            <span className="text-muted-foreground">–</span>
          ) : (
            <span className="flex items-center gap-1.5 tabular-nums">
              {row.score}
              <span className="h-1 flex-1 overflow-hidden rounded-full bg-muted">
                <span
                  className="block h-full rounded-full bg-amber-500"
                  style={{ width: `${row.score}%` }}
                />
              </span>
            </span>
          )}
          <span data-at={row.id && `${row.id}-menu`} className="text-center">
            …
          </span>
        </Line>
      ))}
    </div>
  );
}

function AnswerScene({ beat }: { beat: number }) {
  const tCommon = useTranslations('common');
  const t = useTranslations('guide.clip');
  const tPrompts = useTranslations('prompts');
  if (beat < 2) {
    return (
      <>
        <PromptLines
          rows={[
            { text: t('q1'), score: 62, id: 'first' },
            { text: t('q2'), score: 41 },
            { text: t('q3'), score: 35 },
          ]}
        />
        {beat === 1 && (
          <div className="absolute end-6 top-18 rounded-lg border bg-popover p-1 shadow-lg">
            <p data-at="see" className="rounded-md bg-muted px-2.5 py-1.5 font-medium">
              {tPrompts('positionsSheet.seeAnswers')}
            </p>
            <p className="px-2.5 py-1.5">{tPrompts('rowMenu.pause')}</p>
          </div>
        )}
      </>
    );
  }
  if (beat < 5) {
    const Arrow = beat > 2 ? ChevronDown : ChevronRight;
    return (
      <>
        <p className="truncate text-[13px] font-semibold">{t('q1')}</p>
        <p className="mt-1 text-muted-foreground">{tPrompts('detail.results.title')}</p>
        <div className="mt-1.5 rounded-lg border bg-card p-2">
          <p className="flex items-center gap-1.5" data-at="platform">
            <Arrow className="size-3.5 rtl:-scale-x-100" />
            <span className="font-semibold">ChatGPT</span>
            <span className="ms-auto tabular-nums">64</span>
          </p>
          {beat > 2 &&
            [1, 2].map((day) => (
              <div key={day}>
                <p className="mt-1.5 flex items-center gap-3 rounded-md bg-muted px-2 py-1.5">
                  <Day ago={day} />
                  <Eye className="ms-auto size-3.5" data-at={day === 1 ? 'eye' : undefined} />
                </p>
                {day === 1 && beat > 3 && (
                  <div className="px-1 pt-1.5">
                    <p className="line-clamp-2">{t.rich('answerStart', { mark: Mark })}</p>
                    <p className="mt-1.5">
                      <Key at="full">{tPrompts('detail.group.openFullPage')}</Key>
                    </p>
                  </div>
                )}
              </div>
            ))}
        </div>
        <p className="mt-1.5 flex items-center gap-1.5 rounded-lg border bg-card p-2">
          <ChevronRight className="size-3.5 rtl:-scale-x-100" />
          <span className="font-semibold">Gemini</span>
          <span className="ms-auto tabular-nums">51</span>
        </p>
      </>
    );
  }
  return (
    <div className="rounded-lg border bg-card p-3 leading-relaxed">
      <p className="truncate text-[13px] font-semibold">{t('q1')}</p>
      <p className="mb-1.5 text-muted-foreground">ChatGPT</p>
      <p>{t.rich('answerFull', { mark: Mark })}</p>
      <p className="mt-1">{t.rich('answerMore', { mark: Mark })}</p>
      <p className="mt-1.5 text-muted-foreground">{tCommon('sources')}</p>
      <p dir="ltr" className="rtl:text-end">
        brewline.example/beginners
      </p>
    </div>
  );
}

/** A day the clip shows, counted back from a fixed one: a clip needs no clock. */
function Day({ ago }: { ago: number }) {
  return <span className="tabular-nums">{`2026-12-${28 - ago}`}</span>;
}

function PauseScene({ beat }: { beat: number }) {
  const t = useTranslations('guide.clip');
  const tBar = useTranslations('prompts');
  const paused = beat > 2 ? 'paused' : undefined;
  return (
    <>
      <PromptLines
        rows={[
          { text: t('q1'), score: 62 },
          { text: t('q2'), score: 41, id: 'second', on: beat === 1 || beat === 2, state: paused },
          { text: t('q3'), score: 35, id: 'third', on: beat === 2, state: paused },
        ]}
      />
      {beat === 2 && (
        <div className="absolute inset-x-3 bottom-4 flex justify-center">
          <div className="flex max-w-full flex-wrap items-center gap-1.5 rounded-lg border bg-popover p-2 shadow-lg">
            <span className="font-semibold">{t('selected')}</span>
            <Key main at="pause">
              {tBar('bulkBar.pause')}
            </Key>
            <Key>{tBar('bulkBar.resume')}</Key>
            <Key>{tBar('frequency.bulkButton')}</Key>
          </div>
        </div>
      )}
    </>
  );
}

function OwnScene({ beat }: { beat: number }) {
  const t = useTranslations('guide.clip');
  const tPrompts = useTranslations('prompts');
  if (beat === 0) {
    return (
      <>
        <div className="mb-2 flex items-center justify-between">
          <span className="text-sm font-semibold">{tPrompts('header.view.tracked')}</span>
          <Key main at="add">
            <Plus className="size-3" />
            {tPrompts('header.addPrompt')}
          </Key>
        </div>
        <PromptLines
          rows={[
            { text: t('q1'), score: 62 },
            { text: t('q2'), score: 41 },
          ]}
        />
      </>
    );
  }
  if (beat === 5) {
    return (
      <>
        <PromptLines
          rows={[
            { text: t('q4'), score: null, state: 'new' },
            { text: t('q5'), score: null, state: 'new' },
            { text: t('q1'), score: 62 },
          ]}
        />
        <p className="mt-3 text-center text-muted-foreground">{t('startsItself')}</p>
      </>
    );
  }
  return (
    <div className="rounded-lg border bg-card p-3">
      <p className="text-[13px] font-semibold">{tPrompts('addDialog.title')}</p>
      <p className="my-2 flex gap-1.5">
        <Key main={beat === 1}>{tPrompts('addDialog.single')}</Key>
        <Key main={beat > 1} at="bulk">
          {tPrompts('addDialog.bulk')}
        </Key>
      </p>
      <div data-at="paste" className="h-16 rounded-md border p-2 leading-relaxed">
        {beat === 2 && <span className="text-muted-foreground">{t('paste')}</span>}
        {beat > 2 && (
          <>
            <p className="truncate">{t('q4')}</p>
            <p className="truncate">{t('q5')}</p>
            <p className="truncate">{t('q1')}</p>
          </>
        )}
      </div>
      <div className="mt-2 flex min-h-6 flex-wrap items-center gap-1.5">
        {beat > 2 && (
          <>
            <Pill>{`2 · ${tPrompts('bulkImport.status.valid')}`}</Pill>
            <Pill tone="grey">{`1 · ${tPrompts('bulkImport.status.duplicate')}`}</Pill>
            <span className="ms-auto">
              <Key main at="import">
                {tPrompts('bulkImport.import')}
              </Key>
            </span>
          </>
        )}
      </div>
    </div>
  );
}

const CLIPS: Record<GuideClipId, { beats: Beat[]; Scene: Scene }> = {
  answer: {
    Scene: AnswerScene,
    beats: [
      { ms: 1700, step: 1, at: 'first-menu' },
      { ms: 1600, step: 1, at: 'see' },
      { ms: 1800, step: 2, at: 'platform' },
      { ms: 1800, step: 3, at: 'eye' },
      { ms: 2300, step: 4, at: 'full' },
      { ms: 2800, step: 4 },
    ],
  },
  pause: {
    Scene: PauseScene,
    beats: [
      { ms: 1700, step: 2, at: 'second-box' },
      { ms: 1500, step: 2, at: 'third-box' },
      { ms: 2200, step: 2, at: 'pause' },
      { ms: 2600, step: 2 },
    ],
  },
  own: {
    Scene: OwnScene,
    beats: [
      { ms: 1700, step: 1, at: 'add' },
      { ms: 1600, step: 1, at: 'bulk' },
      { ms: 1700, step: 2, at: 'paste' },
      { ms: 1800, step: 3 },
      { ms: 1600, step: 4, at: 'import' },
      { ms: 2600, step: 4 },
    ],
  },
};

const total = (clip: GuideClipId) => CLIPS[clip].beats.reduce((sum, beat) => sum + beat.ms, 0);

/** How long a clip is, in whole seconds. */
export const clipSeconds = (clip: GuideClipId) => Math.round(total(clip) / 1000);

const wantsStill = () =>
  typeof window !== 'undefined' &&
  !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/**
 * One clip, playing over and over until it is paused; still at first for
 * someone who asked their computer for less motion. Its picture is hidden
 * from screen readers: the steps beside it say the same in words.
 */
export function GuideClip({
  clip,
  title,
  onStep,
}: {
  clip: GuideClipId;
  title: string;
  /** Which step it shows now, to light it in the list. */
  onStep: (step: number) => void;
}) {
  const t = useTranslations('guide.clip');
  const { beats, Scene } = CLIPS[clip];
  const [playing, setPlaying] = useState(() => !wantsStill());
  const [beat, setBeat] = useState(0);
  const [pressed, setPressed] = useState(false);
  const stage = useRef<HTMLDivElement>(null);
  const pointer = useRef<HTMLSpanElement>(null);
  const now = beats[beat];

  useEffect(() => onStep(now.step), [now.step, onStep]);

  // The pointer goes to the part of the scene it presses next.
  useLayoutEffect(() => {
    const target = now.at && stage.current?.querySelector(`[data-at="${now.at}"]`);
    if (!target || !stage.current || !pointer.current) return;
    const frame = stage.current.getBoundingClientRect();
    const box = target.getBoundingClientRect();
    const x = box.left - frame.left + box.width / 2;
    const y = box.top - frame.top + box.height / 2;
    pointer.current.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
  }, [beat, now.at]);

  useEffect(() => {
    if (!playing) return;
    const press = now.at ? setTimeout(() => setPressed(true), now.ms - 350) : undefined;
    const next = setTimeout(() => {
      setPressed(false);
      setBeat((b) => (b + 1) % beats.length);
    }, now.ms);
    return () => {
      clearTimeout(press);
      clearTimeout(next);
    };
  }, [playing, beat, now, beats.length]);

  const before = beats.slice(0, beat).reduce((sum, each) => sum + each.ms, 0);
  const share = ((before + (playing ? now.ms : 0)) / total(clip)) * 100;

  return (
    <div
      role="group"
      aria-label={t('label', { topic: title })}
      data-slot="guide-clip"
      className="overflow-hidden rounded-xl border bg-background"
    >
      <div
        ref={stage}
        aria-hidden
        className="relative h-66 overflow-hidden p-3 text-[11px] leading-normal select-none"
      >
        <Scene beat={beat} />
        <span
          ref={pointer}
          className={cn(
            'pointer-events-none absolute top-0 left-0', // rtl-ok: moved to a measured place on the screen
            'transition-transform duration-700 ease-in-out motion-reduce:transition-none',
          )}
          style={{ transform: 'translate(200px, 220px)' }}
        >
          <span
            className={cn(
              'absolute -top-3.5 -left-3.5 size-7', // rtl-ok: centred on the pointer's tip
              'rounded-full border-2 border-gold transition-[opacity,scale] duration-300',
              pressed ? 'scale-100 opacity-100' : 'scale-50 opacity-0',
            )}
          />
          <MousePointer2 className="size-4.5 fill-foreground stroke-background" />
        </span>
      </div>
      <div className="flex items-center gap-2.5 border-t bg-card px-2 py-1.5">
        <Button
          variant="ghost"
          size="sm"
          onClick={() => {
            setPressed(false);
            setPlaying((p) => !p);
          }}
        >
          {playing ? <Pause aria-hidden /> : <Play aria-hidden />}
          {playing ? t('pause') : t('play')}
        </Button>
        <span aria-hidden className="h-1 flex-1 overflow-hidden rounded-full bg-muted">
          <span
            className="block h-full rounded-full bg-gold"
            style={{
              width: `${share}%`,
              transition: playing && beat > 0 ? `width ${now.ms}ms linear` : 'none',
            }}
          />
        </span>
      </div>
    </div>
  );
}
