import { notFound } from 'next/navigation';
import { isChatStaff } from '@/lib/chat/staff';
import {
  DATA_SET_PROMPTS_SHOWN,
  type PromptDataSet,
  type PromptDataSetPrompt,
} from '@/lib/prompt-data-sets';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';
import { PromptDataSetsAdmin } from './_prompt-data-sets';

export const dynamic = 'force-dynamic';

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/**
 * The staff's Prompt data sets (00740): a keyword list in, an industry's set
 * of prompts out, read here (`?set=`) before it is published. Only for
 * Ansvisor staff (STAFF_EMAILS, lib/chat/staff.ts, as the other admin
 * pages); for anyone else the page isn't there. The Accounts page links it.
 */
export default async function PromptDataSetsPage({
  searchParams,
}: {
  searchParams: Promise<{ set?: string | string[] }>;
}) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user || !isChatStaff(user)) notFound();

  const { set } = await searchParams;
  const openId = typeof set === 'string' && UUID.test(set) ? set : null;
  const [sets, prompts] = await Promise.all([
    supabaseAdmin
      .from('prompt_data_sets')
      .select(
        'id, industry, language, status, keywords, with_volume, prompts, created_at, updated_at',
      )
      .order('created_at', { ascending: false })
      .limit(200),
    openId
      ? supabaseAdmin
          .from('prompt_data_set_prompts')
          .select('id, text, stage, topic, keywords, volume')
          .eq('set_id', openId)
          .order('volume', { ascending: false, nullsFirst: false })
          .order('id')
          .limit(DATA_SET_PROMPTS_SHOWN)
      : null,
  ]);
  if (sets.error) throw new Error(sets.error.message);
  if (prompts?.error) throw new Error(prompts.error.message);

  return (
    <PromptDataSetsAdmin
      sets={(sets.data ?? []) as PromptDataSet[]}
      openId={openId}
      prompts={(prompts?.data ?? []) as PromptDataSetPrompt[]}
      now={new Date().toISOString()}
    />
  );
}
