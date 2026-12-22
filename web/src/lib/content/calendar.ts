import { addDays, isDay, startOfWeek } from '@/lib/date-grid';
import type { DraftStatus } from '@/lib/content/drafts';

/**
 * Content › Calendar (#3478): drafts on the day they are planned for
 * (content_drafts.planned_on, 00658), published pages on the day they went
 * live (published_at), and open opportunities on the day someone planned
 * them (content_opportunities.planned_on). Days are "YYYY-MM-DD", as the
 * date picker and the `date` columns hold them.
 */

/** The views: four weeks from this one, or one week. */
export const CALENDAR_VIEWS = ['weeks', 'week'] as const;
export type CalendarView = (typeof CALENDAR_VIEWS)[number];

/** How many weeks each view shows. */
export const VIEW_WEEKS: Record<CalendarView, number> = { weeks: 4, week: 1 };

/** The longest range a read covers: the four weeks, with room to spare. */
export const MAX_RANGE_DAYS = 42;

/** What colours an item: an opportunity, a draft's status, or a published page. */
export const CALENDAR_KINDS = ['opportunity', 'draft', 'in_review', 'ready', 'published'] as const;
export type CalendarKind = (typeof CALENDAR_KINDS)[number];

/** The Status filter: every kind, or one. */
export type CalendarStatusFilter = 'all' | CalendarKind;

/** The Author filter: everyone, the Content Agent, or a byline (content_authors id). */
export const AGENT_AUTHOR = 'agent';
export type CalendarAuthorFilter = 'all' | typeof AGENT_AUTHOR | string;

/** A draft as the calendar reads it. */
export interface CalendarDraftRow {
  id: string;
  title: string;
  status: DraftStatus;
  /** Written by the Content Agent. */
  agent: boolean;
  /** The byline (content_authors), when the draft has one. */
  authorId: string | null;
  authorName: string | null;
  plannedOn: string | null;
  /** When the page went live, as the CMS or Mark published set it. */
  publishedAt: string | null;
}

/** An open opportunity as the calendar reads it. */
export interface CalendarOpportunityRow {
  id: string;
  title: string;
  plannedOn: string | null;
  score: number | null;
}

/** What one read of the calendar brings back. */
export interface ContentCalendarRead {
  /** Drafts planned or published in the range. */
  drafts: CalendarDraftRow[];
  /** Open opportunities planned in the range. */
  opportunities: CalendarOpportunityRow[];
  /** Drafts not published and with no day yet, the latest changed first. */
  unscheduledDrafts: CalendarDraftRow[];
  /** Open opportunities with no day yet, the highest score first. */
  unscheduledOpportunities: CalendarOpportunityRow[];
}

/** One card on the calendar or in Unscheduled. */
export interface CalendarItem {
  /** `draft:<id>` or `opportunity:<id>`: unique across both. */
  key: string;
  id: string;
  source: 'draft' | 'opportunity';
  title: string;
  kind: CalendarKind;
  /** The day it shows on; null in Unscheduled. */
  day: string | null;
  agent: boolean;
  authorId: string | null;
  authorName: string | null;
  /** A published page keeps the day it went live. */
  movable: boolean;
}

