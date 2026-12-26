'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { ArrowLeft } from 'lucide-react';
import { toast } from 'sonner';
import { StageBadge } from '@/components/prompts/stage-badge';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { LANGUAGES, LANGUAGE_ITEMS } from '@/config/prompt-options';
import { Link, useRouter } from '@/i18n/navigation';
import {
  deletePromptDataSet,
  publishPromptDataSet,
  startPromptDataSet,
  type DataSetRefusal,
} from '@/lib/actions/staff-prompt-data-sets';
import { formatDateTime, formatNumber } from '@/lib/format';
import { readKeywordFile } from '@/lib/keyword-file';
import {
  DATA_SET_MAX_KEYWORDS,
  DATA_SET_PROMPTS_SHOWN,
  isBeingWritten,
  type PromptDataSet,
  type PromptDataSetPrompt,
} from '@/lib/prompt-data-sets';
import { INDUSTRIES } from '@/types';
import { StaffTitle } from '../accounts/_accounts-list';

/** How often the page reads the sets again while one is written. */
export const POLL_MS = 5_000;

/** The industries a set may be for: a brand's own list, all but "Other". */
const SET_INDUSTRIES = INDUSTRIES.filter((name) => name !== 'Other');
const INDUSTRY_ITEMS = SET_INDUSTRIES.map((name) => ({ value: name, label: name }));

/**
 * The staff's Prompt data sets page: a keyword file for an industry, the sets
 * and where each stands (read again every POLL_MS while one is written), and
 * the open set's prompts with the Google searches behind each. Publishing
 * replaces the industry's published set, and deleting can't be undone, so
 * both ask first.
 */
