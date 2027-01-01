'use client';

import { useEffect, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { ArrowUpRight, Copy, FileText, Link2, Play } from 'lucide-react';
import { PlatformsCell } from '@/components/citations/source-cells';
import { Button } from '@/components/ui/button';
import { DatePicker } from '@/components/ui/date-picker';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { GOLD_BUTTON } from '@/components/ui/selected';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import type { CreatorDetail, CreatorRow } from '@/lib/actions/creators';
import { stagesOf } from '@/lib/creators/group';
import { getCreatorDetail } from '@/lib/visibility-reads';
import { cn } from '@/lib/utils';
import { CreatorFace, FollowButton, type CreatorActions } from './parts';

const PROMPTS_SHOWN = 3;
const ITEMS_SHOWN = 5;
const NOTE_MAX = 500;

const isPlace = (kind: CreatorRow['kind']) => kind === 'community' || kind === 'question';

function Part({
  title,
  action,
  children,
}: {
  title: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-xl border bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">{title}</h3>
        {action}
      </div>
      {children}
    </section>
  );
}

function OutLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Button
      size="sm"
      variant="outline"
      nativeButton={false}
      render={<a href={href} target="_blank" rel="noreferrer noopener" />}
    >
      <ArrowUpRight aria-hidden />
      {children}
    </Button>
  );
}

/** A cited piece's cover: YouTube's own for a video, an icon for the rest. */
function Cover({ item }: { item: CreatorDetail['items'][number] }) {
  const [failed, setFailed] = useState(false);
  const Icon = item.videoId ? Play : FileText;
  return (
    <span className="relative flex h-[72px] w-32 shrink-0 items-center justify-center overflow-hidden rounded-lg border bg-muted">
      {item.videoId && !failed ? (
        // eslint-disable-next-line @next/next/no-img-element -- YouTube serves it; resizing it through our server adds nothing
        <img
          src={`https://i.ytimg.com/vi/${item.videoId}/mqdefault.jpg`}
          alt=""
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          className="size-full object-cover"
        />
      ) : (
        <Icon className="size-5 text-muted-foreground" aria-hidden />
      )}
    </span>
  );
}

