'use client';

import { useCallback } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { CONTENT_WRITTEN_KINDS, SUGGESTION_KINDS } from '@/lib/activity-log/actions';
import { CMS_NAMES } from '@/lib/content/cms-names';
import { INTEGRATION_NAMES } from '@/lib/activity-log/integration-names';
import {
  EXPORT_APPS,
  EXPORT_FORMATS,
  TRANSFER_KINDS,
  isExportFormat,
} from '@/lib/activity-log/transfers';
import { isNotificationKind } from '@/lib/notification-preferences';
import { LOG_STREAM_NAMES } from '@/lib/log-stream';
import { weeklyDayDate } from '@/lib/weekly-tracking';
import type { ActivityLogEntry } from '@/lib/actions/activity-log';

export interface ActivityDescription {
  /** What was done: "Changed Ada's role to Manager". */
  text: string;
  /** What it was done to, when the row keeps it: a prompt, a page's title, a site. */
  detail: string | null;
}

const TEAM_ROLES = ['admin', 'manager', 'analyst', 'agency_partner'] as const;

/** What started an agent's run (chat_agent_runs.trigger_kind), as the page says it; a click says nothing. */
const AGENT_TRIGGERS: Readonly<Record<string, 'schedule' | 'event' | 'agent'>> = {
  schedule: 'schedule',
  signal: 'event',
  kpi: 'event',
  watch_rule: 'event',
  agent: 'agent',
};

const str = (value: unknown): string | null =>
  typeof value === 'string' && value.trim() ? value : null;
const num = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) ? value : null;

/**
 * An activity log row in words, in the interface language: the sentence and
 * a second line with what the row kept (Settings › Activity log, and its CSV).
 * Nothing in it comes from a model; names and texts are the workspace's own.
 */
