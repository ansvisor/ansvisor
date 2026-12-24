-- ============================================================================
-- 00694: Bing Webmaster Tools, submitting live pages with the brand's key (#2381)
-- ============================================================================
-- When Send to CMS confirms a page live, Ansvisor pings IndexNow (00491). A
-- brand can also give its own Bing Webmaster Tools API key: the page is then
-- submitted to Bing Webmaster Tools once too, on the brand's site there.
--
--   * brand_bing_webmaster: one row a brand that set it up. `site_url` is the
--     site as Bing Webmaster Tools has it (https://<host>/, checked when the
--     key was saved); `secret` the API key, encrypted by the API as a CMS
--     sign-in is (AES-256-GCM under CONNECTOR_CREDENTIALS_KEY, bound to the
--     brand's id). `key_refused_at`: when Bing last refused the key, cleared
--     when a key is saved. Service role only; removed with its brand.
--   * content_drafts.bing_submitted_at: when the page was submitted, kept
--     before the call, so a page is submitted once however often it is read
--     as live; bing_submit_result what Bing answered (submitted, quota: the
--     site's daily limit was full, refused: Bing refused the key or the page,
--     failed: no answer). A failed call is never tried again.
--
-- Schema and functions only: no backfill (pages live before it aren't submitted).

create table if not exists public.brand_bing_webmaster (
  brand_id uuid primary key references public.brands(id) on delete cascade,
  site_url text not null
    check (
      char_length(site_url) <= 262
      and site_url ~ '^https://[a-z0-9]([a-z0-9.-]*[a-z0-9])?/$'
    ),
  secret text not null check (char_length(secret) between 1 and 16384),
  set_at timestamptz not null default now(),
  set_by uuid references public.profiles(id) on delete set null,
  key_refused_at timestamptz
);

alter table public.brand_bing_webmaster enable row level security;
revoke all on table public.brand_bing_webmaster from public, anon, authenticated;
grant all on table public.brand_bing_webmaster to service_role;

comment on table public.brand_bing_webmaster is
  'Bing Webmaster Tools (#2381, 00694): a brand''s site there and its API key, encrypted by the API (AES-256-GCM, bound to the brand id). Service role only.';

alter table public.content_drafts
  add column if not exists bing_submitted_at timestamptz,
  add column if not exists bing_submit_result text
    check (bing_submit_result is null or bing_submit_result in ('submitted', 'quota', 'refused', 'failed'));

comment on column public.content_drafts.bing_submitted_at is
  'Bing Webmaster Tools (00694): when the live page was submitted; once per page.';
comment on column public.content_drafts.bing_submit_result is
  'Bing Webmaster Tools (00694): submitted, quota (daily limit full), refused or failed.';

-- ----------------------------------------------------------------------------
-- The submission is the server's, as indexnow_pinged_at is: 00491's guard,
-- with the two Bing columns.
-- ----------------------------------------------------------------------------
create or replace function public.guard_content_draft_server_columns()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  -- A role that bypasses RLS is server-side (service role, migrations).
  if (select rolbypassrls from pg_catalog.pg_roles where rolname = current_user) then
    return new;
  end if;

  if tg_op = 'INSERT' then
    if new.score_before is not null or new.score_after is not null then
      raise exception 'content draft scores are set server-side'
        using errcode = '42501';
    end if;
    if new.action_id is not null then
      raise exception 'content draft action is set server-side'
        using errcode = '42501';
    end if;
    if new.agent_state is not null or new.agent_state_at is not null
       or new.agent_run is not null then
      raise exception 'content draft agent state is set server-side'
        using errcode = '42501';
    end if;
    if new.published_url is not null or new.published_at is not null then
      raise exception 'content draft live address is set server-side'
        using errcode = '42501';
    end if;
    if new.restored_at is not null then
      raise exception 'content draft restore time is set server-side'
        using errcode = '42501';
    end if;
    if new.indexnow_pinged_at is not null then
      raise exception 'content draft IndexNow time is set server-side'
        using errcode = '42501';
    end if;
    if new.bing_submitted_at is not null or new.bing_submit_result is not null then
      raise exception 'content draft Bing submission is set server-side'
        using errcode = '42501';
    end if;
  elsif new.brand_id is distinct from old.brand_id
     or new.author is distinct from old.author
     or new.created_by is distinct from old.created_by
     or new.created_at is distinct from old.created_at
     or new.score_before is distinct from old.score_before
     or new.score_after is distinct from old.score_after
     or new.action_id is distinct from old.action_id
     or new.agent_state is distinct from old.agent_state
     or new.agent_state_at is distinct from old.agent_state_at
     or new.agent_run is distinct from old.agent_run
     or new.published_url is distinct from old.published_url
     or new.published_at is distinct from old.published_at
     or new.restored_at is distinct from old.restored_at
     or new.indexnow_pinged_at is distinct from old.indexnow_pinged_at
     or new.bing_submitted_at is distinct from old.bing_submitted_at
     or new.bing_submit_result is distinct from old.bing_submit_result
  then
    raise exception 'content draft column is managed server-side'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

notify pgrst, 'reload schema';
