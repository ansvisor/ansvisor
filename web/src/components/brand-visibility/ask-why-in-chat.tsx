'use client';

import { useTranslations } from 'next-intl';
import { ArrowRight } from 'lucide-react';
import { useChatPanel } from '@/components/chat/panel/chat-panel-context';

/**
 * "Ask why in Chat" at the end of a Visibility tab's summary strip (the
 * redesign): puts `question` in Chat's side panel box, unsent, for the person
 * to send (as Ads' Edit in Chat), and opens the panel when it is closed.
 * Nothing where the panel isn't (the Chat flag off, Ask Chat on pages off).
 * `action` names the link for tests and the product tour.
 */
export function AskWhyInChat({ question, action }: { question: string; action: string }) {
  const t = useTranslations('brandVisibility');
  const panel = useChatPanel();
  if (!panel?.available) return null;
  return (
    <button
      type="button"
      data-action={action}
      onClick={() => {
        panel.fill(question);
        if (!panel.open) panel.toggle();
      }}
      className="inline-flex items-center gap-1.5 rounded-md font-medium text-foreground underline-offset-4 outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50"
    >
      {t('askWhy')}
      <ArrowRight className="h-3.5 w-3.5 rtl:-scale-x-100" aria-hidden />
    </button>
  );
}
