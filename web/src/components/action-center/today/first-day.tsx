'use client';

import { useEffect, useId, useState, type FormEvent } from 'react';
import { usePlatformConfirm } from '@/components/prompts/platform-confirm';
import { useLocale, useTranslations } from 'next-intl';
import { useServerErrorText } from '@/hooks/use-server-error';
import { toast } from 'sonner';
import { ArrowRight, Hourglass, X } from 'lucide-react';
import { Link } from '@/i18n/navigation';
import { track } from '@/lib/analytics';
import { useUserRole } from '@/hooks/use-user-role';
import { addPromptToBrand, setPromptActive } from '@/lib/actions/prompt';
import { acceptSuggestion } from '@/lib/actions/prompt-suggestions';
import type { PlaybookView } from '@/lib/actions/playbooks';
import { hideCard } from '@/lib/actions/user-brand-state';
import { markPromptsChecked, type TodayFirstDay } from '@/lib/actions/today-first-day';
import { isCardHidden } from '@/lib/user-brand-state';
import { PROMPTS_CHECK_STEP } from '@/lib/action-center/first-day';
import { useFirstRun } from '@/hooks/use-first-run';
import { numberedSteps } from '@/lib/playbooks/board';
import { Button } from '@/components/ui/button';
import { ActionGroup, ActionRow, RowBadge } from '../action-rows';
import { DoneSteps } from '../playbook/done-steps';
import { ChooseRouteRow, PlaybookStepRows, openSetupSteps } from './next-steps';
import type { TodayLoad, TodayVisit } from './use-today';

const TRACKED_HREF = '/dashboard/prompts/tracked';

/** Guide › Recommended setup. */
const GUIDE_SETUP_HREF = '/dashboard/guide?area=setup';

/**
 * Today on a brand's first day, before its first run is stamped, in the
 * Actions card: the setup to do now, "Check the prompts we track for you"
 * first (Check unfolds them: remove any that don't fit, add one, Looks good;
 * "Worth tracking too" from the suggestions already stored), then the
 * playbook's open setup steps and, before a route is picked, picking one;
 * then a line that the first actions come with the first answers. The steps
 * done fold into the last line, which leads to the Guide's Recommended
 * setup. Removing, adding and tracking are for admins and managers, as on
 * Tracked Prompts.
 */
export function FirstDayView({
  brandId,
  visit,
  load,
  reload,
  playbook,
  onPlaybookChanged,
}: {
  brandId: string;
  visit: TodayVisit;
  load: TodayLoad<TodayFirstDay>;
  reload: () => void;
  /** The brand's playbook; null when it can't be read. */
  playbook: PlaybookView | null;
  onPlaybookChanged: () => void;
}) {
  const t = useTranslations('actionCenter.views');
  const { canManage } = useUserRole();
  const firstRun = useFirstRun();
  const { settle } = visit;
  const settled = load.status === 'loading' ? null : load.status;
  const count = load.status === 'ready' ? load.data.total : null;
  useEffect(() => {
    if (settled) settle('prompts', count);
  }, [settled, count, settle]);
  const [showDone, setShowDone] = useState(false);

  const data = load.status === 'ready' ? load.data : null;
  const steps = openSetupSteps(playbook);
  const done = playbook
    ? numberedSteps(playbook.phases).filter(
        ({ step }) => step.state === 'done' || step.state === 'skipped',
      )
    : [];
  return (
    <div className="space-y-4" data-first-day>
      <ActionGroup part="setup" title={t('groups.setup')} aside={t('groups.setupAside')}>
        <ul className="space-y-1.5">
          {data && <PromptsCheck brandId={brandId} visit={visit} data={data} reload={reload} />}
          {playbook && (
            <PlaybookStepRows
              brandId={brandId}
              playbook={playbook}
              steps={steps}
              badge={() => <ArrowRight className="size-3.5 rtl:rotate-180" aria-hidden="true" />}
              onChanged={onPlaybookChanged}
            />
          )}
          {playbook && !playbook.started && <ChooseRouteRow playbook={playbook} />}
        </ul>
      </ActionGroup>
      <ActionGroup part="next" title={t('groups.next')}>
        <ul>
          <ActionRow
            badge={
              <RowBadge>
                <Hourglass className="size-3.5" aria-hidden="true" />
              </RowBadge>
            }
            title={t('firstActions.title')}
            why={
              firstRun?.progress
                ? t('firstActions.progress', firstRun.progress)
                : t('firstActions.body')
            }
          />
        </ul>
      </ActionGroup>
      <DoneSteps
        count={done.length}
        shown={showDone}
        onShow={setShowDone}
        after={
          canManage ? (
            <Link
              href={GUIDE_SETUP_HREF}
              data-guide-setup
              className="underline underline-offset-2 hover:text-foreground"
            >
              {t('guideSetup')}
            </Link>
          ) : null
        }
      >
        {playbook && (
          <PlaybookStepRows
            brandId={brandId}
            playbook={playbook}
            steps={done}
            onChanged={onPlaybookChanged}
          />
        )}
      </DoneSteps>
    </div>
  );
}

