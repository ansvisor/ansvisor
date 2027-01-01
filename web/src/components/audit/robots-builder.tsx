'use client';

import { useMemo, useState } from 'react';
import { useTranslations } from 'next-intl';
import { ChevronDown, Copy, Download } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import type { BotType } from '@/lib/ai-bot-names';
import {
  ROBOTS_BOTS,
  auditAccess,
  buildRobots,
  robotsAccess,
  type BotAccessChoice,
} from '@/lib/robots-builder';
import { cn } from '@/lib/utils';

/** The order the bot types are shown in: the ones that cite pages first. */
const TYPE_ORDER: BotType[] = ['search', 'user', 'training'];

type AuditBots = { key: string; robots: BotAccessChoice }[];
const NO_AUDIT: AuditBots = [];

/**
 * The AI crawler robots.txt builder (#3479), under AI bot access: a box per
 * AI bot, grouped by type, and the robots.txt to paste, with Copy and
 * Download. It starts from what the audit saw in robots.txt, or from the
 * file the user pastes, whose other rules it keeps. Built in the browser;
 * nothing is fetched or saved.
 *
 * In the app it opens from its button. The public tool
 * (/tools/robots-txt-builder, #3838) shows this same component always open,
 * with no audit to start from.
 */
export function RobotsBuilder({
  auditBots = NO_AUDIT,
  alwaysOpen = false,
}: {
  auditBots?: AuditBots;
  alwaysOpen?: boolean;
}) {
  const t = useTranslations('audit.robotsBuilder');
  const [opened, setOpen] = useState(false);
  const open = alwaysOpen || opened;
  const [existing, setExisting] = useState('');
  const [picked, setPicked] = useState<Record<string, BotAccessChoice>>({});

  const choices = useMemo(() => {
    const base = existing.trim() ? robotsAccess(existing) : auditAccess(auditBots);
    return Object.fromEntries(
      ROBOTS_BOTS.map((b) => [b.key, picked[b.key] ?? base[b.key] ?? 'allowed']),
    ) as Record<string, BotAccessChoice>;
  }, [existing, auditBots, picked]);
  const output = useMemo(() => buildRobots(existing, choices), [existing, choices]);

  const blockTraining = () =>
    setPicked(
      Object.fromEntries(
        ROBOTS_BOTS.map((b) => [b.key, b.type === 'training' ? 'blocked' : 'allowed']),
      ),
    );

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(output);
      toast.success(t('copied'));
    } catch {
      // The rules stay on screen to copy by hand.
    }
  };

  const download = () => {
    const url = URL.createObjectURL(new Blob([output], { type: 'text/plain;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'robots.txt';
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div data-slot="robots-builder" className="space-y-2">
      {!alwaysOpen && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          aria-expanded={open}
          aria-controls="robots-builder-panel"
          onClick={() => setOpen((v) => !v)}
        >
          {t('toggle')}
          <ChevronDown
            data-icon="inline-end"
            className={cn('transition-transform', open && 'rotate-180')}
          />
        </Button>
      )}
      {open && (
        <div
          id="robots-builder-panel"
          className={cn(
            'space-y-3 border bg-card text-xs',
            alwaysOpen ? 'rounded-xl p-4' : 'rounded-md p-3',
          )}
        >
          <div className="flex flex-wrap items-start justify-between gap-2">
            <p className="max-w-prose">{t('intro')}</p>
            <Button type="button" variant="ghost" size="xs" onClick={blockTraining}>
              {t('blockTraining')}
            </Button>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            {TYPE_ORDER.map((type) => (
              <fieldset key={type} className="space-y-1.5">
                <legend className="font-medium text-foreground">{t(`type.${type}`)}</legend>
                <p>{t(`typeHint.${type}`)}</p>
                {ROBOTS_BOTS.filter((b) => b.type === type).map((bot) => {
                  const id = `robots-builder-${bot.key}`;
                  const allowed = choices[bot.key] === 'allowed';
                  return (
                    <div key={bot.key} className="flex items-center gap-2">
                      <Checkbox
                        id={id}
                        checked={allowed}
                        onCheckedChange={(v) =>
                          setPicked((p) => ({ ...p, [bot.key]: v ? 'allowed' : 'blocked' }))
                        }
                      />
                      <Label htmlFor={id} className="text-xs font-normal text-foreground">
                        {bot.token}
                      </Label>
                      <span
                        className={cn(
                          'ms-auto shrink-0',
                          !allowed && 'text-destructive dark:text-red-400',
                        )}
                      >
                        {allowed ? t('allowed') : t('blocked')}
                      </span>
                    </div>
                  );
                })}
              </fieldset>
            ))}
          </div>
          <div className="space-y-1">
            <Label htmlFor="robots-builder-existing" className="text-xs text-foreground">
              {t('existingLabel')}
            </Label>
            <Textarea
              id="robots-builder-existing"
              // robots.txt reads left to right in every language; the hint in the empty box doesn't.
              dir={existing ? 'ltr' : undefined}
              value={existing}
              onChange={(e) => setExisting(e.target.value)}
              placeholder={t('existingPlaceholder')}
              rows={4}
              spellCheck={false}
              className="font-mono text-xs"
            />
            <p>{t('existingHint')}</p>
          </div>
          <div className="space-y-1">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-medium text-foreground">{t('result')}</span>
              <div className="flex gap-1.5">
                <Button type="button" variant="outline" size="xs" onClick={copy}>
                  <Copy data-icon="inline-start" />
                  {t('copy')}
                </Button>
                <Button type="button" variant="outline" size="xs" onClick={download} data-own-file>
                  <Download data-icon="inline-start" />
                  {t('download')}
                </Button>
              </div>
            </div>
            <pre
              data-slot="robots-builder-output"
              dir="ltr"
              className="max-h-64 overflow-auto rounded-md border bg-muted p-2 font-mono text-xs whitespace-pre text-foreground"
            >
              {output}
            </pre>
            <p>{t('explain')}</p>
          </div>
        </div>
      )}
    </div>
  );
}
