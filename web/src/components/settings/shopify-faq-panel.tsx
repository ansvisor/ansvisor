'use client';

import { useCallback, useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Check, Loader2, Pencil, Sparkles, Trash2, Undo2, UploadCloud } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { useUpgradeGate } from '@/components/providers/upgrade-gate';
import {
  FAQ_PAGE_SIZE,
  deleteProductQuestion,
  draftProductFaq,
  listProductFaqs,
  publishProductFaq,
  updateProductQuestion,
  type FaqError,
  type FaqList,
  type FaqProduct,
  type FaqPublish,
  type FaqResult,
  type ProductQuestion,
} from '@/lib/shopify-faq-client';

/**
 * A Shopify store's product FAQ (#3811), under its row in the catalog card:
 * the questions the Ansvisor theme extension shows on each product page.
 * Ansvisor drafts them from the product's catalog facts; admins and
 * managers edit and approve them, and only approved ones reach the store.
 * Members read them.
 */
export function ShopifyFaqPanel({ brandId, canManage }: { brandId: string; canManage: boolean }) {
  const t = useTranslations('settings.catalog.shopifyFaq');
  const tActions = useTranslations('readOnly.actions');
  const { guard, openUpgrade } = useUpgradeGate();
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [offset, setOffset] = useState(0);
  const [list, setList] = useState<FaqList | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  // Products whose last write to the store failed: they offer to publish again.
  const [unpublished, setUnpublished] = useState<Set<string>>(new Set());

  useEffect(() => {
    const timer = setTimeout(() => {
      setQuery(search.trim());
      setOffset(0);
    }, 300);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    let live = true;
    void listProductFaqs(brandId, { search: query, offset }).then((result) => {
      if (!live) return;
      if (result.ok) {
        setList(result.value);
        setLoadFailed(false);
      } else setLoadFailed(true);
    });
    return () => {
      live = false;
    };
  }, [brandId, query, offset]);

  const failed = useCallback(
    (code: FaqError) => {
      if (code === 'subscription') openUpgrade(tActions('editProductFaq'));
      else toast.error(t(`errors.${code}`));
    },
    [openUpgrade, t, tActions],
  );

  const replace = (product: FaqProduct) =>
    setList((current) =>
      current
        ? {
            ...current,
            products: current.products.map((p) => (p.id === product.id ? product : p)),
          }
        : current,
    );

  const published = (productId: string, publish: FaqPublish | null) => {
    if (!publish) return;
    setUnpublished((current) => {
      const next = new Set(current);
      if (publish.published) next.delete(productId);
      else next.add(productId);
      return next;
    });
    if (publish.published) {
      toast.success(publish.approved > 0 ? t('onStore') : t('offStore'));
    } else toast.error(t(`publish.${publish.code}`));
  };

  /** One change: busy while it runs, its product replaced with the answer. */
  const run = async (
    key: string,
    productId: string,
    action: () => Promise<FaqResult<{ product: FaqProduct; publish: FaqPublish | null }>>,
  ) => {
    setBusy(key);
    const result = await action();
    setBusy(null);
    if (!result.ok) return failed(result.code);
    replace(result.value.product);
    setOpen(productId);
    published(productId, result.value.publish);
  };

  const gated = (fn: () => void) => guard(fn, { action: tActions('editProductFaq') });

  if (list === null) {
    return loadFailed ? (
      <p className="text-xs text-destructive">{t('errors.failed')}</p>
    ) : (
      <Skeleton className="h-16 w-full" />
    );
  }

  return (
    <div className="space-y-3 rounded-md border bg-card p-3">
      <div className="space-y-1">
        <p className="text-sm font-medium">{t('title')}</p>
        <p className="text-xs text-muted-foreground">{t('intro')}</p>
      </div>
      <Input
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder={t('search')}
        aria-label={t('search')}
        className="h-8"
      />
      {list.products.length === 0 ? (
        <p className="text-xs text-muted-foreground">{query ? t('noMatch') : t('empty')}</p>
      ) : (
        <ul className="divide-y">
          {list.products.map((product) => {
            const approved = product.questions.filter((q) => q.status === 'approved').length;
            const drafts = product.questions.length - approved;
            const isOpen = open === product.id;
            return (
              <li key={product.id} className="space-y-2 py-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    className="min-w-0 flex-1 text-start"
                    onClick={() => setOpen(isOpen ? null : product.id)}
                    aria-expanded={isOpen}
                  >
                    <span className="block truncate text-sm">{product.title}</span>
                    <span className="block text-xs text-muted-foreground">
                      {product.questions.length === 0
                        ? t('noQuestions')
                        : t('counts', { approved, drafts })}
                    </span>
                  </button>
                  {canManage && (
                    <div className="flex shrink-0 items-center gap-1">
                      {unpublished.has(product.id) && (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={busy !== null}
                          onClick={gated(
                            () =>
                              void run(`publish-${product.id}`, product.id, () =>
                                publishProductFaq(brandId, product.id),
                              ),
                          )}
                        >
                          {busy === `publish-${product.id}` ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          ) : (
                            <UploadCloud className="h-4 w-4" />
                          )}
                          {t('publishAgain')}
                        </Button>
                      )}
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={busy !== null}
                        onClick={gated(
                          () =>
                            void run(`draft-${product.id}`, product.id, () =>
                              draftProductFaq(brandId, product.id),
                            ),
                        )}
                      >
                        {busy === `draft-${product.id}` ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <Sparkles className="h-4 w-4" />
                        )}
                        {t('draft')}
                      </Button>
                    </div>
                  )}
                </div>
                {isOpen && (
                  <QuestionList
                    product={product}
                    canManage={canManage}
                    busy={busy}
                    onRun={(key, action) => gated(() => void run(key, product.id, action))()}
                  />
                )}
              </li>
            );
          })}
        </ul>
      )}
      {list.total > FAQ_PAGE_SIZE && (
        <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
          <span>
            {t('page', {
              from: offset + 1,
              to: Math.min(offset + FAQ_PAGE_SIZE, list.total),
              total: list.total,
            })}
          </span>
          <div className="flex gap-1">
            <Button
              size="sm"
              variant="ghost"
              disabled={offset === 0}
              onClick={() => setOffset(Math.max(0, offset - FAQ_PAGE_SIZE))}
            >
              {t('previous')}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={offset + FAQ_PAGE_SIZE >= list.total}
              onClick={() => setOffset(offset + FAQ_PAGE_SIZE)}
            >
              {t('next')}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

type Run = (
  key: string,
  action: () => Promise<FaqResult<{ product: FaqProduct; publish: FaqPublish | null }>>,
) => void;

function QuestionList({
  product,
  canManage,
  busy,
  onRun,
}: {
  product: FaqProduct;
  canManage: boolean;
  busy: string | null;
  onRun: Run;
}) {
  const t = useTranslations('settings.catalog.shopifyFaq');
  const [editing, setEditing] = useState<string | null>(null);

  if (product.questions.length === 0) {
    return (
      <p className="text-xs text-muted-foreground">
        {canManage ? t('draftHint') : t('noQuestions')}
      </p>
    );
  }

  return (
    <ul className="space-y-2">
      {product.questions.map((question) =>
        editing === question.id ? (
          <QuestionEditor
            key={question.id}
            question={question}
            busy={busy === `edit-${question.id}`}
            onCancel={() => setEditing(null)}
            onSave={(patch) => {
              setEditing(null);
              onRun(`edit-${question.id}`, () => updateProductQuestion(question.id, patch));
            }}
          />
        ) : (
          <li key={question.id} className="space-y-1 rounded-md border p-2">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <p className="min-w-0 flex-1 text-sm font-medium">{question.question}</p>
              <Badge variant={question.status === 'approved' ? 'default' : 'secondary'}>
                {t(`status.${question.status}`)}
              </Badge>
            </div>
            <p className="text-xs whitespace-pre-line text-muted-foreground">{question.answer}</p>
            {canManage && (
              <div className="flex flex-wrap gap-1 pt-1">
                {question.status === 'draft' ? (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy !== null}
                    onClick={() =>
                      onRun(`status-${question.id}`, () =>
                        updateProductQuestion(question.id, { status: 'approved' }),
                      )
                    }
                  >
                    {busy === `status-${question.id}` ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Check className="h-4 w-4" />
                    )}
                    {t('approve')}
                  </Button>
                ) : (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy !== null}
                    onClick={() =>
                      onRun(`status-${question.id}`, () =>
                        updateProductQuestion(question.id, { status: 'draft' }),
                      )
                    }
                  >
                    {busy === `status-${question.id}` ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Undo2 className="h-4 w-4" />
                    )}
                    {t('unpublish')}
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={busy !== null}
                  onClick={() => setEditing(question.id)}
                  aria-label={t('edit')}
                >
                  <Pencil className="h-4 w-4" />
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={busy !== null}
                  onClick={() =>
                    onRun(`delete-${question.id}`, () => deleteProductQuestion(question.id))
                  }
                  aria-label={t('delete')}
                >
                  {busy === `delete-${question.id}` ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Trash2 className="h-4 w-4" />
                  )}
                </Button>
              </div>
            )}
          </li>
        ),
      )}
    </ul>
  );
}