/** "Check the prompts we track for you", until someone says Looks good. */
function PromptsCheck({
  brandId,
  visit,
  data,
  reload,
}: {
  brandId: string;
  visit: TodayVisit;
  data: TodayFirstDay;
  reload: () => void;
}) {
  const t = useTranslations('actionCenter.today.firstDay.check');
  const locale = useLocale();
  const tViews = useTranslations('actionCenter.views');
  const panelId = useId();
  const [open, setOpen] = useState(false);
  const serverError = useServerErrorText();
  const { canManage } = useUserRole();
  const [removed, setRemoved] = useState<string[]>([]);
  const [adding, setAdding] = useState(false);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const { askPlatforms } = usePlatformConfirm();
  const [done, setDone] = useState(false);

  const hiddenForMe = visit.state ? isCardHidden(visit.state.hidden, PROMPTS_CHECK_STEP) : false;
  if (done || hiddenForMe || data.checked) return null;
  const engines = data.engines.length ? data.engines : null;

  const remove = async (id: string) => {
    setRemoved((ids) => [...ids, id]);
    const result = await setPromptActive(id, false).catch(() => ({ error: 'failed' }));
    if (result && 'error' in result && result.error) {
      setRemoved((ids) => ids.filter((other) => other !== id));
      toast.error(t('removeFailed'));
      return;
    }
    track('today_prompt_removed');
  };

  const add = async (event: FormEvent) => {
    event.preventDefault();
    if (!text.trim()) return;
    // The platforms first (owner, 2026-12-23): nothing starts until picked.
    const picked = await askPlatforms(1);
    if (!picked) return;
    setBusy(true);
    const result = await addPromptToBrand(brandId, {
      text,
      platforms: picked.platforms,
      models: picked.models,
    }).catch((err: unknown) => ({ error: serverError(err, t('addFailed')) }));
    setBusy(false);
    if ('error' in result) {
      toast.error(serverError(result, result.error || t('addFailed')));
      return;
    }
    setText('');
    setAdding(false);
    reload();
  };

  const looksGood = async () => {
    setBusy(true);
    const kept = canManage
      ? await markPromptsChecked(brandId).catch(() => ({ ok: false }))
      : await hideCard(brandId, PROMPTS_CHECK_STEP, null);
    setBusy(false);
    if (!kept.ok) {
      toast.error(t('checkFailed'));
      return;
    }
    track('today_prompts_checked');
    setDone(true);
  };

  const prompts = data.prompts.filter((prompt) => !removed.includes(prompt.id));
  return (
    <ActionRow
      data-today-part="prompts"
      badge={<RowBadge>{data.total}</RowBadge>}
      title={t('title')}
      why={tViews('checkWhy')}
      buttons={
        <Button
          size="sm"
          aria-expanded={open}
          aria-controls={panelId}
          onClick={() => setOpen((was) => !was)}
        >
          {open ? tViews('verbs.close') : tViews('verbs.check')}
        </Button>
      }
    >
      {open && (
        <div id={panelId} className="space-y-3 border-t px-3 py-3">
          <p className="text-[13px] text-muted-foreground">
            {engines ? t('body', { engines: listOf(engines, locale) }) : t('bodyGeneric')}
          </p>
          <ul>
            {prompts.map((prompt) => (
              <li
                key={prompt.id}
                data-prompt-id={prompt.id}
                className="flex items-center gap-3 border-t py-2.5 text-sm"
              >
                <span className="min-w-0 flex-1 space-y-0.5">
                  <span className="block font-medium">{prompt.text}</span>
                  {(prompt.topic || prompt.demand) && (
                    <span className="block text-xs text-muted-foreground">
                      {[prompt.topic, prompt.demand ? t(`demand.${prompt.demand}`) : null]
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                  )}
                </span>
                {canManage && (
                  <button
                    type="button"
                    onClick={() => void remove(prompt.id)}
                    aria-label={t('remove')}
                    title={t('remove')}
                    className="rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                  >
                    <X className="h-4 w-4" />
                  </button>
                )}
              </li>
            ))}
          </ul>
          {adding && (
            <form onSubmit={add} className="flex gap-2">
              <label htmlFor="today-add-prompt" className="sr-only">
                {t('addLabel')}
              </label>
              <input
                id="today-add-prompt"
                value={text}
                onChange={(event) => setText(event.target.value)}
                placeholder={t('addPlaceholder')}
                className="h-9 min-w-0 flex-1 rounded-lg border bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
              <Button type="submit" size="sm" disabled={busy || !text.trim()}>
                {t('addSave')}
              </Button>
            </form>
          )}
          <div className="flex flex-wrap items-center gap-3 border-t pt-3">
            <Link
              href={TRACKED_HREF}
              className="text-sm text-muted-foreground underline underline-offset-2 hover:text-foreground"
            >
              {t('showAll', { count: data.total })}
            </Link>
            <span className="flex-1" />
            {canManage && !adding && (
              <Button variant="outline" size="sm" onClick={() => setAdding(true)}>
                {t('add')}
              </Button>
            )}
            <Button size="sm" disabled={busy} onClick={() => void looksGood()}>
              {t('looksGood')}
            </Button>
          </div>
          {data.suggestions.length > 0 && <WorthTracking data={data} reload={reload} />}
        </div>
      )}
    </ActionRow>
  );
}

/** "ChatGPT and Gemini". */
function listOf(items: string[], locale: string): string {
  return new Intl.ListFormat(locale, { type: 'conjunction' }).format(items);
}

/** "Worth tracking too": suggestions already stored for the brand, with the spots left. */
function WorthTracking({ data, reload }: { data: TodayFirstDay; reload: () => void }) {
  const t = useTranslations('actionCenter.today.firstDay.worth');
  const serverError = useServerErrorText();
  const { canManage } = useUserRole();
  const [busy, setBusy] = useState<string | null>(null);
  const { askPlatforms } = usePlatformConfirm();
  const track_ = async (id: string) => {
    const picked = await askPlatforms(1);
    if (!picked) return;
    setBusy(id);
    const result = await acceptSuggestion(id, picked).catch((err: unknown) => ({
      error: serverError(err, t('failed')),
    }));
    setBusy(null);
    if (result && 'error' in result && result.error) {
      toast.error(
        serverError(result, typeof result.error === 'string' ? result.error : t('failed')),
      );
      return;
    }
    reload();
  };
  return (
    <div data-today-part="worth" className="space-y-2 border-t pt-3">
      <div>
        <p className="text-sm font-medium">{t('title')}</p>
        <p className="text-[13px] text-muted-foreground">
          {data.spots ? t('spots', data.spots) : t('body')}
        </p>
      </div>
      <ul className="space-y-2.5 text-sm">
        {data.suggestions.map((suggestion) => (
          <li key={suggestion.id} className="flex items-center justify-between gap-3">
            <span>{suggestion.text}</span>
            {canManage && (
              <Button
                size="sm"
                variant="outline"
                disabled={busy !== null}
                onClick={() => void track_(suggestion.id)}
              >
                {t('track')}
              </Button>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
