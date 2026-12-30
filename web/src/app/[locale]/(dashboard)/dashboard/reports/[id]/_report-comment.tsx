'use client';

import { useId, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Textarea } from '@/components/ui/textarea';
import { InfoTip } from '@/components/settings/info-tip';
import { useServerErrorText } from '@/hooks/use-server-error';
import { saveReportComment } from '@/lib/actions/reports';
import { formatDate, formatNumber } from '@/lib/format';
import {
  REPORT_COMMENT_MAX,
  cleanReportComment,
  commentLength,
  pdfCanPrint,
  type ReportComment,
} from '@/lib/reports/comment';
import type { ReportBranding } from '@/lib/white-label/kit';

/** The comment as every reader sees it: text alone, never markup. */
export function ReportCommentCard({
  comment,
  branding,
  onEdit,
}: {
  comment: ReportComment;
  branding: ReportBranding | null | undefined;
  /** The dashboard's Edit, for an Admin or a Manager; a shared report has none. */
  onEdit?: () => void;
}) {
  const t = useTranslations('reports.comment');
  const from = branding?.companyName || comment.workspace;
  return (
    <Card data-slot="report-comment">
      <CardHeader className="flex flex-row items-start justify-between gap-4">
        <div className="min-w-0 space-y-1">
          <CardTitle className="text-base">
            {from ? t('from', { name: from }) : t('title')}
          </CardTitle>
          <p className="text-xs text-muted-foreground">{formatDate(comment.updatedAt)}</p>
        </div>
        {onEdit && (
          <Button variant="outline" size="sm" data-action="reports.editComment" onClick={onEdit}>
            {t('edit')}
          </Button>
        )}
      </CardHeader>
      <CardContent>
        <p className="whitespace-pre-line break-words text-sm leading-relaxed">{comment.text}</p>
      </CardContent>
    </Card>
  );
}

/** Writing the comment, on the report itself. Saving it empty removes it. */
export function ReportCommentEditor({
  reportId,
  comment,
  onSaved,
  onCancel,
}: {
  reportId: string;
  comment: ReportComment | null;
  onSaved: (comment: ReportComment | null) => void;
  onCancel: () => void;
}) {
  const t = useTranslations('reports.comment');
  const serverError = useServerErrorText();
  const id = useId();
  const [text, setText] = useState(comment?.text ?? '');
  const [saving, setSaving] = useState(false);
  const cleaned = cleanReportComment(text);
  const length = commentLength(cleaned);
  const tooLong = length > REPORT_COMMENT_MAX;
  // Nothing to save: no comment yet and none written, or no change.
  const unchanged = cleaned === (comment?.text ?? '');

  const save = async () => {
    setSaving(true);
    try {
      const saved = await saveReportComment(reportId, text);
      if (!saved.ok) {
        toast.error(t('saveFailed'));
        return;
      }
      onSaved(saved.comment);
    } catch (err) {
      toast.error(serverError(err, t('saveFailed')));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card data-slot="report-comment-editor">
      <CardHeader>
        <CardTitle className="flex items-center gap-1.5 text-base">
          <label htmlFor={id}>{t('title')}</label>
          <InfoTip label={t('infoLabel')} text={t('info')} />
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <Textarea
          id={id}
          autoFocus
          rows={6}
          value={text}
          placeholder={t('placeholder')}
          aria-invalid={tooLong || undefined}
          aria-describedby={`${id}-count`}
          onChange={(event) => setText(event.target.value)}
        />
        {!pdfCanPrint(cleaned) && (
          <p className="text-xs text-muted-foreground" data-slot="report-comment-pdf">
            {t('notInPdf')}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <span
            id={`${id}-count`}
            className={
              tooLong ? 'text-xs font-medium text-destructive' : 'text-xs text-muted-foreground'
            }
          >
            {t('count', { count: formatNumber(length), max: formatNumber(REPORT_COMMENT_MAX) })}
          </span>
          <div className="ms-auto flex gap-2">
            <Button variant="outline" size="sm" disabled={saving} onClick={onCancel}>
              {t('cancel')}
            </Button>
            <Button
              size="sm"
              className="gap-2"
              data-action="reports.saveComment"
              disabled={saving || tooLong || unchanged}
              onClick={() => void save()}
            >
              {saving && <Loader2 className="h-4 w-4 animate-spin" />}
              {comment && !cleaned ? t('remove') : t('save')}
            </Button>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
