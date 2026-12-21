'use server';

import { createClient } from '@/lib/supabase/server';
import { ANSWER_PROVIDER_COUNTRIES } from '@/config/answer-provider-countries';
import {
  PLATFORM_MODELS,
  withProviderCountries,
  type TrackingCountry,
} from '@/lib/tracking-countries';

/** Rows read per page: PostgREST stops a read at 1000. */
const PAGE = 1000;

/** The provider's engines that tracking asks. */
const ENGINES = new Set(Object.values(PLATFORM_MODELS));

/** server answer-providers' id for the second provider. */
const SECOND_PROVIDER = 'anakin';

/**
 * The countries the tracking engines answer from (PROMPT-015e), as the API
 * last read them from the provider; each with its engines. Empty before the
 * first read, or without the provider key: the picker then offers its own
 * list.
 */
export async function getTrackingCountries(): Promise<TrackingCountry[]> {
  const supabase = await createClient();
  const rows: { model: string; country: string }[] = [];
  for (let from = 0; from < 20 * PAGE; from += PAGE) {
    const { data, error } = await supabase
      .from('cloro_countries')
      .select('model, country')
      .order('country')
      .order('model')
      .range(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    rows.push(...(data ?? []));
    if ((data ?? []).length < PAGE) break;
  }
  const byCountry = new Map<string, string[]>();
  for (const { model, country } of rows) {
    // An engine no longer tracked (Perplexity, Copilot's old `copilot` model)
    // keeps its last list.
    if (!ENGINES.has(model)) continue;
    if (!byCountry.has(country)) byCountry.set(country, []);
    byCountry.get(country)!.push(model);
  }
  const countries = [...byCountry].map(([code, models]) => ({ code, models }));
  // The second answer provider asks from its own, longer list (00364 holds
  // the first one's lists only).
  return answerProvider() === SECOND_PROVIDER
    ? withProviderCountries(countries, ANSWER_PROVIDER_COUNTRIES, [...ENGINES])
    : countries;
}

/** The provider the API's PLATFORM_PROVIDER names, as the server reads it. */
function answerProvider(): string {
  return (process.env.PLATFORM_PROVIDER ?? '').trim().toLowerCase();
}
