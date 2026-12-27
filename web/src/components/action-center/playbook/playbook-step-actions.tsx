'use client';

import { usePlatformConfirm } from '@/components/prompts/platform-confirm';
import { createContext, useContext, useEffect, useState } from 'react';
import { Loader2, Plus, UserRound } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useUpgradeGate } from '@/components/providers/upgrade-gate';
import { SuggestCompetitorsDialog } from '@/components/competitors/suggest-competitors-dialog';
import { NewContentDialog } from '@/components/content/new-content-dialog';
import { IntegrationsTab } from '@/components/integrations/brand-google-integrations';
import { HubspotCard } from '@/components/settings/hubspot-card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useWaitingForSpotToast } from '@/components/prompts/waiting-for-spot';
import { useServerErrorText } from '@/hooks/use-server-error';
import { useBrandStore } from '@/stores/use-brand-store';
import { assignPlaybookStep } from '@/lib/actions/playbooks';
import { getPromptSuggestions, trackSuggestions } from '@/lib/actions/prompt-suggestions';
import { addCompetitors, getCompetitors, getMergedCompetitors } from '@/lib/actions/competitor';
import type { TeamMember } from '@/lib/actions/team';
import type { SuggestedCompetitor } from '@/lib/ai-brand-setup';
import { memberLabel } from '@/lib/action-center/display';
import type { PlaybookStep } from '@/lib/playbooks/state';
import type { StepAction } from '@/lib/playbooks/definitions';
import type { SiteType } from '@/lib/content/page-types';
import type { Competitor } from '@/types';

/** What a step's own buttons work with: the brand, its people, who may change it, and a reload. */
export interface PlaybookActionsValue {
  brandId: string;
  /** The brand's site type: the Editor's page types are its. */
  siteType: SiteType;
  /** The people who can see the brand (listBrandMembers): who a step can go to. */
  members: TeamMember[];
  /** Admins and managers: they assign, add prompts and add competitors. */
  canManage: boolean;
  /** The brand's data changed: read the playbook again, so the step ticks or moves on. */
  onChanged: () => void;
}

export const PlaybookActionsContext = createContext<PlaybookActionsValue | null>(null);

/** One trackSuggestions call takes at most this many (its own limit). */
const TRACK_BATCH = 25;

const chip = 'h-7 max-w-[220px]';

/**
 * A step button's label: the full one, or on a narrow board card only its
 * verb (`actionsShort`), the full one kept as its tooltip. Counts never go in
 * a button: the card says them.
 */
export function useActionLabel(short: boolean) {
  const t = useTranslations('playbooks');
  return (label: string) => ({
    text:
      short && t.has(`actionsShort.${label}`) ? t(`actionsShort.${label}`) : t(`actions.${label}`),
    title: t(`actions.${label}`),
  });
}

/**
 * The brand's open prompt suggestions, read once per brand and shared by the
 * step's Add button and the line that says how many there are; adding some
 * updates both.
 */
const suggestionIds = new Map<string, string[] | null>();
const suggestionReads = new Map<string, Promise<void>>();
const suggestionListeners = new Map<string, Set<() => void>>();

function setSuggestionIds(brandId: string, ids: string[]) {
  suggestionIds.set(brandId, ids);
  suggestionListeners.get(brandId)?.forEach((listen) => listen());
}

export function usePromptSuggestionIds(
  brandId: string | null,
): [string[] | null, (ids: string[]) => void] {
  const [, rerender] = useState(0);
  useEffect(() => {
    if (!brandId) return;
    const listen = () => rerender((n) => n + 1);
    const listeners = suggestionListeners.get(brandId) ?? new Set();
    listeners.add(listen);
    suggestionListeners.set(brandId, listeners);
    if (!suggestionReads.has(brandId)) {
      suggestionReads.set(
        brandId,
        getPromptSuggestions(brandId)
          .then((read) =>
            // Rows locked at the plan's limit (#3810) stay out of Track all.
            setSuggestionIds(
              brandId,
              read.ok ? read.suggestions.filter((s) => !s.locked).map((s) => s.id) : [],
            ),
          )
          .catch(() => setSuggestionIds(brandId, [])),
      );
    }
    return () => {
      listeners.delete(listen);
      // The page left: read them afresh next time, as the Suggestions tab may have changed them.
      if (listeners.size === 0) {
        suggestionReads.delete(brandId);
        suggestionIds.delete(brandId);
      }
    };
  }, [brandId]);
  const ids = brandId ? (suggestionIds.get(brandId) ?? null) : null;
  return [ids, (next) => brandId && setSuggestionIds(brandId, next)];
}

