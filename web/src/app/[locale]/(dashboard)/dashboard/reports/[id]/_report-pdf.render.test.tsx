// @vitest-environment node
import path from 'node:path';
import { Font } from '@react-pdf/renderer';
import { describe, expect, it } from 'vitest';
import type { Report } from '@/lib/actions/reports';
import { pdfText } from '@/lib/testing/pdf-text';
import { reportPdf } from './_report-pdf';

/**
 * Two reports' PDFs drawn one after the other, as in one tab: the second
 * keeps every letter. With one Inter for both, the first PDF's "i" (Inter
 * draws it from a dotless "ı" and a dot) left the second without its "ı"s
 * and some letters next to them ("Kış" printed as "ş").
 */

const FONTS = path.join(process.cwd(), 'public', 'fonts');

const report = (title: string, brandName: string, summaryText: string): Report => ({
  id: 'r1',
  brandId: 'b1',
  title,
  template: 'monthly',
  dateFrom: '2026-10-01',
  dateTo: '2026-10-31',
  createdAt: '2026-10-31T09:00:00Z',
  payload: { brandName, summaryText } as Report['payload'],
});

/** Text without spaces or line breaks: a line may wrap anywhere. */
const squash = (text: string) => text.replace(/\s+/g, '');

/** The letters a PDF shows. */
async function shown(pdf: Blob) {
  return squash(pdfText(new Uint8Array(await pdf.arrayBuffer())));
}

