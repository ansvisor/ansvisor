'use client';

import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { LoadingDots } from '@/components/ui/loading-dots';
import { cn } from '@/lib/utils';
import type { CmsTarget } from '@/lib/content/cms-send-client';
import { readFramer } from '@/lib/framer-client';
import { readGhost } from '@/lib/ghost-client';
import { directusReady, readDirectus } from '@/lib/directus-client';
import { contentfulReady, readContentful } from '@/lib/contentful-client';
import { readGitHub } from '@/lib/github-client';
import { readHubspot, templateName, type HubspotPageKind } from '@/lib/hubspot-client';
import { readSanity, sanityReady, sanitySite } from '@/lib/sanity-client';
import { readStrapi, strapiReady } from '@/lib/strapi-client';
import { readPayloadCms, payloadCmsReady } from '@/lib/payload-cms-client';
import { readWebflow } from '@/lib/webflow-client';
import { readWix } from '@/lib/wix-client';
import { readWordPress } from '@/lib/wordpress-client';

/**
 * Where Send to CMS sends (#1331, phase 2): the brand's webhook, its
 * Webflow collection once Settings › Integrations has it ready (connected,
 * a collection with a body field), its WordPress site once connected
 * (00294; no collection or fields to pick there), its Framer collection
 * once ready (00295; connected, a collection with its title and body
 * fields), or its Wix site's Blog once connected (00372; its API key not
 * refused), or its HubSpot blog once its HubSpot card has a blog picked
 * and consent to send pages as drafts (00522). The choice, picked or sent
 * to, is remembered per brand, in this
 * browser; the first ready of Webflow, WordPress, Framer and Wix is the
 * first choice where none is remembered, or the remembered one is no longer
 * connected. One remembered and connected but not ready leaves the
 * webhook, as before: the page never goes to another CMS than the one
 * picked. A brand with one connected but not ready sees it, off, so its
 * pages don't go to the webhook unnoticed. A read that fails (or an API
 * without them) leaves the webhook as it was before: a webhook send doesn't
 * need them, and a person who picked the one that couldn't be read is told
 * so.
 */

/** The targets a brand connects in Settings › Integrations. */
type CmsLocal = Exclude<CmsTarget, 'webhook'>;

const storageKey = (brandId: string) => `aeo:cms-target:${brandId}`;

function remembered(brandId: string): CmsTarget | null {
  try {
    const value = localStorage.getItem(storageKey(brandId));
    return value === 'webhook' ||
      value === 'webflow' ||
      value === 'wordpress' ||
      value === 'framer' ||
      value === 'wix' ||
      value === 'hubspot' ||
      value === 'github' ||
      value === 'ghost' ||
      value === 'contentful' ||
      value === 'strapi' ||
      value === 'directus' ||
      value === 'payload_cms' ||
      value === 'sanity'
      ? value
      : null;
  } catch {
    return null;
  }
}

function remember(brandId: string, target: CmsTarget) {
  try {
    localStorage.setItem(storageKey(brandId), target);
  } catch {
    // Private mode or blocked storage: the choice just isn't kept.
  }
}

/** The brand's Webflow, as Send to CMS reads it. */
export type CmsWebflow =
  /** Ready: pages go to this collection (its name; empty when it has none). */
  | { ready: true; collection: string }
  /** Connected, but its token refused or no collection picked yet. */
  | { ready: false }
  /** Not connected, not set up on this server, or not read: the webhook only. */
  | null;

/** The brand's WordPress, as Send to CMS reads it. */
export type CmsWordPress =
  /** Ready: pages go to this site as draft posts (its name, else its address). */
  | { ready: true; site: string }
  /** Connected, but its sign-in refused. */
  | { ready: false }
  /** Not connected, not set up on this server, or not read. */
  | null;

/** The brand's Framer, as Send to CMS reads it. */
export type CmsFramer =
  /** Ready: pages go to this collection as draft items (its name; empty when it has none). */
  | { ready: true; collection: string }
  /** Connected, but its API key refused, or no collection or title and body fields picked yet. */
  | { ready: false }
  /** Not connected, not set up on this server, or not read. */
  | null;

/** The brand's Wix, as Send to CMS reads it. */
export type CmsWix =
  /** Ready: pages go to this site's Blog as draft posts (its name, else its id). */
  | { ready: true; site: string }
  /** Connected, but its API key refused. */
  | { ready: false }
  /** Not connected, not set up on this server, or not read. */
  | null;

