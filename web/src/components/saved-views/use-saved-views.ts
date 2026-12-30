'use client';

import { useCallback, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import {
  createSavedView,
  deleteSavedView,
  getSavedViews,
  updateSavedView,
  type SavedViewError,
  type SavedViews,
} from '@/lib/actions/saved-views';
import {
  VIEWS_MAX,
  type SavedView,
  type SavedViewConfig,
  type SavedViewPage,
} from '@/lib/saved-views';

export type SavedViewsState = ReturnType<typeof useSavedViews>;

/**
 * A page's named views on one brand (#4238): the list, read when the menu
 * first opens, the view open now and its changes. The page itself puts a
 * view's filters on its list and says whether they changed since. Another
 * brand has its own views, so none stays open.
 */
export function useSavedViews(brandId: string, page: SavedViewPage) {
  const t = useTranslations('savedViews');
  const [read, setRead] = useState<({ brandId: string } & SavedViews) | null>(null);
  const [failedFor, setFailedFor] = useState<string | null>(null);
  const [activeId, setActiveId] = useState<{ brandId: string; id: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const latest = useRef(0);

  const known = read?.brandId === brandId ? read : null;
  const views = known?.views ?? null;
  const active =
    activeId?.brandId === brandId ? (views?.find((view) => view.id === activeId.id) ?? null) : null;

  /** The list, again behind the one on screen each time the menu opens. */
  const load = useCallback(() => {
    if (!brandId) return;
    const turn = ++latest.current;
    setFailedFor(null);
    getSavedViews(brandId, page)
      .then((result) => {
        if (turn === latest.current) setRead({ brandId, ...result });
      })
      .catch((error) => {
        console.error('Failed to read the saved views:', error);
        if (turn === latest.current) setFailedFor(brandId);
      });
  }, [brandId, page]);

  const say = (error: SavedViewError) =>
    toast.error(
      error === 'forbidden'
        ? t('forbidden')
        : error === 'full'
          ? t('full', { count: VIEWS_MAX })
          : t('failed'),
    );

  /** Runs one write; a list being read meanwhile would show the state before it. */
  const write = async <T extends { ok: true } | { ok: false; error: SavedViewError }>(
    action: () => Promise<T>,
  ): Promise<Extract<T, { ok: true }> | null> => {
    setBusy(true);
    latest.current++;
    try {
      const result = await action();
      if (result.ok) return result as Extract<T, { ok: true }>;
      say(result.error);
    } catch (error) {
      console.error('Failed to save the view:', error);
      say('failed');
    } finally {
      setBusy(false);
    }
    return null;
  };
  const change = (next: (views: SavedView[]) => SavedView[]) =>
    setRead((last) =>
      last?.brandId === brandId
        ? { ...last, views: next(last.views) }
        : { brandId, views: next([]), rivals: {} },
    );

  return {
    views,
    rivals: known?.rivals ?? null,
    failed: failedFor === brandId,
    active,
    busy,
    load,
    open: (view: SavedView | null) => setActiveId(view && { brandId, id: view.id }),
    /** Saves a new view and opens it; whether it was saved. */
    create: async (
      view: { name: string; shared: boolean; config: SavedViewConfig },
      /** The names of the competitors in it, already on screen. */
      rivals: Record<string, string> = {},
    ) => {
      const saved = await write(() => createSavedView(brandId, page, view));
      if (!saved) return false;
      setRead((last) => ({
        brandId,
        views: [...(last?.brandId === brandId ? last.views : []), saved.view],
        rivals: { ...(last?.brandId === brandId ? last.rivals : {}), ...rivals },
      }));
      setActiveId({ brandId, id: saved.view.id });
      return true;
    },
    update: async (
      view: SavedView,
      to: { name?: string; config?: SavedViewConfig; shared?: boolean },
      rivals: Record<string, string> = {},
    ) => {
      const saved = await write(() => updateSavedView(brandId, view.id, to));
      if (!saved) return false;
      change((list) => list.map((v) => (v.id === view.id ? saved.view : v)));
      setRead((last) => last && { ...last, rivals: { ...last.rivals, ...rivals } });
      return true;
    },
    remove: async (view: SavedView) => {
      const removed = await write(() => deleteSavedView(brandId, view.id));
      if (!removed) return false;
      change((list) => list.filter((v) => v.id !== view.id));
      return true;
    },
  };
}
