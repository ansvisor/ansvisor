-- ============================================================================
-- 00797: Trash: deleted prompts, topics and content for 30 days (#4240)
-- ============================================================================
-- A deleted prompt, topic or draft LEAVES its table: the row, and every row
-- a foreign key's cascade would delete with it, are copied into trash_rows
-- as jsonb and then deleted as before. Nothing is flagged as deleted, so no
-- list, count, score, export, API, MCP or Chat read has to know about the
-- trash, now or when a new one is written.
--
-- Schema and functions only; nothing is backfilled.
--
--   trash_items      one row per deleted thing: what, who, when, until when.
--   trash_rows       its rows ('row'), and the ids of rows that only pointed
--                    at it ('link': their column is set null on delete).
--   trash_put        copies and deletes. Admins and managers, as the tables'
--                    own delete policies; custom roles and the demo brand
--                    are refused by the tables' own triggers.
--   trash_restore    puts everything back.
--   trash_purge      the daily clean-up's small batch (server).
--
-- The tables are found in the catalog (pg_constraint) when a thing is
-- deleted, and the columns when it is restored, so a table or a column added
-- later is covered without a change here.

create table if not exists public.trash_items (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid not null references public.brands(id) on delete cascade,
  kind text not null check (kind in ('prompt', 'topic', 'content')),
  item_id uuid not null,
  title text not null,
  -- What the list and the plan's check need: a prompt's topic, whether it was
  -- tracked and in how many locations; how many prompts a topic held.
  detail jsonb not null default '{}'::jsonb check (jsonb_typeof(detail) = 'object'),
  deleted_by uuid references auth.users(id) on delete set null,
  deleted_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '30 days',
  unique (kind, item_id)
);

create index if not exists trash_items_brand_idx on public.trash_items (brand_id, deleted_at desc);
create index if not exists trash_items_expires_idx on public.trash_items (expires_at);
create index if not exists trash_items_deleted_by_idx on public.trash_items (deleted_by);

create table if not exists public.trash_rows (
  id bigint generated always as identity primary key,
  trash_id uuid not null references public.trash_items(id) on delete cascade,
  part text not null check (part in ('row', 'link')),
  -- How far from the deleted thing: 0 is its own row.
  level smallint not null,
  table_name text not null,
  -- 'link': the column that pointed at it; rows are {id, ref}.
  column_name text,
  rows jsonb not null check (jsonb_typeof(rows) = 'array')
);

create index if not exists trash_rows_trash_idx on public.trash_rows (trash_id, level, id);

alter table public.trash_items enable row level security;
alter table public.trash_rows enable row level security;
revoke all on table public.trash_items, public.trash_rows from anon, authenticated;
grant select, delete on table public.trash_items to authenticated;
grant all on table public.trash_items, public.trash_rows to service_role;
grant usage, select on sequence public.trash_rows_id_seq to service_role;

-- Who may see, restore and delete for good what is in a brand's trash: the
-- people who may delete such a thing.
create or replace function public.can_use_trash(p_brand_id uuid, p_kind text)
returns boolean
language sql
stable
security definer
set search_path to ''
as $$
  select public.can_access_brand(p_brand_id, (select auth.uid()))
    and exists (
      select 1 from public.profiles p
      where p.id = (select auth.uid()) and p.role in ('admin', 'manager')
    )
    and not public.custom_role_denies(case p_kind when 'content' then 'drafts' else 'prompts' end);
$$;

revoke all on function public.can_use_trash(uuid, text) from public, anon;
grant execute on function public.can_use_trash(uuid, text) to authenticated, service_role;

drop policy if exists "trash_items: admin/manager select" on public.trash_items;
create policy "trash_items: admin/manager select" on public.trash_items
  for select to authenticated using (public.can_access_brand(brand_id) and public.can_use_trash(brand_id, kind));

-- Delete now. trash_rows go with it; no one reads those but the functions.
drop policy if exists "trash_items: admin/manager delete" on public.trash_items;
create policy "trash_items: admin/manager delete" on public.trash_items
  for delete to authenticated using (public.can_access_brand(brand_id) and public.can_use_trash(brand_id, kind));

-- Copies what deleting these rows of p_table would take along, table by
-- table, 200 rows to a piece. Work under way at a provider is left out.
create or replace function public.trash_collect(
  p_trash uuid,
  p_table regclass,
  p_ids uuid[],
  p_level integer
)
returns void
language plpgsql
security definer
set search_path to ''
as $$
declare
  c record;
  v_ids uuid[];
begin
  for c in
    select k.conrelid::regclass as child, a.attname as col, k.confdeltype as action,
      exists (
        select 1 from pg_catalog.pg_attribute i
        where i.attrelid = k.conrelid and i.attname = 'id'
          and i.atttypid = 'uuid'::regtype and not i.attisdropped
      ) as has_id
    from pg_catalog.pg_constraint k
    join pg_catalog.pg_attribute a on a.attrelid = k.conrelid and a.attnum = k.conkey[1]
    where k.contype = 'f'
      and k.confrelid = p_table
      and k.conrelid <> p_table
      and cardinality(k.conkey) = 1
      and k.confdeltype in ('c', 'n')
      and k.conrelid not in (
        'public.cloro_pending_tasks'::regclass,
        'public.trash_items'::regclass,
        'public.trash_rows'::regclass
      )
    order by k.conrelid::regclass::text, a.attname
  loop
    if c.action = 'n' then
      if c.has_id then
        execute format(
          'insert into public.trash_rows (trash_id, part, level, table_name, column_name, rows)
           select $1, ''link'', $2, %L, %L, pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(''id'', x.id, ''ref'', x.ref))
           from (select t.id, t.%I as ref, (pg_catalog.row_number() over () - 1) / 1000 as piece
                 from %s t where t.%I = any ($3)) x
           group by x.piece',
          c.child::text, c.col, c.col, c.child, c.col
        ) using p_trash, p_level + 1, p_ids;
      end if;
      continue;
    end if;

    execute format(
      'insert into public.trash_rows (trash_id, part, level, table_name, rows)
       select $1, ''row'', $2, %L, pg_catalog.jsonb_agg(x.whole)
       from (select pg_catalog.to_jsonb(t) as whole, (pg_catalog.row_number() over () - 1) / 200 as piece
             from %s t where t.%I = any ($3)) x
       group by x.piece',
      c.child::text, c.child, c.col
    ) using p_trash, p_level + 1, p_ids;

    if c.has_id and exists (
      select 1 from pg_catalog.pg_constraint k
      where k.contype = 'f' and k.confrelid = c.child and k.conrelid <> c.child
    ) then
      execute format('select pg_catalog.array_agg(t.id) from %s t where t.%I = any ($1)', c.child, c.col)
        into v_ids using p_ids;
      if v_ids is not null then
        perform public.trash_collect(p_trash, c.child, v_ids, p_level + 1);
      end if;
    end if;
  end loop;
