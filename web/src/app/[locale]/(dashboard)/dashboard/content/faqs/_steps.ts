import type { FaqSetStatus } from '@/lib/content/faqs-client';

/** Content › FAQs' four steps; a published page's results are a view of their own. */
export const STEPS = ['pages', 'questions', 'answers', 'sent'] as const;
export const VIEWS = [...STEPS, 'result'] as const;
export type View = (typeof VIEWS)[number];

/** The sets each step holds, which its number counts. */
export const STEP_STATUSES: Record<'questions' | 'answers' | 'sent', readonly FaqSetStatus[]> = {
  questions: ['queued', 'measuring', 'review'],
  answers: ['approved', 'ready', 'sending'],
  sent: ['sent'],
};

/** Where a page's set is worked on. */
export function stepOf(status: FaqSetStatus): View {
  if (status === 'published') return 'result';
  if (STEP_STATUSES.answers.includes(status)) return 'answers';
  return status === 'sent' ? 'sent' : 'questions';
}

/** What each step is given. */
export interface StepProps {
  brandId: string;
  canManage: boolean;
  go: (view: View, setId?: string) => void;
  /** Something moved: the stepper's numbers and the month's allowance are read again. */
  onChange: () => void;
}