/** Forget the read suggestions (tests, and a brand's data read again). */
export function resetPromptSuggestionIds() {
  suggestionIds.clear();
  suggestionReads.clear();
}

/** "98 prompt suggestions ready": the count the Add button no longer carries. */
export function PromptSuggestionsNote({ className }: { className?: string }) {
  const t = useTranslations('playbooks.page');
  const ctx = useContext(PlaybookActionsContext);
  const [ids] = usePromptSuggestionIds(ctx?.canManage ? ctx.brandId : null);
  if (!ids || ids.length === 0) return null;
  return (
    <span className={className} data-suggestions={ids.length}>
      {t('promptSuggestionsReady', { count: ids.length })}
    </span>
  );
}

/**
 * Who does the step, picked in place (the Action Center's assignee picker):
 * admins and managers give it to a person who can see the brand, or take it
 * back. The person sees it as theirs on the step.
 */
export function StepAssignPicker({ step }: { step: PlaybookStep }) {
  const t = useTranslations('playbooks.page');
  const tShort = useTranslations('playbooks.actionsShort');
  const tActions = useTranslations('readOnly.actions');
  const ctx = useContext(PlaybookActionsContext);
  const { guard } = useUpgradeGate();
  const [saving, setSaving] = useState(false);
  if (!ctx?.canManage) return null;
  const { brandId, members, onChanged } = ctx;

  const assign = async (assigneeId: string | null) => {
    setSaving(true);
    try {
      const result = await assignPlaybookStep(brandId, step.key, assigneeId);
      if (!result.ok) {
        toast.error(t('assignFailed'));
        return;
      }
      const member = members.find((m) => m.userId === assigneeId);
      toast.success(member ? t('assignedTo', { name: memberLabel(member) }) : t('unassignDone'));
      onChanged();
    } catch (err) {
      console.error('[playbook] could not assign the step:', err);
      toast.error(t('assignFailed'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Select
      value={step.assigneeId ?? 'unassigned'}
      disabled={saving}
      onValueChange={guard(
        (value: string | null) => {
          const assigneeId = !value || value === 'unassigned' ? null : value;
          if (assigneeId === step.assigneeId) return;
          void assign(assigneeId);
        },
        { action: tActions('assignActions') },
      )}
      items={[
        { value: 'unassigned', label: tShort('assign') },
        ...members.map((member) => ({ value: member.userId, label: memberLabel(member) })),
      ]}
    >
      <SelectTrigger
        size="sm"
        aria-label={t('assigneeLabel')}
        title={t('assigneeLabel')}
        className={chip}
        data-action="assign"
      >
        <UserRound aria-hidden className="size-3.5 text-muted-foreground" />
        <SelectValue placeholder={tShort('assign')} />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="unassigned">{t('unassigned')}</SelectItem>
        {members.map((member) => (
          <SelectItem key={member.userId} value={member.userId}>
            {memberLabel(member)}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/** The step's person, named for everyone (managers see it on the picker). */
export function useAssigneeName(step: PlaybookStep): string | null {
  const ctx = useContext(PlaybookActionsContext);
  if (!step.assigneeId || !ctx) return null;
  const member = ctx.members.find((m) => m.userId === step.assigneeId);
  return member ? memberLabel(member) : null;
}

/**
 * The brand's open prompt suggestions, tracked at once from the step (the
 * Suggestions tab's Add all): the button says how many. Each passes the
 * plan's check, so a full plan saves the rest waiting for a spot, as the
 * tab does. With none to add (or none written yet) the step keeps its link
 * to the Suggestions tab: `fallback`.
 */
export function AddPromptsButton({
  primary,
  fallback,
  short = false,
}: {
  primary: boolean;
  fallback: React.ReactNode;
  short?: boolean;
}) {
  const t = useTranslations('playbooks');
  const tActions = useTranslations('readOnly.actions');
  const ctx = useContext(PlaybookActionsContext);
  const { guard } = useUpgradeGate();
  const serverError = useServerErrorText();
  const waitingToast = useWaitingForSpotToast();
  const [adding, setAdding] = useState(false);
  const brandId = ctx?.canManage ? ctx.brandId : null;
  const [ids, setIds] = usePromptSuggestionIds(brandId);
  const { askPlatforms } = usePlatformConfirm();
  const label = useActionLabel(short)('add_prompts');

  if (!ctx || !brandId || !ids || ids.length === 0) return <>{fallback}</>;

  const addAll = async () => {
    // The platforms first (owner, 2026-12-23): nothing starts until picked.
    const engines = await askPlatforms(ids.length);
    if (!engines) return;
    setAdding(true);
    let added = 0;
    let waiting = 0;
    const handled: string[] = [];
    let failure: { error: string; code?: string } | null = null;
    try {
      for (let i = 0; i < ids.length && !failure; i += TRACK_BATCH) {
        const result = await trackSuggestions(ids.slice(i, i + TRACK_BATCH), engines);
        added += result.trackedIds.length;
        waiting += result.waitingIds?.length ?? 0;
        handled.push(...result.trackedIds, ...result.skippedIds);
        if (result.error) failure = { error: result.error, code: result.code };
      }
    } catch (err) {
      console.error('[playbook] could not add the suggestions:', err);
      failure = { error: t('page.promptsAddFailed') };
    }
    const gone = new Set(handled);
    setIds(ids.filter((id) => !gone.has(id)));
    if (!waitingToast('playbook', added - waiting, waiting) && added > 0) {
      toast.success(t('page.promptsAdded', { count: added }));
    }
    if (failure) toast.error(serverError(failure, t('page.promptsAddFailed')));
    else if (added === 0) toast.info(t('page.promptsNoneLeft'));
    if (added > 0) ctx.onChanged();
    setAdding(false);
  };

  return (
    <Button
      variant={primary ? 'default' : 'outline'}
      size="sm"
      className="max-w-full"
      disabled={adding}
      onClick={guard(() => void addAll(), { action: tActions('addPrompts') })}
      data-action="add_prompts"
      data-count={ids.length}
      title={t('actions.add_prompts_count', { count: ids.length })}
    >
      {adding ? <Loader2 className="animate-spin" /> : <Plus />}
      <span className="truncate">{label.text}</span>
    </Button>
  );
}

/**
 * Competitors suggested for the brand, picked and added from the step (the
 * Competitors page's Suggest dialog); the ones it has, merged ones too,
 * aren't suggested again. Anyone but an admin or a manager keeps the link.
 */
export function AddCompetitorsButton({
  primary,
  fallback,
  short = false,
}: {
  primary: boolean;
  fallback: React.ReactNode;
  short?: boolean;
}) {
  const tActions = useTranslations('readOnly.actions');
  const ctx = useContext(PlaybookActionsContext);
  const { guard } = useUpgradeGate();
  const brand = useBrandStore((s) => s.brands.find((b) => b.id === ctx?.brandId));
  const [open, setOpen] = useState(false);
  const [existing, setExisting] = useState<Competitor[]>([]);
  const label = useActionLabel(short)('add_competitors');

  if (!ctx?.canManage || !brand) return <>{fallback}</>;
  const { brandId, onChanged } = ctx;

  const openDialog = async () => {
    try {
      const [competitors, merged] = await Promise.all([
        getCompetitors(brandId),
        getMergedCompetitors(brandId),
      ]);
      setExisting([
        ...competitors,
        ...merged.map((m) => ({
          id: m.id,
          brandId,
          name: m.name,
          domain: m.domain,
          type: m.type,
        })),
      ]);
    } catch (err) {
      // The dialog still filters nothing out; addCompetitors skips the ones the brand has.
      console.error('[playbook] could not read the competitors:', err);
    }
    setOpen(true);
  };

  const addSelected = async (picked: SuggestedCompetitor[]) => {
    const result = await addCompetitors(
      brandId,
      picked.map((c) => ({ name: c.name, domain: c.domain })),
    );
    if (!result.ok) return { added: 0, failed: picked.length };
    const failed = result.skipped.filter((s) => s.reason === 'failed').length;
    if (result.added.length > 0) onChanged();
    return { added: result.added.length, failed };
  };

  return (
    <>
      <Button
        variant={primary ? 'default' : 'outline'}
        size="sm"
        className="max-w-full"
        onClick={guard(() => void openDialog(), { action: tActions('addCompetitors') })}
        data-action="add_competitors"
        title={label.title}
      >
        <span className="truncate">{label.text}</span>
      </Button>
      <SuggestCompetitorsDialog
        open={open}
        onOpenChange={setOpen}
        brand={brand}
        existingCompetitors={existing}
        onAddSelected={addSelected}
      />
    </>
  );
}

/**
 * Connect Google (Search Console and Analytics) or HubSpot from the step: the
 * brand settings' Google cards, or Settings' HubSpot card, in a window over
 * the playbook, sign-in, property and plan included. Closing it reads the
 * playbook again, so a connection made ticks the step. Anyone but an admin
 * or a manager keeps the link.
 */
export function ConnectButton({
  action,
  fallback,
  short = false,
}: {
  action: Extract<StepAction, { kind: 'connect' }>;
  fallback: React.ReactNode;
  short?: boolean;
}) {
  const t = useTranslations('playbooks');
  const label = useActionLabel(short)(action.label);
  const ctx = useContext(PlaybookActionsContext);
  const brand = useBrandStore((s) => s.brands.find((b) => b.id === ctx?.brandId));
  const [open, setOpen] = useState(false);
  if (!ctx?.canManage || !brand) return <>{fallback}</>;

  const change = (next: boolean) => {
    setOpen(next);
    if (!next) ctx.onChanged();
  };
  return (
    <>
      <Button
        variant={action.primary ? 'default' : 'outline'}
        size="sm"
        className="max-w-full"
        onClick={() => setOpen(true)}
        data-action={action.label}
        title={label.title}
      >
        <span className="truncate">{label.text}</span>
      </Button>
      <Dialog open={open} onOpenChange={change}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{t(`actions.${action.label}`)}</DialogTitle>
            <DialogDescription>{t('page.connectAbout')}</DialogDescription>
          </DialogHeader>
          {action.provider === 'google' ? <IntegrationsTab brand={brand} /> : <HubspotCard />}
        </DialogContent>
      </Dialog>
    </>
  );
}

/**
 * Start the step's page in the Content Editor: New content opens over the
 * playbook on the step's way in (write a new page, or optimize one) and its
 * page type, then Open editor goes to the draft, its brief ready.
 */
export function EditorButton({
  action,
  fallback,
  onOpen,
  short = false,
}: {
  action: Extract<StepAction, { kind: 'editor' }>;
  fallback: React.ReactNode;
  onOpen: () => void;
  short?: boolean;
}) {
  const label = useActionLabel(short)(action.label);
  const ctx = useContext(PlaybookActionsContext);
  const [open, setOpen] = useState(false);
  if (!ctx) return <>{fallback}</>;
  return (
    <>
      <Button
        variant={action.primary ? 'default' : 'outline'}
        size="sm"
        className="max-w-full"
        onClick={() => {
          onOpen();
          setOpen(true);
        }}
        data-action={action.label}
        title={label.title}
      >
        <span className="truncate">{label.text}</span>
      </Button>
      <NewContentDialog
        open={open}
        onOpenChange={setOpen}
        brandId={ctx.brandId}
        siteType={ctx.siteType}
        onSent={ctx.onChanged}
        preset={
          open
            ? {
                kind: 'start',
                method: action.method,
                ...(action.pageType ? { pageType: action.pageType } : {}),
              }
            : null
        }
      />
    </>
  );
}