end;
$$;

revoke all on function public.trash_collect(uuid, regclass, uuid[], integer) from public, anon, authenticated;

-- Puts one piece of a table's rows back: the columns the table has today,
-- those added since at their default. What pointed at something deleted
-- meanwhile points at nothing, or, where it can't, stays out.
create or replace function public.trash_insert(p_table regclass, p_rows jsonb)
returns integer
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_cols text;
  v_values text;
  v_where text;
  v_count integer;
begin
  if pg_catalog.jsonb_array_length(p_rows) = 0 then
    return 0;
  end if;
  with cols as (
    select a.attname, a.attnum, a.attnotnull,
      f.confrelid::regclass as parent,
      (select p.attname from pg_catalog.pg_attribute p
       where p.attrelid = f.confrelid and p.attnum = f.confkey[1]) as parent_col
    from pg_catalog.pg_attribute a
    left join lateral (
      select k.confrelid, k.confkey from pg_catalog.pg_constraint k
      where k.contype = 'f' and k.conrelid = a.attrelid and k.confrelid <> a.attrelid
        and k.conkey = array[a.attnum]
      order by k.oid limit 1
    ) f on true
    where a.attrelid = p_table and a.attnum > 0 and not a.attisdropped
      and a.attgenerated = '' and (p_rows -> 0) ? a.attname::text
  )
  select
    string_agg(format('%I', attname), ', ' order by attnum),
    string_agg(
      case when parent is null or attnotnull then format('r.%I', attname)
      else format('case when exists (select 1 from %s p where p.%I = r.%I) then r.%I end',
        parent, parent_col, attname, attname) end,
      ', ' order by attnum),
    string_agg(format('exists (select 1 from %s p where p.%I = r.%I)', parent, parent_col, attname), ' and ')
      filter (where parent is not null and attnotnull)
  into v_cols, v_values, v_where
  from cols;

  execute format(
    'insert into %s (%s) overriding system value select %s from pg_catalog.jsonb_populate_recordset(null::%s, $1) r where %s on conflict do nothing',
    p_table, v_cols, v_values, p_table, coalesce(v_where, 'true')
  ) using p_rows;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke all on function public.trash_insert(regclass, jsonb) from public, anon, authenticated;

