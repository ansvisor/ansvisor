'use client';

import { useSentimentShown } from '@/components/brand-visibility/use-sentiment-shown';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { TablePager, usePagination } from '@/components/table-pager';
import { Download, Send } from 'lucide-react';
import { CardImage } from '@/components/card-image';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { useUserRole } from '@/hooks/use-user-role';
import { viewRows, type ChatPageView } from '@/lib/chat/page-view';
import { mentionPlatformLabel } from '@/lib/mentions-headline';
import { mentionsQuery, type MentionsFilters } from '@/lib/mentions-filters';
import {
  DEFAULT_MENTIONS_TABLE,
  MENTIONS_PAGE_SIZE,
  NO_COMPETITOR,
  mentionsTableParams,
  readMentionsTable,
  type MentionRow,
  type MentionSentiment,
  type MentionsList,
  type MentionsTableState,
} from '@/lib/mentions-list';
import { writeUrlParams } from '@/lib/url-state';
import { cn } from '@/lib/utils';
import { listMentions } from '@/lib/visibility-reads';
import type { Competitor } from '@/types';
import type { MentionNames } from './_mention-parts';
import { MentionsTable } from './_mentions-table';
import { ResponseDrawer } from './_response-drawer';
import { useMentionActions } from './_use-mention-actions';
import { useNotedBrandName } from '@/components/results/name-note';
import { InfoTip } from '@/components/settings/info-tip';
import type { useMentionsExport } from './_use-mentions-export';
import { scheduleRead } from './_read-delay';
import { FilterSelect } from '@/components/brand-visibility/filter-select';
import { readKey } from '@/components/brand-visibility/read-cache';
import { AnswersArrivingNote } from '@/components/brand-visibility/answers-arriving-note';
import { ReadError } from '@/components/brand-visibility/read-error';
import { useBrandVisibilityShell } from '@/components/brand-visibility/shell-context';

type Loaded =
  | { brandId: string; key: string; status: 'ok'; list: MentionsList | null }
  | { brandId: string; key: string; status: 'error' };

function Message({ children }: { children: React.ReactNode }) {
  return (
    <Card>
      <CardContent className="py-10 text-center text-sm text-muted-foreground">
        {children}
      </CardContent>
    </Card>
  );
}

/**
 * The Mentions tab (MS-07): the answers naming the brand, a page of 100 at
 * a time, under the page's filters and the table's own (sentiment, a
 * competitor named in the same answer, grouping, sort), which live in the
 * URL too. A row opens the response drawer; ticked rows go to the Action
 * Center together, or into a CSV.
 */
