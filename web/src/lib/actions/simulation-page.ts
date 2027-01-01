'use server';

import type { ApiFailure } from '@/lib/api-failure';
import type { StoppedCode } from '@/lib/simulation/access';
import { callSimulationApi } from '@/lib/simulation/call-api';
import type { PageCount, PagePick, PagePrompt, TargetPage } from '@/lib/simulation/target-page';
import { assertWritable } from '@/lib/subscription-guard';

/** A simulation that starts from a page: the page read, and prompts found for it. */

type Refusal =
  | 'bad_address'
  | 'other_site'
  | 'no_page'
  | 'writing_limit'
  | 'writing_off'
  | StoppedCode;
const REFUSALS = new Set<unknown>([
  'bad_address',
  'other_site',
  'no_page',
  'writing_limit',
  'writing_off',
  'not_open',
  'free_ended',
  'used_up',
] satisfies Refusal[]);

export type PageFailure = ApiFailure | Refusal;

/** What a page of the brand's own site is about. Nothing is kept. */
export async function readTargetPage(
  brandId: string,
  pick: PagePick,
): Promise<{ ok: true; page: TargetPage } | { ok: false; failure: PageFailure }> {
  await assertWritable({ brandId });
  const read = await callSimulationApi<TargetPage, Refusal>(
    'simulations',
    REFUSALS,
    brandId,
    'page',
    'POST',
    pick,
  );
  return read.ok ? { ok: true, page: read.data } : { ok: false, failure: read.failure };
}

/** Prompts for the page that the brand doesn't track yet. Nothing is kept until they are tracked. */
export async function findPagePrompts(
  brandId: string,
  { url, title, kind, about }: TargetPage,
  count: PageCount,
): Promise<{ ok: true; prompts: PagePrompt[] } | { ok: false; failure: PageFailure }> {
  await assertWritable({ brandId });
  const found = await callSimulationApi<{ prompts: PagePrompt[] }, Refusal>(
    'simulations',
    REFUSALS,
    brandId,
    'page/prompts',
    'POST',
    { page: { url, title, kind, about }, count },
  );
  return found.ok
    ? { ok: true, prompts: found.data.prompts }
    : { ok: false, failure: found.failure };
}