create or replace function public.trash_table(p_kind text)
returns regclass
language sql
immutable
set search_path to ''
as $$
  select case p_kind
    when 'prompt' then 'public.prompts'::regclass
    when 'topic' then 'public.topics'::regclass
    when 'content' then 'public.content_drafts'::regclass
  end;
$$;

revoke all on function public.trash_table(text) from public, anon, authenticated;

-- Moves one thing to its brand's trash and answers with the trash row's id;
-- null when there is no such thing or the person may not delete it.
create or replace function public.trash_put(p_kind text, p_item uuid)
returns uuid
language plpgsql
security definer
set search_path to ''
set statement_timeout to '60s'
as $$
declare
  v_table regclass := public.trash_table(p_kind);
  v_brand uuid;
  v_title text;
  v_detail jsonb := '{}'::jsonb;
  v_trash uuid;
  v_topic uuid;
begin
  if v_table is null then
    raise exception 'unknown kind of item' using errcode = '22023';
  end if;

  if p_kind = 'prompt' then
    select s.brand_id, p.text, pg_catalog.jsonb_build_object(
        'active', p.is_active,
        -- What it takes of the plan (promptLocationCount, on the web).
        'regions', pg_catalog.to_jsonb(p.regions),
        'daily_runs', p.daily_runs,
        'tracking_frequency', p.tracking_frequency,
        'topic', (select t.name from public.topics t where t.id = p.topic_id)),
        p.topic_id
      into v_brand, v_title, v_detail, v_topic
    from public.prompts p
    join public.prompt_sets s on s.id = p.prompt_set_id
    where p.id = p_item
    for update of p;
  elsif p_kind = 'topic' then
    select t.brand_id, t.name, pg_catalog.jsonb_build_object(
        'prompts', (select count(*) from public.prompts p where p.topic_id = t.id))
      into v_brand, v_title, v_detail
    from public.topics t where t.id = p_item for update;
  else
    select d.brand_id, coalesce(d.title, ''), pg_catalog.jsonb_build_object('status', d.status)
      into v_brand, v_title, v_detail
    from public.content_drafts d where d.id = p_item for update;
  end if;

  if v_brand is null or not public.can_use_trash(v_brand, p_kind) then
    return null;
  end if;

  -- Its topic is in the trash already: kept, so a restore can put it back
  -- under the topic, or say that the topic is gone.
  if p_kind = 'prompt' and v_topic is null then
    select v_detail || pg_catalog.jsonb_build_object('topic', i.title, 'lost_topic', i.item_id)
      into v_detail
    from (select 1) one
    left join lateral (
      select o.title, o.item_id
      from public.trash_items o
      join public.trash_rows l on l.trash_id = o.id
      where o.brand_id = v_brand and o.kind = 'topic'
        and l.part = 'link' and l.table_name = 'public.prompts' and l.column_name = 'topic_id'
        and l.rows @> pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object('id', p_item))
      order by o.deleted_at desc
      limit 1
    ) i on true;
  end if;

  insert into public.trash_items (brand_id, kind, item_id, title, detail, deleted_by)
  values (v_brand, p_kind, p_item, v_title, v_detail, auth.uid())
  returning id into v_trash;

  execute format(
    'insert into public.trash_rows (trash_id, part, level, table_name, rows)
     select $1, ''row'', 0, %L, pg_catalog.jsonb_build_array(pg_catalog.to_jsonb(t)) from %s t where t.id = $2',
    v_table::text, v_table
  ) using v_trash, p_item;
  perform public.trash_collect(v_trash, v_table, array[p_item], 0);

  if p_kind = 'topic' then
    -- A prompt keeps its topic's name too (prompts.category).
    insert into public.trash_rows (trash_id, part, level, table_name, column_name, rows)
    select v_trash, 'link', 1, 'public.prompts', 'category',
      pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('id', p.id, 'ref', p.category))
    from public.prompts p
    join public.prompt_sets s on s.id = p.prompt_set_id
    where s.brand_id = v_brand and p.category = v_title
    having count(*) > 0;
    update public.prompts p set category = null
    from public.prompt_sets s
    where s.id = p.prompt_set_id and s.brand_id = v_brand and p.category = v_title;
  end if;

  execute format('delete from %s where id = $1', v_table) using p_item;
  return v_trash;
