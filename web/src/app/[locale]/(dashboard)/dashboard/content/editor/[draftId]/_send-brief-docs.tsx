'use client';

import { useRef, useState } from 'react';
import Image from 'next/image';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Button, buttonVariants } from '@/components/ui/button';
import { integrationLogo } from '@/config/integration-logos';
import { Link } from '@/i18n/navigation';
import type { DocBlock } from '@/lib/content/draft-export';
import { DOC_SETTINGS_HREF, rememberSentDoc, useDocDestination } from '@/lib/content/send-to-docs';
import { cn } from '@/lib/utils';
import { WorkingDots } from './_working-dots';

/**
 * Brief › Send to Google Docs (#2173): the brief as a new Doc in the
 * person's own Drive, each time. Where the server doesn't offer Google Docs
 * (or on the demo brand) there's nothing; not connected yet, it opens
 * Settings › Integrations.
 */
export function SendBriefToDocs({
  draftId,
  brandId,
  title,
  blocks,
}: {
  draftId: string;
  brandId: string;
  /** The Doc's name in Drive. */
  title: string;
  /** The brief as the Doc's blocks, built on the click. */
  blocks: () => DocBlock[];
}) {
  const t = useTranslations('docs');
  const { status, send } = useDocDestination('google-docs', brandId);
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);
  if (!status?.configured) return null;
  const logo = integrationLogo('google-docs').logo;
  const mark = logo ? (
    <Image src={logo} alt="" width={14} height={14} className="h-3.5 w-3.5" />
  ) : null;
  if (!status.accountId) {
    return (
      <Link
        href={DOC_SETTINGS_HREF}
        className={cn(buttonVariants({ size: 'sm', variant: 'ghost' }))}
      >
        {mark}
        {t('send')}
      </Link>
    );
  }
  const go = async () => {
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    try {
      const url = await send(title, blocks());
      if (!url) throw new Error('Google Docs send failed');
      rememberSentDoc('google-docs', draftId, 'brief', url);
      toast.success(t('briefSent'), {
        action: { label: t('open'), onClick: () => window.open(url, '_blank', 'noopener') },
      });
    } catch {
      toast.error(t('failed'));
    } finally {
      sending.current = false;
      setBusy(false);
    }
  };
  return (
    <Button size="sm" variant="ghost" disabled={busy} onClick={() => void go()}>
      {busy ? <WorkingDots className="ms-0" /> : mark}
      {t(busy ? 'sending' : 'send')}
    </Button>
  );
}