/** The brand's HubSpot, as Send to CMS reads it (00522). */
export type CmsHubspot =
  /** Ready: pages go to this blog as draft posts (its name). */
  | { ready: true; as: 'blog'; blog: string }
  /** Ready: pages go as draft site pages or landing pages on this template (its name; #2380). */
  | { ready: true; as: HubspotPageKind; template: string }
  /** Connected, but its sign-in refused, its plan without HubSpot, or no blog picked. */
  | { ready: false }
  /** Not connected, not set up on this server, sending pages not allowed, or not read. */
  | null;

/** The brand's GitHub repository, as Send to CMS reads it (00695). */
export type CmsGitHub =
  /** Ready: pages go to this repository in pull requests (owner/name). */
  | { ready: true; repository: string }
  /** Connected, but its token refused, or where pages go not saved yet. */
  | { ready: false }
  /** Not connected, not set up on this server, or not read. */
  | null;

/** The brand's Ghost site, as Send to CMS reads it (00698). */
export type CmsGhost =
  /** Ready: pages go to this site as draft posts (its name, else its address). */
  | { ready: true; site: string }
  /** Connected, but its Admin API key refused. */
  | { ready: false }
  /** Not connected, not set up on this server, or not read. */
  | null;

function ghostOf(result: Awaited<ReturnType<typeof readGhost>>): CmsGhost {
  const connection = result.ok && result.configured ? result.connection : null;
  if (!connection) return null;
  return connection.status === 'connected'
    ? { ready: true, site: connection.siteName || connection.siteUrl }
    : { ready: false };
}

/** The brand's Contentful space, as Send to CMS reads it (00699). */
export type CmsContentful =
  /** Ready: pages go to this space as draft entries of this content type. */
  | { ready: true; space: string; type: string }
  /** Connected, but its token refused, or no content type and fields picked yet. */
  | { ready: false }
  /** Not connected, not set up on this server, or not read. */
  | null;

function contentfulOf(result: Awaited<ReturnType<typeof readContentful>>): CmsContentful {
  const connection = result.ok && result.configured ? result.connection : null;
  if (!connection) return null;
  return contentfulReady(connection)
    ? {
        ready: true,
        space: connection.spaceName || connection.spaceId,
        type: connection.contentTypeName || connection.contentTypeId || '',
      }
    : { ready: false };
}

/** The brand's Strapi site, as Send to CMS reads it (00730). */
export type CmsStrapi =
  /** Ready: pages go to this site as draft entries of this collection type. */
  | { ready: true; site: string; type: string }
  /** Connected, but its token refused, or no collection type and fields picked yet. */
  | { ready: false }
  /** Not connected, not set up on this server, or not read. */
  | null;

function strapiOf(result: Awaited<ReturnType<typeof readStrapi>>): CmsStrapi {
  const connection = result.ok && result.configured ? result.connection : null;
  if (!connection) return null;
  return strapiReady(connection)
    ? {
        ready: true,
        site: connection.siteName || connection.siteUrl,
        type: connection.typeName || connection.typeId || '',
      }
    : { ready: false };
}

/** The brand's Directus project, as Send to CMS reads it (00736). */
export type CmsDirectus =
  /** Ready: pages go to this project as draft items of this collection. */
  | { ready: true; site: string; collection: string }
  /** Connected, but its token refused, or no collection, fields and draft status picked yet. */
  | { ready: false }
  /** Not connected, not set up on this server, or not read. */
  | null;

function directusOf(result: Awaited<ReturnType<typeof readDirectus>>): CmsDirectus {
  const connection = result.ok && result.configured ? result.connection : null;
  if (!connection) return null;
  return directusReady(connection)
    ? {
        ready: true,
        site: connection.siteName || connection.siteUrl,
        collection: connection.collectionId || '',
      }
    : { ready: false };
}

/** The brand's Payload site, as Send to CMS reads it (00737). */
export type CmsPayload =
  /** Ready: pages go to this site as draft documents of this collection. */
  | { ready: true; site: string; type: string }
  /** Connected, but its key refused, or no collection and fields picked yet. */
  | { ready: false }
  /** Not connected, not set up on this server, or not read. */
  | null;

function payloadCmsOf(result: Awaited<ReturnType<typeof readPayloadCms>>): CmsPayload {
  const connection = result.ok && result.configured ? result.connection : null;
  if (!connection) return null;
  return payloadCmsReady(connection)
    ? {
        ready: true,
        site: connection.siteName || connection.siteUrl,
        type: connection.collectionId || '',
      }
    : { ready: false };
}