export function PromptDataSetsAdmin({
  sets,
  openId,
  prompts,
  now,
}: {
  sets: PromptDataSet[];
  openId: string | null;
  prompts: PromptDataSetPrompt[];
  /** When the page was read (ISO). */
  now: string;
}) {
  const t = useTranslations('staffPromptDataSets');
  const router = useRouter();
  const [industry, setIndustry] = useState<string>(SET_INDUSTRIES[0]);
  const [language, setLanguage] = useState('en');
  const [keywords, setKeywords] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState<DataSetRefusal | null>(null);
  const [asking, setAsking] = useState<{ kind: 'publish' | 'remove'; set: PromptDataSet } | null>(
    null,
  );

  const writing = sets.some((set) => isBeingWritten(set, Date.parse(now)));
  const open = sets.find((set) => set.id === openId);

  useEffect(() => {
    if (!writing) return;
    const timer = setInterval(() => router.refresh(), POLL_MS);
    return () => clearInterval(timer);
  }, [writing, router]);

  async function pickFile(file: File | undefined) {
    setRefusal(null);
    setKeywords([]);
    if (!file) return;
    try {
      const read = await readKeywordFile(file);
      if (!read.keywords.length) setRefusal('invalid');
      setKeywords(read.keywords.map((k) => k.text).slice(0, DATA_SET_MAX_KEYWORDS));
    } catch {
      setRefusal('invalid');
    }
  }

  async function start() {
    setBusy(true);
    setRefusal(null);
    try {
      const result = await startPromptDataSet({ industry, language, keywords });
      if (!result.ok) setRefusal(result.reason);
      else router.refresh();
    } catch {
      setRefusal('unavailable');
    } finally {
      setBusy(false);
    }
  }

  async function confirm() {
    if (!asking) return;
    setBusy(true);
    try {
      const act = asking.kind === 'publish' ? publishPromptDataSet : deletePromptDataSet;
      const { ok } = await act(asking.set.id);
      if (!ok) toast.error(t('failed'));
      setAsking(null);
      router.refresh();
    } catch {
      toast.error(t('failed'));
    } finally {
      setBusy(false);
    }
  }

  const statusOf = (set: PromptDataSet) =>
    set.status === 'writing' && !isBeingWritten(set, Date.parse(now)) ? 'failed' : set.status;
  const languageName = (code: string) => LANGUAGES.find((l) => l.code === code)?.label ?? code;

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-5 p-6">
      <Link
        href="/dashboard/admin/accounts"
        className="inline-flex w-fit items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4 rtl:rotate-180" aria-hidden />
        {t('accountsLink')}
      </Link>
      <StaffTitle title={t('title')}>
        <p className="mt-1 text-sm text-muted-foreground">{t('description')}</p>
      </StaffTitle>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t('new.title')}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          <div className="flex flex-wrap items-end gap-3">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="data-set-industry">{t('new.industry')}</Label>
              <Select
                items={INDUSTRY_ITEMS}
                value={industry}
                onValueChange={(value) => value && setIndustry(value)}
              >
                <SelectTrigger id="data-set-industry" className="w-56">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {SET_INDUSTRIES.map((name) => (
                    <SelectItem key={name} value={name}>
                      {name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="data-set-language">{t('new.language')}</Label>
              <Select
                items={LANGUAGE_ITEMS}
                value={language}
                onValueChange={(value) => value && setLanguage(value)}
              >
                <SelectTrigger id="data-set-language" className="w-44">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {LANGUAGES.map((l) => (
                    <SelectItem key={l.code} value={l.code}>
                      {l.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="data-set-file">{t('new.file')}</Label>
              <Input
                id="data-set-file"
                type="file"
                accept=".csv,.tsv,.txt,.xlsx"
                onChange={(event) => void pickFile(event.target.files?.[0])}
                className="w-72"
              />
            </div>
            <Button
              disabled={busy || writing || keywords.length === 0}
              onClick={() => void start()}
            >
              {t('new.start')}
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">
            {keywords.length > 0
              ? t('new.read', { count: keywords.length })
              : t('new.hint', { max: DATA_SET_MAX_KEYWORDS })}
          </p>
          {writing && <p className="text-muted-foreground">{t('new.writing')}</p>}
          {refusal && (
            <p role="alert" className="text-destructive">
              {t(`refused.${refusal}`)}
            </p>
          )}
        </CardContent>
      </Card>

      {sets.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('empty')}</p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('columns.industry')}</TableHead>
              <TableHead>{t('columns.language')}</TableHead>
              <TableHead>{t('columns.status')}</TableHead>
              <TableHead className="text-end">{t('columns.keywords')}</TableHead>
              <TableHead className="text-end">{t('columns.withVolume')}</TableHead>
              <TableHead className="text-end">{t('columns.prompts')}</TableHead>
              <TableHead>{t('columns.created')}</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {sets.map((set) => {
              const status = statusOf(set);
              return (
                <TableRow key={set.id} data-state={set.id === openId ? 'selected' : undefined}>
                  <TableCell className="font-medium">{set.industry}</TableCell>
                  <TableCell>{languageName(set.language)}</TableCell>
                  <TableCell>
                    <Badge variant={status === 'published' ? 'default' : 'outline'}>
                      {t(`status.${status}`)}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-end tabular-nums">
                    {formatNumber(set.keywords)}
                  </TableCell>
                  <TableCell className="text-end tabular-nums">
                    {formatNumber(set.with_volume)}
                  </TableCell>
                  <TableCell className="text-end tabular-nums">
                    {formatNumber(set.prompts)}
                  </TableCell>
                  <TableCell>{formatDateTime(set.created_at)}</TableCell>
                  <TableCell>
                    <div className="flex justify-end gap-2">
                      {set.prompts > 0 && (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() =>
                            router.push(`/dashboard/admin/prompt-data-sets?set=${set.id}`)
                          }
                        >
                          {t('view')}
                        </Button>
                      )}
                      {status === 'draft' && (
                        <Button size="sm" onClick={() => setAsking({ kind: 'publish', set })}>
                          {t('publish')}
                        </Button>
                      )}
                      {status !== 'writing' && (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => setAsking({ kind: 'remove', set })}
                        >
                          {t('remove')}
                        </Button>
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      )}

      {open && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{open.industry}</CardTitle>
            {open.prompts > DATA_SET_PROMPTS_SHOWN && (
              <p className="text-xs text-muted-foreground">
                {t('shown', { shown: DATA_SET_PROMPTS_SHOWN, total: open.prompts })}
              </p>
            )}
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('columns.prompt')}</TableHead>
                  <TableHead>{t('columns.stage')}</TableHead>
                  <TableHead>{t('columns.topic')}</TableHead>
                  <TableHead className="text-end">{t('columns.searches')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {prompts.map((prompt) => (
                  <TableRow key={prompt.id}>
                    <TableCell className="min-w-72 whitespace-normal">
                      {prompt.text}
                      <span className="block text-xs text-muted-foreground">
                        {prompt.keywords
                          .map((k) =>
                            k.volume === null ? k.text : `${k.text} (${formatNumber(k.volume)})`,
                          )
                          .join(' · ')}
                      </span>
                    </TableCell>
                    <TableCell>
                      <StageBadge stage={prompt.stage} />
                    </TableCell>
                    <TableCell className="whitespace-normal">{prompt.topic}</TableCell>
                    <TableCell className="text-end tabular-nums">
                      {prompt.volume === null ? '—' : formatNumber(prompt.volume)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}

      <Dialog open={asking !== null} onOpenChange={(next) => !next && !busy && setAsking(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{asking && t(`confirm.${asking.kind}.title`)}</DialogTitle>
            <DialogDescription>
              {asking &&
                t(`confirm.${asking.kind}.body`, {
                  industry: asking.set.industry,
                  count: asking.set.prompts,
                })}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" disabled={busy} onClick={() => setAsking(null)}>
              {t('confirm.cancel')}
            </Button>
            <Button
              variant={asking?.kind === 'remove' ? 'destructive' : 'default'}
              disabled={busy}
              onClick={() => void confirm()}
            >
              {t(asking?.kind === 'remove' ? 'remove' : 'publish')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
