import { describe, expect, it } from 'vitest';
import {
  AGENT_AUTHOR,
  calendarAuthors,
  calendarDays,
  calendarIcs,
  calendarItems,
  draftItem,
  isCalendarRange,
  isPastDate,
  keyMove,
  opportunityItem,
  passesFilters,
  stepAnchor,
  type CalendarDraftRow,
} from './calendar';

const draft = (over: Partial<CalendarDraftRow> = {}): CalendarDraftRow => ({
  id: 'd1',
  title: 'Grind size chart',
  status: 'in_review',
  agent: false,
  authorId: 'a1',
  authorName: 'Mia Kent',
  plannedOn: '2026-12-29',
  publishedAt: null,
  ...over,
});

describe('calendarDays', () => {
  it('shows four whole weeks from the start of the anchor’s week', () => {
    const days = calendarDays('2026-12-23', 'weeks', 1);
    expect(days).toHaveLength(28);
    expect(days[0]).toBe('2026-12-21');
    expect(days[27]).toBe('2027-01-17');
  });

  it('starts on Sunday where the locale does, and shows one week in Week', () => {
    expect(calendarDays('2026-12-23', 'week', 0)).toEqual([
      '2026-12-20',
      '2026-12-21',
      '2026-12-22',
      '2026-12-23',
      '2026-12-24',
      '2026-12-25',
      '2026-12-26',
    ]);
  });

  it('steps a whole view back or forward', () => {
    expect(stepAnchor('2026-12-23', 'weeks', 1)).toBe('2027-01-20');
    expect(stepAnchor('2026-12-23', 'week', -1)).toBe('2026-12-16');
  });
});

describe('cards', () => {
  it('puts a draft on its planned day, movable', () => {
    expect(draftItem(draft())).toMatchObject({
      key: 'draft:d1',
      kind: 'in_review',
      day: '2026-12-29',
      movable: true,
    });
  });

  it('puts a published page on the day it went live, and keeps it there', () => {
    const item = draftItem(
      draft({ status: 'published', plannedOn: '2026-12-01', publishedAt: '2026-12-21T12:00:00' }),
    );
    expect(item).toMatchObject({ kind: 'published', day: '2026-12-21', movable: false });
  });

  it('keeps a page marked published without a time on its planned day', () => {
    expect(draftItem(draft({ status: 'published', publishedAt: null })).day).toBe('2026-12-29');
  });

  it('lists the cards on the days shown once, and the rest in Unscheduled', () => {
    const { scheduled, unscheduled } = calendarItems(
      {
        drafts: [draft(), draft({ id: 'd2', plannedOn: '2027-03-01' })],
        opportunities: [{ id: 'o1', title: 'Espresso', plannedOn: '2026-12-30', score: 70 }],
        unscheduledDrafts: [draft({ id: 'd3', plannedOn: null })],
        unscheduledOpportunities: [{ id: 'o2', title: 'Cold brew', plannedOn: null, score: 80 }],
      },
      calendarDays('2026-12-23', 'weeks', 1),
    );
    expect(scheduled.map((i) => i.key)).toEqual(['draft:d1', 'opportunity:o1']);
    expect(unscheduled.map((i) => i.key)).toEqual(['draft:d3', 'opportunity:o2']);
  });
});

describe('filters', () => {
  const byMia = draftItem(draft());
  const byAgent = draftItem(draft({ id: 'd2', agent: true, authorId: null, authorName: null }));
  const opp = opportunityItem({ id: 'o1', title: 'Espresso', plannedOn: '2026-12-30', score: 1 });

  it('filters by status', () => {
    expect(passesFilters(byMia, 'in_review', 'all')).toBe(true);
    expect(passesFilters(byMia, 'ready', 'all')).toBe(false);
    expect(passesFilters(opp, 'opportunity', 'all')).toBe(true);
  });

  it('filters by byline or the Content Agent, leaving opportunities out', () => {
    expect(passesFilters(byMia, 'all', 'a1')).toBe(true);
    expect(passesFilters(byAgent, 'all', 'a1')).toBe(false);
    expect(passesFilters(byAgent, 'all', AGENT_AUTHOR)).toBe(true);
    expect(passesFilters(opp, 'all', 'a1')).toBe(false);
  });

  it('lists the bylines once, by name', () => {
    expect(calendarAuthors([byMia, byMia, byAgent, opp])).toEqual([{ id: 'a1', name: 'Mia Kent' }]);
  });
});

describe('isPastDate', () => {
  it('marks a draft not published whose day has passed', () => {
    expect(isPastDate(draftItem(draft({ plannedOn: '2026-12-22' })), '2026-12-23')).toBe(true);
    expect(isPastDate(draftItem(draft({ plannedOn: '2026-12-23' })), '2026-12-23')).toBe(false);
    const opp = opportunityItem({ id: 'o', title: 'x', plannedOn: '2026-12-01', score: null });
    expect(isPastDate(opp, '2026-12-23')).toBe(false);
  });
});

describe('keyMove', () => {
  it('moves a day with left and right, a week with up and down', () => {
    expect(keyMove('2026-12-31', 'ArrowRight')).toBe('2027-01-01');
    expect(keyMove('2026-12-31', 'ArrowLeft')).toBe('2026-12-30');
    expect(keyMove('2026-12-31', 'ArrowDown')).toBe('2027-01-07');
    expect(keyMove('2026-12-31', 'ArrowUp')).toBe('2026-12-24');
    expect(keyMove('2026-12-31', 'Enter')).toBeNull();
  });

  it('mirrors left and right in a right-to-left page', () => {
    expect(keyMove('2026-12-31', 'ArrowLeft', true)).toBe('2027-01-01');
  });
});

describe('isCalendarRange', () => {
  it('takes real days in order, six weeks at most', () => {
    expect(isCalendarRange('2026-12-21', '2027-01-17')).toBe(true);
    expect(isCalendarRange('2026-12-21', '2027-01-31')).toBe(true);
    expect(isCalendarRange('2026-12-21', '2027-02-01')).toBe(false);
    expect(isCalendarRange('2027-01-17', '2026-12-21')).toBe(false);
    expect(isCalendarRange('2026-02-30', '2026-03-01')).toBe(false);
  });
});

describe('calendarIcs', () => {
  it('writes one all-day event per card with a day, its text escaped', () => {
    const ics = calendarIcs(
      [
        draftItem(draft({ title: 'Beans, grind; brew' })),
        draftItem(draft({ id: 'd2', plannedOn: null })),
      ],
      (item) => `In review: ${item.title}`,
      new Date('2026-12-23T09:30:00.123Z'),
    );
    expect(ics).toContain('BEGIN:VCALENDAR\r\n');
    expect(ics).toContain('UID:draft:d1@ansvisor');
    expect(ics).toContain('DTSTAMP:20261223T093000Z');
    expect(ics).toContain('DTSTART;VALUE=DATE:20261229');
    expect(ics).toContain('DTEND;VALUE=DATE:20261230');
    expect(ics).toContain('SUMMARY:In review: Beans\\, grind\\; brew');
    expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(1);
    expect(ics.endsWith('END:VCALENDAR\r\n')).toBe(true);
  });

  it('folds a long line', () => {
    const ics = calendarIcs([draftItem(draft({ title: 'x'.repeat(200) }))], (i) => i.title);
    for (const line of ics.split('\r\n')) expect(line.length).toBeLessThanOrEqual(75);
  });
});
