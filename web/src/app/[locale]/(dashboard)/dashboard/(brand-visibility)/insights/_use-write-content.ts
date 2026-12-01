'use client';

import { useCallback } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { useRouter } from '@/i18n/navigation';
import { useFailureToast } from '@/hooks/use-failure-toast';
import { useServerErrorText } from '@/hooks/use-server-error';
import { generateOpportunitiesOnDemand, getGenerationJobStatus } from '@/lib/actions/content';
import { waitForContentJob } from '@/lib/content-job';

/**
 * Writing one content suggestion for a topic, as Opportunities' Suggest
 * content does: Content's "+ New" for the topic (CONTENT-003), steered by an
 * idea when there is one, with its toasts while it writes and after (Open
 * takes you to it). Also the Overview's first moves' Create content. Resolves
 * to whether one was written, for the caller's count of the month's content
 * suggestions left; it never throws.
 */
export function useWriteTopicContent(brandId: string) {
  const t = useTranslations('insights.opportunities');
  const serverError = useServerErrorText();
  const failureToast = useFailureToast();
  const router = useRouter();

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
    [brandId, t, serverError, failureToast, router],
  );
}
