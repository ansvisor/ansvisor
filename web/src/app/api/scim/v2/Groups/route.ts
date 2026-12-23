import { NextResponse } from 'next/server';
import { authenticateScim } from '@/lib/scim/auth';
import { MAX_PAGE } from '@/lib/scim/discovery';
import { parseGroupFilter } from '@/lib/scim/filter';
import { createGroup, listGroups } from '@/lib/scim/groups';
import { readScimBody, scimBaseUrl, scimError, withoutMembers } from '@/lib/scim/http';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * GET  /api/scim/v2/Groups — the workspace's SCIM Groups, `filter=displayName
 *      eq "…"` (or externalId), paging, `excludedAttributes=members`.
 * POST /api/scim/v2/Groups — the identity provider pushes a group (#3483 part 7).
 *
 * A group's members get its mapped team and role, so adding needs the plan
 * ('give'); see lib/scim/groups.ts.
 */
export async function GET(req: Request) {
  const ctx = await authenticateScim(req, 'read');
  if (ctx instanceof NextResponse) return ctx;
  const params = new URL(req.url).searchParams;
  const filter = parseGroupFilter(params.get('filter'));
  if (filter === 'invalid') {
    return scimError(
      400,
      'Filter by displayName or externalId with eq, e.g. displayName eq "Marketing".',
      'invalidFilter',
    );
  }
  const startIndex = Math.max(1, Math.floor(Number(params.get('startIndex') ?? 1)) || 1);
  const countParam = params.get('count');
  const count =
    countParam === null
      ? 100
      : Math.min(MAX_PAGE, Math.max(0, Math.floor(Number(countParam)) || 0));
  try {
    return await listGroups(
      ctx,
      scimBaseUrl(req),
      filter,
      startIndex,
      count,
      !withoutMembers(params),
    );
  } catch (err) {
    console.error('[scim] list groups failed', err);
    return scimError(500, 'Groups could not be read. Try again.');
  }
}

export async function POST(req: Request) {
  const ctx = await authenticateScim(req, 'give');
  if (ctx instanceof NextResponse) return ctx;
  const body = await readScimBody(req);
  if (body instanceof NextResponse) return body;
  try {
    return await createGroup(ctx, scimBaseUrl(req), body);
  } catch (err) {
    console.error('[scim] create group failed', err);
    return scimError(500, 'The Group could not be created. Try again.');
  }
}