end;
$$;

revoke all on function public.trash_put(text, uuid) from public, anon;
grant execute on function public.trash_put(text, uuid) to authenticated, service_role;

-- Puts a thing back with everything that went with it. p_wait: the plan has
-- no room for the prompt (the caller counted), so it comes back waiting for
-- a spot. Null when it is not in the trash, or not the person's to restore.
create or replace function public.trash_restore(p_trash uuid, p_wait boolean default false)
returns jsonb
language plpgsql
security definer
set search_path to ''
set statement_timeout to '60s'
as $$
declare
  v_item public.trash_items;
  v_row jsonb;
  v_target uuid;
  v_same uuid;
  v_lost_topic boolean := false;
  v_waiting boolean := false;
  v_from date;
  v_to date;
  r record;
begin
  select * into v_item from public.trash_items t where t.id = p_trash for update;
  if v_item.id is null or v_item.expires_at <= now()
     or not public.can_use_trash(v_item.brand_id, v_item.kind) then
    return null;
  end if;
  v_target := v_item.item_id;
  select t.rows -> 0 into v_row from public.trash_rows t
  where t.trash_id = p_trash and t.part = 'row' and t.level = 0;

  -- The drafts' own triggers stamp a new page's author, confirmation and
  -- hand-off: a restored one keeps what it had.
  perform pg_catalog.set_config('ansvisor.trash_restore', 'on', true);

  if v_item.kind = 'prompt' then
    if not exists (select 1 from public.prompt_sets s
                   where s.id = (v_row ->> 'prompt_set_id')::uuid and s.brand_id = v_item.brand_id) then
      select s.id into v_same from public.prompt_sets s
      where s.brand_id = v_item.brand_id order by s.created_at limit 1;
      if v_same is null then
        insert into public.prompt_sets (brand_id, name) values (v_item.brand_id, 'Prompts')
        returning id into v_same;
      end if;
      v_row := v_row || pg_catalog.jsonb_build_object('prompt_set_id', v_same);
    end if;
    if v_row ->> 'topic_id' is null and v_item.detail ->> 'lost_topic' is not null then
      v_row := v_row || pg_catalog.jsonb_build_object(
        'topic_id', v_item.detail ->> 'lost_topic',
        'category', (select t.name from public.topics t
                     where t.id = (v_item.detail ->> 'lost_topic')::uuid));
    end if;
    if v_row ->> 'topic_id' is not null and not exists (
      select 1 from public.topics t
      where t.id = (v_row ->> 'topic_id')::uuid and t.brand_id = v_item.brand_id
    ) then
      v_lost_topic := true;
      v_row := v_row || '{"topic_id": null, "category": null}'::jsonb;
    end if;
    -- The workspace may allow fewer runs a day than when it was deleted.
    if (v_row ->> 'daily_runs')::integer > 1 then
      v_row := v_row || pg_catalog.jsonb_build_object('daily_runs', least(
        (v_row ->> 'daily_runs')::integer,
        (select greatest(1, coalesce(o.max_daily_runs, 1)) from public.organizations o
         join public.brands b on b.organization_id = o.id where b.id = v_item.brand_id)));
    end if;
    if p_wait and (v_row ->> 'is_active')::boolean then
      v_waiting := true;
      v_row := v_row || pg_catalog.jsonb_build_object('is_active', false, 'waiting_since', now());
    end if;
  elsif v_item.kind = 'content' then
    v_row := v_row || pg_catalog.jsonb_build_object('prompt_ids', coalesce((
      select pg_catalog.jsonb_agg(i.id) from pg_catalog.jsonb_array_elements_text(v_row -> 'prompt_ids') i(id)
      where exists (
        select 1 from public.prompts p join public.prompt_sets s on s.id = p.prompt_set_id
        where p.id = i.id::uuid and s.brand_id = v_item.brand_id)), '[]'::jsonb));
    -- A newer draft does the same task's work: this one comes back without it.
    if v_row ->> 'action_id' is not null and v_row ->> 'archived_at' is null and exists (
      select 1 from public.content_drafts d
      where d.action_id = (v_row ->> 'action_id')::uuid and d.archived_at is null
        and d.method = v_row ->> 'method'
        and coalesce(d.source_url, '') = coalesce(v_row ->> 'source_url', '')
    ) then
      v_row := v_row || '{"action_id": null}'::jsonb;
    end if;
  else
    -- A topic of that name was made meanwhile: its prompts go under that one.
    select t.id into v_same from public.topics t
    where t.brand_id = v_item.brand_id and lower(t.name) = lower(v_item.title)
    order by t.created_at limit 1;
    v_target := coalesce(v_same, v_target);
  end if;

  if v_target = v_item.item_id then
    if public.trash_insert(public.trash_table(v_item.kind), pg_catalog.jsonb_build_array(v_row)) = 0 then
      raise exception 'the item could not be put back' using errcode = '23514';
    end if;
    -- Parents first, and at one level a table another one there points at.
    for r in
      select t.table_name, t.rows
      from public.trash_rows t
      where t.trash_id = p_trash and t.part = 'row' and t.level > 0
        and pg_catalog.to_regclass(t.table_name) is not null
      order by t.level, exists (
        select 1 from pg_catalog.pg_constraint k
        join (select distinct o.table_name, o.level from public.trash_rows o
              where o.trash_id = p_trash and o.part = 'row') o
          on o.level = t.level and pg_catalog.to_regclass(o.table_name) = k.confrelid
        where k.contype = 'f' and k.confrelid <> k.conrelid
          and k.conrelid = pg_catalog.to_regclass(t.table_name)
      ), t.id
    loop
      perform public.trash_insert(r.table_name::regclass, r.rows);
    end loop;
  end if;

  -- What pointed at it points at it again, unless it points elsewhere by now.
  for r in
    select t.table_name, t.column_name, t.rows, t.level
    from public.trash_rows t
    join pg_catalog.pg_attribute a on a.attrelid = pg_catalog.to_regclass(t.table_name)
      and a.attname = t.column_name and not a.attisdropped
    where t.trash_id = p_trash and t.part = 'link'
      and (v_target = v_item.item_id or t.level = 1)
    order by t.level, t.id
  loop
    begin
      if r.column_name = 'category' then
        update public.prompts p
        set category = (select t.name from public.topics t where t.id = v_target)
        from pg_catalog.jsonb_to_recordset(r.rows) as l(id uuid, ref text)
        where p.id = l.id and p.category is null
          and (p.topic_id is null or p.topic_id = v_target);
      else
        execute format(
          'update %s t set %I = case when l.ref = $2 then $3 else l.ref end
           from pg_catalog.jsonb_to_recordset($1) as l(id uuid, ref uuid)
           where t.id = l.id and t.%I is null',
          r.table_name, r.column_name, r.column_name
        ) using r.rows, v_item.item_id, v_target;
      end if;
    exception when foreign_key_violation or check_violation or insufficient_privilege or raise_exception then
      -- A link is a convenience: one a table's own rule refuses is left off.
      raise warning 'trash_restore: %.% was not linked again (%)', r.table_name, r.column_name, sqlerrm;
    end;
  end loop;

  perform pg_catalog.set_config('ansvisor.trash_restore', '', true);

  if v_item.kind = 'prompt' then
    -- The daily roll-ups count its answers again, as they stopped to when it
    -- was deleted (prompts_queue_insights_rollup_rebuild).
    select min(p.created_at)::date - 1, max(p.created_at)::date + 1 into v_from, v_to
    from public.prompt_results p where p.prompt_id = v_target;
    if v_from is not null then
      insert into public.insights_rollup_rebuilds as q (brand_id, day_from, day_to)
      values (v_item.brand_id, v_from, v_to)
      on conflict (brand_id) do update
        set day_from = least(q.day_from, excluded.day_from),
            day_to = greatest(q.day_to, excluded.day_to),
            requested_at = now();
      insert into public.citation_rollup_rebuilds (brand_id) values (v_item.brand_id)
      on conflict (brand_id) do update set requested_at = now();
    end if;
  end if;

  delete from public.trash_items t where t.id = p_trash;
  return pg_catalog.jsonb_build_object(
    'kind', v_item.kind, 'brand_id', v_item.brand_id, 'item_id', v_target,
    'waiting', v_waiting, 'lost_topic', v_lost_topic);
