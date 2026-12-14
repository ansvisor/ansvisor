'use server';

import { createClient } from '@/lib/supabase/server';
import type { PromptVolume } from '@/types';
import { API_BASE_URL } from '@/config/api';
import type { NoPlanMark } from '@/lib/billing/no-plan';

export interface VolumeQuota extends NoPlanMark {
  used: number;
  limit: number;
  remaining: number;
}

const AEO_SERVER_URL = API_BASE_URL;

export interface VolumeAnalysisStatus {
  running: boolean;
  total: number;
  /** Rows on disk. During a run these are all written at the very end. */
  analyzed: number;
  /**
   * Prompts the run has finished with — what a progress readout counts.
   *
   * null when the server does not report live progress, which is any build
   * that predates it. Rows on disk are not a stand-in: they all appear at the
   * very end, so substituting them would show a count frozen at zero for the
   * whole run and then jumping to the total.
   */
  done: number | null;
}

/**
 * Start the free run a brand gets once its setup finishes.
 *
 * Setup already kicks off tracking, so Cloro scrapes while the user watches.
 * This does the other half — keyword volumes and competition from DataForSEO —
 * so the Prompts page has its Demand levels by the time anyone opens it.
 *
 * Never throws and never reports. The brand exists and its tracking has
 * started; a volume run that could not be reached is not a reason to put an
 * error in front of someone who just finished setting up, and the nightly
 * analysis picks the brand's prompts up anyway. The server declines a brand
 * that already has volumes, so calling this twice costs nothing.
 *
 * Nobody starts or refreshes an analysis by hand (2026-12-14): the server
 * analyzes new prompts and refreshes old ones every night, so the actions
 * that did (analyzePromptVolume, startPromptVolumeAnalysis, refreshVolumes)
 * are gone.
 */
export async function bootstrapBrandVolumes(brandId: string): Promise<void> {
  try {
    const supabase = await createClient();
    const {
      data: { session },
    } = await supabase.auth.getSession();
    if (!session) return;

    const res = await fetch(`${AEO_SERVER_URL}/api/volumes/bootstrap`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session.access_token}`,
      },
      body: JSON.stringify({ brandId }),
      signal: AbortSignal.timeout(15_000),
    });

    if (!res.ok) {
      console.error('Volume bootstrap request failed', res.status);
    }
  } catch (err) {
    console.error('Volume bootstrap request failed', err);
  }
}

/**
 * How far the brand's analysis has got. Returns null when the status cannot be
 * read, which the caller treats as "stop polling" rather than as a failure of
 * the run itself — the run is on the server and keeps going either way.
 */
export async function getVolumeAnalysisStatus(
  brandId: string,
): Promise<VolumeAnalysisStatus | null> {
  const supabase = await createClient();
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session) return null;

  const res = await fetch(`${AEO_SERVER_URL}/api/volumes/status/${brandId}`, {
    method: 'GET',
    headers: { Authorization: `Bearer ${session.access_token}` },
    signal: AbortSignal.timeout(15_000),
  });

  if (!res.ok) return null;

  const body = await res.json();
  return {
    running: Boolean(body.running),
    total: body.total ?? 0,
    analyzed: body.analyzed ?? 0,
    done: typeof body.done === 'number' ? body.done : null,
  };
}

/**
 * Get all prompt volumes for a brand via the aeo-server API.
 */
export async function getPromptVolumes(
  brandId: string,
): Promise<{ volumes: PromptVolume[]; quota: VolumeQuota }> {
  const supabase = await createClient();
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session) throw new Error('Not authenticated');

  const res = await fetch(`${AEO_SERVER_URL}/api/volumes/brand/${brandId}`, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${session.access_token}`,
    },
    // A hung upstream must never pin this action — and with it the whole
    // Prompts page load — until the platform kills it (#427 lesson).
    signal: AbortSignal.timeout(15_000),
  });

  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    // The server sends the cause in `details`; dropping it is why a failing
    // volumes query reached the logs as a bare "Failed to fetch volumes" and
    // took a database-log reconstruction to identify.
    throw new Error(
      [body.error || `Server error: ${res.status}`, body.details].filter(Boolean).join(': '),
    );
  }

  const data = await res.json();
  return { volumes: data.volumes, quota: data.quota };
}
