import { NextResponse } from 'next/server';
import { encryptApiKey, last4 } from '@/lib/agent/key-encryption';
import {
  isAiProvider,
  parseProviderSettings,
  type AiProviderSettings,
} from '@/lib/agent/providers';
import { ownKeyInPlan } from '@/lib/chat/key';
import { resolveOwnKeyNotices } from '@/lib/chat/key-health';
import { keepKeyCheck, keyCheckOf, testOwnKey } from '@/lib/chat/key-test';
import { CLOSED_MESSAGE, simulationStoppedFor } from '@/lib/simulation/read-access';
import { writeRefusal } from '@/lib/subscription-guard';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { getAdmin } from '../_admin';

/**
 * PUT /api/settings/ai-providers/simulation { provider, apiKey, settings }
 *
 * Saves a provider's key from Customer simulation's Reading model. It is the
 * workspace's one key of that provider (organization_ai_keys), as Settings ›
 * AI Providers saves it, but Chat's choice stays as it is: a new key doesn't
 * become Chat's, and a replaced one keeps its settings there.
 *
 * Tested before it's kept; one the provider turns down answers 400 with
 * `key_<class>`. Admins only, Enterprise only; while the workspace is
 * read-only, 402 subscription_inactive.
 */
export async function PUT(req: Request) {
  const ctx = await getAdmin();
  if (ctx instanceof NextResponse) return ctx;
  const refused = await writeRefusal();
  if (refused) return refused;

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const { provider } = body;
  const apiKey = typeof body.apiKey === 'string' ? body.apiKey.trim() : '';
  if (!isAiProvider(provider) || apiKey.length < 20 || apiKey.length > 300) {
    return NextResponse.json(
      { error: 'The key looks malformed', field: 'apiKey' },
      { status: 400 },
    );
  }

  const organizationId = ctx.profile.organization_id;
  const [org, saved] = await Promise.all([
    supabaseAdmin
      .from('organizations')
      .select('plan, contract_plan')
      .eq('id', organizationId)
      .maybeSingle(),
    supabaseAdmin
      .from('organization_ai_keys')
      .select('settings, active')
      .eq('organization_id', organizationId)
      .eq('provider', provider)
      .maybeSingle(),
  ]);
  const unread = org.error ?? saved.error;
  if (unread) return NextResponse.json({ error: unread.message }, { status: 500 });
  if (!org.data || !ownKeyInPlan(org.data)) {
    return NextResponse.json(
      { error: 'Own AI keys come with the Enterprise plan', code: 'own_keys_enterprise' },
      { status: 403 },
    );
  }

  const stopped = await simulationStoppedFor(organizationId);
  if (stopped) {
    return NextResponse.json({ error: CLOSED_MESSAGE[stopped], code: stopped }, { status: 403 });
  }

  let settings = (saved.data?.settings ?? null) as AiProviderSettings | null;
  if (!settings) {
    const parsed = parseProviderSettings(provider, body.settings);
    if ('error' in parsed) {
      return NextResponse.json(
        { error: `${parsed.error} is missing or malformed`, field: parsed.error },
        { status: 400 },
      );
    }
    settings = parsed.settings;
  }

  const tested = await testOwnKey({ provider, apiKey, settings });
  if (tested.outcome === 'failing' && keyCheckOf(tested) === 'refused') {
    return NextResponse.json(
      { error: 'The provider turned down this key', code: `key_${tested.class}`, field: 'apiKey' },
      { status: 400 },
    );
  }

  let encrypted: string;
  try {
    encrypted = encryptApiKey(apiKey);
  } catch (err) {
    console.error('[ai-providers/simulation] encryption failed:', err);
    return NextResponse.json({ error: 'Server encryption is not configured' }, { status: 500 });
  }
  const { error } = await supabaseAdmin.from('organization_ai_keys').upsert(
    {
      organization_id: organizationId,
      provider,
      key_encrypted: encrypted,
      key_last4: last4(apiKey),
      settings,
      set_at: new Date().toISOString(),
      set_by: ctx.profile.id,
    },
    { onConflict: 'organization_id,provider' },
  );
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  try {
    await resolveOwnKeyNotices(organizationId, provider);
    await keepKeyCheck(organizationId, provider, tested, { active: saved.data?.active === true });
  } catch (err) {
    // The key is saved; it only stays unchecked.
    console.error('[ai-providers/simulation] could not keep the key check:', err);
  }
  return NextResponse.json({ ok: true, check: keyCheckOf(tested) });
}
