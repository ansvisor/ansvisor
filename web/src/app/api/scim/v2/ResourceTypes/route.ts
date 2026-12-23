import { NextResponse } from 'next/server';
import { authenticateScim } from '@/lib/scim/auth';
import { resourceTypes, listOf } from '@/lib/scim/discovery';
import { scimBaseUrl, scimJson } from '@/lib/scim/http';

export const dynamic = 'force-dynamic';

/** GET /api/scim/v2/ResourceTypes: SCIM discovery (#3483 part 6). */
export async function GET(req: Request) {
  const ctx = await authenticateScim(req, 'read');
  if (ctx instanceof NextResponse) return ctx;
  const base = scimBaseUrl(req);
  return scimJson(listOf(resourceTypes(base)));
}
