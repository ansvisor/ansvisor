'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { AlertTriangle, ChevronRight, CircleCheck, Globe, Loader2, Send } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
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
import { PasswordInput } from '@/components/ui/password-input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useCaughtErrorText } from '@/hooks/use-server-error';
import { saveLogStream, testLogStream } from '@/lib/actions/log-stream';
import {
  DATADOG_SITES,
  LOG_STREAM_DESTINATIONS,
  LOG_STREAM_NAMES,
  LOG_STREAM_SAMPLES,
  logStreamDefaults,
  type DatadogSite,
  type LogStreamDestination,
  type LogStreamError,
  type LogStreamInput,
  type LogStreamOptions,
  type LogStreamSource,
  type LogStreamView,
} from '@/lib/log-stream';
import { cn } from '@/lib/utils';

type Test =
  | { state: 'idle' }
  | { state: 'running' }
  | { state: 'ok'; status: number; ms: number }
  | { state: 'fail'; error: LogStreamError; status: number | null };

const MARKS: Record<LogStreamDestination, string> = {
  splunk: 'S',
  datadog: 'DD',
  elastic: 'E',
  https: '',
};

/** The destination's mark: its initials, or a globe for an HTTPS endpoint. */
export function DestinationMark({
  destination,
  className,
}: {
  destination: LogStreamDestination;
  className?: string;
}) {
  return (
    <span
      aria-hidden
      className={cn(
        'flex shrink-0 items-center justify-center rounded-md border bg-muted/50 text-[11px] font-bold text-muted-foreground',
        className,
      )}
    >
      {destination === 'https' ? <Globe className="h-3.5 w-3.5" /> : MARKS[destination]}
    </span>
  );
}

/** Whether the token must be typed again: the place it goes changed (the API checks the same). */
export function tokenNeeded(
  saved: Pick<LogStreamView, 'destination' | 'url' | 'options'> | null,
  next: { destination: LogStreamDestination; url: string; options: LogStreamOptions },
): boolean {
  if (!saved) return true;
  if (saved.destination !== next.destination) return true;
  if (next.destination === 'datadog') return saved.options.site !== next.options.site;
  const clean = (u: string) => u.trim().replace(/\/+$/, '');
  if (clean(saved.url) !== clean(next.url)) return true;
  return (
    next.destination === 'https' &&
    (saved.options.headerName ?? '') !== (next.options.headerName ?? '')
  );
}

/**
 * Set up, or change, the stream (approved mockup, #3488): where it goes,
 * its token (typed once, never shown again), what it sends, and a test
 * event before saving.
 */
