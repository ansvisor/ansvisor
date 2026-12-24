'use client';

import { useCallback, useEffect, useState } from 'react';
import type { DocBlock } from '@/lib/content/draft-export';
import {
  readDocsStatus,
  readNotionStatus,
  writeGoogleDoc,
  writeNotionPage,
  type IntegrationResult,
} from '@/lib/integrations-client';

/**
 * Send to… a document tool (#2173): a brief or a draft becomes a new
 * document in the person's own account there: a Google Doc, or a Notion
 * page (#2174). Each destination reads whether it is offered (the server's
 * auth config) and the person's own account, and creates a document from the
 * Word export's blocks. Its copy is the `messages` namespace, with the same keys.
 */
export const DOC_DESTINATIONS = {
  'google-docs': {
    read: readDocsStatus,
    write: writeGoogleDoc,
    /** A document it made, as its address reads: the only kind the last-sent line links to. */
    madeUrl: /^https:\/\/docs\.google\.com\/document\/d\/[a-zA-Z0-9_-]{1,200}\/edit$/,
    messages: 'docs',
  },
  notion: {
    read: readNotionStatus,
    write: writeNotionPage,
    madeUrl: /^https:\/\/www\.notion\.so\/[a-f0-9]{32}$/,
    messages: 'notion',
  },
} satisfies Record<
  string,
  {
    read: (
      brandId: string,
    ) => Promise<IntegrationResult<{ configured: boolean; accountId: string | null }>>;
    write: (
      brandId: string,
      body: { accountId: string; title: string; blocks: DocBlock[] },
    ) => Promise<IntegrationResult<string>>;
    madeUrl: RegExp;
    messages: 'docs' | 'notion';
  }
>;

export type DocDestination = keyof typeof DOC_DESTINATIONS;

/** Each person connects their own account there (no workspace-wide sign-in). */
export const DOC_SETTINGS_HREF = '/dashboard/settings?tab=integrations';

export interface DocStatus {
  /** The server offers it, and the brand isn't the demo's. */
  configured: boolean;
  /** The person's own connected account, or null. */
  accountId: string | null;
}

/**
 * A destination for one brand: its status once read (undefined until then,
 * or when it can't be read), and `send`, which creates a document and gives
 * its address, or null when it couldn't.
 */
export function useDocDestination(destination: DocDestination, brandId: string | null) {
  const [status, setStatus] = useState<DocStatus>();
  const { read, write } = DOC_DESTINATIONS[destination];
  useEffect(() => {
    if (!brandId) return;
    let active = true;
    void read(brandId).then((result) => {
      if (active && result.ok) setStatus(result.value);
    });
    return () => {
      active = false;
    };
  }, [brandId, read]);
  const send = useCallback(
    async (title: string, blocks: DocBlock[]): Promise<string | null> => {
      if (!brandId || !status?.accountId || !blocks.length) return null;
      const result = await write(brandId, { accountId: status.accountId, title, blocks });
      return result.ok ? result.value : null;
    },
    [brandId, status, write],
  );
  return { status, send };
}

/** What was sent last, in this browser: a draft's page, or its brief. */
export type SentKind = 'draft' | 'brief';

const sentKey = (destination: DocDestination, draftId: string, kind: SentKind) =>
  ['ansvisor-docs', destination, draftId, kind].join(':');

/** The document last sent from this draft, in this browser, and when; null for none. */
export function lastSentDoc(
  destination: DocDestination,
  draftId: string,
  kind: SentKind,
): { url: string; at: string } | null {
  try {
    const stored = JSON.parse(localStorage.getItem(sentKey(destination, draftId, kind)) ?? 'null');
    return stored &&
      typeof stored.url === 'string' &&
      DOC_DESTINATIONS[destination].madeUrl.test(stored.url) &&
      typeof stored.at === 'string' &&
      !Number.isNaN(Date.parse(stored.at))
      ? { url: stored.url, at: stored.at }
      : null;
  } catch {
    return null;
  }
}

/** Remembers the document just sent, for the last-sent line. */
export function rememberSentDoc(
  destination: DocDestination,
  draftId: string,
  kind: SentKind,
  url: string,
): void {
  try {
    localStorage.setItem(
      sentKey(destination, draftId, kind),
      JSON.stringify({ url, at: new Date().toISOString() }),
    );
  } catch {
    /* The send already succeeded; it just won't be remembered. */
  }
}
