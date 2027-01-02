'use client';

import { type ReactNode } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { ExternalLink } from 'lucide-react';
import { useEarlyAccess } from '@/components/early-access/context';
import { CHOOSE_PLAN_HREF, useUpgradeDialog } from '@/components/providers/upgrade-gate';
import { AIProviderAvatar, resolveAIProvider } from '@/components/ai-provider-avatar';
import { CardImage, CardImageRow } from '@/components/card-image';
import { Button } from '@/components/ui/button';
import { buttonVariants } from '@/components/ui/button-variants';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { PageLoading } from '@/components/ui/page-loading';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { TABLE_SURFACE } from '@/components/ui/table-surface';
import { ValueBar } from '@/components/ui/value-bar';
import { CONTACT_SALES_URL, PLANS } from '@/config/plans';
import { useKeptRead } from '@/hooks/use-kept-read';
import { useFeatureGate } from '@/hooks/use-feature-gate';
import { Link } from '@/i18n/navigation';
import type { AdsCampaign } from '@/lib/ads/api';
import { GOOGLE_ADS_LIVE } from '@/lib/ads/channels';
import type { AdsPeriod, AdsTab } from '@/lib/ads/tabs';
import { useAdsReads } from '@/lib/ads/use-ads-reads';
import { useBrandStore } from '@/stores/use-brand-store';
import { cn } from '@/lib/utils';

const COLUMNS = [
  'campaign',
  'channel',
  'status',
  'spend',
  'clicks',
  'cpc',
  'conversions',
  'costPerConversion',
] as const;
/** Columns that hold numbers, aligned to the end. */
const NUMERIC = new Set<string>(['spend', 'clicks', 'cpc', 'conversions', 'costPerConversion']);
/** Not read from ChatGPT Ads yet: shown only beside a campaign that has them. */
const CONVERSIONS = new Set<string>(['conversions', 'costPerConversion']);
const SAFETY = ['click', 'agents', 'cap', 'billing'] as const;

/**
 * "Your plan" (ADS-01 §3.4, §8): on Growth, read-only, with Compare plans
 * and Add Ads add-on; on Enterprise (and self-hosted), one line and no
 * upsell. Compare plans opens the plan dialog while the workspace is
 * read-only or on the demo brand, and otherwise Billing's plans, as Chat's
 * does: the dialog says the plan ended. The add-on has no price yet (owner,
 * 2026-11-11), so it opens the contact form Enterprise and add-ons are
 * asked for by (CONTACT_SALES_URL).
 */
function PlanStrip() {
  const t = useTranslations('ads.campaigns');
  const { planId, planName, isCloud } = useFeatureGate();
  const upgrade = useUpgradeDialog();
  const full = !isCloud || planId === 'enterprise';
  const outline = buttonVariants({ variant: 'outline', size: 'sm' });
  return (
    <div
      data-slot="ads-plan"
      className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border bg-muted/30 px-4 py-3 text-sm"
    >
      <span className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
        {t('yourPlan')}
      </span>
      <b>{planName}</b>
      <span className="text-muted-foreground">
        {full ? t('full') : t('readOnly', { plan: PLANS.enterprise.name })}
      </span>
      {!full && (
        <span className="ms-auto flex gap-2">
          {upgrade?.isLocked ? (
            <Button
              variant="outline"
              size="sm"
              data-action="plan.compare"
              onClick={() => upgrade.openUpgrade()}
            >
              {t('compare')}
            </Button>
          ) : (
            <Link href={CHOOSE_PLAN_HREF} data-action="plan.compare" className={outline}>
              {t('compare')}
            </Link>
          )}
          <a
            href={CONTACT_SALES_URL}
            target="_blank"
            rel="noopener noreferrer"
            title={t('addonHint')}
            data-action="plan.addAdsAddon"
            className={buttonVariants({ size: 'sm' })}
          >
            {t('addon')}
            <ExternalLink aria-hidden />
          </a>
        </span>
      )}
    </div>
  );
}

/** The brand's campaigns over the period: undefined while read, null when the read failed. */
function useCampaigns(brandId: string | null, period: AdsPeriod) {
  const { readAdsCampaigns } = useAdsReads();
  const { value, failed } = useKeptRead(
    'ads-campaigns',
    readAdsCampaigns,
    brandId ? [brandId, period] : null,
  );
  return failed ? null : value;
}

/** The AI platform or engine a channel belongs to, for its logo. */
const CHANNEL_MARK = { chatgpt: 'chatgpt', google: 'google-aio' } as const;

/** The period's totals, where every campaign is in one currency: amounts in different ones are never added. */
function totalsOf(campaigns: readonly AdsCampaign[]) {
  const currency = campaigns[0]?.currencyCode;
  if (!currency || campaigns.some((c) => c.currencyCode !== currency)) return null;
  const spend = campaigns.reduce((sum, c) => sum + c.spend, 0);
  const clicks = campaigns.reduce((sum, c) => sum + c.clicks, 0);
  return { currency, spend, clicks, cpc: clicks > 0 ? spend / clicks : null };
}