export function useActivityDescription(): (entry: ActivityLogEntry) => ActivityDescription {
  const t = useTranslations('settings.activityLog');
  const tSettings = useTranslations('settings');
  const tFrequency = useTranslations('prompts.frequency');
  const format = useFormatter();

  return useCallback(
    (entry) => {
      const d = entry.details;
      const member = entry.targetName ?? t('aFormerMember');
      const role = (value: unknown) => {
        const name = str(value);
        return name && (TEAM_ROLES as readonly string[]).includes(name)
          ? tSettings(`team_role_${name as (typeof TEAM_ROLES)[number]}`)
          : (name ?? '—');
      };
      const brands = () => {
        if (d.brands === 'all') return t('brandsAll');
        const count = num(d.brands);
        return count === null ? null : t('brandsCount', { count });
      };
      const provider = () => {
        const key = str(d.provider);
        return key && Object.hasOwn(CMS_NAMES, key)
          ? CMS_NAMES[key as keyof typeof CMS_NAMES]
          : (key ?? t('areas.cms'));
      };
      // Any other integration, by its product's name.
      const integration = () => {
        const key = str(d.provider);
        if (key === 'feed_url') return t('productFeed');
        if (key === 'log_webhook') return t('logWebhook');
        return key && Object.hasOwn(INTEGRATION_NAMES, key)
          ? INTEGRATION_NAMES[key]
          : (key ?? t('areas.integration'));
      };
      // The e-mails a save turned on, turned off or changed, by their names.
      const emails = (value: unknown) =>
        (Array.isArray(value) ? value : [])
          .filter(isNotificationKind)
          .map((kind) => tSettings(`yourEmails.kinds.${kind}.name`))
          .join(', ');
      // Stream to your SIEM (00681): where it sends.
      const destination = () => {
        const key = str(d.destination);
        if (key === 'https') return t('streamHttps');
        return key && Object.hasOwn(LOG_STREAM_NAMES, key)
          ? LOG_STREAM_NAMES[key as keyof typeof LOG_STREAM_NAMES]
          : null;
      };
      const lastFour = () => (str(d.lastFour) ? `…${str(d.lastFour)}` : null);
      const texts = () => {
        const list = Array.isArray(d.texts) ? d.texts.map(str).filter(Boolean) : [];
        return list.length > 0 ? list.join(' · ') : null;
      };

      // Not in the app itself: "Through Chat".
      const via = () =>
        d.via === 'chat' || d.via === 'agent' || d.via === 'mcp' ? t(`via.${d.via}`) : null;
      // Suggestions decided at once: their kind and how many.
      const decided = (decision: 'accepted' | 'dismissed') => {
        const kind = SUGGESTION_KINDS.find((k) => k === d.kind);
        return {
          text: kind
            ? t(`actions.suggestion.${decision}_${kind}`, { count: num(d.count) ?? 1 })
            : t(`actions.suggestion.${decision}`),
          detail: via(),
        };
      };

      // Data taken out or brought in: "Prompts · CSV · 120 rows", as far as the row says it.
      const transfer = () => {
        const kind = TRANSFER_KINDS.find((k) => k === d.kind);
        const rows = num(d.rows);
        return (
          [
            kind ? t(`transferKinds.${kind}`) : null,
            isExportFormat(d.format) ? EXPORT_FORMATS[d.format] : null,
            rows === null ? null : t('transferRows', { count: rows }),
          ]
            .filter(Boolean)
            .join(' · ') || null
        );
      };

      // How often prompts run now: "Weekly · Mon", "Daily" or "2× a day".
      const frequency = () =>
        d.frequency === 'weekly'
          ? tFrequency('cellWeekly', {
              day: format.dateTime(weeklyDayDate(num(d.day)), {
                weekday: 'short',
                timeZone: 'UTC',
              }),
            })
          : tFrequency('cellDaily', { count: num(d.runs) ?? 1 });

      switch (entry.action) {
        case 'team.member_invited':
          return {
            text: t('actions.team.member_invited', { role: role(d.role) }),
            detail: brands(),
          };
        case 'team.invite_revoked':
          return { text: t('actions.team.invite_revoked'), detail: null };
        case 'team.member_removed':
          return { text: t('actions.team.member_removed', { member }), detail: null };
        // At their first company sign-in (SSO).
        case 'team.member_joined':
          return { text: t('actions.team.member_joined'), detail: null };
        case 'team.role_changed':
          return {
            // A custom role (00670) by its name, else the built-in role's.
            text: t('actions.team.role_changed', {
              member,
              role: str(d.customRole) ?? role(d.role),
            }),
            detail: str(d.previousRole) ? t('previousRole', { role: role(d.previousRole) }) : null,
          };
        case 'team.brand_access_changed':
          return { text: t('actions.team.brand_access_changed', { member }), detail: brands() };
        case 'team.custom_role_created':
          return { text: t('actions.team.custom_role_created'), detail: str(d.name) };
        case 'team.custom_role_updated':
          return { text: t('actions.team.custom_role_updated'), detail: str(d.name) };
        case 'team.custom_role_deleted':
          return { text: t('actions.team.custom_role_deleted'), detail: str(d.name) };
        // SCIM (00674): which token, by its last four characters.
        case 'team.scim_token_created':
          return { text: t('actions.team.scim_token_created'), detail: lastFour() };
        case 'team.scim_token_replaced':
          return { text: t('actions.team.scim_token_replaced'), detail: lastFour() };
        case 'team.scim_token_revoked':
          return { text: t('actions.team.scim_token_revoked'), detail: lastFour() };
        // SCIM groups (00676): the group, by its name.
        case 'team.scim_group_mapped':
          return {
            text: t('actions.team.scim_group_mapped', { role: role(d.role) }),
            detail: str(d.name),
          };
        case 'team.scim_group_unmapped':
          return { text: t('actions.team.scim_group_unmapped'), detail: str(d.name) };
        // Google Workspace (00687): which directory, by its customer ID.
        case 'team.google_workspace_connected':
          return { text: t('actions.team.google_workspace_connected'), detail: str(d.customerId) };
        case 'team.google_workspace_disconnected':
          return {
            text: t('actions.team.google_workspace_disconnected'),
            detail: str(d.customerId),
          };
        case 'team.google_workspace_removals_confirmed':
          return {
            text: t('actions.team.google_workspace_removals_confirmed', {
              count: typeof d.removed === 'number' ? d.removed : 0,
            }),
            detail: null,
          };
        case 'team.team_created':
          return { text: t('actions.team.team_created'), detail: str(d.name) };
        case 'team.team_updated':
          return { text: t('actions.team.team_updated'), detail: str(d.name) };
        case 'team.team_deleted':
          return { text: t('actions.team.team_deleted'), detail: str(d.name) };
        case 'team.member_team_changed':
          return str(d.team)
            ? { text: t('actions.team.member_team_joined', { member }), detail: str(d.team) }
            : { text: t('actions.team.member_team_left', { member }), detail: null };
        // Sign-out after inactivity (00678): the new limit, or off.
        case 'team.idle_sign_out_changed': {
          const minutes = num(d.minutes);
          return minutes === null
            ? { text: t('actions.team.idle_sign_out_off'), detail: null }
            : {
                text: t('actions.team.idle_sign_out_changed'),
                detail: tSettings('idleSignOut.duration', { minutes }),
              };
        }
        case 'brand.created':
          return { text: t('actions.brand.created'), detail: str(d.name) };
        case 'brand.deleted':
          return { text: t('actions.brand.deleted'), detail: str(d.name) };
        case 'brand.paused':
          return { text: t('actions.brand.paused'), detail: null };
        case 'brand.resumed':
          return { text: t('actions.brand.resumed'), detail: null };
        case 'brand.settings_saved':
          return { text: t('actions.brand.settings_saved'), detail: null };
        case 'prompt.added':
          return { text: t('actions.prompt.added'), detail: str(d.text) };
        case 'prompt.deleted':
          return { text: t('actions.prompt.deleted'), detail: str(d.text) };
        case 'prompt.bulk_added':
          return {
            text: t('actions.prompt.bulk_added', { count: num(d.count) ?? 0 }),
            detail: texts(),
          };
        case 'prompt.bulk_deleted':
          return {
            text: t('actions.prompt.bulk_deleted', { count: num(d.count) ?? 0 }),
            detail: texts(),
          };
        case 'prompt.paused':
          return { text: t('actions.prompt.paused'), detail: str(d.text) };
        case 'prompt.resumed':
          return { text: t('actions.prompt.resumed'), detail: str(d.text) };
        case 'prompt.bulk_paused':
          return {
            text: t('actions.prompt.bulk_paused', { count: num(d.count) ?? 0 }),
            detail: texts(),
          };
        case 'prompt.bulk_resumed':
          return {
            text: t('actions.prompt.bulk_resumed', { count: num(d.count) ?? 0 }),
            detail: texts(),
          };
        case 'prompt.frequency_changed':
          return {
            text: t('actions.prompt.frequency_changed', { frequency: frequency() }),
            detail: str(d.text),
          };
        case 'prompt.bulk_frequency_changed':
          return {
            text: t('actions.prompt.bulk_frequency_changed', {
              count: num(d.count) ?? 0,
              frequency: frequency(),
            }),
            detail: texts(),
          };
        case 'cms.draft_sent': {
          const count = num(d.count);
          const text =
            count !== null && count > 1
              ? t('actions.cms.drafts_sent', { count, provider: provider() })
              : d.mode === 'live'
                ? t('actions.cms.draft_published', { provider: provider() })
                : t('actions.cms.draft_sent', { provider: provider() });
          const byAgent = str(d.agentRunId) ? t('byAgent') : null;
          const detail = [str(d.title), byAgent].filter(Boolean).join(' · ');
          return { text, detail: detail || null };
        }
        case 'cms.connected':
          return {
            text: t('actions.cms.connected', { provider: provider() }),
            detail: str(d.site),
          };
        case 'cms.disconnected':
          return {
            text: t('actions.cms.disconnected', { provider: provider() }),
            detail: str(d.site),
          };
        // An agent's run (usage.ts): what started it, how it ended when it didn't finish, its skills.
        case 'agent.run_ended': {
          const name = str(d.name);
          const skills = Array.isArray(d.skills) ? d.skills.map(str).filter(Boolean) : [];
          const started = AGENT_TRIGGERS[str(d.trigger) ?? ''];
          const detail = [
            d.status === 'failed'
              ? t('runFailed')
              : d.status === 'stopped'
                ? t('runStopped')
                : null,
            started ? t(`runStarted.${started}`) : null,
            skills.length > 0
              ? t('runSkills', { count: skills.length, list: skills.join(', ') })
              : null,
          ].filter(Boolean);
          return {
            text: name
              ? t('actions.agent.run_ended', { name })
              : t('actions.agent.run_ended_deleted'),
            detail: detail.join(' · ') || null,
          };
        }
        case 'agent.skill_used': {
          const how = [
            d.pickedByChat === true ? t('skillPickedByChat') : null,
            d.scheduled === true ? t('runStarted.schedule') : null,
          ].filter(Boolean);
          return {
            text: t('actions.agent.skill_used', { name: str(d.name) ?? '—' }),
            detail: how.join(' · ') || null,
          };
        }
        case 'content.written': {
          const kind = CONTENT_WRITTEN_KINDS.find((k) => k === d.kind);
          return {
            text: t('actions.content.written'),
            detail:
              [kind ? t(`contentKinds.${kind}`, { count: num(d.count) ?? 1 }) : null, via()]
                .filter(Boolean)
                .join(' · ') || null,
          };
        }
        case 'suggestion.accepted':
          return decided('accepted');
        case 'suggestion.dismissed':
          return decided('dismissed');
        case 'site_audit.started':
          return {
            text: t('actions.site_audit.started', { count: num(d.count) ?? 1 }),
            detail: via(),
          };
        // Data taken out or brought in: its kind, format and rows (transfers.ts).
        case 'export.downloaded':
          return { text: t('actions.export.downloaded'), detail: transfer() };
        case 'export.sent':
          return {
            text: t('actions.export.sent', {
              app: EXPORT_APPS[str(d.app) as keyof typeof EXPORT_APPS] ?? t('anApp'),
            }),
            detail: transfer(),
          };
        case 'import.added':
          return { text: t('actions.import.added'), detail: transfer() };
        case 'data.export_started':
          return {
            text:
              d.scope === 'brands'
                ? t('actions.data.export_started_brands')
                : t('actions.data.export_started'),
            detail: brands(),
          };
        case 'data.export_downloaded':
          return { text: t('actions.data.export_downloaded'), detail: brands() };
        case 'security.ip_allowlist_enabled':
          return {
            text: t('actions.security.ip_allowlist_enabled'),
            detail: num(d.count) === null ? null : t('rangesCount', { count: num(d.count) ?? 0 }),
          };
        case 'security.ip_allowlist_disabled':
          return { text: t('actions.security.ip_allowlist_disabled'), detail: null };
        case 'security.ip_rule_added':
          return {
            text: t('actions.security.ip_rule_added'),
            detail: [str(d.cidr), str(d.label)].filter(Boolean).join(' · ') || null,
          };
        case 'security.ip_rule_removed':
          return {
            text: t('actions.security.ip_rule_removed'),
            detail: [str(d.cidr), str(d.label)].filter(Boolean).join(' · ') || null,
          };
        case 'security.ip_refused': {
          const via = str(d.via);
          return {
            text: t('actions.security.ip_refused'),
            detail: via === 'api' || via === 'mcp' || via === 'dashboard' ? t(`via.${via}`) : null,
          };
        }
        // Company sign-in (SSO, 00639): what new people get, and whether it's the only way in.
        case 'security.sso_settings_changed':
          return {
            text: t('actions.security.sso_settings_changed'),
            detail: [
              typeof d.enforce === 'boolean'
                ? d.enforce
                  ? tSettings('sso.enforce')
                  : t('otherSignIns')
                : null,
              str(d.role)
                ? t('newPeople', { access: [role(d.role), brands()].filter(Boolean).join(', ') })
                : null,
            ]
              .filter(Boolean)
              .join(' · '),
          };
        case 'security.sso_connected':
        case 'security.sso_changed':
        case 'security.sso_disconnected':
          return {
            text: t(`actions.security.${entry.action.slice('security.'.length) as 'sso_changed'}`),
            detail: str(d.domains),
          };
        // The session's first page (00714): how it signed in, and two-factor.
        case 'sign_in.signed_in': {
          const method = str(d.method);
          return {
            text:
              method === 'sso' || method === 'password' || method === 'social' || method === 'link'
                ? t(`actions.sign_in.signed_in_${method}`)
                : t('actions.sign_in.signed_in'),
            detail: d.twoFactor === true ? t('twoFactor') : null,
          };
        }
        // An API key, by its own label.
        case 'api_key.created':
          return { text: t('actions.api_key.created'), detail: str(d.name) };
        case 'api_key.revoked':
          return { text: t('actions.api_key.revoked'), detail: str(d.name) };
        case 'connection.mcp_connected':
          return {
            text: t('actions.connection.mcp_connected', { app: str(d.app) ?? t('anApp') }),
            detail:
              typeof d.canChange === 'boolean' ? t(d.canChange ? 'mcpWrite' : 'mcpRead') : null,
          };
        case 'connection.mcp_disconnected': {
          const ended = str(d.ended);
          return {
            text: t('actions.connection.mcp_disconnected', { app: str(d.app) ?? t('anApp') }),
            detail:
              ended === 'app' || ended === 'member_left' || ended === 'reuse'
                ? t(`mcpEnded.${ended}`)
                : null,
          };
        }
        // The brand's webhook: its host only, never the address.
        case 'connection.webhook_added':
        case 'connection.webhook_changed': {
          const events = num(d.events);
          return {
            text: t(
              `actions.connection.${entry.action.slice('connection.'.length) as 'webhook_added'}`,
            ),
            detail:
              [
                str(d.host),
                events === null ? null : t('webhookEvents', { count: events }),
                d.active === false ? t('webhookPaused') : null,
              ]
                .filter(Boolean)
                .join(' · ') || null,
          };
        }
        case 'connection.webhook_resent':
          return { text: t('actions.connection.webhook_resent'), detail: str(d.event) };
        case 'integration.connected':
        case 'integration.changed':
        case 'integration.paused':
        case 'integration.resumed':
        case 'integration.disconnected':
          return {
            text: t(
              `actions.integration.${entry.action.slice('integration.'.length) as 'connected'}`,
              { provider: integration() },
            ),
            detail: str(d.name),
          };
        // A public link: what it opens, never its address.
        case 'share.link_created':
        case 'share.link_revoked': {
          const days = num(d.days);
          return {
            text: t(`actions.share.${entry.action.slice('share.'.length) as 'link_created'}`, {
              kind: str(d.kind) ?? 'content',
            }),
            detail:
              [
                str(d.title),
                days === null ? null : t('shareDays', { count: days }),
                d.csv === true ? t('shareCsv') : null,
              ]
                .filter(Boolean)
                .join(' · ') || null,
          };
        }
        case 'notification.choices_changed': {
          const [on, off, changed] = [emails(d.on), emails(d.off), emails(d.changed)];
          const only = on && !off && !changed ? 'on' : off && !on && !changed ? 'off' : null;
          return only
            ? { text: t(`actions.notification.choices_${only}`), detail: on || off }
            : {
                text: t('actions.notification.choices_changed'),
                detail:
                  [
                    on && t('emailsOn', { list: on }),
                    off && t('emailsOff', { list: off }),
                    changed && t('emailsChanged', { list: changed }),
                  ]
                    .filter(Boolean)
                    .join(' · ') || null,
              };
        }
        case 'stream.created':
        case 'stream.updated':
        case 'stream.paused':
        case 'stream.resumed':
        case 'stream.removed':
          return {
            text: t(`actions.stream.${entry.action.slice('stream.'.length) as 'created'}`),
            detail: destination(),
          };
      }
    },
    [t, tSettings, tFrequency, format],
  );
}