/** The brand's Sanity dataset, as Send to CMS reads it (00738). */
export type CmsSanity =
  /** Ready: pages go to this dataset as draft documents of this type. */
  | { ready: true; site: string; type: string }
  /** Connected, but its token refused, or no document type and fields picked yet. */
  | { ready: false }
  /** Not connected, not set up on this server, or not read. */
  | null;

function sanityOf(result: Awaited<ReturnType<typeof readSanity>>): CmsSanity {
  const connection = result.ok && result.configured ? result.connection : null;
  if (!connection) return null;
  return sanityReady(connection)
    ? { ready: true, site: sanitySite(connection), type: connection.typeId ?? '' }
    : { ready: false };
}

function githubOf(result: Awaited<ReturnType<typeof readGitHub>>): CmsGitHub {
  const connection = result.ok && result.configured ? result.connection : null;
  if (!connection) return null;
  return connection.status === 'connected' && connection.settings
    ? { ready: true, repository: connection.repository }
    : { ready: false };
}

function hubspotOf(result: Awaited<ReturnType<typeof readHubspot>>): CmsHubspot {
  const connection = result.ok && result.configured ? result.connection : null;
  // Sending pages is the person's own choice on the card: off, HubSpot isn't offered here.
  if (!connection || !connection.consent.pages) return null;
  if (!result.ok || !result.allowed || !connection.connected) return { ready: false };
  if (connection.pagesAs) {
    return {
      ready: true,
      as: connection.pagesAs.kind,
      template: templateName(connection.pagesAs.templatePath),
    };
  }
  return connection.blog
    ? { ready: true, as: 'blog', blog: connection.blog.name ?? connection.blog.id }
    : { ready: false };
}

function wixOf(result: Awaited<ReturnType<typeof readWix>>): CmsWix {
  const connection = result.ok && result.configured ? result.connection : null;
  if (!connection) return null;
  return connection.status === 'connected'
    ? { ready: true, site: connection.siteName || connection.siteId }
    : { ready: false };
}

function webflowOf(result: Awaited<ReturnType<typeof readWebflow>>): CmsWebflow {
  const connection = result.ok && result.configured ? result.connection : null;
  if (!connection) return null;
  return connection.status === 'connected' && connection.collectionId && connection.fieldMap.body
    ? { ready: true, collection: connection.collectionName ?? '' }
    : { ready: false };
}

function wordpressOf(result: Awaited<ReturnType<typeof readWordPress>>): CmsWordPress {
  const connection = result.ok && result.configured ? result.connection : null;
  if (!connection) return null;
  return connection.status === 'connected'
    ? { ready: true, site: connection.siteName || connection.siteUrl }
    : { ready: false };
}

function framerOf(result: Awaited<ReturnType<typeof readFramer>>): CmsFramer {
  const connection = result.ok && result.configured ? result.connection : null;
  if (!connection) return null;
  return connection.status === 'connected' &&
    connection.collectionId &&
    connection.fieldMap.title &&
    connection.fieldMap.body
    ? { ready: true, collection: connection.collectionName ?? '' }
    : { ready: false };
}

/**
 * The brand's send target: undefined while its Webflow, WordPress, Framer
 * and Wix connections are read, then where pages go and how to change it. A
 * failed read leaves that one out; `unchecked` names it when the person
 * picked it before, and the page goes to the webhook, with `retry`.
 */