/** The spend, clicks and CPC of every campaign together, above the table. */
function Totals({ campaigns }: { campaigns: readonly AdsCampaign[] }) {
  const t = useTranslations('ads.campaigns');
  const format = useFormatter();
  const totals = totalsOf(campaigns);
  if (!totals) return null;
  const money = (value: number) =>
    format.number(value, { style: 'currency', currency: totals.currency });
  return (
    <CardImageRow card="ads-campaign-figures" className="grid gap-3 sm:grid-cols-3">
      {[
        ['spend', t('columns.spend'), money(totals.spend)] as const,
        ['clicks', t('columns.clicks'), format.number(totals.clicks)] as const,
        ['cpc', t('costPerClick'), totals.cpc === null ? '—' : money(totals.cpc)] as const,
      ].map(([key, label, value]) => (
        <Card key={key} size="sm" data-slot="ads-campaign-total" data-total={key}>
          <CardContent className="space-y-1">
            <p className="text-xs font-medium text-muted-foreground">{label}</p>
            <p className="text-2xl font-semibold tabular-nums">{value}</p>
          </CardContent>
        </Card>
      ))}
    </CardImageRow>
  );
}

/** A campaign's status: a dot and its word, green while it runs. */
function Status({ status }: { status: NonNullable<AdsCampaign['status']> }) {
  const t = useTranslations('ads.campaigns.statuses');
  const active = status === 'active';
  return (
    <span
      data-status={status}
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium',
        active
          ? 'bg-green-50 text-green-800 dark:bg-green-950 dark:text-green-300'
          : 'bg-muted text-muted-foreground',
      )}
    >
      <span
        aria-hidden
        className={cn('size-1.5 rounded-full', active ? 'bg-green-600' : 'bg-muted-foreground/60')}
      />
      {t(status)}
    </span>
  );
}

/** One message across the table, with an optional action under it. */
function TableNote({
  title,
  note,
  columns,
  children,
}: {
  title: string;
  note?: string;
  columns: number;
  children?: ReactNode;
}) {
  return (
    <TableRow className="hover:bg-transparent">
      <TableCell colSpan={columns} className="py-10 text-center whitespace-normal">
        <p className="font-medium">{title}</p>
        {note && <p className="text-xs text-muted-foreground">{note}</p>}
        {children && <div className="mt-3">{children}</div>}
      </TableCell>
    </TableRow>
  );
}

/** A campaign's row: its numbers in its account's currency. */
function CampaignRow({
  campaign,
  account,
  conversions,
  topSpend,
}: {
  campaign: AdsCampaign;
  account: string | null;
  /** The table has the conversions columns. */
  conversions: boolean;
  /** The largest spend in this campaign's currency. */
  topSpend: number;
}) {
  const t = useTranslations('ads.campaigns');
  const format = useFormatter();
  // ChatGPT Ads' conversions aren't read yet (server lib/ads/chatgpt-ads.js): not measured, not 0.
  const converts = campaign.platform !== 'chatgpt';
  const money = (value: number | null) =>
    value === null
      ? '—'
      : campaign.currencyCode
        ? format.number(value, { style: 'currency', currency: campaign.currencyCode })
        : format.number(value, { maximumFractionDigits: 2 });
  return (
    <TableRow data-slot="ads-campaign">
      <TableCell className="max-w-64">
        <div className="flex items-center gap-2.5">
          <span
            aria-hidden
            className="flex size-8 shrink-0 items-center justify-center rounded-lg border bg-background"
          >
            <AIProviderAvatar
              plain
              provider={resolveAIProvider(CHANNEL_MARK[campaign.platform])}
              className="size-4"
            />
          </span>
          <div className="min-w-0">
            <p className="truncate font-medium">{campaign.name ?? campaign.campaignId}</p>
            {account && <p className="truncate text-xs text-muted-foreground">{account}</p>}
          </div>
        </div>
      </TableCell>
      <TableCell>{t(`channels.${campaign.platform}`)}</TableCell>
      <TableCell>{campaign.status ? <Status status={campaign.status} /> : '—'}</TableCell>
      <TableCell className="text-end tabular-nums">
        <span className="font-medium">{money(campaign.spend)}</span>
        <ValueBar value={campaign.spend} max={topSpend} className="ms-auto mt-1.5 w-28" />
      </TableCell>
      <TableCell className="text-end tabular-nums">{format.number(campaign.clicks)}</TableCell>
      <TableCell className="text-end tabular-nums">{money(campaign.cpc)}</TableCell>
      {conversions && (
        <>
          <TableCell className="text-end tabular-nums">
            {converts ? format.number(campaign.conversions, { maximumFractionDigits: 2 }) : '—'}
          </TableCell>
          <TableCell className="text-end tabular-nums">
            {money(converts ? campaign.costPerConversion : null)}
          </TableCell>
        </>
      )}
    </TableRow>
  );
}

