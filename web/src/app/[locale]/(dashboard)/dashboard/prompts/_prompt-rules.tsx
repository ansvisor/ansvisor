'use client';

import { useEffect, useId, useState } from 'react';
import { useTranslations } from 'next-intl';
import { ListChecks, Loader2, Plus } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import { useUpgradeGate } from '@/components/providers/upgrade-gate';
import { getPromptRules, setPromptRules } from '@/lib/actions/prompt-rules';
import { MAX_BRAND_RULES, MAX_BRAND_RULE_LENGTH, parseBrandRules } from '@/lib/content/brand-rules';
import { cn } from '@/lib/utils';

/** Ready rules a click adds to the list. */
const EXAMPLES = ['buying', 'short', 'city'] as const;

/**
 * The brand's own rules for suggestions, said where suggestions are asked for
 * (owner, 2026-12-28): how many apply, or that there are none, and Edit.
 * Nothing shows until they are read. `onEdit`: where the window can't live
 * inside this one, such as a menu that closes.
 */
export function PromptRulesLine({
  brandId,
  onEdit,
  className,
}: {
  brandId: string;
  onEdit?: () => void;
  className?: string;
}) {
  const t = useTranslations('prompts.suggestions.rules');
  const tRules = useTranslations('settings.content.rules');
  const tActions = useTranslations('readOnly.actions');
  const { guard } = useUpgradeGate();
  const [read, setRead] = useState<{ brandId: string; rules: string[] | null } | null>(null);
  const [editing, setEditing] = useState(false);
  useEffect(() => {
    let current = true;
    void getPromptRules(brandId)
      .catch(() => null)
      .then((rules) => current && setRead({ brandId, rules }));
    return () => {
      current = false;
    };
  }, [brandId]);
  const rules = read?.brandId === brandId ? read.rules : null;
  if (!rules) return null;
  return (
    <>
      <div
        data-slot="prompt-rules"
        className={cn('flex items-center gap-2 rounded-lg border px-2.5 py-1.5', className)}
      >
        <ListChecks className="size-4 shrink-0 text-muted-foreground" />
        <span className="grid min-w-0 flex-1">
          <span className="text-[13px] font-medium">{t('title')}</span>
          <span className="text-xs text-muted-foreground">
            {rules.length > 0 ? t('applied', { count: rules.length }) : t('none')}
          </span>
        </span>
        <Button
          type="button"
          variant="outline"
          size="xs"
          data-action="suggestions.editRules"
          onClick={guard(onEdit ?? (() => setEditing(true)), {
            action: tActions('suggestPrompts'),
          })}
        >
          {tRules('edit')}
        </Button>
      </div>
      {editing && (
        <PromptRulesDialog
          brandId={brandId}
          onClose={() => setEditing(false)}
          onSaved={(saved) => setRead({ brandId, rules: saved })}
        />
      )}
    </>
  );
}

/** The rules, one a line, read as it opens. */
export function PromptRulesDialog({
  brandId,
  onClose,
  onSaved,
}: {
  brandId: string;
  onClose: () => void;
  onSaved?: (rules: string[]) => void;
}) {
  const t = useTranslations('prompts.suggestions.rules');
  const tRules = useTranslations('settings.content.rules');
  const hintId = useId();
  const [text, setText] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    let current = true;
    void getPromptRules(brandId)
      .catch(() => null)
      .then((rules) => {
        if (!current) return;
        if (rules) setText(rules.join('\n'));
        else {
          // Never an empty list over rules that couldn't be read.
          toast.error(t('readFailed'));
          onClose();
        }
      });
    return () => {
      current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- read once, as it opens
  }, [brandId]);

  const typed = parseBrandRules(text ?? '');
  const tooMany = typed.rules.length - MAX_BRAND_RULES;
  const wrong =
    typed.tooLong.length > 0
      ? tRules('tooLong', {
          count: typed.tooLong.length,
          lines: typed.tooLong.join(', '),
          length: MAX_BRAND_RULE_LENGTH,
        })
      : tooMany > 0
        ? tRules('tooMany', { max: MAX_BRAND_RULES, count: tooMany })
        : null;

  const save = async () => {
    if (text === null || wrong) return;
    setSaving(true);
    const result = await setPromptRules(brandId, typed.rules).catch(() => null);
    setSaving(false);
    if (!result?.ok) {
      toast.error(tRules('saveFailed'));
      return;
    }
    toast.success(t('saved'));
    onSaved?.(result.rules);
    onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && !saving && onClose()}>
      <DialogContent data-slot="prompt-rules-dialog">
        <DialogHeader>
          <DialogTitle>{t('dialogTitle')}</DialogTitle>
          <DialogDescription>{t('description')}</DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          <Textarea
            aria-label={t('dialogTitle')}
            aria-describedby={hintId}
            rows={6}
            value={text ?? ''}
            disabled={text === null || saving}
            placeholder={t('placeholder')}
            onChange={(e) => setText(e.target.value)}
            className="text-[13px]"
          />
          <p
            id={hintId}
            role={wrong ? 'alert' : undefined}
            className={cn('text-xs', wrong ? 'text-destructive' : 'text-muted-foreground')}
          >
            {wrong ?? tRules('hint', { length: MAX_BRAND_RULE_LENGTH, max: MAX_BRAND_RULES })}
          </p>
          <div className="flex flex-wrap gap-1.5">
            {EXAMPLES.map((key) => {
              const rule = t(`examples.${key}.rule`);
              return (
                <Button
                  key={key}
                  type="button"
                  variant="outline"
                  size="xs"
                  disabled={text === null || saving || typed.rules.includes(rule)}
                  onClick={() =>
                    setText([...(text ?? '').split('\n').filter(Boolean), rule].join('\n'))
                  }
                >
                  <Plus />
                  {t(`examples.${key}.label`)}
                </Button>
              );
            })}
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" disabled={saving} onClick={onClose}>
            {tRules('cancel')}
          </Button>
          <Button disabled={text === null || saving || wrong !== null} onClick={() => void save()}>
            {saving && <Loader2 className="me-2 h-4 w-4 animate-spin" />}
            {tRules('save')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