export function useCmsTarget(brandId: string) {
  const [read, setRead] = useState<{
    key: string;
    webflow: CmsWebflow;
    wordpress: CmsWordPress;
    framer: CmsFramer;
    wix: CmsWix;
    hubspot: CmsHubspot;
    github: CmsGitHub;
    ghost: CmsGhost;
    contentful: CmsContentful;
    strapi: CmsStrapi;
    directus: CmsDirectus;
    payloadCms: CmsPayload;
    sanity: CmsSanity;
    /** The connections that couldn't be read. */
    failed: CmsLocal[];
  } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [picked, setPicked] = useState<{ brandId: string; target: CmsTarget } | null>(null);
  const key = `${brandId}:${attempt}`;

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      readWebflow(brandId),
      readWordPress(brandId),
      readFramer(brandId),
      readWix(brandId),
      readHubspot(brandId),
      readGitHub(brandId),
      readGhost(brandId),
      readContentful(brandId),
      readStrapi(brandId),
      readDirectus(brandId),
      readPayloadCms(brandId),
      readSanity(brandId),
    ]).then(
      ([
        webflow,
        wordpress,
        framer,
        wix,
        hubspot,
        github,
        ghost,
        contentful,
        strapi,
        directus,
        payloadCms,
        sanity,
      ]) => {
        if (cancelled) return;
        setRead({
          key,
          webflow: webflowOf(webflow),
          wordpress: wordpressOf(wordpress),
          framer: framerOf(framer),
          wix: wixOf(wix),
          hubspot: hubspotOf(hubspot),
          github: githubOf(github),
          ghost: ghostOf(ghost),
          contentful: contentfulOf(contentful),
          strapi: strapiOf(strapi),
          directus: directusOf(directus),
          payloadCms: payloadCmsOf(payloadCms),
          sanity: sanityOf(sanity),
          failed: [
            ...(webflow.ok ? [] : ['webflow' as const]),
            ...(wordpress.ok ? [] : ['wordpress' as const]),
            ...(framer.ok ? [] : ['framer' as const]),
            ...(wix.ok ? [] : ['wix' as const]),
            ...(hubspot.ok ? [] : ['hubspot' as const]),
            ...(github.ok ? [] : ['github' as const]),
            ...(ghost.ok ? [] : ['ghost' as const]),
            ...(contentful.ok ? [] : ['contentful' as const]),
            ...(strapi.ok ? [] : ['strapi' as const]),
            ...(directus.ok ? [] : ['directus' as const]),
            ...(payloadCms.ok ? [] : ['payload_cms' as const]),
            ...(sanity.ok ? [] : ['sanity' as const]),
          ],
        });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [brandId, key]);

  const current = read?.key === key ? read : null;
  const webflow = current ? current.webflow : undefined;
  const wordpress = current ? current.wordpress : undefined;
  const framer = current ? current.framer : undefined;
  const wix = current ? current.wix : undefined;
  const hubspot = current ? current.hubspot : undefined;
  const github = current ? current.github : undefined;
  const ghost = current ? current.ghost : undefined;
  const contentful = current ? current.contentful : undefined;
  const strapi = current ? current.strapi : undefined;
  const directus = current ? current.directus : undefined;
  const payloadCms = current ? current.payloadCms : undefined;
  const sanity = current ? current.sanity : undefined;
  const chosen = picked?.brandId === brandId ? picked.target : remembered(brandId);
  // Read again after a failure: the note stays, as trying, until the answer.
  const failed = current ? current.failed : read?.key.startsWith(`${brandId}:`) ? read.failed : [];
  const unchecked = chosen && chosen !== 'webhook' && failed.includes(chosen) ? chosen : null;
  const connectionOf = (to: CmsLocal) =>
    ({
      webflow,
      wordpress,
      framer,
      wix,
      hubspot,
      github,
      ghost,
      contentful,
      strapi,
      directus,
      payload_cms: payloadCms,
      sanity,
    })[to];
  // The choice stands while it's still connected; ready or not, it's never swapped for another CMS.
  const kept = chosen && (chosen === 'webhook' || connectionOf(chosen)) ? chosen : null;
  const target: CmsTarget | undefined = !current
    ? undefined
    : unchecked
      ? 'webhook'
      : kept
        ? kept === 'webhook' || connectionOf(kept)?.ready
          ? kept
          : 'webhook'
        : webflow?.ready
          ? 'webflow'
          : wordpress?.ready
            ? 'wordpress'
            : framer?.ready
              ? 'framer'
              : wix?.ready
                ? 'wix'
                : hubspot?.ready
                  ? 'hubspot'
                  : github?.ready
                    ? 'github'
                    : ghost?.ready
                      ? 'ghost'
                      : contentful?.ready
                        ? 'contentful'
                        : strapi?.ready
                          ? 'strapi'
                          : directus?.ready
                            ? 'directus'
                            : payloadCms?.ready
                              ? 'payload_cms'
                              : sanity?.ready
                                ? 'sanity'
                                : 'webhook';

  return {
    /** The brand's Webflow; undefined while read; null without one, or when it couldn't be read. */
    webflow,
    /** The brand's WordPress, as `webflow`. */
    wordpress,
    /** The brand's Framer, as `webflow`. */
    framer,
    /** The brand's Wix, as `webflow`. */
    wix,
    /** The brand's HubSpot blog, as `webflow`. */
    hubspot,
    /** The brand's GitHub repository, as `webflow`. */
    github,
    /** The brand's Ghost site, as `webflow`. */
    ghost,
    /** The brand's Contentful space, as `webflow`. */
    contentful,
    /** The brand's Strapi site, as `webflow`. */
    strapi,
    /** The brand's Directus project, as `webflow`. */
    directus,
    /** The brand's Payload site, as `webflow`. */
    payloadCms,
    /** The brand's Sanity dataset, as `webflow`. */
    sanity,
    target,
    /**
     * The target the person picked before that couldn't be read: the page
     * goes to the webhook meanwhile. Null otherwise.
     */
    unchecked,
    /** Reading again, after a failure. */
    reading: current === null,
    retry: () => setAttempt((n) => n + 1),
    pick: (next: CmsTarget) => {
      setPicked({ brandId, target: next });
      remember(brandId, next);
    },
    /** Pages went there: the brand's choice from now on, as if picked. */
    sent: (to: CmsTarget) => remember(brandId, to),
  };
}

