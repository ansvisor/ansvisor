// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { cleanReportComment, commentLength, pdfCanPrint, reportCommentOf } from './comment';

describe('a report’s comment (#4266)', () => {
  it('keeps lines and drops stray space, however it was pasted', () => {
    expect(cleanReportComment('  Up.  \r\n\r\n\r\n\r\nNext:\t\n- pages \n')).toBe(
      'Up.\n\nNext:\n- pages',
    );
    expect(cleanReportComment(' \n ')).toBe('');
  });

  it('counts characters as the database does', () => {
    expect(commentLength('👍ok')).toBe(3);
  });

  it('reads the row, the workspace’s name with it, and none for none', () => {
    const at = '2026-12-30T10:00:00Z';
    expect(
      reportCommentOf({
        comment: 'Up.',
        comment_updated_at: at,
        brands: { organizations: { name: 'Acme' } },
      }),
    ).toEqual({ text: 'Up.', updatedAt: at, workspace: 'Acme' });
    expect(reportCommentOf({ comment: null, comment_updated_at: null })).toBeNull();
    expect(reportCommentOf({})).toBeNull();
  });

  it('knows which letters the PDF’s font has', () => {
    for (const text of ['Büyüdük, şimdi sırada içerik var.', 'Wzrosła o 12%', 'Привет', '']) {
      expect(pdfCanPrint(text)).toBe(true);
    }
    for (const text of ['本月增长', 'かな', '성장', 'نمو']) expect(pdfCanPrint(text)).toBe(false);
  });
});
