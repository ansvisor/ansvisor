import type { ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { ArrowUp, RotateCw } from 'lucide-react';
import { Box, Day, Key, Pill, type SceneProps } from '@/components/guide/guide-clip-parts';
import { cn } from '@/lib/utils';

/**
 * The scenes of the clips outside Prompts: Visibility, Chat, Action Center,
 * Content and Audit. Every button in them carries the name its own page uses.
 */

export function Card({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn('rounded-lg border bg-card p-2.5', className)}>{children}</div>;
}

export const Title = ({ children }: { children: ReactNode }) => (
  <p className="truncate text-[13px] font-semibold">{children}</p>
);

/** A message of the person's, on their side of the chat. */
export function Bubble({ children }: { children: ReactNode }) {
  return (
    <p className="ms-auto w-fit max-w-[85%] rounded-lg bg-[var(--chat-bubble)] px-2.5 py-1.5">
      {children}
    </p>
  );
}

function Move({ name, by }: { name: string; by: number }) {
  return (
    <p className="flex items-center gap-2 border-t py-1.5 first:border-t-0">
      <span className="min-w-0 flex-1 truncate">{name}</span>
      <span
        dir="ltr"
        className={cn(
          'font-medium tabular-nums',
          by < 0 ? 'text-red-600 dark:text-red-400' : 'text-emerald-600 dark:text-emerald-400',
        )}
      >
        {by > 0 ? `+${by}` : `−${-by}`}
      </span>
    </p>
  );
}

export function WhyScene({ beat }: SceneProps) {
  const tAll = useTranslations();
  const t = useTranslations('guide.clip');
  if (beat === 3) {
    return (
      <div className="space-y-2.5">
        <Bubble>{t('moveAsk')}</Bubble>
        <p className="leading-relaxed">{t('moveAnswer')}</p>
      </div>
    );
  }
  return (
    <>
      <div className="mb-2 flex items-center gap-1">
        <span className="me-auto text-sm font-semibold">{tAll('nav.insights')}</span>
        {(['7d', '30d', '90d'] as const).map((range) => (
          <Key
            key={range}
            main={beat > 0 && range === '7d'}
            at={range === '7d' ? 'week' : undefined}
          >
            {tAll(`dashboards.ranges.${range}`)}
          </Key>
        ))}
      </div>
      <Card>
        <p className="flex items-baseline gap-2">
          <span className="text-2xl font-semibold tabular-nums">58</span>
          {beat > 0 && <span className="text-red-600 dark:text-red-400">{t('moveDrop')}</span>}
        </p>
      </Card>
      {beat > 0 && (
        <Card className="mt-2">
          <p className="font-semibold">{tAll('insights.whyChanged.title')}</p>
          <Move name="ChatGPT" by={-3} />
          <Move name={t('q3')} by={-1.5} />
          <Move name="Gemini" by={0.5} />
          <p className="mt-1">
            <Key at="ask">{tAll('brandVisibility.askWhy')}</Key>
          </p>
        </Card>
      )}
    </>
  );
}

export function AskScene({ beat }: SceneProps) {
  const tAll = useTranslations();
  const t = useTranslations('guide.clip');
  if (beat < 2) {
    return (
      <div className="pt-14">
        <div data-at="box" className="rounded-xl border bg-card p-3">
          <p className="min-h-8 text-xs">
            {beat === 1 ? t('chatQ') : <span className="text-muted-foreground">|</span>}
          </p>
          <p className="flex justify-end">
            <span
              data-at="send"
              className={cn(
                'flex size-6 items-center justify-center rounded-full bg-primary text-primary-foreground',
                beat === 0 && 'opacity-40',
              )}
            >
              <ArrowUp className="size-3.5" />
            </span>
          </p>
        </div>
      </div>
    );
  }
  return (
    <div className="space-y-2.5">
      <Bubble>{t('chatQ')}</Bubble>
      <p className="leading-relaxed">{t('chatA', { prompt: t('q3') })}</p>
      {beat === 3 && (
        <Card>
          <p className="mb-2 font-semibold">{t('chatStep')}</p>
          <p className="flex flex-wrap gap-1.5">
            <Key main at="approve">
              {tAll('agentic.approvalCard.approve')}
            </Key>
            <Key>{tAll('agentic.approvalCard.edit')}</Key>
            <Key>{tAll('agentic.approvalCard.skip')}</Key>
          </p>
        </Card>
      )}
      {beat === 4 && (
        <p>
          <Pill>{t('chatDone')}</Pill>
        </p>
      )}
    </div>
  );
}

export function ActionScene({ beat }: SceneProps) {
  const tAll = useTranslations();
  const t = useTranslations('guide.clip');
  if (beat === 0) {
    return (
      <>
        <p className="mb-2 text-sm font-semibold">{tAll('nav.actions')}</p>
        <div className="rounded-lg border bg-card">
          {[
            { title: t('actionTitle'), score: 92 },
            { title: t('auditFix1'), score: 74 },
            { title: t('auditFix2'), score: 58 },
          ].map(({ title, score }, i) => (
            <p
              key={title}
              data-at={i === 0 ? 'row' : undefined}
              className="flex items-center gap-2 border-t px-2.5 py-2.5 first:border-t-0"
            >
              <span className="min-w-0 flex-1 truncate font-medium">{title}</span>
              <span className="tabular-nums">{score}</span>
            </p>
          ))}
        </div>
      </>
    );
  }
  if (beat === 4) {
    return (
      <Card className="mt-6 space-y-2.5">
        <Title>{tAll('actionCenter.wentLive.title')}</Title>
        <p className="w-fit rounded-md border px-2 py-1">
          <Day ago={0} />
        </p>
        <p className="flex justify-end">
          <Key main at="measure">
            {tAll('actionCenter.wentLive.start')}
          </Key>
        </p>
      </Card>
    );
  }
  const done = beat > 2;
  return (
    <Card>
      <div className="flex items-center gap-2">
        <div className="min-w-0 flex-1">
          <Title>{t('actionTitle')}</Title>
        </div>
        {beat === 5 && <Pill>{tAll('actionCenter.actionsPage.status.completed')}</Pill>}
      </div>
      {beat === 5 ? (
        <div className="mt-3 rounded-lg bg-emerald-50 p-2.5 text-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200">
          <p className="font-semibold">{tAll('actionCenter.proof.title')}</p>
          <p className="mt-0.5">{t('actionProof')}</p>
        </div>
      ) : (
        <>
          <p className="mt-2 font-semibold">
            {tAll('actionCenter.actionsPage.drawer.whatHappened')}
          </p>
          <p className="text-muted-foreground">{t('actionReason')}</p>
          <p className="mt-2.5 font-semibold">
            {tAll('actionCenter.actionsPage.drawer.tabs.tasks')}
          </p>
          <p className="mt-1.5 flex items-center gap-2">
            <Box on={beat > 1} />
            {t('actionTask1')}
          </p>
          <p className="mt-1.5 flex items-center gap-2">
            <Box on={done} at="task" />
            {t('actionTask2')}
          </p>
          {done && (
            <p className="mt-3 flex flex-wrap gap-1.5">
              <Key>{tAll('actionCenter.actionsPage.status.in_progress')}</Key>
              <Key main at="completed">
                {tAll('actionCenter.actionsPage.status.completed')}
              </Key>
            </p>
          )}
        </>
      )}
    </Card>
  );
}

export function DraftScene({ beat }: SceneProps) {
  const tAll = useTranslations();
  const t = useTranslations('guide.clip');
  if (beat < 2) {
    return (
      <>
        <p className="mb-2 text-sm font-semibold">{tAll('nav.contentOpportunities')}</p>
        <Card>
          <p className="flex items-center gap-2" data-at="idea">
            <span className="min-w-0 flex-1 truncate font-medium">{t('draftIdea')}</span>
            <span className="tabular-nums">84</span>
          </p>
          {beat === 1 && (
            <>
              <p className="mt-2 text-muted-foreground">{t('draftWhy')}</p>
              <p className="mt-2.5">
                <Key main at="editor">
                  {tAll('content.sendToEditor')}
                </Key>
              </p>
            </>
          )}
        </Card>
        <Card className="mt-2">
          <p className="flex items-center gap-2">
            <span className="min-w-0 flex-1 truncate font-medium">{t('q4')}</span>
            <span className="tabular-nums">71</span>
          </p>
        </Card>
      </>
    );
  }
  if (beat === 4) {
    return (
      <Card className="space-y-2">
        <div className="flex items-center gap-2">
          <div className="min-w-0 flex-1">
            <Title>{t('draftIdea')}</Title>
          </div>
          <Pill>{tAll('contentEditor.status.in_review')}</Pill>
        </div>
        <p className="leading-relaxed">{t('draftText')}</p>
        {['w-full', 'w-11/12', 'w-4/5', 'w-full', 'w-2/3'].map((width, i) => (
          <span key={i} className={cn('block h-1.5 rounded-full bg-muted', width)} />
        ))}
      </Card>
    );
  }
  const agent = beat === 3;
  return (
    <Card className="mt-4">
      <Title>{t('draftIdea')}</Title>
      <p className="mt-2.5 mb-1.5 font-semibold">{tAll('contentEditor.newContent.who.label')}</p>
      <p className="flex flex-wrap gap-1.5">
        <Key main={!agent}>{tAll('contentEditor.newContent.who.me.title')}</Key>
        <Key main={agent} at="agent">
          {tAll('contentEditor.newContent.who.agent.title')}
        </Key>
        <Key>{tAll('contentEditor.newContent.who.team.title')}</Key>
      </p>
      <p className="mt-4 flex justify-end">
        <Key main at="start">
          {tAll(`contentEditor.newContent.start.${agent ? 'startAgent' : 'openEditor'}`)}
        </Key>
      </p>
    </Card>
  );
}

export function AuditScene({ beat }: SceneProps) {
  const tAll = useTranslations();
  const t = useTranslations('guide.clip');
  const page = (
    <span dir="ltr" className="min-w-0 flex-1 truncate rtl:text-end">
      brewline.example/espresso
    </span>
  );
  if (beat === 0) {
    return (
      <>
        <p className="mb-2 text-sm font-semibold">{tAll('audit.title')}</p>
        <div className="flex items-center gap-2 rounded-lg border bg-card p-2">
          {page}
          <Key main at="run">
            {tAll('audit.runAudit')}
          </Key>
        </div>
      </>
    );
  }
  const again = beat === 4;
  return (
    <>
      <Card className="flex items-center gap-2.5">
        <span
          className={cn(
            'flex size-11 shrink-0 items-center justify-center rounded-full border-4 text-sm font-semibold tabular-nums',
            again ? 'border-emerald-500' : 'border-amber-500',
          )}
        >
          {again ? 71 : 54}
        </span>
        {page}
        {beat > 2 && (
          <Key at="rerun">
            <RotateCw className="size-3" />
          </Key>
        )}
      </Card>
      {beat > 1 && (
        <Card className="mt-2">
          <p className="font-semibold">{tAll('audit.aiRecommendations')}</p>
          {[t('auditFix1'), t('auditFix2')].map((fix) => (
            <p key={fix} className="mt-2 flex items-center gap-2">
              <Box on={beat > 2} />
              {fix}
            </p>
          ))}
        </Card>
      )}
    </>
  );
}
