'use server';

import { cookies } from 'next/headers';
import { createClient } from '@/lib/supabase/server';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { GA_COOKIE, ga4MeasurementId, gaClientIdFromCookie } from '@/lib/ga4/config';
import { owedGa4Events, type Ga4BrowserEvent } from '@/lib/ga4/browser-events';

/** What the browser sends to GA4 now (lib/ga4/browser-events.ts). */
export interface Ga4EventsToSend {
  /** The account's id, GA4's user_id: never an e-mail address or a name. */
  userId: string | null;
  events: Ga4BrowserEvent[];
  /** Nothing more is owed: the browser stops asking in this tab. */
  done: boolean;
}

/**
 * The signed-in person's GA4 conversions still owed (sign_up, trial_start),
 * claimed in their account's app_metadata before they are handed out, so
 * each is sent once. Nothing without GA4 (off the cloud, or no measurement
 * id). The person's own account only: keyed by the session's user id, never
 * an id from the browser. Never throws.
 */
export async function claimGa4Events(): Promise<Ga4EventsToSend> {
  const none = (done: boolean): Ga4EventsToSend => ({ userId: null, events: [], done });
  if (!ga4MeasurementId()) return none(true);
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return none(false);

    const { data: profile } = await supabase
      .from('profiles')
      .select('organization_id, role')
      .eq('id', user.id)
      .maybeSingle();
    const { data: org } = profile?.organization_id
      ? await supabase
          .from('organizations')
          .select('subscription_status, plan, trial_without_card, no_card_trial_plan')
          .eq('id', profile.organization_id)
          .maybeSingle()
      : { data: null };

    const owed = owedGa4Events({
      user,
      role: (profile?.role as string | null) ?? null,
      org: org ?? null,
      gaClientId: gaClientIdFromCookie((await cookies()).get(GA_COOKIE)?.value),
    });
    if (!Object.keys(owed.write).length) {
      return { userId: user.id, events: owed.events, done: owed.done };
    }

    // Read again and write the whole app_metadata (as lib/signup-event.ts does).
    const { data: fresh, error: readError } = await supabaseAdmin.auth.admin.getUserById(user.id);
    if (readError || !fresh?.user) return none(false);
    const meta = fresh.user.app_metadata ?? {};
    // Another page claimed one meanwhile: that page sends it.
    const events = owed.events.filter((event) =>
      event.name === 'sign_up' ? !meta.ga4_sign_up_at : !meta.ga4_trial_start_at,
    );
    const { error } = await supabaseAdmin.auth.admin.updateUserById(user.id, {
      app_metadata: { ...meta, ...owed.write },
    });
    if (error) return none(false);
    return { userId: user.id, events, done: owed.done };
  } catch {
    return none(false);
  }
}