describe('reportPdf', () => {
  it('keeps every letter of a PDF drawn after another one, and leaves no font behind', async () => {
    const families = Font.getRegisteredFontFamilies().length;
    const english = await shown(
      await reportPdf(
        report(
          'October report',
          'Brewline',
          'Brewline Coffee whole bean subscriptions and gift boxes',
        ),
        null,
        FONTS,
      ),
    );
    expect(english).toContain('Octoberreport');
    expect(english).toContain(squash('Brewline Coffee whole bean subscriptions and gift boxes'));

    const summary = 'Kış sporları ve kayak turları için en iyi merkezler hangileri? ığüşöç İĞÜŞÖÇ';
    const turkish = await shown(
      await reportPdf(report('Kış raporu', 'Kayak İşleri', summary), null, FONTS),
    );
    // The title in bold, the brand and the summary in regular.
    expect(turkish).toContain('Kışraporu');
    expect(turkish).toContain('Kayakİşleri');
    expect(turkish).toContain(squash(summary));
    expect(Font.getRegisteredFontFamilies()).toHaveLength(families);
  }, 30_000);

  it('prints the goal with where it started and how its pace compares', async () => {
    const withGoal = report('October report', 'Brewline', 'Visibility rose.');
    withGoal.payload.goal = {
      metric: 'leaderboard_rank',
      target: 3,
      startsOn: '2026-10-01',
      endsOn: '2027-03-31',
      status: 'on_track',
      start: 5,
      now: 4,
      prompts: 42,
      daysLeft: 151,
      over: false,
    };
    const text = await shown(await reportPdf(withGoal, null, FONTS));
    expect(text).toContain(squash('Leaderboard rank #3 by Mar 31, 2027'));
    expect(text).toContain(squash('start #5, now #4'));
    expect(text).toContain(squash('they are not a forecast'));
  }, 30_000);

  it('prints the comment before the summary, or where to read it (#4266)', async () => {
    const at = '2026-11-02T09:00:00Z';
    const withComment = report('October report', 'Brewline', 'Visibility rose.');
    withComment.comment = { text: 'Kış ürünleri yayında.', updatedAt: at, workspace: 'Acme' };
    const text = await shown(await reportPdf(withComment, null, FONTS));
    expect(text).toContain('CommentfromAcmeKışürünleriyayında.');
    expect(text.indexOf('Kışürünleri')).toBeLessThan(text.indexOf('ExecutiveSummary'));
    withComment.comment = { text: '本月增长', updatedAt: at, workspace: 'Acme' };
    expect(await shown(await reportPdf(withComment, null, FONTS))).toContain(
      squash('This comment is on the online version of the report'),
    );
  }, 30_000);

  it('prints the team’s notes with their day', async () => {
    const withNotes = report('October report', 'Brewline', 'Visibility rose.');
    withNotes.payload.notes = [{ day: '2026-10-16', title: 'New site', body: 'Moved platform' }];
    const text = await shown(await reportPdf(withNotes, null, FONTS));
    expect(text).toContain('Oct16,2026');
    expect(text).toContain('NewsiteMovedplatform');
  }, 30_000);

  it('prints the Site Audit score’s range, its ± included', async () => {
    const withRange = report('October report', 'Brewline', 'Visibility rose.');
    withRange.payload.auditScore = {
      url: 'https://shop.com/bags',
      totalScore: 64,
      previousScore: 62,
      auditedAt: '2026-10-30T00:00:00Z',
      scale: 100,
      range: { plusMinus: 2, low: 62, high: 66, audits: 5 },
    };
    const text = await shown(await reportPdf(withRange, null, FONTS));
    expect(text).toContain('64±2+2');
    expect(text).toContain(
      squash("This page's last 5 audits scored 62 to 66, changes to the page included."),
    );
  }, 30_000);

  it('prints HubSpot’s AI-sourced pipeline', async () => {
    const withPipeline = report('October report', 'Brewline', 'Visibility rose.');
    withPipeline.payload.aiPipeline = {
      currency: 'USD',
      syncedAt: '2026-10-31T06:00:00Z',
      totals: {
        contacts: 128,
        contactsPrev: 100,
        deals: 23,
        wonDeals: 9,
        wonRevenue: 62300,
        wonRevenuePrev: 50000,
        openDeals: 14,
        openPipeline: 184500,
      },
      byEngine: [
        {
          source: 'chatgpt.com',
          contacts: 71,
          deals: 13,
          wonDeals: 5,
          wonRevenue: 38900,
          openPipeline: 96000,
        },
      ],
      byPage: [
        {
          page: 'https://acme.test/pricing',
          contacts: 34,
          deals: 9,
          wonRevenue: 24100,
          topSource: 'chatgpt.com',
        },
      ],
      hubspotNative: { contacts: 12, deals: 2, wonRevenue: 4000 },
    };
    const text = await shown(await reportPdf(withPipeline, null, FONTS));
    expect(text).toContain(squash('AI-sourced pipeline (HubSpot)'));
    expect(text).toContain(squash('$62,300'));
    expect(text).toContain(squash('ChatGPT71$38,900'));
    expect(text).toContain(squash('HubSpot also counts 12 contacts'));
  }, 30_000);

  it('fits the board report on one page, AI revenue included (growth plan item 17)', async () => {
    const board = report(
      'Board Report',
      'Brewline',
      'AI visibility rose 4 points to 46 and AI visits grew 12%, bringing 12,480 in purchases. ChatGPT drove most of it. Next: close the gap on Gemini.',
    );
    board.template = 'board_report';
    const day = (i: number) => `2026-10-${String(i + 1).padStart(2, '0')}`;
    board.payload = {
      ...board.payload,
      insights: {
        totalMentions: 1240,
        mentionsChange: 8,
        totalCitations: 310,
        citationsChange: -3,
        positiveSentimentPct: 72,
        sentimentChange: 2,
      },
      visibilityRate: { visiblePrompts: 61, promptCount: 120, ratePct: 50.8, score: 46 },
      visibilityTrend: Array.from({ length: 31 }, (_, i) => ({
        date: day(i),
        score: 40 + (i % 7),
        competitors: 38 + (i % 5),
      })),
      shareOfVoice: {
        overallSov: 31,
        overallSovChange: 2.5,
        byPlatform: [
          { provider: 'chatgpt', sov: 40 },
          { provider: 'claude', sov: 30 },
          { provider: 'gemini', sov: 22 },
          { provider: 'ai_mode', sov: 18 },
          { provider: 'perplexity', sov: 12 },
        ],
      },
      aiTraffic: {
        totalVisits: 1840,
        change: 12,
        platformBreakdown: [
          { platform: 'chatgpt', visits: 900 },
          { platform: 'perplexity', visits: 500 },
          { platform: 'gemini', visits: 300 },
        ],
        topPages: [],
      },
      aiRevenue: { revenue: 12480.4, revenuePrev: 9984, sessions: 3120 },
    } as unknown as Report['payload'];
    const pdf = await reportPdf(board, null, FONTS);
    const raw = new TextDecoder('latin1').decode(new Uint8Array(await pdf.arrayBuffer()));
    expect(raw.match(/\/Type\s*\/Page(?![s\w])/g)).toHaveLength(1);
    const text = await shown(pdf);
    expect(text).toContain(squash('AI Revenue — 12,480'));
    expect(text).toContain('+25%');
    expect(text).toContain(squash('From Google Analytics · 3,120 AI sessions'));
  }, 30_000);
});
