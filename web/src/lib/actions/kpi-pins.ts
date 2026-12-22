'use server';

import { createClient } from '@/lib/supabase/server';
import { normalizeKpiPins, type KpiKey } from '@/lib/insights-kpi-pins';

/**
 * The metric cards a person pinned on Visibility's Overview
 * (profiles.kpi_pins, 00586), read and written as the person: their own
 * row. UI state that costs nothing, so it stays open while the workspace is
 * read-only. Answers as values and never throws: a pin that didn't save
 * only means it isn't kept for the next visit.
 */

export type KpiPinsResult = { ok: true } | { ok: false };

/** The person's pins, or null for the defaults (none saved, or no answer). */
export async function readKpiPins(): Promise<KpiKey[] | null> {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return null;
    const { data, error } = await supabase
      .from('profiles')
      .select('kpi_pins')
      .eq('id', user.id)
      .maybeSingle();
    if (error) {
      console.error('[kpi-pins] could not read the pins:', error.message);
      return null;
    }
    return normalizeKpiPins(data?.kpi_pins);
  } catch (error) {
    console.error('[kpi-pins] could not read the pins:', error);
    return null;
  }
}

/** Keeps the row's cards, in order, on the person's own profile. */
export async function saveKpiPins(pins: string[]): Promise<KpiPinsResult> {
  const clean = normalizeKpiPins(pins);
  if (!clean || clean.length !== pins.length) return { ok: false };
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return { ok: false };
    const { error } = await supabase.from('profiles').update({ kpi_pins: clean }).eq('id', user.id);
    if (error) {
      console.error('[kpi-pins] could not keep the pins:', error.message);
      return { ok: false };
    }
    return { ok: true };
  } catch (error) {
    console.error('[kpi-pins] could not keep the pins:', error);
    return { ok: false };
  }
}
