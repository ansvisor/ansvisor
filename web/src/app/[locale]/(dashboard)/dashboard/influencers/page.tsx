'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { HeaderWithAiUsage } from '@/components/ai-usage/ai-usage-meter';
import { CardImageScope } from '@/components/card-image';
import { CreatorsDiscover } from '@/components/creators/discover';
import {
  CreatorsBoard,
  CreatorsFollowing,
  CreatorsMonday,
  CreatorsResults,
} from '@/components/creators/followed';
import type { CreatorActions } from '@/components/creators/parts';
import { CreatorDialog } from '@/components/creators/person-dialog';
import { FirstRunEmptyState } from '@/components/first-run/first-run-empty-state';
import { useUpgradeGate } from '@/components/providers/upgrade-gate';
import { Button } from '@/components/ui/button';
import { PageLoading } from '@/components/ui/page-loading';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useFirstRun } from '@/hooks/use-first-run';
import { useKeptRead } from '@/hooks/use-kept-read';
import { useCaughtErrorText } from '@/hooks/use-server-error';
import {
  joinCreator,
  setCreatorFollowed,
  updateCreator,
  type CreatorAccount,
  type CreatorRow,
} from '@/lib/actions/creators';
import {
  getNotificationPreferences,
  saveNotificationPreferences,
} from '@/lib/actions/notification-preferences';
import { readUrlChoice, writeUrlParams } from '@/lib/url-state';
import { getCreators } from '@/lib/visibility-reads';
import { useBrandStore } from '@/stores/use-brand-store';

const VIEWS = ['discover', 'following', 'contact', 'results'] as const;
type View = (typeof VIEWS)[number];

const accountOf = ({ key, label, url }: CreatorAccount): CreatorAccount => ({ key, label, url });

/**
 * Influencers (00838): the people and communities AI answers cite for the
 * brand's prompts. Discover them, follow them, keep where the contact stands,
 * and see what changed once their piece is out. Read from the stored
 * citations; Ansvisor writes to nobody.
 */