const TARGETS = [
  'webflow',
  'wordpress',
  'framer',
  'wix',
  'hubspot',
  'github',
  'ghost',
  'contentful',
  'strapi',
  'directus',
  'payload_cms',
  'sanity',
  'webhook',
] as const;

/**
 * The targets the brand has, when it has Webflow, WordPress, Framer or Wix:
 * the person picks where pages go. The webhook is always one; a CMS connected
 * but not ready shows, off, with what to do. One tab stop, the picked card;
 * the arrow keys move to the next one and pick it, past one that's off.
 * Four cards go two by two; five, three in a row.
 */
export function CmsTargetPicker({
  value,
  webflow,
  wordpress,
  framer,
  wix,
  hubspot,
  github,
  ghost,
  contentful,
  strapi,
  directus,
  payloadCms,
  sanity,
  onChange,
  disabled,
}: {
  value: CmsTarget;
  webflow: CmsWebflow | undefined;
  wordpress: CmsWordPress | undefined;
  framer: CmsFramer | undefined;
  wix?: CmsWix | undefined;
  hubspot?: CmsHubspot | undefined;
  github?: CmsGitHub | undefined;
  ghost?: CmsGhost | undefined;
  contentful?: CmsContentful | undefined;
  strapi?: CmsStrapi | undefined;
  directus?: CmsDirectus | undefined;
  payloadCms?: CmsPayload | undefined;
  sanity?: CmsSanity | undefined;
  onChange: (target: CmsTarget) => void;
  disabled?: boolean;
}) {
  const t = useTranslations('contentEditor.editor.send.target');
  const cards = useRef<Partial<Record<CmsTarget, HTMLButtonElement | null>>>({});
  const connections = {
    webflow,
    wordpress,
    framer,
    wix,
    hubspot,
    github,
    ghost,
    contentful,
    strapi,
    directus,
    payload_cms: payloadCms,
    sanity,
  };
  const shown = TARGETS.filter((target) => target === 'webhook' || connections[target]);
  const off = (target: CmsTarget) =>
    disabled || (target !== 'webhook' && !connections[target]?.ready);
  const onKey = (event: KeyboardEvent, i: number) => {
    const step = ({ ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 } as const)[
      event.key as 'ArrowRight'
    ];
    if (!step) return;
    event.preventDefault();
    // The next card that's on, that way round; none past this one, none picked.
    for (let n = 1; n < shown.length; n++) {
      const next = shown[(((i + step * n) % shown.length) + shown.length) % shown.length];
      if (off(next)) continue;
      onChange(next);
      cards.current[next]?.focus();
      return;
    }
  };
  const hint = (target: (typeof TARGETS)[number]) => {
    if (target === 'webhook') return t('webhook.hint');
    if (target === 'webflow') {
      return webflow?.ready
        ? t('webflow.hint', { collection: webflow.collection || t('webflow.collection') })
        : t('webflow.notReady');
    }
    if (target === 'wordpress') {
      return wordpress?.ready
        ? t('wordpress.hint', { site: wordpress.site })
        : t('wordpress.notReady');
    }
    if (target === 'wix') {
      return wix?.ready ? t('wix.hint', { site: wix.site }) : t('wix.notReady');
    }
    if (target === 'hubspot') {
      if (!hubspot?.ready) return t('hubspot.notReady');
      return hubspot.as === 'blog'
        ? t('hubspot.hint', { blog: hubspot.blog })
        : t(hubspot.as === 'site_page' ? 'hubspot.hintSitePage' : 'hubspot.hintLandingPage', {
            template: hubspot.template,
          });
    }
    if (target === 'ghost') {
      return ghost?.ready ? t('ghost.hint', { site: ghost.site }) : t('ghost.notReady');
    }

    if (target === 'contentful') {
      return contentful?.ready
        ? t('contentful.hint', { type: contentful.type, space: contentful.space })
        : t('contentful.notReady');
    }
    if (target === 'strapi') {
      return strapi?.ready
        ? t('strapi.hint', { type: strapi.type, site: strapi.site })
        : t('strapi.notReady');
    }
    if (target === 'directus') {
      return directus?.ready
        ? t('directus.hint', { collection: directus.collection, site: directus.site })
        : t('directus.notReady');
    }
    if (target === 'payload_cms') {
      return payloadCms?.ready
        ? t('payload_cms.hint', { type: payloadCms.type, site: payloadCms.site })
        : t('payload_cms.notReady');
    }
    if (target === 'sanity') {
      return sanity?.ready
        ? t('sanity.hint', { type: sanity.type, site: sanity.site })
        : t('sanity.notReady');
    }
    if (target === 'github') {
      return github?.ready
        ? t('github.hint', { repository: github.repository })
        : t('github.notReady');
    }
    return framer?.ready
      ? t('framer.hint', { collection: framer.collection || t('framer.collection') })
      : t('framer.notReady');
  };
  return (
    <div
      role="radiogroup"
      aria-label={t('label')}
      className={cn(
        'grid gap-2',
        shown.length === 3 || shown.length >= 5
          ? 'grid-cols-1 sm:grid-cols-3'
          : shown.length === 4
            ? 'grid-cols-1 sm:grid-cols-2'
            : 'grid-cols-2',
      )}
    >
      {shown.map((target, i) => (
        <button
          key={target}
          ref={(el) => void (cards.current[target] = el)}
          type="button"
          role="radio"
          aria-checked={value === target}
          tabIndex={value === target ? 0 : -1}
          disabled={off(target)}
          onClick={() => onChange(target)}
          onKeyDown={(event) => onKey(event, i)}
          className={cn(
            'min-w-0 rounded-xl border px-3 py-2.5 text-start transition-colors hover:bg-muted/50 disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:bg-transparent',
            value === target && 'border-foreground ring-1 ring-inset ring-foreground',
          )}
        >
          <span className="block text-sm font-medium">{t(`${target}.title`)}</span>
          <span className="block text-xs text-muted-foreground [overflow-wrap:anywhere]">
            {hint(target)}
          </span>
        </button>
      ))}
    </div>
  );
}

