'use server';

import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import type { AnswerPath } from '@/lib/simulation/answer-path';
import { simulationEnabled } from '@/lib/simulation/flag';
import type { ReadPage } from '@/lib/simulation/page-facts';
import { readAnswerPath } from '@/lib/simulation/read-answer-path';

const needs = z.array(z.string().max(300)).max(60);
const ask = z.object({
  brandId: z.guid(),
  promptId: z.guid(),
  region: z.string().max(20),
  platforms: z.array(z.string().max(40)).max(30),
  gone: z.array(z.string().max(2048)).max(100),
  read: z
    .array(
      z.object({
        url: z.string().max(2048),
        says: z.object({ yes: needs, no: needs, missing: needs, unsure: needs }),
      }),
    )
    .max(100),
});

/**
 * What a brand can do about a prompt whose answers don't name it
 * (lib/simulation/answer-path.ts). Reads what is stored, as the person under
 * row-level security. Null for a prompt
 * that isn't the brand's.
 */
export async function getAnswerPath(
  brandId: string,
  promptId: string,
  asked: { region: string; platforms: string[]; gone: string[]; read: ReadPage[] },
): Promise<AnswerPath | null> {
  const parsed = ask.safeParse({ ...asked, brandId, promptId });
  if (!parsed.success || !simulationEnabled()) return null;
  // site_pages and an audit's outline aren't in the generated types.
  const supabase = (await createClient()) as unknown as SupabaseClient;
  return readAnswerPath(supabase, brandId, promptId, parsed.data);
}
