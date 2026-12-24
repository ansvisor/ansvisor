'use client';

import { FirstRunEmptyState } from '@/components/first-run/first-run-empty-state';
import { useAnswersArriving } from './shell-context';

/**
 * In a Visibility tab with nothing to show while a run brings answers in
 * (the brand's first, Track now, Run All, the daily run): "Your first
 * answers are arriving (16 of 300) · ~6 min", or "New answers are
 * arriving", in place of "No data" or zeros with no word on why. Nothing
 * while no run goes on.
 */
export function AnswersArrivingNote({ className }: { className?: string }) {
  const run = useAnswersArriving();
  return run ? <FirstRunEmptyState run={run} className={className} /> : null;
}
