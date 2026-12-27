'use client';

import { useRef, useState, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { useServerErrorText } from '@/hooks/use-server-error';
import { toast } from 'sonner';
import { Check, Copy, Download, FileDown, FileSpreadsheet } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { noteExport } from '@/lib/activity-log/note-transfer';
import { useBrandStore } from '@/stores/use-brand-store';
import type { ActionDetail, ActionItem } from '@/lib/actions/action-center';
import { getOpportunity, getOpportunityBasket } from '@/lib/actions/content';
import {
  BYTE_ORDER_MARK,
  TICKET_TOOLS,
  actionCsv,
  actionExportFileName,
  actionMarkdown,
  actionTicket,
  actionWorkbook,
  type ActionExport,
  type TicketOptions,
  type TicketTool,
} from '@/lib/action-center/export';
import { track } from '@/lib/analytics';
import { cn } from '@/lib/utils';
import {
  EXPORT_NAMESPACES,
  labelActionExport,
  sentFromOpportunityId,
  type ExportTranslators,
  type SentFromOpportunity,
} from '@/lib/action-center/export-labels';
import { viewerTimeZone } from '@/lib/time-zone';
import { affectedCounts, type Affected } from '@/lib/action-center/affected';
import type { ActionStory } from '@/lib/action-center/story';
import { saveBlob } from '@/lib/download';
import type { DemandLevel } from '@/lib/prompt-demand';

interface ActionExportInput {
  action: ActionItem;
  detail: ActionDetail | null;
  /** The Affected tab's list and its prompts' Demand levels, as the drawer shows them (AC-003). */
  affected?: Affected | null;
  demand?: Map<string, DemandLevel> | null;
  /** Why and Goal as the drawer words them, from the action's data (AC-003). */
  story?: ActionStory | null;
}

/**
 * Copy all, Export CSV and Export Excel for one action (AC-005): what every
 * tab of the drawer shows, to take into a doc, a ticket or a spreadsheet.
 * Disabled until the drawer has loaded the action's detail. Copy Data opens the
 * whole action as Markdown: select any part to copy it, or copy it all with
 * the icon. CSV and Excel share an Export menu.
 */
export function ActionExportButtons(input: ActionExportInput) {
  const tExport = useTranslations('actionCenter.actionsPage.export');
  const { disabled, copyData, downloadCsv, downloadExcel, dialog } = useActionExport(input);
  return (
    <>
      {/* The size of Site Audit's Export menu: they sit in the drawer's top row. */}
      <div className="flex items-center gap-1.5">
        <Button
          variant="outline"
          size="sm"
          className="h-7 gap-1.5 text-xs"
          disabled={disabled}
          onClick={copyData}
        >
          <Copy className="h-3 w-3" />
          {tExport('copyAll')}
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button
                variant="outline"
                size="sm"
                className="h-7 gap-1.5 text-xs"
                disabled={disabled}
              />
            }
          >
            <Download className="h-3 w-3" />
            {tExport('menu')}
          </DropdownMenuTrigger>
          {/* Wider than its trigger, so "Export Excel" stays on one line. */}
          <DropdownMenuContent align="end" className="w-36">
            <DropdownMenuItem onClick={downloadCsv}>
              <FileDown className="me-2 h-4 w-4" />
              {tExport('csv')}
            </DropdownMenuItem>
            <DropdownMenuItem onClick={downloadExcel}>
              <FileSpreadsheet className="me-2 h-4 w-4" />
              {tExport('excel')}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      {dialog}
    </>
  );
}

/** What the Copy Data dialog shows: every tab as Markdown, or a ticket for a tool. */
type CopyMode = 'all' | TicketTool;

/**
 * Copy Data, Export CSV and Export Excel as actions to call, and the Copy
 * Data dialog to render: for a menu of its own (the action drawer's ⋯).
 * `copyTicket` opens the same dialog on a ticket for Jira, Linear or Notion
 * (development plan, item 04): a title and a description to paste into a
 * new issue or page, with no connection to the tool.
 */