/**
 * The CMS a person picked before couldn't be checked: the page goes to the
 * webhook.
 */
export function CmsTargetUnchecked({
  target,
  reading,
  onRetry,
  disabled,
}: {
  /** The one that couldn't be read. */
  target: CmsLocal;
  reading: boolean;
  onRetry: () => void;
  /** While sending: the target is fixed until the send is over. */
  disabled?: boolean;
}) {
  const t = useTranslations('contentEditor.editor.send.target');
  return (
    <div
      role="status"
      className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm text-muted-foreground"
    >
      <span className="min-w-0 flex-1">
        {t(
          target === 'wordpress'
            ? 'uncheckedWordPress'
            : target === 'framer'
              ? 'uncheckedFramer'
              : target === 'wix'
                ? 'uncheckedWix'
                : target === 'hubspot'
                  ? 'uncheckedHubspot'
                  : target === 'github'
                    ? 'uncheckedGitHub'
                    : target === 'ghost'
                      ? 'uncheckedGhost'
                      : target === 'contentful'
                        ? 'uncheckedContentful'
                        : target === 'strapi'
                          ? 'uncheckedStrapi'
                          : target === 'directus'
                            ? 'uncheckedDirectus'
                            : target === 'payload_cms'
                              ? 'uncheckedPayload'
                              : target === 'sanity'
                                ? 'uncheckedSanity'
                                : 'unchecked',
        )}
      </span>
      <Button
        size="sm"
        variant="outline"
        disabled={reading || disabled}
        aria-label={t('retry')}
        onClick={onRetry}
      >
        {reading ? <LoadingDots /> : t('retry')}
      </Button>
    </div>
  );
}
