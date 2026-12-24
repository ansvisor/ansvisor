'use client';

import { useRef, useState } from 'react';
import Image from 'next/image';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Button, buttonVariants } from '@/components/ui/button';
import { integrationLogo } from '@/config/integration-logos';
import { Link } from '@/i18n/navigation';
import type { DocBlock } from '@/lib/content/draft-export';
import {
  DOC_DESTINATIONS,
  DOC_SETTINGS_HREF,
  rememberSentDoc,
  useDocDestination,
  type DocDestination,
} from '@/lib/content/send-to-docs';
import { cn } from '@/lib/utils';
import { WorkingDots } from './_working-dots';

/**
 * Brief › Send to Google Docs (#2173) or Notion (#2174): the brief as a new
 * Doc in the person's own Drive, or a new page in their own Notion workspace,
 * each time. Where the server doesn't offer it (or on the demo brand) there's
 * nothing; not connected yet, it opens Settings › Integrations.
 */
export function SendBriefToDocs({
  destination = 'google-docs',
  draftId,
  brandId,
  title,
  blocks,
}: {
  destination?: DocDestination;
  draftId: string;
  brandId: string;
  /** The document's name there. */
  title: string;
  /** The brief as the document's blocks, built on the click. */
  blocks: () => DocBlock[];
}) {
  const t = useTranslations(DOC_DESTINATIONS[destination].messages);
  const { status, send } = useDocDestination(destination, brandId);
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);
  if (!status?.configured) return null;
  const { logo, invertInDark } = integrationLogo(destination);
  const mark = logo ? (
    <Image
      src={logo}
      alt=""
      width={14}
      height={14}
      className={cn('h-3.5 w-3.5', invertInDark && 'dark:invert')}
    />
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
      if (!url) throw new Error(destination + ' send failed');
      rememberSentDoc(destination, draftId, 'brief', url);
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
