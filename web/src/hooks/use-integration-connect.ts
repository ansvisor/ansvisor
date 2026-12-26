'use client';

import { useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { useUpgradeGate } from '@/components/providers/upgrade-gate';
import type { IntegrationProvider, IntegrationStatus } from '@/lib/actions/integrations';
import {
  readIntegrationStatus,
  startIntegrationConnect,
  type IntegrationFailure,
} from '@/lib/integrations-client';

/** How long the popup flow waits for Composio to report the account (#577). */
const CONNECT_DEADLINE_MS = 120_000;
const CONNECT_POLL_MS = 3000;

/** What a Connect that couldn't start says (a read-only workspace opens the upgrade dialog). */
const CONNECT_ERRORS = {
  timeout: 'integrations_connectTimedOut',
  forbidden: 'integrations_connectForbidden',
  failed: 'integrations_connectFailed',
} as const satisfies Record<Exclude<IntegrationFailure, 'subscription'>, string>;

/**
 * Connect a Google integration in an OAuth popup, polling until Composio
 * reports the account connected. Shared by Settings › Integrations and AI
 * Traffic's data sources strip, so the user connects from where they are
 * and never leaves the page. A blocked popup falls back to the same tab,
 * and `callbackUrl` is where Composio sends them back.
 *
 * `onStatus` hears the outcome: 'connected', and what the check said once
 * the popup read as closed (it may be open still, so the checks go on). An unmounted caller stops polling.
 * On a read-only workspace (plan not active) `connect` opens the upgrade
 * dialog instead. The calls go from the browser (lib/integrations-client.ts),
 * so Connect never waits behind a page's server actions, and one that can't
 * start says why.
 */
export function useIntegrationConnect(
  provider: IntegrationProvider,
  {
    label,
    callbackUrl,
    onStatus,
  }: {
    label: string;
    callbackUrl: () => string;
    onStatus: (status: IntegrationStatus) => void;
  },
) {
  const [connecting, setConnecting] = useState(false);
  const { guard, openUpgrade } = useUpgradeGate();
  const t = useTranslations('settings');
  const tActions = useTranslations('readOnly.actions');
  // Bumped to stop a poll: a newer attempt, or the caller unmounting.
  const pollGen = useRef(0);

  useEffect(() => {
    const gens = pollGen;
    return () => {
      gens.current++;
    };
  }, []);

  const connect = async () => {
    setConnecting(true);
    const gen = ++pollGen.current;
    try {
      const started = await startIntegrationConnect(provider, callbackUrl());
      if (!started.ok) {
        if (started.reason === 'subscription') openUpgrade();
        else toast.error(t(CONNECT_ERRORS[started.reason], { label }));
        return;
      }
      const redirectUrl = started.value;

      const popup = window.open(redirectUrl, `${provider}-oauth`, 'width=560,height=720');
      if (!popup) {
        // Popup blocked — same-tab fallback; status resolves on return.
        window.location.href = redirectUrl;
        return;
      }

      const deadline = Date.now() + CONNECT_DEADLINE_MS;
      let closed = false;
      while (Date.now() < deadline && pollGen.current === gen) {
        await new Promise((r) => setTimeout(r, CONNECT_POLL_MS));
        if (pollGen.current !== gen) return;
        // A read that fails is transient: keep polling until the deadline.
        const result = await readIntegrationStatus(provider);
        if (result.ok && result.value === 'connected') {
          onStatus('connected');
          toast.success(t('integrations_connectedToast', { label }));
          popup.close();
          return;
        }
        if (pollGen.current !== gen) return;
        if (popup.closed && !closed) {
          // Closed, or a page sent with Cross-Origin-Opener-Policy, which
          // reads as closed while it is open: the button is given back, and
          // the checks go on quietly.
          closed = true;
          onStatus(result.ok ? result.value : 'not_connected');
          setConnecting(false);
        }
      }
      if (pollGen.current === gen && !closed) {
        toast.error(t('integrations_timedOut'));
      }
    } catch (err) {
      console.error(`Failed to connect ${provider}:`, err);
      toast.error(t('integrations_connectFailed', { label }));
    } finally {
      if (pollGen.current === gen) setConnecting(false);
    }
  };

  return { connecting, connect: guard(connect, { action: tActions('connectIntegrations') }) };
}
