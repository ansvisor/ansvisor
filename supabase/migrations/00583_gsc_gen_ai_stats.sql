-- ============================================================================
-- 00583: Search Console's Generative AI report, uploaded by hand
-- ============================================================================
-- Search Console reports a site's clicks and impressions in Google's AI
-- Overviews and AI Mode (Performance › Generative AI), but the Search
-- Analytics API can't return them. So a brand's admin or manager exports the
-- report (CSV) and uploads it on AI Traffic › Google Search; the browser reads
-- the file (lib/gsc-gen-ai-import.ts) and sends its rows here, through
-- import_gsc_gen_ai, in one transaction.
--
--   * gsc_gen_ai_daily: the report's chart, one row per brand and day. Each
--     upload adds its days and replaces the days it has again, so the history
--     grows upload by upload.
--   * gsc_gen_ai_pages: the report's pages table, totals over the upload's
--     period. Each upload replaces the brand's pages.
--   * gsc_gen_ai_imports: the brand's latest upload: its period, when and by
--     whom, for "Uploaded on …" and the reminder to upload again.
--
-- AI Overviews and AI Mode come as one total: the report doesn't split them.
-- Schema only: new, empty tables, no backfill. Members read; only
-- import_gsc_gen_ai writes, as the person, after checking they are an admin
-- or a manager who can access the brand. A demo brand's rows are refused.

create table if not exists public.gsc_gen_ai_daily (
    brand_id uuid not null references public.brands(id) on delete cascade,
    date date not null,
    clicks integer not null default 0 check (clicks >= 0),
    impressions integer not null default 0 check (impressions >= 0),
    updated_at timestamptz not null default now(),
    primary key (brand_id, date)
);

create table if not exists public.gsc_gen_ai_pages (
    brand_id uuid not null references public.brands(id) on delete cascade,
    page text not null check (char_length(page) between 1 and 2048),
    clicks integer not null default 0 check (clicks >= 0),
    impressions integer not null default 0 check (impressions >= 0),
    primary key (brand_id, page)
);

create table if not exists public.gsc_gen_ai_imports (
    brand_id uuid primary key references public.brands(id) on delete cascade,
    -- The first and last day of the uploaded report.
    period_start date not null,
    period_end date not null check (period_end >= period_start),
    days integer not null default 0,
    pages integer not null default 0,
    imported_by uuid references public.profiles(id) on delete set null,
    imported_at timestamptz not null default now()
);

-- ─── Who reads and writes ───────────────────────────────────────────────────
-- Through the brands table, so brand access (00388, 00389) applies. No write
-- grant: import_gsc_gen_ai writes.

alter table public.gsc_gen_ai_daily enable row level security;
alter table public.gsc_gen_ai_pages enable row level security;
alter table public.gsc_gen_ai_imports enable row level security;

revoke all on table public.gsc_gen_ai_daily from anon, authenticated;
revoke all on table public.gsc_gen_ai_pages from anon, authenticated;
revoke all on table public.gsc_gen_ai_imports from anon, authenticated;
grant select on table public.gsc_gen_ai_daily to authenticated;
grant select on table public.gsc_gen_ai_pages to authenticated;
grant select on table public.gsc_gen_ai_imports to authenticated;
grant all on table public.gsc_gen_ai_daily to service_role;
grant all on table public.gsc_gen_ai_pages to service_role;
grant all on table public.gsc_gen_ai_imports to service_role;

drop policy if exists "gsc_gen_ai_daily: member select" on public.gsc_gen_ai_daily;
create policy "gsc_gen_ai_daily: member select"
  on public.gsc_gen_ai_daily
  for select
  to authenticated
  using (
    brand_id in (
      select b.id from public.brands b
      join public.profiles p on p.organization_id = b.organization_id
      where p.id = auth.uid()
    )
  );

drop policy if exists "gsc_gen_ai_pages: member select" on public.gsc_gen_ai_pages;
create policy "gsc_gen_ai_pages: member select"
  on public.gsc_gen_ai_pages
  for select
  to authenticated
  using (
    brand_id in (
      select b.id from public.brands b
      join public.profiles p on p.organization_id = b.organization_id
      where p.id = auth.uid()
    )
  );

drop policy if exists "gsc_gen_ai_imports: member select" on public.gsc_gen_ai_imports;
create policy "gsc_gen_ai_imports: member select"
  on public.gsc_gen_ai_imports
  for select
  to authenticated
  using (
    brand_id in (
      select b.id from public.brands b
      join public.profiles p on p.organization_id = b.organization_id
      where p.id = auth.uid()
    )
  );

create or replace trigger gsc_gen_ai_daily_refuse_demo_brand_writes
  before insert or update or delete on public.gsc_gen_ai_daily
  for each row execute function public.refuse_demo_brand_writes();
