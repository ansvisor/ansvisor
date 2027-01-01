// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * 00830: a brand moves to another account. The repository has no database
 * tests, so the SQL is read, as for the other migrations. The list below is
 * what keeps the move complete: a new table that names both a brand and a
 * workspace fails here until someone says where its rows go.
 */

const dir = fileURLToPath(new URL('../../../supabase/migrations', import.meta.url));
// The newest migration that defines the function is the one that runs.
const file = readdirSync(dir)
  .sort()
  .filter((name) =>
    readFileSync(`${dir}/${name}`, 'utf8').includes(
      'function public.move_brand_to_organization(\n',
    ),
  )
  .at(-1);
if (!file) throw new Error('no migration defines move_brand_to_organization');
const SQL = readFileSync(`${dir}/${file}`, 'utf8')
  .replace(/--[^\n]*/g, '')
  .replace(/\s+/g, ' ');
const MOVE = SQL.slice(SQL.indexOf('function public.move_brand_to_organization('));
const TYPES = readFileSync(new URL('../types/supabase.ts', import.meta.url), 'utf8');

/** Goes with the brand: its workspace is rewritten. */
const FOLLOWS = [
  'ads_ad_drafts',
  'brand_change_alert_settings',
  'brand_change_alerts',
  'brand_favorite_sites',
  'brand_visibility_alerts',
  'brand_youtube_channels',
  'brand_youtube_videos',
  'content_draft_deliveries',
  'dashboards',
  'keyword_imports',
  'ship_events',
];
/** Set aside in brand_move_kept, or emptied: only the brand guards these rows. */
const TAKEN_OUT = [
  'ads_accounts',
  'brand_notes',
  'member_brands',
  'notification_preferences',
  'shopify_oauth_states',
  'team_brands',
  'webhook_deliveries',
];
/** Stays with the old workspace, whose id its row-level security asks for. */
const STAYS = [
  'ads_activity_log',
  'agent_conversations',
  'brand_pitches',
  'chat_access_requests',
  'chat_activity_log',
  'chat_agent_go_live_events',
  'chat_agent_plans',
  'chat_agent_runs',
  'chat_conversations',
  'chat_files',
  'chat_memory_items',
  'chat_notices',
  'chat_schedules',
  'chat_suggestion_feeds',
  'chat_suggestions',
  'integration_requests',
  'prompt_writing_usage',
  'purchase_requests',
  'simulation_usage',
  'slack_posts',
  'suggestion_relevance_usage',
  'workspace_activity_log',
];
/** Handled on their own: a link revoked, an export expired, a count worked out again. */
const HANDLED = ['answer_exports', 'content_share_links', 'prompt_usage_counters'];

/** The tables whose rows name both a brand and a workspace, from the generated types. */
function brandAndWorkspaceTables(): string[] {
  const tables = TYPES.slice(TYPES.indexOf('    Tables: {'), TYPES.indexOf('    Views: {'));
  return [...tables.matchAll(/^ {6}(\w+): \{\n {8}Row: \{\n([\s\S]*?)^ {8}\}/gm)]
    .filter(([, , row]) => /^ +brand_id: /m.test(row) && /^ +organization_id: /m.test(row))
    .map(([, name]) => name)
    .sort();
}

describe('moving a brand', () => {
  it('says where the rows of every table with a brand and a workspace go', () => {
    const named = [...FOLLOWS, ...TAKEN_OUT, ...STAYS, ...HANDLED];
    expect(new Set(named).size).toBe(named.length);
    expect(brandAndWorkspaceTables().filter((table) => !named.includes(table))).toEqual([]);
  });

  it('rewrites the workspace of exactly what follows', () => {
    const list = MOVE.match(
      /array array\[([^\]]*)\] loop execute format\('update public\.%I set organization_id/,
    );
    const tables = [...(list?.[1] ?? '').matchAll(/'(\w+)'/g)].map(([, name]) => name);
    expect(tables.sort()).toEqual(FOLLOWS);
  });

  it('names every table it takes out or handles', () => {
    for (const table of TAKEN_OUT) expect(MOVE).toContain(table);
    expect(MOVE).toContain('update public.answer_exports set expires_at = now()');
    expect(MOVE).toContain('update public.content_share_links set revoked_at = now()');
    expect(MOVE).toContain('refresh_prompt_usage_counters(array[p_brand_id])');
  });

  it('never keeps a copy of a credential', () => {
    const kept = MOVE.slice(MOVE.indexOf('foreach v_table'), MOVE.indexOf("array['chat_conv"));
    expect(kept).not.toMatch(/credential|integration|webhook|cms|bing/);
    for (const table of ['brand_integrations', 'brand_cms_connections', 'webhook_configs']) {
      expect(MOVE).toContain(`delete from public.${table} where brand_id = p_brand_id;`);
    }
  });

  it('refuses while work runs, before it writes anything', () => {
    expect(MOVE.indexOf('brand_work_running(p_brand_id)')).toBeLessThan(
      MOVE.indexOf('insert into'),
    );
    expect(MOVE).toContain('for update');
  });

  it('is for the server only', () => {
    expect(SQL).toMatch(
      /revoke all on function public\.move_brand_to_organization\([^)]*\) from public, anon, authenticated;/,
    );
    for (const table of ['brand_moves', 'brand_move_kept']) {
      expect(SQL).toContain(`alter table public.${table} enable row level security;`);
      expect(SQL).toContain(`revoke all on table public.${table} from anon, authenticated;`);
    }
  });
});
