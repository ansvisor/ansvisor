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
import { Drawn } from '@/components/guide/guide-clip-kit';
import { DRAWN_CLIPS, type DrawnBeat } from '@/components/guide/guide-clips';
import {
  Day,
  Key,
  Mark,
  Pill,
  PromptLines,
  type SceneProps,
} from '@/components/guide/guide-clip-parts';
import {
  ActionScene,
  AskScene,
  AuditScene,
  DraftScene,
  WhyScene,
} from '@/components/guide/guide-clip-scenes';
import { Button } from '@/components/ui/button';
import { GUIDE_PLACES } from '@/lib/guide';
import { GUIDE_TOPICS, topicsOf } from '@/lib/guide-topics';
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

type Scene = ComponentType<SceneProps>;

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

interface Clip {
  beats: Beat[];
  Scene: Scene;
  /** The beat its still shows; the third when not given. */
  still?: number;
}

/** The clips with a scene of their own, by topic. */
const SCENES: Record<string, Clip> = {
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
  why: {
    Scene: WhyScene,
    beats: [
      { ms: 1700, step: 1, at: 'week' },
      { ms: 3000, step: 2 },
      { ms: 1700, step: 3, at: 'ask' },
      { ms: 3600, step: 3 },
    ],
  },
  chatAsk: {
    Scene: AskScene,
    beats: [
      { ms: 1500, step: 1, at: 'box' },
      { ms: 1900, step: 1, at: 'send' },
      { ms: 2800, step: 2 },
      { ms: 2300, step: 3, at: 'approve' },
      { ms: 2400, step: 3 },
    ],
  },
  actionDo: {
    Scene: ActionScene,
    beats: [
      { ms: 1700, step: 1, at: 'row' },
      { ms: 2300, step: 1 },
      { ms: 1900, step: 2, at: 'task' },
      { ms: 1800, step: 3, at: 'completed' },
      { ms: 2000, step: 4, at: 'measure' },
      { ms: 2800, step: 4 },
    ],
  },
  draftStart: {
    Scene: DraftScene,
    beats: [
      { ms: 1800, step: 1, at: 'idea' },
      { ms: 2300, step: 2, at: 'editor' },
      { ms: 1700, step: 3, at: 'agent' },
      { ms: 1700, step: 4, at: 'start' },
      { ms: 2800, step: 4 },
    ],
  },
  auditRun: {
    Scene: AuditScene,
    beats: [
      { ms: 1800, step: 1, at: 'run' },
      { ms: 2200, step: 2 },
      { ms: 2800, step: 3 },
      { ms: 1700, step: 4, at: 'rerun' },
      { ms: 2600, step: 4 },
    ],
  },
};

/** Each topic's page, by the tab it is under. */
const PLACES = new Map(
  topicsOf(Object.keys(GUIDE_TOPICS)).map(({ rowId, topic }) => [topic.id, GUIDE_PLACES[rowId]]),
);

/** A clip from its list of beats (guide-clips.ts): a press takes less time than something to read. */
function drawn(id: string, list: readonly DrawnBeat[]): Clip {
  const place = PLACES.get(id)!;
  const pressed = (blocks: unknown) => /"[!~_]*\*/.test(JSON.stringify(blocks));
  // The still is the beat with the most on it.
  const sizes = list.map(({ blocks }) => JSON.stringify(blocks).length);
  return {
    still: sizes.indexOf(Math.max(...sizes)),
    beats: list.map(({ step, blocks }, i) => {
      const press = pressed(blocks);
      const ms = i === list.length - 1 ? 2800 : press ? 1900 : 2400;
      return { ms, step, ...(press && { at: 'press' }) };
    }),
    Scene: ({ beat }) => <Drawn blocks={list[beat].blocks} place={place} />,
  };
}

/** Every topic's clip. */
export const CLIPS: Readonly<Record<string, Clip>> = {
  ...Object.fromEntries(Object.entries(DRAWN_CLIPS).map(([id, list]) => [id, drawn(id, list)])),
  ...SCENES,
};

const total = (clip: Clip) => clip.beats.reduce((sum, beat) => sum + beat.ms, 0);

/** How long a topic's clip is, in whole seconds. */
export const clipSeconds = (topic: string) => Math.round(total(CLIPS[topic]) / 1000);

const wantsStill = () =>
  typeof window !== 'undefined' &&
  !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** The size every scene is drawn for; a stage shows it larger or smaller to fit. */