end;
$$;

revoke all on function public.trash_restore(uuid, boolean) from public, anon;
grant execute on function public.trash_restore(uuid, boolean) to authenticated, service_role;

-- The daily clean-up: up to p_limit expired things for good, the oldest
-- first. The server calls it again while it answers p_limit.
create or replace function public.trash_purge(p_limit integer default 20)
returns integer
language sql
security definer
set search_path to ''
as $$
  with gone as (
    delete from public.trash_items t
    where t.id in (
      select o.id from public.trash_items o
      where o.expires_at <= now()
      order by o.expires_at
      limit greatest(1, least(p_limit, 200))
      for update skip locked
    )
    returning 1
  )
  select count(*)::integer from gone;
$$;

revoke all on function public.trash_purge(integer) from public, anon, authenticated;
grant execute on function public.trash_purge(integer) to service_role;

-- A restored draft keeps its author's confirmation and its hand-off as they
-- were: the triggers below stamp only what a person writes. Only
-- trash_restore, as the tables' owner, can say so.
create or replace function public.restoring_from_trash()
returns boolean
language sql
stable
set search_path to ''
as $$
  select coalesce(pg_catalog.current_setting('ansvisor.trash_restore', true), '') = 'on'
    and (select r.rolbypassrls from pg_catalog.pg_roles r where r.rolname = current_user);