export default function InfluencersPage() {
  const t = useTranslations('creators');
  const tActions = useTranslations('readOnly.actions');
  const errorText = useCaughtErrorText();
  const { guard } = useUpgradeGate();
  const brandId = useBrandStore((s) => s.activeBrandId);
  const firstRun = useFirstRun();
  const [view, setView] = useState<View>('discover');
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one read of the URL after mount
    setView(readUrlChoice('tab', VIEWS, 'discover'));
  }, []);

  const {
    value: page,
    failed,
    reload,
    retry,
    update,
  } = useKeptRead('creators', getCreators, brandId ? [brandId] : null);
  const creators = page?.creators ?? [];
  const followed = creators.filter((c) => c.follow);
  const opened = creators.find((c) => c.key === openKey) ?? null;

  /** Shows a change at once, and takes it back when it couldn't be saved. */
  const patch = (key: string, change: (creator: CreatorRow) => CreatorRow) =>
    update((now) => ({
      ...now,
      creators: now.creators.map((c) => (c.key === key ? change(c) : c)),
    }));
  const save = async (creator: CreatorRow, next: CreatorRow['follow'], write: Promise<void>) => {
    patch(creator.key, (c) => ({ ...c, follow: next }));
    try {
      await write;
      return true;
    } catch (err) {
      patch(creator.key, (c) => ({ ...c, follow: creator.follow }));
      toast.error(errorText(err, t('saveFailed')));
      return false;
    }
  };

  const actions: CreatorActions | null =
    page?.canEdit && brandId
      ? {
          follow: guard(
            async (creator, on) => {
              const saved = await save(
                creator,
                on ? { stage: 'following', note: '', liveOn: null } : null,
                setCreatorFollowed({ brandId, account: accountOf(creator), followed: on }),
              );
              if (!saved || !on) return;
              toast.success(t('followedToast', { name: creator.label }));
              // Followed before: their stage and note come back with the list.
              await reload();
            },
            { action: tActions('followCreators') },
          ),
          change: guard(
            async (creator, change) => {
              if (!creator.follow) return;
              const liveOn =
                change.stage === 'live' && change.liveOn === undefined
                  ? new Date().toISOString().slice(0, 10)
                  : (change.liveOn ?? creator.follow.liveOn);
              await save(
                creator,
                {
                  ...creator.follow,
                  ...change,
                  liveOn: 'liveOn' in change ? (change.liveOn ?? null) : liveOn,
                },
                updateCreator({ brandId, key: creator.key, change }),
              );
            },
            { action: tActions('followCreators') },
          ),
          join: guard(
            async (account, to) => {
              try {
                await joinCreator({ brandId, account: accountOf(account), to });
                await reload();
                toast.success(t(to ? 'person.joined' : 'person.separated'));
              } catch (err) {
                toast.error(errorText(err, t('saveFailed')));
              }
            },
            { action: tActions('followCreators') },
          ),
        }
      : null;

  /** The person's own e-mail choice, for this brand; their other choices stay as they are. */
  const turnOnMonday = async () => {
    if (!brandId) return;
    try {
      const { choices } = await getNotificationPreferences();
      await saveNotificationPreferences({
        ...choices,
        brands: {
          ...choices.brands,
          [brandId]: { ...choices.brands[brandId], creators_week: 'weekly' },
        },
      });
      update((now) => ({ ...now, monday: true }));
      toast.success(t('monday.saved'));
    } catch (err) {
      toast.error(errorText(err, t('saveFailed')));
    }
  };

  const pick = (next: View) => {
    setView(next);
    writeUrlParams({ tab: next === 'discover' ? null : next });
  };
  const open = (creator: CreatorRow) => setOpenKey(creator.key);

  return (
    <CardImageScope range="">
      <div className="space-y-4">
        <HeaderWithAiUsage>
          <div className="min-w-0">
            <h1 className="text-2xl font-bold tracking-tight">{t('title')}</h1>
            <p className="mt-1 text-sm text-muted-foreground">{t('subtitle')}</p>
          </div>
        </HeaderWithAiUsage>
        {firstRun && <FirstRunEmptyState run={firstRun} />}
        <Tabs value={view} onValueChange={(value) => pick(value as View)} className="gap-4">
          <TabsList>
            {VIEWS.map((key) => (
              <TabsTrigger key={key} value={key}>
                {t(`views.${key}`)}
                {key === 'following' && followed.length > 0 && (
                  <span className="tabular-nums">({followed.length})</span>
                )}
              </TabsTrigger>
            ))}
          </TabsList>
          {!page && !failed ? (
            <PageLoading />
          ) : !page ? (
            <div
              role="alert"
              className="flex flex-wrap items-center gap-3 rounded-xl border bg-card p-4 text-sm"
            >
              {t('loadFailed')}
              <Button size="sm" variant="outline" onClick={retry}>
                {t('retry')}
              </Button>
            </div>
          ) : (
            <>
              <TabsContent value="discover" className="space-y-4">
                {page.naming > 0 && (
                  <div
                    data-slot="creators-naming"
                    className="flex flex-wrap items-center gap-3 text-sm text-muted-foreground"
                  >
                    <p className="min-w-48 flex-1">{t('naming.text', { count: page.naming })}</p>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={refreshing}
                      onClick={() => {
                        setRefreshing(true);
                        void reload().then(() => setRefreshing(false));
                      }}
                    >
                      {t('naming.refresh')}
                    </Button>
                  </div>
                )}
                {creators.length === 0 ? (
                  !firstRun && (
                    <div className="rounded-xl border bg-card p-8 text-center">
                      <h2 className="text-sm font-semibold">{t('none.title')}</h2>
                      <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">
                        {t('none.body')}
                      </p>
                    </div>
                  )
                ) : (
                  <CreatorsDiscover key={brandId} page={page} actions={actions} onOpen={open} />
                )}
              </TabsContent>
              <TabsContent value="following" className="space-y-2">
                {page.monday !== null && followed.length > 0 && (
                  <CreatorsMonday on={page.monday} onTurnOn={turnOnMonday} />
                )}
                <CreatorsFollowing creators={followed} onOpen={open} />
              </TabsContent>
              <TabsContent value="contact">
                <CreatorsBoard creators={followed} actions={actions} onOpen={open} />
              </TabsContent>
              <TabsContent value="results">
                <CreatorsResults brandId={brandId!} creators={followed} onOpen={open} />
              </TabsContent>
            </>
          )}
        </Tabs>
        {opened && brandId && (
          <CreatorDialog
            key={opened.key}
            brandId={brandId}
            creator={opened}
            others={creators.filter((c) => c.key !== opened.key)}
            actions={actions}
            onClose={() => setOpenKey(null)}
          />
        )}
      </div>
    </CardImageScope>
  );
}