/** A moment's day in the time zone the browser runs in (published_at is a time). */
export function localDay(at: Date | string): string {
  const d = typeof at === 'string' ? new Date(at) : at;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** The days a view shows from `anchor`'s week: whole weeks starting on `weekStart`. */
export function calendarDays(anchor: string, view: CalendarView, weekStart: number): string[] {
  const first = startOfWeek(anchor, weekStart);
  return Array.from({ length: VIEW_WEEKS[view] * 7 }, (_, i) => addDays(first, i));
}

/** The anchor a step back or forward moves to: a view's length of weeks. */
export function stepAnchor(anchor: string, view: CalendarView, direction: -1 | 1): string {
  return addDays(anchor, direction * VIEW_WEEKS[view] * 7);
}

/** A draft's card. */
export function draftItem(row: CalendarDraftRow): CalendarItem {
  const published = row.status === 'published';
  return {
    key: `draft:${row.id}`,
    id: row.id,
    source: 'draft',
    title: row.title,
    kind: row.status,
    // A published page shows on the day it went live; one marked published
    // without that time stays on the day it was planned for.
    day: published && row.publishedAt ? localDay(row.publishedAt) : row.plannedOn,
    agent: row.agent,
    authorId: row.authorId,
    authorName: row.authorName,
    movable: !published,
  };
}

/** An opportunity's card. */
export function opportunityItem(row: CalendarOpportunityRow): CalendarItem {
  return {
    key: `opportunity:${row.id}`,
    id: row.id,
    source: 'opportunity',
    title: row.title,
    kind: 'opportunity',
    day: row.plannedOn,
    agent: false,
    authorId: null,
    authorName: null,
    movable: true,
  };
}

/** A read's cards: those on a day in `days`, and those in Unscheduled. */
export function calendarItems(
  read: ContentCalendarRead,
  days: readonly string[],
): { scheduled: CalendarItem[]; unscheduled: CalendarItem[] } {
  const shown = new Set(days);
  const seen = new Set<string>();
  const scheduled: CalendarItem[] = [];
  for (const item of [...read.drafts.map(draftItem), ...read.opportunities.map(opportunityItem)]) {
    if (!item.day || !shown.has(item.day) || seen.has(item.key)) continue;
    seen.add(item.key);
    scheduled.push(item);
  }
  return {
    scheduled,
    unscheduled: [
      ...read.unscheduledDrafts.map(draftItem),
      ...read.unscheduledOpportunities.map(opportunityItem),
    ],
  };
}

/** Whether a card passes the Status and Author filters. An opportunity has no author. */
export function passesFilters(
  item: CalendarItem,
  status: CalendarStatusFilter,
  author: CalendarAuthorFilter,
): boolean {
  if (status !== 'all' && item.kind !== status) return false;
  if (author === 'all') return true;
  if (author === AGENT_AUTHOR) return item.agent;
  return item.authorId === author;
}

/** The bylines the cards carry, for the Author filter, by name. */
export function calendarAuthors(items: readonly CalendarItem[]): { id: string; name: string }[] {
  const byId = new Map<string, string>();
  for (const item of items) {
    if (item.authorId && item.authorName) byId.set(item.authorId, item.authorName);
  }
  return [...byId].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
}

/** A draft not yet published whose day has passed. */
export function isPastDate(item: CalendarItem, today: string): boolean {
  return item.source === 'draft' && item.kind !== 'published' && !!item.day && item.day < today;
}

/**
 * Where a key moves a picked-up card: a day left or right (as the page reads,
 * so mirrored right to left), a week up or down. null for any other key.
 */
export function keyMove(day: string, key: string, rtl = false): string | null {
  const step = rtl ? -1 : 1;
  switch (key) {
    case 'ArrowLeft':
      return addDays(day, -step);
    case 'ArrowRight':
      return addDays(day, step);
    case 'ArrowUp':
      return addDays(day, -7);
    case 'ArrowDown':
      return addDays(day, 7);
    default:
      return null;
  }
}

/** Whether a day range is one the calendar reads: real days, in order, at most MAX_RANGE_DAYS. */
export function isCalendarRange(from: string, to: string): boolean {
  if (!isDay(from) || !isDay(to) || from > to) return false;
  return addDays(from, MAX_RANGE_DAYS - 1) >= to;
}

/** Text in an iCalendar value: backslashes, commas, semicolons and line breaks escaped. */
function icsText(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n');
}

/** A content line folded at 75 octets, as RFC 5545 asks (characters here, a safe bound). */
function fold(line: string): string {
  const parts: string[] = [];
  let rest = line;
  while (rest.length > 74) {
    parts.push(rest.slice(0, 74));
    rest = ` ${rest.slice(74)}`;
  }
  parts.push(rest);
  return parts.join('\r\n');
}

/**
 * The cards with a day as an iCalendar file (.ics): one all-day event each,
 * titled with `label(item)` ("Ready: Best coffee subscriptions"). Its uid is
 * the card's key, so importing it again updates the same events.
 */
export function calendarIcs(
  items: readonly CalendarItem[],
  label: (item: CalendarItem) => string,
  now: Date = new Date(),
): string {
  const stamp = now
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}/, '');
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Ansvisor//Content Calendar//EN'];
  for (const item of items) {
    if (!item.day) continue;
    const start = item.day.replace(/-/g, '');
    const end = addDays(item.day, 1).replace(/-/g, '');
    lines.push(
      'BEGIN:VEVENT',
      `UID:${item.key}@ansvisor`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${start}`,
      `DTEND;VALUE=DATE:${end}`,
      fold(`SUMMARY:${icsText(label(item))}`),
      'END:VEVENT',
    );
  }
  lines.push('END:VCALENDAR');
  return `${lines.join('\r\n')}\r\n`;
}