const WIDTH = 416;
const HEIGHT = 264;

/** Fits a scene to the width it is given. */
function useFit() {
  const frame = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  useLayoutEffect(() => {
    const el = frame.current;
    if (!el) return;
    const fit = () => el.clientWidth && setScale(el.clientWidth / WIDTH);
    fit();
    if (typeof ResizeObserver === 'undefined') return;
    const watch = new ResizeObserver(fit);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  return { frame, scale };
}

const STAGE = 'absolute start-0 top-0 p-3 text-[11px] leading-normal select-none';
const stageStyle = (scale: number) => ({
  width: WIDTH,
  height: HEIGHT,
  transform: `scale(${scale})`,
});

/** One still of a topic's clip, small, for the topic's card. */
export function GuideClipStill({ topic }: { topic: string }) {
  const { beats, Scene, still = Math.min(2, beats.length - 1) } = CLIPS[topic];
  const { frame, scale } = useFit();
  return (
    <div
      ref={frame}
      aria-hidden
      className="relative aspect-[416/240] overflow-hidden border-b bg-background"
    >
      <div
        className={cn(STAGE, 'origin-top-left rtl:origin-top-right')} // rtl-ok: from the side it starts on
        style={stageStyle(scale)}
      >
        <Scene beat={still} />
      </div>
    </div>
  );
}

/**
 * One clip, playing over and over until it is paused; still at first for
 * someone who asked their computer for less motion. Its picture is hidden
 * from screen readers: the steps beside it say the same in words. Under it is
 * the step it shows now.
 */
export function GuideClip({
  topic,
  title,
  step,
  onStep,
}: {
  topic: string;
  title: string;
  /** What the step it shows now says. */
  step: (n: number) => ReactNode;
  /** Which step it shows now, to light it in the list. */
  onStep: (step: number) => void;
}) {
  const t = useTranslations('guide.clip');
  const clip = CLIPS[topic];
  const { beats, Scene } = clip;
  const { frame, scale } = useFit();
  const [playing, setPlaying] = useState(() => !wantsStill());
  const [beat, setBeat] = useState(0);
  const [pressed, setPressed] = useState(false);
  const stage = useRef<HTMLDivElement>(null);
  const pointer = useRef<HTMLSpanElement>(null);
  const now = beats[beat];

  useEffect(() => onStep(now.step), [now.step, onStep]);

  // The pointer goes to the part of the scene it presses next, or out of the way.
  useLayoutEffect(() => {
    if (!stage.current || !pointer.current) return;
    const target = now.at && stage.current.querySelector(`[data-at="${now.at}"]`);
    const box = stage.current.getBoundingClientRect();
    const part = target && target.getBoundingClientRect();
    const x = part ? (part.left - box.left + part.width / 2) / scale : WIDTH - 36;
    const y = part ? (part.top - box.top + part.height / 2) / scale : HEIGHT - 30;
    pointer.current.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
  }, [beat, now.at, scale]);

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
      <div ref={frame} aria-hidden className="relative aspect-[416/264] overflow-hidden">
        <div
          ref={stage}
          className={cn(STAGE, 'origin-top-left rtl:origin-top-right')} // rtl-ok: from the side it starts on
          style={stageStyle(scale)}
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
      </div>
      <div className="flex min-h-16 items-center gap-3 border-t bg-card px-3 py-2">
        <span
          aria-hidden
          className="flex size-6 shrink-0 items-center justify-center rounded-full bg-gold text-xs font-medium text-[#1c1a17] tabular-nums"
        >
          {now.step}
        </span>
        <p aria-hidden className="line-clamp-2 min-w-0 flex-1 text-sm">
          {step(now.step)}
        </p>
        <span
          aria-hidden
          className="hidden h-1 w-20 shrink-0 overflow-hidden rounded-full bg-muted @xl:block"
        >
          <span
            className="block h-full rounded-full bg-gold"
            style={{
              width: `${share}%`,
              transition: playing && beat > 0 ? `width ${now.ms}ms linear` : 'none',
            }}
          />
        </span>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={playing ? t('pause') : t('play')}
          title={playing ? t('pause') : t('play')}
          onClick={() => {
            setPressed(false);
            setPlaying((p) => !p);
          }}
        >
          {playing ? <Pause aria-hidden /> : <Play aria-hidden />}
        </Button>
      </div>
    </div>
  );
}