export function useActionExport({
  action,
  detail,
  affected = null,
  demand = null,
  story = null,
}: ActionExportInput): {
  disabled: boolean;
  copyData: () => void;
  copyTicket: () => void;
  downloadCsv: () => void;
  downloadExcel: () => void;
  dialog: ReactNode;
} {
  const tExport = useTranslations('actionCenter.actionsPage.export');
  const serverError = useServerErrorText();
  // Every label the export reads, from the same namespaces the API uses.
  const t: ExportTranslators = {
    page: useTranslations(EXPORT_NAMESPACES.page),
    export: tExport,
    improve: useTranslations(EXPORT_NAMESPACES.improve),
    opportunity: useTranslations(EXPORT_NAMESPACES.opportunity),
    content: useTranslations(EXPORT_NAMESPACES.content),
    texts: useTranslations(EXPORT_NAMESPACES.texts),
    categories: useTranslations(EXPORT_NAMESPACES.categories),
    registry: useTranslations(EXPORT_NAMESPACES.registry),
    tasks: useTranslations(EXPORT_NAMESPACES.tasks),
    taskStatus: useTranslations(EXPORT_NAMESPACES.taskStatus),
    taskTypes: useTranslations(EXPORT_NAMESPACES.taskTypes),
    taskChecks: useTranslations(EXPORT_NAMESPACES.taskChecks),
    taskDoneWhen: useTranslations(EXPORT_NAMESPACES.taskDoneWhen),
    signals: useTranslations(EXPORT_NAMESPACES.signals),
    signalTexts: useTranslations(EXPORT_NAMESPACES.signalTexts),
    signalCategories: useTranslations(EXPORT_NAMESPACES.signalCategories),
    priority: useTranslations(EXPORT_NAMESPACES.priority),
    affected: useTranslations(EXPORT_NAMESPACES.affected),
    demandLevel: useTranslations(EXPORT_NAMESPACES.demandLevel),
  };
  const [isBusy, setIsBusy] = useState(false);
  // The action Copy Data shows, and what to say once it is copied.
  const [preview, setPreview] = useState<{ data: ActionExport; copied: string } | null>(null);
  const [mode, setMode] = useState<CopyMode>('all');
  // The tool picked last, for the ⋯ menu's Copy for Jira, Linear or Notion.
  const [tool, setTool] = useState<TicketTool>('jira');
  const [options, setOptions] = useState<TicketOptions>({ steps: true, why: true });
  const [justCopied, setJustCopied] = useState<'all' | 'title' | 'description' | null>(null);
  const previewRef = useRef<HTMLTextAreaElement>(null);
  const titleRef = useRef<HTMLInputElement>(null);

  /** A Content action's opportunity and basket, as the Overview tab reads them. */
  const readSentFrom = async (): Promise<SentFromOpportunity | null> => {
    const id = sentFromOpportunityId(action);
    if (!id) return null;
    try {
      const [opportunity, basket] = await Promise.all([
        getOpportunity(id),
        getOpportunityBasket(id),
      ]);
      return { opportunity, basket };
    } catch {
      return 'unavailable';
    }
  };

  const build = async (): Promise<ActionExport | null> => {
    if (!detail) return null;
    return labelActionExport(
      {
        action,
        detail,
        affected,
        demand,
        story,
        sentFrom: await readSentFrom(),
        origin: window.location.origin,
        timeZone: viewerTimeZone(),
      },
      t,
    );
  };

  /** Builds the export once, holding the buttons while it runs. */
  const run = async (fn: (data: ActionExport) => Promise<void> | void) => {
    setIsBusy(true);
    try {
      const data = await build();
      if (data) await fn(data);
    } catch (err) {
      toast.error(serverError(err, tExport('exportFailed')));
    } finally {
      setIsBusy(false);
    }
  };

  /**
   * Copy Data: the whole action, every tab, shown to copy in one click. Once
   * copied it says what went: "7 prompts, 6 tasks, 87 signals", or the pages
   * for an action about pages.
   */
  const showData = (data: ActionExport, on: CopyMode = 'all') => {
    const counts = affected ? affectedCounts(affected) : { prompts: 0, pages: 0 };
    const entity = counts.prompts ? 'prompts' : counts.pages ? 'pages' : 'none';
    setJustCopied(null);
    setMode(on);
    setPreview({
      data,
      copied: tExport('copied', {
        ref: data.ref,
        entity,
        affected: entity === 'pages' ? counts.pages : counts.prompts,
        tasks: data.tasks.length,
        signals: data.signals.length,
      }),
    });
  };

  const ticket =
    preview && mode !== 'all' ? actionTicket(preview.data, mode, options, tExport) : null;
  const text = preview ? (ticket ? ticket.description : actionMarkdown(preview.data, tExport)) : '';

  /**
   * The dialog's Copy: the clipboard, or the browser's copy command on the
   * selected text where the clipboard API is not allowed (an insecure page,
   * an embedded browser).
   */
  const copy = async (what: 'all' | 'title' | 'description') => {
    if (!preview) return;
    const value = what === 'title' ? (ticket?.title ?? '') : text;
    (what === 'title' ? titleRef : previewRef).current?.select();
    let done = false;
    try {
      await navigator.clipboard.writeText(value);
      done = true;
    } catch {
      try {
        done = document.execCommand('copy');
      } catch {
        done = false;
      }
    }
    if (!done) {
      toast.error(tExport('preview.failed'));
      return;
    }
    if (what === 'all') toast.success(preview.copied);
    else {
      toast.success(tExport(what === 'title' ? 'ticket.titleCopied' : 'ticket.descriptionCopied'));
      track('action_ticket_copied', { tool: mode, part: what, ...options });
    }
    setJustCopied(what);
    setTimeout(() => setJustCopied(null), 2000);
  };

  const pick = (next: CopyMode) => {
    setMode(next);
    setJustCopied(null);
    if (next !== 'all') setTool(next);
  };

  const csvFile = (data: ActionExport) => {
    saveBlob(
      new Blob([BYTE_ORDER_MARK, actionCsv(data)], { type: 'text/csv;charset=utf-8;' }),
      actionExportFileName(data, 'csv'),
    );
    noteExport(useBrandStore.getState().activeBrandId, 'actions', 'csv');
  };

  const excelFile = async (data: ActionExport) => {
    // Loaded on demand: the writer is only needed when someone asks for a file.
    const { default: writeXlsxFile } = await import('write-excel-file/browser');
    await writeXlsxFile(actionWorkbook(data, tExport)).toFile(actionExportFileName(data, 'xlsx'));
    noteExport(useBrandStore.getState().activeBrandId, 'actions', 'xlsx');
  };

  const disabled = !detail || isBusy;
  return {
    disabled,
    copyData: () => void run((data) => showData(data)),
    copyTicket: () => void run((data) => showData(data, tool)),
    downloadCsv: () => void run(csvFile),
    downloadExcel: () => void run(excelFile),
    dialog: (
      <Dialog open={preview !== null} onOpenChange={(open) => !open && setPreview(null)}>
        <DialogContent className="sm:max-w-2xl" initialFocus={previewRef}>
          <DialogHeader>
            <DialogTitle>{tExport('copyAll')}</DialogTitle>
          </DialogHeader>
          {/* Every tab as Markdown, or a ticket for Jira, Linear or Notion (plan item 04). */}
          <div
            role="group"
            aria-label={tExport('ticket.tabsLabel')}
            className="flex flex-wrap gap-1.5"
          >
            {(['all', ...TICKET_TOOLS] as const).map((key) => (
              <button
                key={key}
                type="button"
                data-copy-mode={key}
                aria-pressed={mode === key}
                onClick={() => pick(key)}
                className={cn(
                  'inline-flex h-7 items-center rounded-md border px-2.5 text-xs font-medium transition-colors',
                  mode === key
                    ? 'border-foreground bg-foreground text-background'
                    : 'hover:bg-muted/50',
                )}
              >
                {key === 'all' ? tExport('ticket.all') : tExport(`ticket.tools.${key}`)}
              </button>
            ))}
          </div>
          {ticket && mode !== 'all' && (
            <div className="space-y-3" data-slot="action-ticket">
              <p className="text-xs text-muted-foreground">{tExport(`ticket.intro.${mode}`)}</p>
              <div className="space-y-1">
                <label htmlFor="action-ticket-title" className="text-xs font-medium">
                  {tExport('ticket.titleField')}
                </label>
                <div className="relative">
                  <input
                    id="action-ticket-title"
                    ref={titleRef}
                    readOnly
                    value={ticket.title}
                    className="h-9 w-full rounded-md border bg-muted/40 px-3 pe-12 text-sm"
                  />
                  <CopyIcon
                    copied={justCopied === 'title'}
                    label={tExport('ticket.copyTitle')}
                    copiedLabel={tExport('preview.copied')}
                    onClick={() => void copy('title')}
                    className="top-0.5"
                  />
                </div>
              </div>
              <div className="flex flex-wrap gap-x-5 gap-y-1.5 text-xs">
                {(['steps', 'why'] as const).map((key) => (
                  <label key={key} className="inline-flex items-center gap-2">
                    <input
                      type="checkbox"
                      data-ticket-option={key}
                      checked={options[key]}
                      onChange={(event) =>
                        setOptions((current) => ({ ...current, [key]: event.target.checked }))
                      }
                    />
                    {tExport(key === 'steps' ? `ticket.steps.${mode}` : 'ticket.why')}
                  </label>
                ))}
              </div>
              <p className="text-xs font-medium">{tExport('ticket.descriptionField')}</p>
            </div>
          )}
          {/* Select any part to copy it, or copy it all with the icon. */}
          <div className="relative">
            <textarea
              ref={previewRef}
              readOnly
              aria-label={ticket ? tExport('ticket.descriptionField') : tExport('copyAll')}
              value={text}
              className={cn(
                'w-full resize-none rounded-md border bg-muted/40 p-3 pe-12 font-mono text-xs',
                ticket ? 'h-56' : 'h-80',
              )}
            />
            <CopyIcon
              copied={justCopied === (ticket ? 'description' : 'all')}
              label={ticket ? tExport('ticket.copyDescription') : tExport('preview.copy')}
              copiedLabel={tExport('preview.copied')}
              onClick={() => void copy(ticket ? 'description' : 'all')}
              className="top-2"
            />
          </div>
        </DialogContent>
      </Dialog>
    ),
  };
}

/** The copy button inside a field: a check for a moment once it copied. */
function CopyIcon({
  copied,
  label,
  copiedLabel,
  onClick,
  className,
}: {
  copied: boolean;
  label: string;
  copiedLabel: string;
  onClick: () => void;
  className?: string;
}) {
  return (
    <Button
      variant="ghost"
      size="icon"
      aria-label={copied ? copiedLabel : label}
      title={copied ? copiedLabel : label}
      onClick={onClick}
      className={cn('absolute end-2 h-8 w-8 bg-background/80', className)}
    >
      {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
    </Button>
  );
}
