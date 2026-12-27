-- ============================================================================
-- 00738: Sanity for Send to CMS (#2160)
-- ============================================================================
-- After Strapi (00730), a brand connects its Sanity project: a page goes there
-- as a draft document of the type the brand picks, its fields mapped. Nothing
-- is published: the person publishes it in Sanity. Schema only: nothing to
-- backfill.
--
--   * brand_cms_connections takes provider 'sanity'. A Sanity connection keeps
--     the project's id (`site_id`), the dataset (`account`), both as shown
--     (`site_name`), the document type pages go to (`collection_id`,
--     `collection_name`), and in `field_map` the fields each part of a page
--     goes to and the page's live address pattern.
--   * The API token is kept in brand_cms_credentials, sealed as WordPress's
--     sign-in is (00294); the table itself doesn't change.
--   * content_draft_deliveries.target takes 'sanity'. `target_collection`
--     keeps the project, the dataset and the type, and external_id the
--     document's id without its `drafts.` prefix, so the page's next send
--     updates that document's draft.
--   * reserve_content_deliveries: as 00730, a page already queued for the
--     same CMS (Sanity among them) isn't sent there again meanwhile.
--   * Directus ('directus', 00736) and Payload ('payload_cms', 00737) come
--     just before: every list below holds them too, so none is dropped.

set lock_timeout = '3s';

alter table public.brand_cms_connections
  drop constraint if exists brand_cms_connections_provider_check,
  add constraint brand_cms_connections_provider_check
    check (provider in ('webflow', 'wordpress', 'framer', 'wix', 'github', 'ghost', 'contentful', 'strapi', 'directus', 'payload_cms', 'sanity'));

alter table public.brand_cms_connections
  drop constraint if exists brand_cms_connections_provider_fields,
  add constraint brand_cms_connections_provider_fields check (
    case provider
      when 'webflow' then composio_account_id is not null and composio_entity_id is not null
      when 'wordpress' then site_url is not null and account is not null
      when 'framer' then site_id is not null
      when 'wix' then site_id is not null and account is not null
      when 'github' then site_url is not null and site_name is not null and account is not null
      when 'ghost' then site_url is not null
      when 'contentful' then site_id is not null
      when 'strapi' then site_url is not null and site_id is not null
      when 'directus' then site_url is not null and site_id is not null
      when 'payload_cms' then site_url is not null and site_id is not null and account is not null
      when 'sanity' then site_id is not null and account is not null
      else false
    end
  );

comment on table public.brand_cms_credentials is
  'Send to CMS (#1331, 00294, 00295, 00372, 00695, 00698, 00699, 00730, 00736, 00737, 00738): a CMS connection''s sign-in (WordPress: the user and the Application Password; Framer: the project''s API key; Wix: the site owner''s API key; GitHub: a fine-grained access token limited to one repository; Ghost: an Admin API key; Contentful: a personal access token; Strapi: an API token; Directus: a static access token; Payload: a user''s API key; Sanity: an API token), encrypted by the API (AES-256-GCM, bound to the connection id). Service role only; removed with its connection.';

alter table public.content_draft_deliveries
  drop constraint if exists content_draft_deliveries_target_check,
  add constraint content_draft_deliveries_target_check
    check (target in ('webhook', 'webflow', 'wordpress', 'framer', 'wix', 'hubspot', 'github', 'ghost', 'contentful', 'strapi', 'directus', 'payload_cms', 'sanity'));

comment on column public.content_draft_deliveries.target is
  'Where the page was sent (00284, 00294, 00295, 00372, 00522, 00695, 00698, 00699, 00730, 00736, 00737, 00738): the brand''s webhook, its Webflow collection, its WordPress site, its Framer collection, its Wix site''s Blog, its HubSpot blog, its GitHub repository, its Ghost site, its Contentful space, its Strapi collection type, its Directus collection, its Payload collection or its Sanity dataset.';
comment on column public.content_draft_deliveries.target_collection is
  'The Webflow or Framer collection (00284, 00295), the WordPress or Ghost site''s address (00294, 00698), the Wix site''s id (00372), the HubSpot blog''s id (00522), the GitHub repository''s full name (00695), the Contentful space and environment (00699), the Strapi collection type''s (00730), the Directus collection''s (00736) or the Payload collection''s (00737) API address, or the Sanity project, dataset and document type (00738) the page''s item, post, entry, document or pull request was written to; its id (a GitHub pull request''s number) is external_id.';

-- ----------------------------------------------------------------------------
-- As 00730, with Sanity among the CMSs a page isn't sent to twice at once.
-- ----------------------------------------------------------------------------
create or replace function public.reserve_content_deliveries(
  p_organization_id uuid,
  p_brand_id uuid,
  p_sent_by uuid,
  p_batch_id uuid,
  p_items jsonb,
  p_limit integer,
  p_target text default 'webhook'
)
returns setof public.content_draft_deliveries
language plpgsql
security definer
set search_path = public
as $$
declare
  used integer;
  room integer;
begin
  perform pg_advisory_xact_lock(hashtext('content_deliveries:' || p_organization_id::text));

  -- sent_at stays empty: it was never sent, and its time stays its own.
  update public.content_draft_deliveries
  set status = 'failed', error = 'Not sent: interrupted'
  where organization_id = p_organization_id
    and status = 'queued'
    and created_at < now() - interval '30 minutes';

  select count(*) into used
  from public.content_draft_deliveries
  where organization_id = p_organization_id
    and created_at > now() - interval '24 hours';

  room := greatest(0, p_limit - used);
  if room = 0 or jsonb_typeof(p_items) <> 'array' then
    return;
  end if;

  -- Under the lock, so two sends of one page can't both pass: both would
  -- make an item (Webflow refuses the second on its slug), a post or a pull request.
  if p_target in ('webflow', 'wordpress', 'framer', 'wix', 'hubspot', 'github', 'ghost', 'contentful', 'strapi', 'directus', 'payload_cms', 'sanity') and exists (
    select 1
    from public.content_draft_deliveries d
    join jsonb_array_elements(p_items) as items(item)
      on d.draft_id = (item ->> 'draft_id')::uuid
    where d.organization_id = p_organization_id
      and d.target = p_target
      and d.status = 'queued'
  ) then
    raise exception 'delivery_in_progress' using errcode = 'P0001';
  end if;

  return query
  insert into public.content_draft_deliveries
    (organization_id, brand_id, draft_id, sent_by, batch_id, title, slug, target)
  select p_organization_id, p_brand_id, (item ->> 'draft_id')::uuid, p_sent_by, p_batch_id,
         left(item ->> 'title', 300), nullif(left(item ->> 'slug', 200), ''),
         coalesce(p_target, 'webhook')
  from jsonb_array_elements(p_items) with ordinality as items(item, position)
  order by position
  limit room
  returning *;
end;
$$;

revoke all on function public.reserve_content_deliveries(uuid, uuid, uuid, uuid, jsonb, integer, text)
  from public, anon, authenticated;
grant execute on function public.reserve_content_deliveries(uuid, uuid, uuid, uuid, jsonb, integer, text)
  to service_role;

reset lock_timeout;

notify pgrst, 'reload schema';