function QuestionEditor({
  question,
  busy,
  onSave,
  onCancel,
}: {
  question: ProductQuestion;
  busy: boolean;
  onSave: (patch: { question: string; answer: string }) => void;
  onCancel: () => void;
}) {
  const t = useTranslations('settings.catalog.shopifyFaq');
  const [text, setText] = useState(question.question);
  const [answer, setAnswer] = useState(question.answer);
  const ready = text.trim().length > 0 && answer.trim().length > 0;
  return (
    <li className="space-y-2 rounded-md border p-2">
      <Input
        value={text}
        onChange={(e) => setText(e.target.value)}
        maxLength={300}
        aria-label={t('questionLabel')}
      />
      <Textarea
        value={answer}
        onChange={(e) => setAnswer(e.target.value)}
        maxLength={1000}
        rows={3}
        aria-label={t('answerLabel')}
      />
      {question.status === 'approved' && (
        <p className="text-xs text-muted-foreground">{t('editApproved')}</p>
      )}
      <div className="flex gap-1">
        <Button
          size="sm"
          disabled={!ready || busy}
          onClick={() => onSave({ question: text, answer })}
        >
          {t('save')}
        </Button>
        <Button size="sm" variant="ghost" onClick={onCancel}>
          {t('cancel')}
        </Button>
      </div>
    </li>
  );
}
