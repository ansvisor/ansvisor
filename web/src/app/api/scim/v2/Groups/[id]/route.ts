import { NextResponse } from 'next/server';
import { authenticateScim } from '@/lib/scim/auth';
import { deleteGroup, getGroup, patchGroup, replaceGroup } from '@/lib/scim/groups';
import { readScimBody, scimBaseUrl, scimError, withoutMembers } from '@/lib/scim/http';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * /api/scim/v2/Groups/{id} (#3483 part 7): read, replace (PUT), change
 * (PATCH: members and names) or delete one of the workspace's SCIM Groups.
 * Changing members can give a mapped team and role, so it needs the plan
 * ('give'); deleting a group only takes its access away.
 */
type Params = { params: Promise<{ id: string }> };

function failed(what: string, err: unknown) {
  console.error(`[scim] ${what} failed`, err);
  return scimError(500, 'The Group could not be changed. Try again.');
}

export async function GET(req: Request, { params }: Params) {
  const ctx = await authenticateScim(req, 'read');
  if (ctx instanceof NextResponse) return ctx;
  const { id } = await params;
  try {
    return await getGroup(
      ctx,
      scimBaseUrl(req),
      id,
      !withoutMembers(new URL(req.url).searchParams),
    );
  } catch (err) {
    console.error('[scim] read group failed', err);
    return scimError(500, 'The Group could not be read. Try again.');
  }
}

export async function PUT(req: Request, { params }: Params) {
  const ctx = await authenticateScim(req, 'give');
  if (ctx instanceof NextResponse) return ctx;
  const body = await readScimBody(req);
  if (body instanceof NextResponse) return body;
  const { id } = await params;
  try {
    return await replaceGroup(ctx, scimBaseUrl(req), id, body);
  } catch (err) {
    return failed('replace group', err);
  }
}

export async function PATCH(req: Request, { params }: Params) {
  const ctx = await authenticateScim(req, 'give');
  if (ctx instanceof NextResponse) return ctx;
  const body = await readScimBody(req);
  if (body instanceof NextResponse) return body;
  const { id } = await params;
  try {
    return await patchGroup(ctx, scimBaseUrl(req), id, body);
  } catch (err) {
    return failed('patch group', err);
  }
}

export async function DELETE(req: Request, { params }: Params) {
  const ctx = await authenticateScim(req, 'take');
  if (ctx instanceof NextResponse) return ctx;
  const { id } = await params;
  try {
    return await deleteGroup(ctx, id);
  } catch (err) {
    return failed('delete group', err);
  }
}