$$;

revoke all on function public.restoring_from_trash() from public;
grant execute on function public.restoring_from_trash() to anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.content_draft_author()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  if public.restoring_from_trash() then
    return new;
  end if;
  if tg_op = 'INSERT' and new.author_id is null then
    select d.author_id into new.author_id
    from public.content_author_defaults d
    where d.brand_id = new.brand_id;
  end if;
  if new.author_id is not null
     and (tg_op = 'INSERT' or new.author_id is distinct from old.author_id)
     and not exists (
       select 1
       from public.content_authors a
       join public.brands b on b.organization_id = a.organization_id
       where a.id = new.author_id and b.id = new.brand_id
     )
  then
    raise exception 'content draft author is not one of the brand''s organization'
      using errcode = '23514';
  end if;
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.content_drafts_author_confirmed()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  if public.restoring_from_trash() then
    return new;
  end if;
  if new.author_real_at is distinct from old.author_real_at then
    if new.author_real_at is null then
      -- Unticked: the profile's word goes with the author's.
      new.author_real_by := null;
      new.author_profile_at := null;
      new.author_profile_by := null;
      return new;
    end if;
    new.author_real_at := now();
    new.author_real_by := auth.uid();
  elsif new.author_real_by is distinct from old.author_real_by
    and (tg_op = 'INSERT'
         or not (select rolbypassrls from pg_catalog.pg_roles where rolname = current_user)) then
    new.author_real_by := old.author_real_by;
  end if;
  if new.author_profile_at is distinct from old.author_profile_at then
    if new.author_profile_at is null then
      new.author_profile_by := null;
    else
      new.author_profile_at := now();
      new.author_profile_by := auth.uid();
    end if;
  elsif new.author_profile_by is distinct from old.author_profile_by
    and (tg_op = 'INSERT'
         or not (select rolbypassrls from pg_catalog.pg_roles where rolname = current_user)) then
    new.author_profile_by := old.author_profile_by;
  end if;
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.content_draft_quality_handoff()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  if public.restoring_from_trash() then
    return new;
  end if;
  if tg_op = 'INSERT' then
    select b.content_quality_handoff into new.quality_handoff
    from public.brands b
    where b.id = new.brand_id;
    new.quality_handoff := coalesce(new.quality_handoff, false);
  elsif new.quality_handoff is distinct from old.quality_handoff
    and not (select rolbypassrls from pg_catalog.pg_roles where rolname = current_user)
  then
    new.quality_handoff := old.quality_handoff;
  end if;
  return new;
end;
$function$;

