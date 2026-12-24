'use client';

import { useCallback } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { useRouter } from '@/i18n/navigation';
import { useFailureToast } from '@/hooks/use-failure-toast';
import { useServerErrorText } from '@/hooks/use-server-error';
import {
  generateOpportunitiesOnDemand,
  getGenerationJobStatus,
  getOpportunity,
} from '@/lib/actions/content';
import { getContentDraft } from '@/lib/actions/content-drafts';
import { useRuleDescriber } from '@/lib/content/agent-write';
import { contentEditorPath } from '@/lib/content/drafts';
import { canWriteOpportunity } from '@/lib/content/opportunity-start';
import { pagePath } from '@/lib/content/overlap';
import { siteTypeOf } from '@/lib/content/page-types';
import { startWriteThis } from '@/lib/content/start-write-this';
import { waitForContentJob, waitForDraftWriting } from '@/lib/content-job';
import { useBrandStore } from '@/stores/use-brand-store';

/**
 * Writing one content suggestion for a topic, as Opportunities' Suggest
 * content does: Content's "+ New" for the topic (CONTENT-003), steered by an
 * idea when there is one, with its toasts while it writes and after (Open
 * takes you to it). Resolves to whether one was written, for the caller's
 * count of the month's content suggestions left; it never throws.
 *
 * With `draft`, the Overview's first moves' Create content: the suggestion
 * is then written as a page, as its Write this does (startWriteThis, with
 * the same gates on the server), and the toast follows the Content Agent
 * until the draft is ready; Open goes to the draft. When the draft can't
 * start, the toast says why and Open goes to the suggestion.
 */
export function useWriteTopicContent(brandId: string, { draft = false }: { draft?: boolean } = {}) {
  const t = useTranslations('insights.opportunities');
  const tDraft = useTranslations('insights.opportunities.draft');
  const tWrite = useTranslations('content.writeThis');
  const tStart = useTranslations('contentEditor.newContent.start');
  const serverError = useServerErrorText();
  const failureToast = useFailureToast();
  const router = useRouter();
  const describeRule = useRuleDescriber();
  const brand = useBrandStore((s) => s.brands.find((b) => b.id === brandId));

  return useCallback(
    async ({
      topicId,
      idea,
      description,
    }: {
      topicId: string | null;
      idea: string | null;
      /** What the toasts say it is about: the prompt's text, or the topic's name. */
      description: string;
    }): Promise<boolean> => {
      const toastId = toast.loading(t('writing'), { description });
      const open = (label: string, id: string) => ({
        label,
        onClick: () => router.push(`/dashboard/content?opportunity=${id}`),
      });
      const openDraft = (id: string) => ({
        label: t('openContent'),
        onClick: () => router.push(contentEditorPath(id)),
      });

      /** The suggestion written as a page; what went wrong leaves Open on the suggestion. */
      const writeDraft = async (opportunityId: string) => {
        toast.loading(tDraft('writing'), { id: toastId, description });
        const notStarted = (why: string) =>
          toast.error(tDraft('notStarted'), {
            id: toastId,
            description: why,
            duration: 10_000,
            action: open(tDraft('openSuggestion'), opportunityId),
          });
        const opportunity = await getOpportunity(opportunityId).catch(() => null);
        if (!opportunity) return notStarted(tStart('failed'));
        // Earned content lives on other sites: there is no page of yours to draft.
        if (!canWriteOpportunity(opportunity)) return notStarted(tDraft('notOwned'));
        const outcome = await startWriteThis({
          opportunity,
          siteType: siteTypeOf(brand ?? {}),
          language: brand?.language,
          describeRule,
        });
        if (outcome.kind === 'draftFailed') {
          return notStarted(serverError(outcome.error, tStart('failed')));
        }
        if (outcome.kind === 'agentFailed') {
          return notStarted(tStart(`agentErrors.${outcome.error}`));
        }
        const { draftId, unread, partial } = outcome;
        // A long page: only its start is in the draft.
        if (partial) {
          toast.warning(tWrite('pagePartial', { page: pagePath(partial) }), { duration: 12_000 });
        }
        // The page couldn't be read: the agent writes a new version, and says why.
        if (unread) {
          toast.info(tWrite('pageUnread', { page: pagePath(unread.url), why: unread.reason }), {
            duration: 12_000,
          });
        }
        const done = await waitForDraftWriting(draftId, {
          getState: async (id) => {
            const read = await getContentDraft(id);
            return read ? read.agentState : undefined;
          },
        });
        if (done === 'ready') {
          toast.success(tDraft('ready'), {
            id: toastId,
            description,
            duration: 10_000,
            action: openDraft(draftId),
          });
        } else if (done === 'failed') {
          toast.error(tDraft('failed'), {
            id: toastId,
            description: tDraft('failedWhy'),
            duration: 10_000,
            action: openDraft(draftId),
          });
        } else {
          toast.info(tDraft('stillWriting'), {
            id: toastId,
            description: tDraft('stillWritingWhy'),
            duration: 10_000,
            action: openDraft(draftId),
          });
        }
      };
      try {
        const started = await generateOpportunitiesOnDemand({
          brandId,
          count: 1,
          topicId,
          idea,
          idempotencyKey: crypto.randomUUID(),
        });
        if (!started.ok) {
          if (started.quotaExhausted) toast.error(t('contentLimit'), { id: toastId, description });
          else failureToast(started.failure, { id: toastId, description });
          return false;
        }
        const outcome = await waitForContentJob(started.jobId, {
          getStatus: getGenerationJobStatus,
        });
        if (outcome.kind === 'completed') {
          const createdId = outcome.result.opportunityIds?.[0];
          if (createdId && draft) {
            await writeDraft(createdId);
            return true;
          }
          if (createdId) {
            toast.success(t('written'), {
              id: toastId,
              description,
              duration: 10_000,
              action: open(t('openContent'), createdId),
            });
            return true;
          }
          if (outcome.result.limited) {
            toast.error(t('contentLimit'), { id: toastId, description });
          } else {
            toast.info(t('notWritten'), { id: toastId, description: t('notWrittenWhy') });
          }
        } else if (outcome.kind === 'failed') {
          toast.error(t('writeFailed'), { id: toastId, description });
        } else {
          toast.info(t('stillWriting'), { id: toastId, description: t('stillWritingWhy') });
        }
      } catch (err) {
        // Nothing may be left spinning, whatever went wrong on the way.
        toast.error(serverError(err, t('writeFailed')), { id: toastId, description });
      }
      return false;
    },
    [
      brandId,
      draft,
      brand,
      t,
      tDraft,
      tWrite,
      tStart,
      serverError,
      failureToast,
      router,
      describeRule,
    ],
  );
}
