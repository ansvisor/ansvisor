import { NextResponse } from 'next/server';
import { authenticateScim } from '@/lib/scim/auth';
import { MAX_PAGE } from '@/lib/scim/discovery';
import { parseUserFilter } from '@/lib/scim/filter';
import { readScimBody, scimBaseUrl, scimError } from '@/lib/scim/http';
import { createUser, listUsers } from '@/lib/scim/users';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * GET  /api/scim/v2/Users — the workspace's SCIM Users, `filter=userName eq "…"`
 *      (or externalId, emails) and startIndex/count paging.
 * POST /api/scim/v2/Users — the identity provider adds someone (#3483 part 6).
 *
 * Authenticated by the workspace's SCIM token (lib/scim/auth.ts).
 */
export async function GET(req: Request) {
  const ctx = await authenticateScim(req, 'read');
  if (ctx instanceof NextResponse) return ctx;
  const params = new URL(req.url).searchParams;
  const filter = parseUserFilter(params.get('filter'));
  if (filter === 'invalid') {
    return scimError(
      400,
      'Filter by userName, externalId or emails with eq, e.g. userName eq "ada@example.com".',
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
    return await listUsers(ctx, scimBaseUrl(req), filter, startIndex, count);
  } catch (err) {
    console.error('[scim] list users failed', err);
    return scimError(500, 'Users could not be read. Try again.');
  }
}

export async function POST(req: Request) {
  const ctx = await authenticateScim(req, 'give');
  if (ctx instanceof NextResponse) return ctx;
  const body = await readScimBody(req);
  if (body instanceof NextResponse) return body;
  try {
    return await createUser(ctx, scimBaseUrl(req), body);
  } catch (err) {
    console.error('[scim] create user failed', err);
    return scimError(500, 'The User could not be created. Try again.');
  }
}
