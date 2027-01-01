'use client';

import { useId, useState, useTransition } from 'react';
import { useTranslations } from 'next-intl';
import { TriangleAlert } from 'lucide-react';
import { AIProviderAvatar } from '@/components/ai-provider-avatar';
import { useUpgradeGate } from '@/components/providers/upgrade-gate';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { PasswordInput } from '@/components/ui/password-input';
import { useServerErrorText } from '@/hooks/use-server-error';
import { saveSimulationReader } from '@/lib/actions/simulation';
import { isKeyFailureClass, type KeyFailureClass } from '@/lib/agent/key-errors';
import { AI_PROVIDERS, type AiProvider } from '@/lib/agent/providers';
import {
  DEFAULT_LIMIT,
  keyOf,
  MONTHLY_LIMITS,
  testModel,
  type ReaderChoice,
  type SimulationReader,
} from '@/lib/simulation/reader';
import { cn } from '@/lib/utils';
import { Choice } from './_choice';
import { useMoney } from './_reader-try';

const KEYS_URL = '/api/settings/ai-providers';

/**
 * Set-up › Reading model: Ansvisor's model, or one the workspace picks on its
 * own AI key, with a monthly limit. The key is the one Settings › AI Providers
 * has for that provider; Chat's own choice isn't touched. Admins change it,
 * managers see it.
 */
