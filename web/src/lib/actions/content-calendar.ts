'use server';

import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { assertWritable } from '@/lib/subscription-guard';
import { addDays, isDay } from '@/lib/date-grid';
import { DRAFT_STATUSES, type DraftStatus } from '@/lib/content/drafts';
import { OPEN_OPPORTUNITY_STATUSES } from '@/lib/content/plan-read';
import {
  isCalendarRange,
  type CalendarDraftRow,
  type CalendarOpportunityRow,
  type ContentCalendarRead,
} from '@/lib/content/calendar';

/**
 * Content › Calendar (#3478): the brand's drafts by the day they are planned
 * for or went live, its open opportunities by the day planned, and what has
 * no day yet; and moving a draft or an opportunity to a day. Everything goes
 * through the signed-in member's session, so the tables' row rules decide
 * what they read and change, and each query is also kept to the brand.
 */

/** How many cards of each kind Unscheduled lists. */
const UNSCHEDULED_DRAFTS = 10;
const UNSCHEDULED_OPPORTUNITIES = 5;
/** At most this many of each kind in a range: far more than four weeks hold. */
const RANGE_LIMIT = 500;

const DRAFT_COLUMNS = 'id, title, status, author, author_id, planned_on, published_at' as const;
const OPPORTUNITY_COLUMNS = 'id, title, planned_on, opportunity_score' as const;

type DraftRecord = {
  id: string;
  title: string;
  status: string;
  author: string;
  author_id: string | null;
  planned_on: string | null;
  published_at: string | null;
};
type OpportunityRecord = {
  id: string;
  title: string;
  planned_on: string | null;
  opportunity_score: number | string | null;
};

const statusOf = (status: string): DraftStatus =>
  (DRAFT_STATUSES as readonly string[]).includes(status) ? (status as DraftStatus) : 'draft';

function opportunityRow(row: OpportunityRecord): CalendarOpportunityRow {
  const score = row.opportunity_score === null ? null : Number(row.opportunity_score);
  return {
    id: row.id,
    title: row.title,
    plannedOn: row.planned_on,
    score: Number.isFinite(score) ? score : null,
  };
}

/**
 * The calendar for days `from`…`to` (at most six weeks). Published pages are
 * read by the time they went live with a day to spare on each side: the
 * page turns that time into the day of the browser's time zone.
 */
