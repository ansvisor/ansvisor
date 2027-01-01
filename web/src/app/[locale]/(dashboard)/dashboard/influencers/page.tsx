'use client';

import { useCallback, useEffect, useState } from 'react';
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
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useFirstRun } from '@/hooks/use-first-run';
import { useCaughtErrorText } from '@/hooks/use-server-error';
import {
  joinCreator,
  setCreatorFollowed,
  updateCreator,
  type CreatorAccount,
  type CreatorRow,
  type CreatorsPage,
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
  const brandName = useBrandStore((s) => s.getActiveBrand()?.name ?? '');
  const firstRun = useFirstRun();
  const [view, setView] = useState<View>('discover');
  const [read, setRead] = useState<{ brandId: string; page: CreatorsPage | null } | null>(null);
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one read of the URL after mount
    setView(readUrlChoice('tab', VIEWS, 'discover'));
  }, []);

  const load = useCallback(async (id: string) => {
    try {
      const page = await getCreators(id);
      return { brandId: id, page };
    } catch (err) {
      console.error('Failed to load influencers:', err);
      return { brandId: id, page: null };
    }
  }, []);

  useEffect(() => {
    if (!brandId) return;
    let cancelled = false;
    void load(brandId).then((next) => !cancelled && setRead(next));
    return () => {
      cancelled = true;
    };
  }, [brandId, load]);

  const current = read?.brandId === brandId ? read : null;
  const page = current?.page ?? null;
  const creators = page?.creators ?? [];
  const followed = creators.filter((c) => c.follow);
  const opened = creators.find((c) => c.key === openKey) ?? null;

  /** Shows a change at once, and takes it back when it couldn't be saved. */
  const patch = (key: string, change: (creator: CreatorRow) => CreatorRow) =>
    setRead((now) =>
      now?.page && now.brandId === brandId
        ? {
            ...now,
            page: {
              ...now.page,
              creators: now.page.creators.map((c) => (c.key === key ? change(c) : c)),
            },
          }
        : now,
    );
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
              const next = await load(brandId);
              if (next.page) setRead(next);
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
                const next = await load(brandId);
                if (next.page) setRead(next);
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
      setRead((now) =>
        now?.page && now.brandId === brandId
          ? { ...now, page: { ...now.page, monday: true } }
          : now,
      );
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
          {!current ? (
            <div aria-busy className="space-y-4">
              <div className="grid grid-cols-[repeat(auto-fit,minmax(12rem,1fr))] gap-3">
                {VIEWS.slice(1).map((key) => (
                  <Skeleton key={key} className="h-[86px] rounded-xl" />
                ))}
              </div>
              <Skeleton className="h-96 w-full rounded-xl" />
            </div>
          ) : !page ? (
            <div
              role="alert"
              className="flex flex-wrap items-center gap-3 rounded-xl border bg-card p-4 text-sm"
            >
              {t('loadFailed')}
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  setRead(null);
                  if (brandId) void load(brandId).then(setRead);
                }}
              >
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
                        void load(current.brandId).then((next) => {
                          if (next.page)
                            setRead((now) => (now?.brandId === next.brandId ? next : now));
                          setRefreshing(false);
                        });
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
                <CreatorsResults brandId={current.brandId} creators={followed} onOpen={open} />
              </TabsContent>
            </>
          )}
        </Tabs>
        {opened && brandId && (
          <CreatorDialog
            key={opened.key}
            brandId={brandId}
            brandName={brandName}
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