create or replace trigger gsc_gen_ai_pages_refuse_demo_brand_writes
  before insert or update or delete on public.gsc_gen_ai_pages
  for each row execute function public.refuse_demo_brand_writes();
create or replace trigger gsc_gen_ai_imports_refuse_demo_brand_writes
  before insert or update or delete on public.gsc_gen_ai_imports
  for each row execute function public.refuse_demo_brand_writes();

-- ─── The upload ─────────────────────────────────────────────────────────────
-- p_days: [{"date":"2026-09-03","clicks":2,"impressions":196}, …]
-- p_pages: [{"page":"https://…","clicks":35,"impressions":5010}, …]
-- Refused (42501) unless the caller is an admin or a manager of the brand's
-- organization who can access the brand. At most 1,000 days and 5,000 pages.

create or replace function public.import_gsc_gen_ai(
    p_brand_id uuid,
    p_days jsonb,
    p_pages jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_uid uuid := auth.uid();
    v_start date;
    v_end date;
    v_days integer;
    v_pages integer;
begin
    if v_uid is null
       or not public.can_access_brand(p_brand_id)
       or not exists (
           select 1
           from public.brands b
           join public.profiles p on p.organization_id = b.organization_id
           where b.id = p_brand_id
             and p.id = v_uid
             and p.role in ('admin', 'manager')
       )
    then
        raise exception 'import_gsc_gen_ai: not allowed' using errcode = '42501';
    end if;

    if jsonb_typeof(p_days) <> 'array' or jsonb_typeof(p_pages) <> 'array'
       or jsonb_array_length(p_days) = 0
       or jsonb_array_length(p_days) > 1000
       or jsonb_array_length(p_pages) > 5000
    then
        raise exception 'import_gsc_gen_ai: invalid rows' using errcode = '22023';
    end if;

    insert into public.gsc_gen_ai_daily (brand_id, date, clicks, impressions, updated_at)
    select p_brand_id, (d->>'date')::date,
           greatest(0, (d->>'clicks')::integer),
           greatest(0, (d->>'impressions')::integer),
           now()
    from jsonb_array_elements(p_days) d
    on conflict (brand_id, date) do update
        set clicks = excluded.clicks,
            impressions = excluded.impressions,
            updated_at = excluded.updated_at;

    select min((d->>'date')::date), max((d->>'date')::date), count(*)
      into v_start, v_end, v_days
      from jsonb_array_elements(p_days) d;

    delete from public.gsc_gen_ai_pages where brand_id = p_brand_id;
    insert into public.gsc_gen_ai_pages (brand_id, page, clicks, impressions)
    select p_brand_id, x.page, sum(x.clicks), sum(x.impressions)
    from (
        select left(p->>'page', 2048) as page,
               greatest(0, (p->>'clicks')::integer) as clicks,
               greatest(0, (p->>'impressions')::integer) as impressions
        from jsonb_array_elements(p_pages) p
        where coalesce(p->>'page', '') <> ''
    ) x
    group by x.page;
    get diagnostics v_pages = row_count;

    insert into public.gsc_gen_ai_imports
        (brand_id, period_start, period_end, days, pages, imported_by, imported_at)
    values (p_brand_id, v_start, v_end, v_days, v_pages, v_uid, now())
    on conflict (brand_id) do update
        set period_start = excluded.period_start,
            period_end = excluded.period_end,
            days = excluded.days,
            pages = excluded.pages,
            imported_by = excluded.imported_by,
            imported_at = excluded.imported_at;

    return jsonb_build_object(
        'days', v_days,
        'pages', v_pages,
        'periodStart', v_start,
        'periodEnd', v_end
    );
end;
$$;

revoke execute on function public.import_gsc_gen_ai(uuid, jsonb, jsonb) from public, anon;
grant execute on function public.import_gsc_gen_ai(uuid, jsonb, jsonb) to authenticated;

comment on table public.gsc_gen_ai_daily is
  'Search Console Generative AI report (00583): a brand''s clicks and impressions in Google''s AI Overviews and AI Mode by day, from uploaded exports (one total, not split). Each upload adds and replaces days. Members read; import_gsc_gen_ai writes.';
comment on table public.gsc_gen_ai_pages is
  'Search Console Generative AI report (00583): the latest upload''s pages with their clicks and impressions over its period. Members read; import_gsc_gen_ai replaces them.';
comment on table public.gsc_gen_ai_imports is
  'Search Console Generative AI report (00583): the brand''s latest upload: period, row counts, who and when. Members read; import_gsc_gen_ai writes.';
comment on function public.import_gsc_gen_ai(uuid, jsonb, jsonb) is
  'Saves an uploaded Search Console Generative AI export (00583) for a brand in one transaction: upserts its days, replaces its pages, records the upload. Admins and managers who can access the brand only (42501 otherwise).';