export async function getContentCalendar(
  brandId: string,
  from: string,
  to: string,
): Promise<ContentCalendarRead> {
  if (!z.guid().safeParse(brandId).success || !isCalendarRange(from, to)) {
    throw new Error('invalid');
  }
  const supabase = await createClient();
  const drafts = () =>
    supabase
      .from('content_drafts')
      .select(DRAFT_COLUMNS)
      .eq('brand_id', brandId)
      .is('archived_at', null);
  const opportunities = () =>
    supabase
      .from('content_opportunities')
      .select(OPPORTUNITY_COLUMNS)
      .eq('brand_id', brandId)
      .in('status', OPEN_OPPORTUNITY_STATUSES);

  const [planned, published, plannedOpps, noDayDrafts, noDayOpps] = await Promise.all([
    drafts().gte('planned_on', from).lte('planned_on', to).limit(RANGE_LIMIT),
    drafts()
      .eq('status', 'published')
      .gte('published_at', `${addDays(from, -1)}T00:00:00Z`)
      .lt('published_at', `${addDays(to, 2)}T00:00:00Z`)
      .limit(RANGE_LIMIT),
    opportunities().gte('planned_on', from).lte('planned_on', to).limit(RANGE_LIMIT),
    drafts()
      .is('planned_on', null)
      .neq('status', 'published')
      .order('updated_at', { ascending: false })
      .limit(UNSCHEDULED_DRAFTS),
    opportunities()
      .is('planned_on', null)
      .order('opportunity_score', { ascending: false, nullsFirst: false })
      // Some may already have a draft, left out below.
      .limit(UNSCHEDULED_OPPORTUNITIES * 3),
  ]);
  for (const res of [planned, published, plannedOpps, noDayDrafts, noDayOpps]) {
    if (res.error) throw new Error(res.error.message);
  }

  const draftRecords = new Map<string, DraftRecord>();
  for (const row of [...(planned.data ?? []), ...(published.data ?? [])]) {
    draftRecords.set(row.id, row);
  }
  const unscheduled = (noDayDrafts.data ?? []) as DraftRecord[];

  // The bylines' names: content_authors' row rule keeps them to the organization.
  const authorIds = [
    ...new Set(
      [...draftRecords.values(), ...unscheduled].flatMap((row) =>
        row.author_id ? [row.author_id] : [],
      ),
    ),
  ];
  const names = new Map<string, string>();
  if (authorIds.length) {
    const { data, error } = await supabase
      .from('content_authors')
      .select('id, name')
      .in('id', authorIds);
    if (error) throw new Error(error.message);
    for (const author of data ?? []) names.set(author.id, author.name);
  }

  // An opportunity with a draft shows as its draft, which took its day: not twice.
  const oppRecords = [
    ...(plannedOpps.data ?? []),
    ...(noDayOpps.data ?? []),
  ] as OpportunityRecord[];
  const written = new Set<string>();
  if (oppRecords.length) {
    const { data, error } = await supabase
      .from('content_drafts')
      .select('opportunity_id')
      .eq('brand_id', brandId)
      .is('archived_at', null)
      .in(
        'opportunity_id',
        oppRecords.map((row) => row.id),
      );
    if (error) throw new Error(error.message);
    for (const row of data ?? []) if (row.opportunity_id) written.add(row.opportunity_id);
  }
  const open = (rows: OpportunityRecord[] | null) =>
    (rows ?? []).filter((row) => !written.has(row.id)).map(opportunityRow);

  const draftRow = (row: DraftRecord): CalendarDraftRow => ({
    id: row.id,
    title: row.title,
    status: statusOf(row.status),
    agent: row.author === 'agent',
    authorId: row.author_id && names.has(row.author_id) ? row.author_id : null,
    authorName: row.author_id ? (names.get(row.author_id) ?? null) : null,
    plannedOn: row.planned_on,
    publishedAt: row.published_at,
  });

  return {
    drafts: [...draftRecords.values()].map(draftRow),
    opportunities: open(plannedOpps.data as OpportunityRecord[] | null),
    unscheduledDrafts: unscheduled.map(draftRow),
    unscheduledOpportunities: open(noDayOpps.data as OpportunityRecord[] | null).slice(
      0,
      UNSCHEDULED_OPPORTUNITIES,
    ),
  };
}

const planInput = z.object({
  brandId: z.guid(),
  id: z.guid(),
  day: z.string().refine(isDay).nullable(),
});

/**
 * Plans a draft for a day, or takes its day off (null). Anyone who can edit
 * the draft can (its row rule); a published page keeps the day it went live.
 * 'not_found' when the draft isn't the brand's, is archived or published.
 */
export async function setDraftPlannedOn(
  brandId: string,
  draftId: string,
  day: string | null,
): Promise<void> {
  await assertWritable({ brandId });
  if (!planInput.safeParse({ brandId, id: draftId, day }).success) throw new Error('invalid');
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('content_drafts')
    .update({ planned_on: day })
    .eq('id', draftId)
    .eq('brand_id', brandId)
    .is('archived_at', null)
    .neq('status', 'published')
    .select('id')
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new Error('not_found');
}

/**
 * Plans an open opportunity for a day, or takes its day off (null). Admins
 * and managers can, as they change its status (its row rule); 'not_found'
 * for anyone else, and for an opportunity that isn't the brand's or open.
 */
export async function setOpportunityPlannedOn(
  brandId: string,
  opportunityId: string,
  day: string | null,
): Promise<void> {
  await assertWritable({ brandId });
  if (!planInput.safeParse({ brandId, id: opportunityId, day }).success) {
    throw new Error('invalid');
  }
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('content_opportunities')
    .update({ planned_on: day })
    .eq('id', opportunityId)
    .eq('brand_id', brandId)
    .in('status', OPEN_OPPORTUNITY_STATUSES)
    .select('id')
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new Error('not_found');
}
