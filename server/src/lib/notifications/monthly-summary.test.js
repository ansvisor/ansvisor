import { describe, expect, it, vi } from 'vitest';

vi.mock('../../config/supabase.js', () => ({ default: {} }));

const { dueMonth, lastMonth, monthRivals, renderMonthlySummary, sendSubject } =
  await import('./monthly-summary.js');

const comp = (brandRate, rows, answers = 100) => ({
  brandRate,
  answers,
  competitors: new Map(rows.map(([id, name, rate]) => [id, { id, name, rate }])),
});

const NOV = lastMonth('2026-12-01');

/** A month that went well: the mockup's example. */
const figures = (over = {}) => ({
  brand: 'Brewline',
  brandId: 'b1',
  month: NOV,
  score: { now: 56, before: 49.8 },
  board: {
    rank: 3,
    of: 6,
    prevRank: 5,
    next: { id: 'c-acme', name: 'Acme', rank: 2, gap: 2.1 },
    behind: null,
  },
  rivals: {
    youPassed: [
      { id: 'c-b', name: 'Bravo', theirs: 50, yours: 56 },
      { id: 'c-d', name: 'Delta', theirs: 53, yours: 56 },
    ],
    passedYou: [],
  },
  traffic: { visits: 4980, before: 3800 },
  revenue: { money: { currency: 'USD', amount: 12400 }, before: 10500 },
  proven: [
    { title: '/pricing', effect: 7.4 },
    { title: '/cold-brew-guide', effect: 5.1 },
    { title: '/menu', effect: 4.9 },
  ],
  shipped: { total: 24, automatic: 15, team: 9, pending: 4 },
  ...over,
});

const text = (html) =>
  html
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, ' ');

describe('the month a summary reports on', () => {
  it('is the calendar month before, with the one before it', () => {
    expect(NOV).toEqual({
      key: '2026-11',
      firstDay: '2026-11-01',
      lastDay: '2026-11-30',
      prevFirstDay: '2026-10-01',
      prevLastDay: '2026-10-31',
      start: '2026-11-01T00:00:00.000Z',
      end: '2026-12-01T00:00:00.000Z',
      prevStart: '2026-10-01T00:00:00.000Z',
    });
    expect(lastMonth('2027-01-01')).toMatchObject({
      key: '2026-12',
      lastDay: '2026-12-31',
      prevFirstDay: '2026-11-01',
    });
    expect(lastMonth('2027-03-01').lastDay).toBe('2027-02-28');
    expect(sendSubject(NOV, 'b1')).toBe('monthly:2026-11:b1');
  });

  it('is due on the 1st from 09:00 in the brand’s time zone, else in UTC', () => {
    expect(dueMonth(new Date('2026-12-01T08:59:00Z'), null)).toBeNull();
    expect(dueMonth(new Date('2026-12-01T09:00:00Z'), null)?.key).toBe('2026-11');
    expect(dueMonth(new Date('2026-12-01T23:30:00Z'), null)?.key).toBe('2026-11');
    expect(dueMonth(new Date('2026-12-02T09:00:00Z'), null)).toBeNull();
    // 06:00 UTC is 09:00 in Istanbul; 23:00 UTC on Nov 30 is already Dec 1 there, but 02:00.
    expect(dueMonth(new Date('2026-12-01T06:00:00Z'), 'Europe/Istanbul')?.key).toBe('2026-11');
    expect(dueMonth(new Date('2026-11-30T23:00:00Z'), 'Europe/Istanbul')).toBeNull();
    // 09:00 in New York on Dec 1 is 14:00 UTC.
    expect(dueMonth(new Date('2026-12-01T13:00:00Z'), 'America/New_York')).toBeNull();
    expect(dueMonth(new Date('2026-12-01T14:00:00Z'), 'America/New_York')?.key).toBe('2026-11');
  });
});

