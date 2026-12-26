'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { ArrowUpRight, Check, Copy } from 'lucide-react';
import { Link } from '@/i18n/navigation';
import { Badge } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';
import { siteConfig } from '@/config/site';
import { AI_BUILDER_ASKS, isFromBuilder, promptFileOf, type AiBuilder } from '@/config/ai-builders';
import { getMcpEndpoint } from '@/lib/mcp/endpoint';

const MCP_SETTINGS = '/dashboard/settings/api-keys';

/** What /api/oauth/connections answers, as far as the panel reads it. */
interface Connections {
  connections: { host: string; name: string | null }[];
  access: 'ok' | 'trial' | 'ended' | 'no_workspace';
  isAdmin: boolean;
}

type Read = { state: 'loading' } | { state: 'off' } | ({ state: 'on' } & Connections);

/**
 * An AI builder's panel in Settings › Integrations: connect it to Ansvisor's
 * MCP server by signing in, what to ask it next, and the free prompt that
 * needs no connection. The connection itself is the person's, kept and ended
 * under Settings › MCP & API Keys.
 */
export function AiBuilderPanel({ builder, cloud }: { builder: AiBuilder; cloud: boolean }) {
  const t = useTranslations('settings.integrationCards.builder');
  const { name } = builder;
  const endpoint = getMcpEndpoint();
  const [read, setRead] = useState<Read>({ state: 'loading' });
  // Read before the click: some browsers refuse a copy made after a wait.
  const [prompt, setPrompt] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    const load = async () => {
      try {
        const res = await fetch('/api/oauth/connections');
        const body = (await res.json().catch(() => null)) as Partial<Connections> | null;
        if (!live) return;
        if (!res.ok || !Array.isArray(body?.connections)) return setRead({ state: 'off' });
        setRead({
          state: 'on',
          connections: body.connections,
          access: body.access ?? 'ok',
          isAdmin: !!body.isAdmin,
        });
      } catch {
        if (live) setRead({ state: 'off' });
      }
    };
    void load();
    // Back from the builder's own tab, where the connection was made.
    window.addEventListener('focus', load);
    return () => {
      live = false;
      window.removeEventListener('focus', load);
    };
  }, []);

  useEffect(() => {
    let live = true;
    fetch(promptFileOf(builder.key))
      .then((res) => (res.ok ? res.text() : null))
      .then((text) => live && setPrompt(text))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [builder.key]);

  const copy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(id);
      toast.success(t('copied'));
    } catch {
      toast.error(t('copyFailed'));
    }
  };
  const copyIcon = (id: string) =>
    copied === id ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />;

  const connected =
    read.state === 'on' && read.connections.some((app) => isFromBuilder(builder, app));
  const planNote =
    read.state === 'on' && (read.access === 'trial' || read.access === 'ended')
      ? read.access
      : null;
  const guide = `${siteConfig.links.docs}/guides/ai-search-kit/${builder.key}`;

  const steps = [
    {
      key: 'address',
      text: t('steps.address'),
      detail: endpoint,
      action: (
        <Button variant="outline" size="sm" onClick={() => copy('address', endpoint)}>
          {copyIcon('address')}
          {t('copy')}
        </Button>
      ),
    },
    {
      key: 'paste',
      text: t('steps.paste', { name }),
      detail: builder.path,
      action: (
        <a
          href={builder.opens}
          target="_blank"
          rel="noopener noreferrer"
          className={buttonVariants({ variant: 'outline', size: 'sm' })}
        >
          {t('open')}
          <ArrowUpRight className="h-3.5 w-3.5 rtl:-scale-x-100" aria-hidden />
        </a>
      ),
    },
    {
      key: 'choose',
      text: builder.settings
        ? builder.button
          ? t('steps.chooseThenClick', { settings: builder.settings, button: builder.button })
          : t('steps.choose', { settings: builder.settings })
        : t('steps.click', { button: builder.button ?? '' }),
    },
    { key: 'allow', text: t('steps.allow') },
  ];

  return (
    <div className="space-y-5 text-sm" data-ai-builder={builder.key}>
      <section className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="font-medium">{t('connect')}</h3>
          {connected && (
            <Badge
              variant="outline"
              className="border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
            >
              {t('connected')}
            </Badge>
          )}
        </div>
        <dl className="space-y-1 rounded-md border bg-muted/40 px-3 py-2 text-xs">
          <div className="flex flex-wrap justify-between gap-x-3">
            <dt className="text-muted-foreground">{t('planIn', { name })}</dt>
            <dd className="font-medium">
              {builder.plan.kind === 'from'
                ? t('plan.from', { plan: builder.plan.plan })
                : t(`plan.${builder.plan.kind}`)}
            </dd>
          </div>
          {cloud && (
            <div className="flex flex-wrap justify-between gap-x-3">
              <dt className="text-muted-foreground">{t('planIn', { name: 'Ansvisor' })}</dt>
              <dd className="font-medium">{t('plan.paid')}</dd>
            </div>
          )}
        </dl>
        {planNote && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-blue-200 bg-blue-50 p-3 text-blue-800 dark:border-blue-900 dark:bg-blue-950/50 dark:text-blue-300">
            <p>{t(`note.${planNote}`)}</p>
            {read.state === 'on' && read.isAdmin && (
              <Link href="/dashboard/settings/billing" className={buttonVariants({ size: 'sm' })}>
                {t('choosePlan')}
              </Link>
            )}
          </div>
        )}
        {read.state === 'off' ? (
          <p className="text-muted-foreground">{t('off')}</p>
        ) : (
          <ol className="space-y-3">
            {steps.map((step, index) => (
              <li key={step.key} className="flex items-start gap-3">
                <span className="w-3 shrink-0 text-muted-foreground tabular-nums">{index + 1}</span>
                <span className="min-w-0 flex-1">
                  {step.text}
                  {step.detail && (
                    <span className="block text-xs break-words text-muted-foreground">
                      {step.detail}
                    </span>
                  )}
                </span>
                {step.action && <span className="shrink-0">{step.action}</span>}
              </li>
            ))}
          </ol>
        )}
        <Link
          href={MCP_SETTINGS}
          className="inline-block text-xs text-muted-foreground underline underline-offset-4 hover:text-foreground"
        >
          {t('manage')}
        </Link>
      </section>

      {read.state !== 'off' && (
        <section className="space-y-2 border-t pt-4">
          <h3 className="font-medium">{t('askTitle', { name })}</h3>
          <ul className="space-y-1">
            {AI_BUILDER_ASKS.map((ask) => (
              <li key={ask} className="flex items-center gap-3">
                <span className="min-w-0 flex-1">{t(`asks.${ask}`)}</span>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`${t('copy')}: ${t(`asks.${ask}`)}`}
                  onClick={() => copy(ask, t(`asks.${ask}`))}
                >
                  {copyIcon(ask)}
                </Button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="flex flex-wrap items-center justify-between gap-3 border-t pt-4">
        <div className="min-w-0 flex-1 basis-48">
          <h3 className="font-medium">{t('promptTitle')}</h3>
          <p className="text-xs text-muted-foreground">
            {t('promptLine')}{' '}
            <a
              href={guide}
              target="_blank"
              rel="noopener noreferrer"
              className="underline underline-offset-4 hover:text-foreground"
            >
              {t('guide')}
            </a>
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          disabled={!prompt}
          onClick={() => prompt && copy('prompt', prompt)}
        >
          {copyIcon('prompt')}
          {t('copy')}
        </Button>
      </section>
    </div>
  );
}