export function MentionsListTab({
  brandId,
  filters,
  competitors,
  brandDomains,
  showCountry,
  exporter,
  onChatView,
}: {
  brandId: string;
  filters: MentionsFilters;
  competitors: Competitor[];
  brandDomains: string[];
  showCountry: boolean;
  exporter: ReturnType<typeof useMentionsExport>;
  /** What Chat's side panel sees of the table (its sort and the answers on screen); null when gone. */
  onChatView?: (view: ChatPageView | null) => void;
}) {
  const t = useTranslations('mentions.table');
  const tActions = useTranslations('mentions.actions');
  const tExport = useTranslations('mentions.export');
  const tSentiment = useTranslations('mentions.overview.sentiment');
  const tName = useTranslations('nameNote');
  const brandName = useNotedBrandName(brandId);
  const query = useMemo(() => mentionsQuery(filters), [filters]);

  // The table's controls, read from the URL once after mount.
  const [chosen, setTable] = useState<MentionsTableState>(DEFAULT_MENTIONS_TABLE);
  // Staff turned the brand's sentiment off (00622): no sentiment filter, even
  // one a link carries, and no sentiment column or correction.
  const sentimentShown = useSentimentShown();
  const table = useMemo(
    () => (sentimentShown || !chosen.sentiment ? chosen : { ...chosen, sentiment: '' as const }),
    [chosen, sentimentShown],
  );
  const [urlRead, setUrlRead] = useState(false);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one read of the URL after mount
    setTable(readMentionsTable(new URLSearchParams(window.location.search)));
    setUrlRead(true);
  }, []);
  useEffect(() => {
    if (urlRead) writeUrlParams(mentionsTableParams(table));
  }, [urlRead, table]);
  const patch = (next: Partial<MentionsTableState>) => setTable((prev) => ({ ...prev, ...next }));

  const [loaded, setLoaded] = useState<Loaded | null>(null);
  // The last read's total: a failed read keeps it, so the pager stays on its page.
  const [total, setTotal] = useState(0);
  // Back to the first page whenever the filters or the controls change.
  const pager = usePagination(total, JSON.stringify([brandId, query, table]), MENTIONS_PAGE_SIZE);
  // Bumped to read the page again, e.g. after a correction moves a row out of
  // a sentiment filter.
  const [version, setVersion] = useState(0);
  const key =
    query && urlRead ? JSON.stringify([brandId, query, table, pager.page, version]) : null;

  const { cache, shown, arriving } = useBrandVisibilityShell();
  // Kept by the filters, not the query: a range's query moves with the clock.
  const keptKey = readKey('mentionsList', brandId, filters, table, pager.page);
  const first = useRef(true);
  useEffect(() => {
    if (!key || !query) return;
    let cancelled = false;
    // The page read before for these filters (the tab opened again): on
    // screen at once, read again quietly; a failed read leaves it there.
    const kept = cache.get<MentionsList | null>(keptKey);
    if (kept !== undefined) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- the kept page, until the read is back
      setLoaded({ brandId, key, status: 'ok', list: kept });
      setTotal(kept?.total ?? 0);
    }
    const cancelRead = scheduleRead(first, () => {
      listMentions(brandId, query, table, pager.page)
        .then((list) => {
          cache.set(keptKey, list);
          if (cancelled) return;
          setLoaded({ brandId, key, status: 'ok', list });
          setTotal(list?.total ?? 0);
        })
        .catch(() => {
          if (!cancelled && kept === undefined) setLoaded({ brandId, key, status: 'error' });
        });
    });
    return () => {
      cancelled = true;
      cancelRead();
    };
  }, [brandId, key, keptKey, query, table, pager.page, cache]);
  const showing = loaded?.status === 'ok' && loaded.brandId === brandId;
  useEffect(() => {
    if (showing) shown();
  }, [showing, shown]);

  // What Chat's side panel sees of the table (the owner's plan, item 8): its sort, and once
  // read, the page of answers on screen, by their ids, with how many match.
  const shownList = loaded?.status === 'ok' && loaded.brandId === brandId ? loaded.list : null;
  const chatView = JSON.stringify({
    sort: { key: table.sort, dir: table.sort === 'oldest' ? 'asc' : 'desc' },
    ...(shownList
      ? {
          rows: viewRows(shownList.rows, (row) => ({
            ref: row.id,
            label: `${row.promptText} · ${mentionPlatformLabel(row.platform)}`,
          })),
          total: shownList.total,
        }
      : {}),
  } satisfies ChatPageView);
  useEffect(() => {
    onChatView?.(JSON.parse(chatView) as ChatPageView);
  }, [onChatView, chatView]);
  useEffect(() => () => onChatView?.(null), [onChatView]);

  const [open, setOpen] = useState<MentionRow | null>(null);
  const actions = useMentionActions(brandId);
  const { canManage } = useUserRole();

  // A corrected sentiment shows in the drawer and its row at once.
  const correctSentiment = (id: string, sentiment: MentionSentiment) => {
    setOpen((row) => (row && row.id === id ? { ...row, sentiment } : row));
    // Filtered by another sentiment, the row no longer belongs: read the page again.
    if (table.sentiment && table.sentiment !== sentiment) setVersion((v) => v + 1);
    // The kept page too, so the tab opened again shows the correction.
    const kept = cache.get<MentionsList | null>(keptKey);
    if (kept) {
      cache.set(keptKey, {
        ...kept,
        rows: kept.rows.map((r) => (r.id === id ? { ...r, sentiment } : r)),
      });
    }
    setLoaded((prev) =>
      prev?.status === 'ok' && prev.list
        ? {
            ...prev,
            list: {
              ...prev.list,
              rows: prev.list.rows.map((r) => (r.id === id ? { ...r, sentiment } : r)),
            },
          }
        : prev,
    );
  };

  // Answers ticked for a bulk action, on the page shown; a new page or
  // filter starts with none.
  const shownRows = useMemo(
    () => (loaded?.status === 'ok' ? (loaded.list?.rows ?? []) : []),
    [loaded],
  );
  const [selected, setSelected] = useState<ReadonlySet<string>>(() => new Set());
  const [selectionKey, setSelectionKey] = useState<string | null>(null);
  const shownKey = loaded?.status === 'ok' ? loaded.key : null;
  if (selectionKey !== shownKey) {
    setSelectionKey(shownKey);
    setSelected(new Set());
  }
  const select = (ids: string[], on: boolean) =>
    setSelected((prev) => {
      const next = new Set(prev);
      for (const id of ids) {
        if (on) next.add(id);
        else next.delete(id);
      }
      return next;
    });
  const selectedRows = shownRows.filter((r) => selected.has(r.id));
  const sendSelected = async () => {
    if (await actions.send(selectedRows)) setSelected(new Set());
  };
  const exportSelected = () => {
    if (loaded?.status !== 'ok' || !loaded.list) return;
    void exporter.exportCsv(table, {
      total: loaded.list.total,
      prompts: loaded.list.prompts,
      rows: selectedRows,
    });
  };

  // A new page starts at its first row: the table scrolls inside its own box.
  const tableBox = useRef<HTMLDivElement>(null);
  const shownPage = loaded?.status === 'ok' ? loaded.key : null;
  useEffect(() => {
    const box = tableBox.current?.querySelector<HTMLElement>('[data-slot="table-container"]');
    if (box) box.scrollTop = 0;
  }, [shownPage]);

  // Each read returns the brand's names afresh; only a change in them re-marks the text.
  const brandKey = loaded?.status === 'ok' ? (loaded.list?.brandTerms ?? []).join('\n') : '';
  const names = useMemo<MentionNames>(
    () => ({
      brand: brandKey ? brandKey.split('\n') : [],
      competitors: competitors.flatMap((c) => [c.name, c.domain].filter(Boolean)),
    }),
    [brandKey, competitors],
  );

  // The table's own choices, compact as the filters above (the redesign): "Sort: Newest".
  const controls = (
    <div className="flex flex-wrap items-center gap-2">
      {sentimentShown && (
        <FilterSelect
          label={t('sentiment')}
          value={table.sentiment}
          allLabel={t('allSentiments')}
          options={[
            { value: 'positive', label: tSentiment('positive') },
            { value: 'neutral', label: tSentiment('neutral') },
            { value: 'negative', label: tSentiment('negative') },
          ]}
          onChange={(v) => patch({ sentiment: v as MentionsTableState['sentiment'] })}
        />
      )}
      <FilterSelect
        label={t('coMentioned')}
        value={table.competitor}
        allLabel={t('anyCompetitor')}
        allShown={t('anyCompetitor')}
        options={[
          { value: NO_COMPETITOR, label: t('noCompetitor') },
          ...competitors.map((c) => ({ value: c.id, label: c.name })),
        ]}
        onChange={(competitor) => patch({ competitor })}
      />
      <FilterSelect
        label={t('groupBy')}
        value={table.group}
        allLabel={t('noGrouping')}
        allShown={t('noGrouping')}
        options={[
          { value: 'prompt', label: t('groupPrompt') },
          { value: 'platform', label: t('groupPlatform') },
        ]}
        onChange={(v) => patch({ group: v as MentionsTableState['group'] })}
      />
      <FilterSelect
        label={t('sort')}
        value={table.sort}
        options={[
          { value: 'newest', label: t('sortNewest') },
          { value: 'oldest', label: t('sortOldest') },
          { value: 'co_mentions', label: t('sortCoMentions') },
          { value: 'negative', label: t('sortNegative') },
        ]}
        onChange={(v) => patch({ sort: (v as MentionsTableState['sort']) || 'newest' })}
      />
      {loaded?.status === 'ok' && loaded.list && (
        <span className="ms-auto text-xs text-muted-foreground tabular-nums">
          {t('summary', { responses: loaded.list.total, prompts: loaded.list.prompts })}
        </span>
      )}
      {shownRows.length > 0 && (
        <CardImage
          card="mentions"
          title={t('tableLabel')}
          stale={shownPage !== key || loaded?.brandId !== brandId}
        />
      )}
    </div>
  );

  // The answers whose brand name likely means something else (#3533): a note
  // beside the table, which no figure counts. It arrives with the table's page.
  const otherNames = shownList?.otherNames ?? 0;
  const nameLine = brandName && (otherNames > 0 || (shownList && table.otherName)) && (
    <p className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-muted-foreground">
      <span>{tName('count', { count: otherNames, brand: brandName })}</span>
      <InfoTip label={tName('infoLabel')} text={tName('info')} />
      <button
        type="button"
        aria-pressed={!!table.otherName}
        className="rounded-sm font-medium text-primary underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        onClick={() => patch({ otherName: !table.otherName })}
      >
        {table.otherName ? tName('showAll') : tName('show')}
      </button>
    </p>
  );

  let body: React.ReactNode;
  if (!query) body = <Message>{t('pickDates')}</Message>;
  else if (!loaded || loaded.brandId !== brandId) body = <TableSkeleton />;
  else if (loaded.status === 'error')
    body =
      loaded.key === key ? (
        // Retry reads the page again: a newer key, so the skeleton shows meanwhile.
        <ReadError title={t('loadError')} onRetry={() => setVersion((v) => v + 1)} />
      ) : (
        <TableSkeleton />
      );
  else if (!loaded.list) body = <Message>{t('unavailable')}</Message>;
  // A run brings answers in: not "no mentions".
  else if (loaded.list.rows.length === 0 && arriving) body = <AnswersArrivingNote />;
  else if (loaded.list.rows.length === 0) body = <Message>{t('empty')}</Message>;
  else {
    // The last page stays on screen, dimmed, while a newer one is on its way.
    const stale = loaded.key !== key;
    body = (
      <Card
        ref={tableBox}
        className={cn('gap-0 overflow-hidden py-0 transition-opacity', stale && 'opacity-60')}
      >
        <MentionsTable
          rows={loaded.list.rows}
          names={names}
          group={table.group}
          showCountry={showCountry}
          selected={selected}
          onSelect={select}
          onOpen={setOpen}
          brandName={brandName}
        />
        <TablePager
          page={pager.page}
          totalPages={pager.totalPages}
          total={total}
          start={pager.start}
          end={pager.end}
          onPage={pager.setPage}
        />
      </Card>
    );
  }

  return (
    <section aria-label={t('sectionLabel')} data-card="box" className="flex flex-col gap-3">
      {controls}
      {nameLine}
      {selectedRows.length > 0 && (
        <div
          role="region"
          data-card-image="skip"
          aria-label={tActions('selected', { count: selectedRows.length })}
          className="flex flex-wrap items-center gap-3 rounded-lg border bg-muted/50 px-4 py-2 text-sm"
        >
          <span className="font-medium">
            {tActions('selected', { count: selectedRows.length })}
          </span>
          <Button size="sm" onClick={sendSelected} disabled={actions.sending}>
            <Send className="h-3.5 w-3.5" />
            {tActions('sendToActionCenter')}
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={exportSelected}
            disabled={exporter.busy !== null}
          >
            <Download className="h-3.5 w-3.5" />
            {tExport('exportSelected')}
          </Button>
          <Button variant="ghost" size="sm" onClick={() => setSelected(new Set())}>
            {tActions('clearSelection')}
          </Button>
        </div>
      )}
      {body}
      <ResponseDrawer
        brandId={brandId}
        row={open}
        names={names}
        domains={{
          brand: brandDomains,
          competitors: competitors.map((c) => c.domain).filter(Boolean),
        }}
        actions={actions}
        canCorrect={canManage}
        onSentimentChanged={correctSentiment}
        onClose={() => setOpen(null)}
      />
    </section>
  );
}

function TableSkeleton() {
  return (
    <Card className="gap-2 p-4" aria-hidden>
      {Array.from({ length: 8 }, (_, i) => (
        <Skeleton key={i} className="h-10 w-full" />
      ))}
    </Card>
  );
}
