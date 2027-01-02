'use server';

import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import type { AnswerPath } from '@/lib/simulation/answer-path';
import { simulationEnabled } from '@/lib/simulation/flag';
import type { ReadPage } from '@/lib/simulation/page-facts';
import { readAnswerPath, readPathSuggestions } from '@/lib/simulation/read-answer-path';
import { simulationOpen } from '@/lib/simulation/read-access';
import { sampleIfEarly } from '@/lib/simulation/read-sample';
import { samplePath, samplePathSuggestions } from '@/lib/simulation/sample';
import { MOST_ASKED, type PathSuggestions, type SuggestionAsk } from '@/lib/simulation/suggestions';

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

const suggestionAsk = z.object({
  brandId: z.guid(),
  asks: z
    .array(
      ask
        .pick({ promptId: true, region: true, platforms: true, gone: true })
        .extend({ key: z.string().max(500) }),
    )
    .max(MOST_ASKED),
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
  const early = await sampleIfEarly();
  if (early) return samplePath(promptId, early.w);
  const parsed = ask.safeParse({ ...asked, brandId, promptId });
  if (!parsed.success || !simulationEnabled() || !(await simulationOpen())) return null;
  // site_pages and an audit's outline aren't in the generated types.
  const supabase = (await createClient()) as unknown as SupabaseClient;
  return readAnswerPath(supabase, brandId, promptId, parsed.data);
}

/** Articles to write and sites to be on, from the prompts that leave the brand out; read as above. */
export async function getPathSuggestions(
  brandId: string,
  asks: SuggestionAsk[],
): Promise<PathSuggestions> {
  const early = await sampleIfEarly();
  if (early) return samplePathSuggestions(asks, early.w);
  const parsed = suggestionAsk.safeParse({ brandId, asks });
  if (!parsed.success || !simulationEnabled()) throw new Error('simulation suggestions: not asked');
  if (!(await simulationOpen())) throw new Error('simulation suggestions: not open');
  const supabase = (await createClient()) as unknown as SupabaseClient;
  return readPathSuggestions(supabase, brandId, parsed.data.asks);
}