describe('rivals over the month', () => {
  it('names who passed the brand and whom it passed, the widest gap first', () => {
    const prev = comp(40, [
      ['a', 'Acme', 45],
      ['b', 'Bravo', 42],
      ['c', 'Cedar', 35],
      ['d', 'Delta', 38],
    ]);
    const cur = comp(44, [
      ['a', 'Acme', 50],
      ['b', 'Bravo', 41],
      ['c', 'Cedar', 47],
      ['d', 'Delta', 46],
    ]);
    const { passedYou, youPassed } = monthRivals(cur, prev);
    expect(passedYou.map((r) => r.name)).toEqual(['Cedar', 'Delta']);
    expect(youPassed).toEqual([{ id: 'b', name: 'Bravo', theirs: 41, yours: 44 }]);
  });

  it('says nothing without a month before, or of a competitor without a name', () => {
    const cur = comp(44, [['a', '', 50]]);
    expect(monthRivals(cur, comp(0, [], 0))).toEqual({ passedYou: [], youPassed: [] });
    expect(monthRivals(cur, comp(60, [['a', '', 40]]))).toEqual({ passedYou: [], youPassed: [] });
  });
});

describe('the monthly summary e-mail', () => {
  it('leads with the outcome, then the tiles, what moved it, rivals and the next goal', () => {
    const mail = renderMonthlySummary(figures(), 'en');
    expect(mail.subject).toBe(
      'Brewline rose to 56/100, up from 49.8, and passed 2 rivals in November',
    );
    const body = text(mail.html);
    expect(body).toContain('YOUR MONTH IN AI · NOVEMBER 2026');
    expect(body).toContain('How AI answers named Brewline last month, against October.');
    expect(body).toContain('56 Visibility score ▲ up from 49.8');
    expect(body).toContain('#3 of 6 Among rivals ▲ from #5');
    expect(body).toContain('4,980 AI visits ▲ 31%');
    expect(body).toContain('$12,400 AI revenue ▲ 18%');
    expect(body).toContain(
      '3 changes proven to work, +5.8 on average against similar prompts: /pricing +7.4, /cold-brew-guide +5.1 and 1 more. · See what worked',
    );
    expect(body).toContain('24 changes shipped: 15 automatically, 9 by your team.');
    expect(body).not.toContain('still being measured');
    expect(body).toContain('RIVALS You passed Bravo and Delta.');
    expect(body).toContain('NEXT GOAL Pass Acme (#2): 2.1 to go. · See where they win');
    expect(mail.html).toContain('/dashboard/competitors?competitor=c-acme');
    expect(body).toContain('Open the one-page report');
    expect(mail.html).toContain('/dashboard/reports?make=board&amp;month=2026-11&amp;brand=b1');
    expect(body).toContain('On the 1st of every month, last month for Brewline.');
  });

  it('says a down month plainly, and who passed the brand', () => {
    const mail = renderMonthlySummary(
      figures({
        score: { now: 46.7, before: 49.8 },
        board: {
          rank: 4,
          of: 6,
          prevRank: 3,
          next: { id: 'c-d', name: 'Delta', rank: 3, gap: 1.3 },
          behind: null,
        },
        rivals: {
          youPassed: [],
          passedYou: [{ id: 'c-d', name: 'Delta', theirs: 48, yours: 46.7 }],
        },
        traffic: { visits: 3000, before: 3800 },
      }),
      'en',
    );
    expect(mail.subject).toBe("Brewline's visibility fell to 46.7/100 in November, down from 49.8");
    const body = text(mail.html);
    expect(body).toContain('▼ down from 49.8');
    expect(body).toContain('#4 of 6 Among rivals ▼ from #3');
    expect(body).toContain('3,000 AI visits ▼ 21%');
    expect(body).toContain('RIVALS Delta passed you.');
    expect(body).toContain('Pass Delta (#3): 1.3 to go.');
  });

  it('asks to connect AI traffic, leaves out revenue it doesn’t have, and counts what is still measured', () => {
    const body = text(
      renderMonthlySummary(
        figures({
          traffic: { connect: true },
          revenue: null,
          proven: [],
          shipped: { total: 5, automatic: 0, team: 5, pending: 3 },
          rivals: { youPassed: [], passedYou: [] },
        }),
        'en',
      ).html,
    );
    expect(body).toContain('— AI visits Connect');
    expect(body).not.toContain('AI revenue');
    expect(body).toContain(
      'WHAT MOVED IT 5 changes shipped by your team. 3 are still being measured. · See what worked',
    );
    expect(body).not.toContain('RIVALS');
  });

  it('words one proven change, and the lead at #1', () => {
    const mail = renderMonthlySummary(
      figures({
        proven: [{ title: '/pricing', effect: 7.4 }],
        shipped: { total: 0, automatic: 0, team: 0, pending: 0 },
        board: {
          rank: 1,
          of: 4,
          prevRank: 1,
          next: null,
          behind: { id: 'c-a', name: 'Acme', gap: 4.2 },
        },
      }),
      'en',
    );
    const body = text(mail.html);
    expect(body).toContain(
      '1 change proven to work: /pricing, +7.4 against similar prompts. · See what worked',
    );
    expect(body).not.toContain('shipped');
    expect(body).toContain('#1 of 4 Among rivals Same place');
    expect(body).toContain("You're #1. Acme is closest, 4.2 behind. · See them");
  });

  it('reads a first month without changes against a month before', () => {
    const mail = renderMonthlySummary(
      figures({
        score: { now: 41, before: null },
        board: { rank: 4, of: 5, prevRank: null, next: null, behind: null },
        rivals: { youPassed: [], passedYou: [] },
        traffic: { visits: 120, before: 0 },
        revenue: null,
      }),
      'en',
    );
    expect(mail.subject).toBe('Brewline scored 41 in AI answers in November');
    const body = text(mail.html);
    expect(body).toContain("Brewline's first month: there's no month before to compare with yet.");
    expect(body).toContain('41 Visibility score');
    expect(body).not.toContain('▲');
    expect(body).not.toContain('▼');
  });

  it('lists the month’s sharp changes after Rivals, with a link only for the team', () => {
    const changes = {
      total: 1,
      top: [
        {
          platform: 'gemini-web',
          competitorId: null,
          metric: 'visibility',
          window: '7d',
          current: 29.8,
          baseline: 41.2,
          change: -11.4,
          currentAnswers: 1240,
        },
      ],
      competitors: new Map(),
    };
    const team = text(renderMonthlySummary(figures({ changes }), 'en').html);
    expect(team).toContain(
      'SHARP CHANGES Gemini: your Visibility score 29.8/100, down from 41.2 (last 7 days, 1,240 answers). · See the changes',
    );
    expect(team.indexOf('SHARP CHANGES')).toBeGreaterThan(team.indexOf('RIVALS'));
    const outside = text(renderMonthlySummary(figures({ changes }), 'en', { outside: true }).html);
    expect(outside).toContain('(last 7 days, 1,240 answers).');
    expect(outside).not.toContain('See the changes');
    expect(text(renderMonthlySummary(figures(), 'en').html)).not.toContain('SHARP CHANGES');
  });

  it('speaks the reader’s language, without suffixes after a name', () => {
    const mail = renderMonthlySummary(figures(), 'tr');
    expect(mail.subject).toBe(
      "Brewline, Kasım ayında 49,8 değerinden 56/100'e yükseldi ve 2 rakibi geçti",
    );
    const body = text(mail.html);
    expect(body).toContain('YAPAY ZEKÂDA AYINIZ · KASIM 2026');
    expect(body).toContain('Geçtikleriniz: Bravo ve Delta.');
    expect(body).toContain('Acme (#2) markasını geçin: 2,1 kaldı.');
  });
});