export function LogStreamDialog({
  open,
  onOpenChange,
  stream,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  stream: LogStreamView | null;
  onSaved: () => void;
}) {
  const t = useTranslations('settings.logStream');
  const td = useTranslations('settings.logStream.dialog');
  const caught = useCaughtErrorText();

  const [destination, setDestination] = useState<LogStreamDestination>('splunk');
  const [url, setUrl] = useState('');
  const [options, setOptions] = useState<LogStreamOptions>({});
  const [token, setToken] = useState('');
  const [sources, setSources] = useState<LogStreamSource[]>(['activity', 'scim']);
  const [test, setTest] = useState<Test>({ state: 'idle' });
  const [invalid, setInvalid] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setDestination(stream?.destination ?? 'splunk');
    setUrl(stream && stream.destination !== 'datadog' ? stream.url : '');
    setOptions(stream?.options ?? logStreamDefaults('splunk'));
    setToken('');
    setSources(stream?.sources ?? ['activity', 'scim']);
    setTest({ state: 'idle' });
    setInvalid([]);
  }, [open, stream]);

  const pick = (next: LogStreamDestination) => {
    setDestination(next);
    setOptions(stream?.destination === next ? (stream?.options ?? {}) : logStreamDefaults(next));
    setUrl(stream?.destination === next && next !== 'datadog' ? stream.url : '');
    setTest({ state: 'idle' });
    setInvalid([]);
  };
  const setOption = (key: keyof LogStreamOptions, value: string) => {
    setOptions((o) => ({ ...o, [key]: value }));
    setTest({ state: 'idle' });
  };

  const needsToken = tokenNeeded(stream, { destination, url, options });
  const input = (): LogStreamInput => ({
    destination,
    url: destination === 'datadog' ? '' : url.trim(),
    options,
    sources,
    ...(token.trim() ? { token: token.trim() } : {}),
  });
  const name = destination === 'https' ? t('httpsName') : LOG_STREAM_NAMES[destination];
  const bad = (field: string) => invalid.includes(field);
  const sample = () =>
    LOG_STREAM_SAMPLES[destination]
      .replace('{url}', url.trim().replace(/\/+$/, '') || 'https://…')
      .replace('{site}', options.site ?? 'datadoghq.com')
      .replace('{dataStream}', options.dataStream || 'logs-ansvisor-default')
      .replace('{headerName}', options.headerName || 'Authorization');

  const runTest = async () => {
    if (needsToken && !token.trim()) {
      setInvalid(['token']);
      setTest({ state: 'fail', error: 'token_required', status: null });
      return;
    }
    setTest({ state: 'running' });
    try {
      const res = await testLogStream(input());
      if (res.ok) setTest({ state: 'ok', status: res.status, ms: res.ms });
      else if ('invalid' in res) {
        setInvalid(res.invalid);
        setTest({ state: 'idle' });
      } else if ('error' in res) setTest({ state: 'fail', error: res.error, status: res.status });
      else setTest({ state: 'fail', error: 'failed', status: null });
    } catch (err) {
      toast.error(caught(err, t('toasts.failed')));
      setTest({ state: 'idle' });
    }
  };

  const save = async () => {
    if (needsToken && !token.trim()) {
      setInvalid(['token']);
      return;
    }
    setSaving(true);
    try {
      const res = await saveLogStream(input());
      if (res.ok) {
        toast.success(t('toasts.saved'));
        onOpenChange(false);
        onSaved();
      } else if ('invalid' in res) {
        setInvalid(res.invalid);
      } else if ('error' in res) {
        setTest({ state: 'fail', error: res.error, status: null });
      } else {
        toast.error(t('toasts.failed'));
      }
    } catch (err) {
      toast.error(caught(err, t('toasts.failed')));
    } finally {
      setSaving(false);
    }
  };

  const toggleSource = (source: LogStreamSource, on: boolean) =>
    setSources((list) => (on ? [...new Set([...list, source])] : list.filter((s) => s !== source)));

  const tokenField = (label: string, hint: string, placeholder = td('tokenPlaceholder')) => (
    <div className="space-y-1.5">
      <Label htmlFor="log-stream-token">{label}</Label>
      <PasswordInput
        id="log-stream-token"
        value={token}
        onChange={(e) => {
          setToken(e.target.value);
          setInvalid((list) => list.filter((f) => f !== 'token'));
        }}
        placeholder={
          !needsToken && stream ? td('tokenKeep', { last4: stream.tokenLast4 }) : placeholder
        }
        autoComplete="off"
        spellCheck={false}
        aria-invalid={bad('token') || undefined}
      />
      <p className={cn('text-xs text-muted-foreground', bad('token') && 'text-destructive')}>
        {bad('token') ? t('errors.token_required') : hint}
      </p>
    </div>
  );
  const urlField = (label: string, hint: string, placeholder: string) => (
    <div className="space-y-1.5">
      <Label htmlFor="log-stream-url">{label}</Label>
      <Input
        id="log-stream-url"
        value={url}
        onChange={(e) => {
          setUrl(e.target.value);
          setTest({ state: 'idle' });
          setInvalid((list) => list.filter((f) => f !== 'url'));
        }}
        placeholder={placeholder}
        autoComplete="off"
        spellCheck={false}
        aria-invalid={bad('url') || undefined}
      />
      <p className={cn('text-xs text-muted-foreground', bad('url') && 'text-destructive')}>
        {bad('url') ? t('errors.invalid_url') : hint}
      </p>
    </div>
  );
  const textField = (
    key: 'index' | 'dataStream' | 'headerName',
    label: string,
    placeholder?: string,
  ) => (
    <div className="space-y-1.5">
      <Label htmlFor={`log-stream-${key}`}>{label}</Label>
      <Input
        id={`log-stream-${key}`}
        value={options[key] ?? ''}
        onChange={(e) => setOption(key, e.target.value)}
        placeholder={placeholder}
        autoComplete="off"
        spellCheck={false}
        aria-invalid={bad(key) || undefined}
      />
      {bad(key) && <p className="text-xs text-destructive">{td('invalidName')}</p>}
    </div>
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[90vh] flex-col gap-0 p-0 sm:max-w-2xl">
        <DialogHeader className="border-b px-5 py-4">
          <DialogTitle>{stream ? td('titleEdit') : t('title')}</DialogTitle>
          <DialogDescription className="text-xs">{td('description')}</DialogDescription>
        </DialogHeader>

        <div className="flex-1 space-y-5 overflow-y-auto px-5 py-4" data-slot="log-stream-dialog">
          <section className="space-y-2">
            <Label>{td('destination')}</Label>
            <div className="grid grid-cols-2 gap-2 lg:grid-cols-4" role="radiogroup">
              {LOG_STREAM_DESTINATIONS.map((d) => (
                <label
                  key={d}
                  className={cn(
                    'flex cursor-pointer flex-col gap-1.5 rounded-lg border p-3 text-start transition-colors hover:border-foreground/25',
                    destination === d && 'border-foreground/40 bg-muted/40',
                  )}
                >
                  <span className="flex items-center justify-between">
                    <DestinationMark destination={d} className="h-7 w-7" />
                    <input
                      type="radio"
                      name="log-stream-destination"
                      value={d}
                      checked={destination === d}
                      onChange={() => pick(d)}
                      className="accent-foreground"
                    />
                  </span>
                  <span className="block text-sm font-medium">
                    {d === 'https' ? t('httpsName') : LOG_STREAM_NAMES[d]}
                  </span>
                  <span className="block text-xs text-muted-foreground">{td(`hints.${d}`)}</span>
                </label>
              ))}
            </div>
          </section>

          <section className="space-y-3.5">
            {destination === 'splunk' && (
              <>
                {urlField(td('hecUrl'), td('hecUrlHint'), 'https://splunk.example.com:8088')}
                {tokenField(td('hecToken'), td('tokenHint'))}
                {textField('index', td('index'), td('indexPlaceholder'))}
              </>
            )}
            {destination === 'datadog' && (
              <>
                <div className="space-y-1.5">
                  <Label htmlFor="log-stream-site">{td('site')}</Label>
                  <Select
                    value={options.site ?? 'datadoghq.com'}
                    onValueChange={(v) => v && setOption('site', v as DatadogSite)}
                  >
                    <SelectTrigger id="log-stream-site" className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {DATADOG_SITES.map((s) => (
                        <SelectItem key={s.value} value={s.value}>
                          {s.label} · {s.value}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <p className="text-xs text-muted-foreground">{td('siteHint')}</p>
                </div>
                {tokenField(td('apiKey'), td('datadogKeyHint'))}
              </>
            )}
            {destination === 'elastic' && (
              <>
                {urlField(
                  td('elasticUrl'),
                  td('elasticUrlHint'),
                  'https://my-deployment.es.us-east-1.aws.elastic.cloud',
                )}
                {tokenField(td('apiKey'), td('elasticKeyHint'))}
                {textField('dataStream', td('dataStream'))}
              </>
            )}
            {destination === 'https' && (
              <>
                {urlField(td('endpoint'), td('endpointHint'), 'https://siem.example.com/ingest')}
                <div className="grid gap-3 sm:grid-cols-2">
                  {textField('headerName', td('headerName'))}
                  {tokenField(td('headerValue'), td('headerValueHint'), 'Bearer …')}
                </div>
              </>
            )}
          </section>

          <section className="space-y-2">
            <Label>{td('what')}</Label>
            <div className="space-y-2">
              {(['activity', 'scim'] as const).map((source) => (
                <label key={source} className="flex items-start gap-2 text-sm">
                  <Checkbox
                    className="mt-0.5"
                    checked={sources.includes(source)}
                    onCheckedChange={(on) => toggleSource(source, on === true)}
                  />
                  {td(`sources.${source}`)}
                </label>
              ))}
            </div>
            <p className="text-xs text-muted-foreground">{td('whatHint')}</p>
          </section>

          <details className="group text-sm" data-slot="log-stream-sample">
            <summary className="flex cursor-pointer list-none items-center gap-1 font-medium [&::-webkit-details-marker]:hidden">
              <ChevronRight
                className="h-4 w-4 transition-transform group-open:rotate-90"
                aria-hidden
              />
              {td('sample')}
            </summary>
            <pre className="mt-2 overflow-x-auto rounded-lg bg-muted p-3 font-mono text-[11px] leading-relaxed whitespace-pre">
              {sample()}
            </pre>
          </details>

          {test.state === 'ok' && (
            <div
              className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm dark:border-emerald-900/60 dark:bg-emerald-950/30"
              data-slot="log-stream-test"
            >
              <CircleCheck
                className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700 dark:text-emerald-400"
                aria-hidden
              />
              <div>
                <p className="font-medium">{td('testOkTitle')}</p>
                <p className="text-muted-foreground">
                  {td('testOk', { name, status: test.status, ms: test.ms })}
                </p>
              </div>
            </div>
          )}
          {test.state === 'fail' && (
            <div
              className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm dark:border-red-900/60 dark:bg-red-950/30"
              data-slot="log-stream-test"
            >
              <AlertTriangle
                className="mt-0.5 h-4 w-4 shrink-0 text-red-700 dark:text-red-400"
                aria-hidden
              />
              <div>
                <p className="font-medium">
                  {test.status
                    ? td('testFailStatus', { name, status: test.status })
                    : td('testFail', { name })}
                </p>
                <p className="text-muted-foreground">{t(`errors.${test.error}`)}</p>
              </div>
            </div>
          )}
        </div>

        <DialogFooter className="flex-row items-center justify-end gap-2 border-t px-5 py-3.5">
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            {td('cancel')}
          </Button>
          <Button variant="outline" onClick={runTest} disabled={test.state === 'running'}>
            {test.state === 'running' ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
            ) : (
              <Send className="h-4 w-4" aria-hidden />
            )}
            {t('sendTest')}
          </Button>
          <Button onClick={save} disabled={saving || sources.length === 0}>
            {saving && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
            {stream ? td('save') : td('start')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
