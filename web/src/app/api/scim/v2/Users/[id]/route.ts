import { NextResponse } from 'next/server';
import { authenticateScim } from '@/lib/scim/auth';
import { readScimBody, scimBaseUrl, scimError } from '@/lib/scim/http';
import { deleteUser, getUser, patchUser, replaceUser } from '@/lib/scim/users';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * /api/scim/v2/Users/{id} (#3483 part 6): read, replace (PUT), change
 * (PATCH) or delete one of the workspace's SCIM Users. Turning someone off
 * or deleting them takes them out of the workspace at once. Turning someone
 * back on needs the plan, which lib/scim/users.ts checks.
 */
type Params = { params: Promise<{ id: string }> };

function failed(what: string, err: unknown) {
  console.error(`[scim] ${what} failed`, err);
  return scimError(500, 'The User could not be changed. Try again.');
}

export async function GET(req: Request, { params }: Params) {
  const ctx = await authenticateScim(req, 'read');
  if (ctx instanceof NextResponse) return ctx;
  const { id } = await params;
  try {
    return await getUser(ctx, scimBaseUrl(req), id);
  } catch (err) {
    console.error('[scim] read user failed', err);
    return scimError(500, 'The User could not be read. Try again.');
  }
}

export async function PUT(req: Request, { params }: Params) {
  const ctx = await authenticateScim(req, 'take');
  if (ctx instanceof NextResponse) return ctx;
  const body = await readScimBody(req);
  if (body instanceof NextResponse) return body;
  const { id } = await params;
  try {
    return await replaceUser(ctx, scimBaseUrl(req), id, body);
  } catch (err) {
    return failed('replace user', err);
  }
}

export async function PATCH(req: Request, { params }: Params) {
  const ctx = await authenticateScim(req, 'take');
  if (ctx instanceof NextResponse) return ctx;
  const body = await readScimBody(req);
  if (body instanceof NextResponse) return body;
  const { id } = await params;
  try {
    return await patchUser(ctx, scimBaseUrl(req), id, body);
  } catch (err) {
    return failed('patch user', err);
  }
}

export async function DELETE(req: Request, { params }: Params) {
  const ctx = await authenticateScim(req, 'take');
  if (ctx instanceof NextResponse) return ctx;
  const { id } = await params;
  try {
    return await deleteUser(ctx, id);
  } catch (err) {
    return failed('delete user', err);
  }
}