/** One person, community or post: why they matter, what AI cites, the draft to write to them, and where it stands. */
export function CreatorDialog({
  brandId,
  brandName,
  creator,
  others,
  actions,
  onClose,
}: {
  brandId: string;
  brandName: string;
  creator: CreatorRow;
  /** Everyone else listed, to join an account with. */
  others: CreatorRow[];
  actions: CreatorActions | null;
  onClose: () => void;
}) {
  const t = useTranslations('creators.person');
  const tPage = useTranslations('creators');
  const [detail, setDetail] = useState<{ key: string; data: CreatorDetail | null } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [allPrompts, setAllPrompts] = useState(false);
  const [allItems, setAllItems] = useState(false);
  // Joined accounts change what is read.
  const readKey = [creator.key, ...creator.joined.map((j) => j.key), attempt].join('|');

  useEffect(() => {
    let cancelled = false;
    getCreatorDetail(brandId, creator.key).then(
      (data) => !cancelled && setDetail({ key: readKey, data }),
      (err) => {
        console.error('Failed to load a creator:', err);
        if (!cancelled) setDetail({ key: readKey, data: null });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [brandId, creator.key, readKey]);

  const current = detail?.key === readKey ? detail : null;
  const rival = creator.rivals[0];
  const why = creator.tellsBrand
    ? t('tells')
    : creator.answers === 0
      ? t('quiet')
      : !rival
        ? t('noRival', { named: creator.named, answers: creator.answers })
        : creator.named === 0
          ? t('absent', { answers: creator.answers, rival: rival.name, count: rival.answers })
          : t('present', {
              named: creator.named,
              answers: creator.answers,
              rival: rival.name,
              count: rival.answers,
            });
  const items = current?.data?.items ?? [];
  const prompts = current?.data?.prompts ?? [];

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        data-slot="creator-dialog"
        className="flex max-h-[92vh] w-full flex-col gap-0 p-0 sm:max-w-[860px]"
      >
        <div className="flex flex-wrap items-start gap-3 border-b p-5 pe-12">
          <CreatorFace label={creator.label} />
          <div className="min-w-48 flex-1">
            <DialogTitle className="text-lg leading-snug break-words">{creator.label}</DialogTitle>
            <DialogDescription>
              {[
                creator.channelName,
                creator.topic,
                creator.answers > 0
                  ? t('summary', { answers: creator.answers, prompts: creator.prompts })
                  : t('quiet'),
              ]
                .filter(Boolean)
                .join(' · ')}
            </DialogDescription>
          </div>
          <div className="flex flex-wrap gap-2">
            <OutLink href={creator.url}>{creator.channelName}</OutLink>
            {creator.joined.map((account) => (
              <OutLink key={account.key} href={account.url}>
                {account.channelName}
              </OutLink>
            ))}
            {actions && <FollowButton creator={creator} onFollow={actions.follow} />}
          </div>
        </div>

        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-5">
          <Part title={t(`why.${creator.kind}`)}>
            <p className="mt-1.5 text-sm text-muted-foreground">{why}</p>
            {creator.kind === 'post' && <p className="mt-1.5 text-sm">{t('noAccount')}</p>}
            {isPlace(creator.kind) && <p className="mt-1.5 text-sm">{t('join')}</p>}
          </Part>

          {current && !current.data ? (
            <div role="alert" className="flex flex-wrap items-center gap-3 text-sm">
              {t('detailFailed')}
              <Button size="sm" variant="outline" onClick={() => setAttempt((n) => n + 1)}>
                {tPage('retry')}
              </Button>
            </div>
          ) : !current ? (
            <div aria-busy className="space-y-3">
              <Skeleton className="h-44 w-full rounded-xl" />
              <Skeleton className="h-36 w-full rounded-xl" />
            </div>
          ) : (
            <>
              {items.length > 0 && (
                <Part title={t('items', { count: current.data!.itemCount })}>
                  <ul className="mt-3 space-y-4">
                    {(allItems ? items : items.slice(0, ITEMS_SHOWN)).map((item) => (
                      <li
                        key={item.url}
                        data-creator-item
                        className="flex flex-wrap items-start gap-3"
                      >
                        <Cover item={item} />
                        <div className="min-w-48 flex-1 text-sm">
                          <a
                            href={item.url}
                            target="_blank"
                            rel="noreferrer noopener"
                            className="font-medium break-words underline underline-offset-2"
                          >
                            {item.title || item.url}
                          </a>
                          <p className="text-xs break-all text-muted-foreground">
                            {item.url.replace(/^https?:\/\/(www\.)?/, '')}
                          </p>
                          <p className="mt-1 text-xs">{t('cited', { count: item.answers })}</p>
                        </div>
                      </li>
                    ))}
                  </ul>
                  {items.length > ITEMS_SHOWN && (
                    <Button
                      size="sm"
                      variant="outline"
                      className={cn('mt-3', GOLD_BUTTON)}
                      onClick={() => setAllItems(!allItems)}
                    >
                      {allItems ? tPage('showLess') : tPage('showAll', { count: items.length })}
                    </Button>
                  )}
                </Part>
              )}
              {prompts.length > 0 && (
                <Part title={t('prompts', { count: prompts.length })}>
                  <ul className="mt-2 divide-y text-sm">
                    {(allPrompts ? prompts : prompts.slice(0, PROMPTS_SHOWN)).map((prompt) => (
                      <li
                        key={prompt.id}
                        data-creator-prompt
                        className="flex items-start justify-between gap-3 py-2"
                      >
                        <span className="min-w-0 space-y-1 break-words">
                          <span className="block">{prompt.text}</span>
                          <PlatformsCell models={prompt.models} />
                        </span>
                        <span className="text-xs whitespace-nowrap text-muted-foreground tabular-nums">
                          {t('answers', { count: prompt.answers })}
                        </span>
                      </li>
                    ))}
                  </ul>
                  {prompts.length > PROMPTS_SHOWN && (
                    <Button
                      size="sm"
                      variant="outline"
                      data-creator-prompts-all
                      className={cn('mt-2', GOLD_BUTTON)}
                      onClick={() => setAllPrompts(!allPrompts)}
                    >
                      {allPrompts ? tPage('showLess') : tPage('showAll', { count: prompts.length })}
                    </Button>
                  )}
                </Part>
              )}
            </>
          )}

          {creator.kind === 'person' && actions && (
            <OtherAccount creator={creator} others={others} onJoin={actions.join} />
          )}
          {current && (
            <Draft key={readKey} creator={creator} brandName={brandName} detail={current.data} />
          )}
          <StageAndNote creator={creator} actions={actions} />
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** Joins another account of the same person by hand: nothing is matched by a guess. */
function OtherAccount({
  creator,
  others,
  onJoin,
}: {
  creator: CreatorRow;
  others: CreatorRow[];
  onJoin: CreatorActions['join'];
}) {
  const t = useTranslations('creators.person');
  const locale = useLocale();
  const [picking, setPicking] = useState(false);
  const [query, setQuery] = useState('');
  const needle = query.trim().toLocaleLowerCase(locale);
  const matches = others
    .filter(
      (o) =>
        o.kind === 'person' &&
        o.joined.length === 0 &&
        o.label.toLocaleLowerCase(locale).includes(needle),
    )
    .slice(0, 12);
  return (
    <Part
      title={t('other')}
      action={
        <Button
          size="sm"
          variant="outline"
          aria-expanded={picking}
          data-creator-join
          onClick={() => setPicking(!picking)}
        >
          <Link2 aria-hidden />
          {t('joinAction')}
        </Button>
      }
    >
      <p className="mt-1 text-sm text-muted-foreground">
        {creator.joined.length > 0
          ? t('otherJoined', {
              names: creator.joined.map((j) => `${j.label} (${j.channelName})`).join(', '),
            })
          : t('otherHint')}
      </p>
      {creator.joined.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {creator.joined.map((account) => (
            <Button
              key={account.key}
              size="sm"
              variant="outline"
              className="h-auto min-h-8 max-w-full whitespace-normal"
              onClick={() => onJoin(account, null)}
            >
              {t('splitAction', { name: account.label })}
            </Button>
          ))}
        </div>
      )}
      {picking && (
        <div className="mt-3 space-y-2">
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('joinSearch')}
            aria-label={t('joinSearch')}
            className="h-8"
          />
          <div className="flex flex-wrap gap-1.5">
            {matches.map((other) => (
              <Button
                key={other.key}
                size="sm"
                variant="outline"
                data-creator-other={other.key}
                className="h-auto min-h-8 max-w-full whitespace-normal"
                onClick={() => {
                  setPicking(false);
                  onJoin(other, creator.key);
                }}
              >
                {other.label} · {other.channelName}
              </Button>
            ))}
            {matches.length === 0 && (
              <p className="text-sm text-muted-foreground">{t('joinNone')}</p>
            )}
          </div>
        </div>
      )}
    </Part>
  );
}

/** A message (or a reply, in a community) to edit and copy. Ansvisor sends nothing. */
function Draft({
  creator,
  brandName,
  detail,
}: {
  creator: CreatorRow;
  brandName: string;
  detail: CreatorDetail | null;
}) {
  const t = useTranslations('creators.person');
  const tMessage = useTranslations('creators.message');
  const place = isPlace(creator.kind);
  const title = detail?.items[0]?.title || (creator.kind === 'person' ? '' : creator.label);
  const prompt = detail?.prompts[0];
  const [text, setText] = useState(() =>
    (place
      ? [
          tMessage('reply', { brand: brandName }),
          title && tMessage('replyBody', { title }),
          tMessage('replyEnd'),
        ]
      : [
          creator.kind === 'person'
            ? tMessage('hello', { name: creator.label })
            : tMessage('helloPlain'),
          [
            title && tMessage('liked', { title }),
            prompt && tMessage('evidence', { prompt: prompt.text, count: prompt.answers }),
          ]
            .filter(Boolean)
            .join(' '),
          [
            tMessage('who', { brand: brandName }),
            tMessage(creator.tellsBrand ? 'thanks' : 'ask'),
            tMessage('close'),
          ].join(' '),
          `${tMessage('bye')}\n${brandName}`,
        ]
    )
      .filter(Boolean)
      .join('\n\n'),
  );
  const heading = t(place ? 'reply' : 'draft');
  return (
    <Part
      title={heading}
      action={
        <Button
          size="sm"
          variant="outline"
          data-creator-copy
          onClick={() =>
            navigator.clipboard
              .writeText(text)
              .then(() => toast.success(t('copied')))
              .catch(() => {})
          }
        >
          <Copy aria-hidden />
          {t('copy')}
        </Button>
      }
    >
      <Textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        aria-label={heading}
        rows={9}
        className="mt-3 leading-relaxed"
      />
      <p className="mt-1.5 text-xs text-muted-foreground">{t(place ? 'replyHint' : 'draftHint')}</p>
    </Part>
  );
}

function StageAndNote({
  creator,
  actions,
}: {
  creator: CreatorRow;
  actions: CreatorActions | null;
}) {
  const t = useTranslations('creators.person');
  const tStages = useTranslations('creators.stages');
  const { follow } = creator;
  const [note, setNote] = useState(follow?.note ?? '');
  // What was last saved: closing the page after a click elsewhere saves once.
  const saved = useRef(follow?.note ?? '');
  const today = new Date().toISOString().slice(0, 10);

  if (!follow) {
    return actions ? (
      <p className="px-1 text-sm text-muted-foreground">{t('followFirst')}</p>
    ) : null;
  }
  const saveNote = () => {
    if (note.trim() === saved.current) return;
    saved.current = note.trim();
    actions?.change(creator, { note: note.trim() });
  };
  return (
    <Part title={t('stage')}>
      <div role="group" aria-label={t('stage')} className="mt-3 flex flex-wrap gap-1.5">
        {stagesOf(creator.kind).map((stage) => (
          <Button
            key={stage}
            size="sm"
            variant="outline"
            disabled={!actions}
            aria-pressed={follow.stage === stage}
            data-creator-stage={stage}
            className={cn(follow.stage === stage && GOLD_BUTTON)}
            onClick={() => follow.stage !== stage && actions?.change(creator, { stage })}
          >
            {tStages(stage)}
          </Button>
        ))}
      </div>
      {follow.stage === 'live' && (
        <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
          <span>{t('liveOn')}</span>
          <DatePicker
            value={follow.liveOn}
            max={today}
            disabled={!actions}
            aria-label={t('liveOn')}
            onChange={(liveOn) => actions?.change(creator, { liveOn })}
          />
        </div>
      )}
      <Input
        value={note}
        maxLength={NOTE_MAX}
        readOnly={!actions}
        onChange={(e) => setNote(e.target.value)}
        onBlur={saveNote}
        onKeyDown={(e) => e.key === 'Enter' && saveNote()}
        placeholder={t('note')}
        aria-label={t('note')}
        data-creator-note
        className="mt-3"
      />
    </Part>
  );
}