export function ReaderView({
  brandId,
  reader,
  onChange,
  onBack,
}: {
  brandId: string;
  reader: SimulationReader;
  /** It was saved, or a key was: what the set-up shows is read again. */
  onChange: () => void;
  onBack: () => void;
}) {
  const t = useTranslations('simulation.reader');
  const tSettings = useTranslations('settings');
  const tActions = useTranslations('readOnly.actions');
  const errorText = useServerErrorText();
  const money = useMoney();
  const { guard } = useUpgradeGate();
  const id = useId();
  const [own, setOwn] = useState(reader.own);
  const [provider, setProvider] = useState<AiProvider>(
    reader.provider ?? reader.keys[0]?.provider ?? 'anthropic',
  );
  const [models, setModels] = useState<Partial<Record<AiProvider, string>>>(
    reader.provider && reader.model ? { [reader.provider]: reader.model } : {},
  );
  const [limit, setLimit] = useState(reader.monthlyUsd ?? DEFAULT_LIMIT);
  const [apiKey, setApiKey] = useState('');
  const [endpoint, setEndpoint] = useState('');
  const [deployment, setDeployment] = useState(
    reader.deployment ?? keyOf(reader, 'azure')?.deployment ?? '',
  );
  const [replacing, setReplacing] = useState(false);
  const [message, setMessage] = useState<{ bad: boolean; text: string } | null>(null);
  const [busy, start] = useTransition();

  const key = keyOf(reader, provider);
  const offered = reader.models[provider];
  const model = models[provider] ?? offered[0]!.id;
  const name = tSettings(`agent_providers.${provider}.name`);
  const azure = provider === 'azure';
  const asksKey = !key || replacing;
  const choice: ReaderChoice = {
    own,
    provider,
    model,
    deployment: azure ? deployment.trim() || null : null,
    monthlyUsd: limit,
  };
  const changed = own
    ? !reader.own ||
      reader.provider !== provider ||
      reader.model !== model ||
      reader.monthlyUsd !== limit ||
      (azure && reader.deployment !== choice.deployment)
    : reader.own;
  const limits = [...new Set([...MONTHLY_LIMITS, limit])].sort((a, b) => a - b);
  const why = (cls: KeyFailureClass) =>
    tSettings(`agent_keyError.${cls}`, {
      provider: name,
      model: offered.find((m) => m.id === model)?.label ?? model,
    });

  const save = async () => {
    const saved = await saveSimulationReader(brandId, choice).catch(() => ({ ok: false }) as const);
    setMessage(saved.ok ? { bad: false, text: t('saved') } : { bad: true, text: t('saveFailed') });
    onChange();
  };

  const connect = async () => {
    const res = await fetch(`${KEYS_URL}/simulation`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        provider,
        apiKey,
        settings: azure ? { endpoint, deployment } : { model: testModel(provider, model) },
      }),
    }).catch(() => null);
    const body = (await res?.json().catch(() => null)) as {
      error?: string;
      code?: string;
      field?: string;
    } | null;
    if (!res?.ok) {
      const cls = body?.code?.replace(/^key_/, '');
      setMessage({
        bad: true,
        text: isKeyFailureClass(cls)
          ? why(cls)
          : body?.field
            ? t('checkFields')
            : errorText(body ?? {}, t('saveFailed')),
      });
      return;
    }
    setApiKey('');
    setReplacing(false);
    await save();
  };

  const recheck = async () => {
    const res = await fetch(`${KEYS_URL}/test`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ provider }),
    }).catch(() => null);
    const body = (await res?.json().catch(() => null)) as {
      outcome?: string;
      class?: KeyFailureClass;
    } | null;
    if (!res?.ok) setMessage({ bad: true, text: tSettings('agent_testFailed') });
    else if (body?.outcome === 'working')
      setMessage({ bad: false, text: tSettings('agent_testWorks', { provider: name }) });
    else if (body?.class) setMessage({ bad: true, text: why(body.class) });
    else setMessage({ bad: true, text: tSettings('agent_testUnknown') });
    onChange();
  };

  const run = (task: () => Promise<void>) =>
    guard(
      () => {
        setMessage(null);
        start(task);
      },
      { action: tActions('saveAiKeys') },
    )();

  const locked = !reader.canChange || busy;
  const pick = (next: () => void) => () => {
    setMessage(null);
    next();
  };

  return (
    <section className="space-y-5 rounded-xl bg-card p-5 text-sm text-card-foreground ring-1 ring-foreground/10">
      <div>
        <h2 className="text-base font-medium">{t('title')}</h2>
        <p className="text-muted-foreground">{t('help')}</p>
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        {[false, true].map((mine) => (
          <Choice
            key={String(mine)}
            on={own === mine}
            disabled={locked}
            onClick={pick(() => setOwn(mine))}
            className="items-start"
          >
            <span className="min-w-0">
              <span className="block font-medium">{t(mine ? 'own' : 'ours')}</span>
              <span className="block text-xs text-muted-foreground">
                {t(mine ? 'ownHelp' : 'oursHelp')}
              </span>
            </span>
          </Choice>
        ))}
      </div>

      {own && (
        <>
          <div className="space-y-2" role="group" aria-labelledby={`${id}-provider`}>
            <p id={`${id}-provider`} className="font-medium">
              {t('provider')}
            </p>
            <div className="flex flex-wrap gap-2">
              {AI_PROVIDERS.map((p) => (
                <Choice
                  key={p}
                  on={provider === p}
                  disabled={locked}
                  onClick={pick(() => {
                    setProvider(p);
                    setReplacing(false);
                    setApiKey('');
                  })}
                >
                  {p !== 'azure' && p !== 'openrouter' && (
                    <span aria-hidden className="flex">
                      <AIProviderAvatar provider={p} plain className="size-4" />
                    </span>
                  )}
                  {tSettings(`agent_providers.${p}.name`)}
                </Choice>
              ))}
            </div>
          </div>

          {key && (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                <p className="min-w-0 flex-[1_1_12rem]">
                  <span className="block font-medium">{t('key')}</span>
                  <span className="block text-muted-foreground">
                    {t('keyEnds', { last4: key.last4 ?? '' })}
                    {' · '}
                    <span
                      className={cn(
                        key.failure
                          ? 'text-red-700 dark:text-red-400'
                          : key.checkedAt && 'text-emerald-700 dark:text-emerald-400',
                      )}
                    >
                      {t(key.failure ? 'broken' : key.checkedAt ? 'works' : 'unchecked')}
                    </span>
                  </span>
                </p>
                {reader.canChange && (
                  <>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={busy}
                      onClick={() => run(recheck)}
                    >
                      {t('recheck')}
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={busy}
                      aria-expanded={replacing}
                      onClick={() => setReplacing((was) => !was)}
                    >
                      {t('replace')}
                    </Button>
                  </>
                )}
              </div>
              {key.failure && (
                <p className="flex items-start gap-1.5 text-red-700 dark:text-red-400">
                  <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
                  {why(key.failure)}
                </p>
              )}
            </div>
          )}

          {asksKey && reader.canChange && (
            <div className="space-y-2">
              <Label htmlFor={`${id}-key`}>{t('keyLabel', { provider: name })}</Label>
              <PasswordInput
                id={`${id}-key`}
                autoComplete="off"
                spellCheck={false}
                placeholder={tSettings(`agent_providers.${provider}.keyPlaceholder`)}
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                disabled={busy}
              />
              <p className="text-xs text-muted-foreground">
                {t('keyHelp')} {replacing && key?.chat && t('keyShared')}
              </p>
            </div>
          )}
          {azure && !key && reader.canChange && (
            <div className="space-y-2">
              <Label htmlFor={`${id}-endpoint`}>{tSettings('agent_endpointLabel')}</Label>
              <Input
                id={`${id}-endpoint`}
                spellCheck={false}
                placeholder={tSettings('agent_endpointPlaceholder')}
                value={endpoint}
                onChange={(e) => setEndpoint(e.target.value)}
                disabled={busy}
              />
            </div>
          )}

          <div className="space-y-2" role="group" aria-labelledby={`${id}-model`}>
            <p id={`${id}-model`} className="font-medium">
              {t('model')}
            </p>
            <div className="grid gap-2 sm:grid-cols-2">
              {offered.map((m) => (
                <Choice
                  key={m.id}
                  on={model === m.id}
                  disabled={locked}
                  onClick={pick(() => setModels((was) => ({ ...was, [provider]: m.id })))}
                >
                  <span className="min-w-0">
                    <span className="block font-medium">{m.label}</span>
                    <span className="block text-xs text-muted-foreground">{t(m.strength)}</span>
                  </span>
                </Choice>
              ))}
            </div>
            <p className="text-xs text-muted-foreground">{t('apart')}</p>
          </div>
          {azure && (
            <div className="space-y-2">
              <Label htmlFor={`${id}-deployment`}>{tSettings('agent_deploymentLabel')}</Label>
              <Input
                id={`${id}-deployment`}
                spellCheck={false}
                placeholder={tSettings('agent_deploymentPlaceholder')}
                value={deployment}
                onChange={(e) => setDeployment(e.target.value)}
                disabled={locked}
              />
            </div>
          )}

          {/* Dollars are the Admins' to see. */}
          {reader.canChange && (
            <div className="space-y-2" role="group" aria-labelledby={`${id}-limit`}>
              <p id={`${id}-limit`} className="font-medium">
                {t('limit')}
              </p>
              <div className="flex flex-wrap gap-2">
                {limits.map((usd) => (
                  <Choice
                    key={usd}
                    on={limit === usd}
                    disabled={locked}
                    onClick={pick(() => setLimit(usd))}
                  >
                    {money(usd)}
                  </Choice>
                ))}
              </div>
              <p className="text-xs text-muted-foreground">
                {t('limitHelp')}{' '}
                {reader.spentUsd ? t('spent', { amount: money(reader.spentUsd) }) : null}
              </p>
            </div>
          )}

          <div className="rounded-lg bg-muted/50 px-3 py-2">
            <p className="font-medium">{t('same')}</p>
            <p className="text-muted-foreground">{t('sameText')}</p>
          </div>
        </>
      )}

      {message && (
        <p
          role={message.bad ? 'alert' : 'status'}
          className={cn(message.bad && 'text-destructive')}
        >
          {message.text}
        </p>
      )}
      <footer className="flex flex-wrap items-center gap-2">
        <Button variant="outline" onClick={onBack}>
          {t('back')}
        </Button>
        {!reader.canChange ? (
          <p className="text-muted-foreground">{t('adminOnly')}</p>
        ) : own && asksKey ? (
          <Button
            className="ms-auto"
            disabled={
              busy ||
              !apiKey.trim() ||
              (azure && (!deployment.trim() || (!key && !endpoint.trim())))
            }
            onClick={() => run(connect)}
          >
            {t(busy ? 'connecting' : 'connect')}
          </Button>
        ) : (
          <Button
            className="ms-auto"
            disabled={busy || !changed || (own && azure && !deployment.trim())}
            onClick={() => run(save)}
          >
            {t(busy ? 'saving' : 'save')}
          </Button>
        )}
      </footer>
    </section>
  );
}