/**
 * Ads' Campaigns (ADS-01 §3.4, mockup `#cmp`; Phase 1, P1): the plan strip,
 * each campaign of the brand's connected ad accounts over the period, from
 * the daily sync, Google Ads and ChatGPT Ads in one table, and the Safety
 * rules as text. With no account connected, the table says how to connect
 * one. Read only: nothing here spends or changes an ad account.
 */
export function AdsCampaigns({
  period,
  onOpenTab,
}: {
  period: AdsPeriod;
  onOpenTab: (tab: AdsTab) => void;
}) {
  const t = useTranslations('ads.campaigns');
  const tTabs = useTranslations('ads.tabs');
  const brandId = useBrandStore((s) => s.activeBrandId);
  const early = useEarlyAccess() !== null;
  const read = useCampaigns(brandId, period);
  const accountName = new Map(
    (read?.accounts ?? []).map((a) => [a.id, a.name ?? a.externalId] as const),
  );
  const attention = (read?.accounts ?? []).filter((a) => a.status !== 'active').length;
  const connections = (
    <Button
      variant="outline"
      size="sm"
      data-action="cmp.connections"
      onClick={() => onOpenTab('con')}
    >
      {t('openConnections')}
    </Button>
  );

  const campaigns = read?.campaigns ?? [];
  const conversions = GOOGLE_ADS_LIVE || campaigns.some((c) => c.platform !== 'chatgpt');
  const columns = COLUMNS.filter((column) => conversions || !CONVERSIONS.has(column));
  const topSpend = (currency: string | null) =>
    Math.max(0, ...campaigns.filter((c) => c.currencyCode === currency).map((c) => c.spend));

  let body: ReactNode;
  if (read === undefined) {
    body = (
      <TableRow className="hover:bg-transparent">
        <TableCell colSpan={columns.length}>
          <PageLoading className="min-h-48" />
        </TableCell>
      </TableRow>
    );
  } else if (read === null) {
    body = <TableNote columns={columns.length} title={t('failed')} />;
  } else if (!read.accounts.length) {
    body = (
      <TableNote
        columns={columns.length}
        title={t('empty')}
        note={t(GOOGLE_ADS_LIVE ? 'emptyNote' : 'emptyNoteChatGpt')}
      >
        {connections}
      </TableNote>
    );
  } else if (!read.campaigns.length) {
    const neverRead = read.accounts.every((a) => !a.lastSyncedAt);
    body = (
      <TableNote columns={columns.length} title={neverRead ? t('firstRead') : t('noneInPeriod')} />
    );
  } else {
    body = read.campaigns.map((campaign) => (
      <CampaignRow
        key={`${campaign.accountId}|${campaign.campaignId}`}
        campaign={campaign}
        account={accountName.get(campaign.accountId) ?? null}
        conversions={conversions}
        topSpend={topSpend(campaign.currencyCode)}
      />
    ));
  }

  return (
    <div data-slot="ads-campaigns" className="space-y-3">
      {/* Early access has its own way in, whatever the plan. */}
      {!early && <PlanStrip />}
      {attention > 0 && (
        <div
          data-slot="ads-campaigns-attention"
          className="flex flex-wrap items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-800 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-300"
        >
          <span>{t('attention', { count: attention })}</span>
          <span className="ms-auto">{connections}</span>
        </div>
      )}
      <Totals campaigns={campaigns} />
      <div data-card="box" className="space-y-1.5">
        <div data-card-image="skip" className="flex min-h-6 items-center justify-between gap-2">
          <h2 className="text-xs font-medium text-muted-foreground">{tTabs('cmp')}</h2>
          {!!read?.campaigns.length && <CardImage card="ads-campaigns" title={tTabs('cmp')} />}
        </div>
        <div className={cn('overflow-hidden rounded-xl border', TABLE_SURFACE)}>
          <Table className="[&_td]:px-3.5 [&_td]:py-3 [&_th]:px-3.5">
            <TableHeader>
              <TableRow>
                {columns.map((column) => (
                  <TableHead key={column} className={NUMERIC.has(column) ? 'text-end' : undefined}>
                    {t(`columns.${column}`)}
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>{body}</TableBody>
          </Table>
        </div>
        {!!read?.campaigns.length && (
          <p className="pt-1.5 text-xs text-muted-foreground">{t('currencyNote')}</p>
        )}
      </div>
      <Card size="sm" data-slot="ads-safety">
        <CardHeader>
          <CardTitle>{t('safety.title')}</CardTitle>
          <CardDescription>{t('safety.note')}</CardDescription>
        </CardHeader>
        <CardContent>
          <ul className="list-disc space-y-1 ps-5 text-sm">
            {SAFETY.map((rule) => (
              // Billing names Google and Microsoft only once Google Ads is live (lib/ads/channels.ts).
              <li key={rule}>
                {t(`safety.${rule === 'billing' && !GOOGLE_ADS_LIVE ? 'billingChatGpt' : rule}`)}
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>
    </div>
  );
}
