-- ============================================================================
-- 00579: Source signals only for sites a brand can earn a place on
-- ============================================================================
-- The citation-source signals (third_party_presence_gap,
-- competitor_cited_source, competitor_winning_source,
-- authority_citation_gap, third_party_citation_gap) treated every cited site
-- as one to "earn a place on". Many are a business's own site: a brand's
-- store (dockers.com.tr), a retailer (decathlon.com.tr) or a marketplace
-- (trendyol.com). Being named there is a commercial deal, not content or
-- SEO work, so no signal or action should ask for it.
--
-- What role a site plays is read by the model once, from its address only,
-- and kept for every workspace for 90 days (unknown: a day), as
-- content_source_classes (00264) keeps a site's kind for the editor: what
-- a public website is isn't any workspace's own data. Server-only.

create table if not exists public.source_site_roles (
  -- A site as the citations name it: lower case, without "www.", a public
  -- DNS name only (as content_source_classes.host).
  host text primary key
    check (
      char_length(host) between 1 and 253
      and host ~ '^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,61}[a-z0-9]$'
      and host !~ '^www\.'
    ),
  -- commerce: a business's own site that sells (a brand's site or store, a
  -- retailer, a marketplace); publication: news, magazines, blogs; community:
  -- forums and Q&A; social: social networks and video; review: review and
  -- comparison sites; reference: encyclopedias, directories, institutions;
  -- unknown: the model doesn't know the site (asked again after a day).
  role text not null
    check (role in ('commerce', 'publication', 'community', 'social', 'review', 'reference', 'unknown')),
  model text check (model is null or char_length(model) <= 100),
  classified_at timestamptz not null default now()
);

alter table public.source_site_roles enable row level security;
revoke all on table public.source_site_roles from anon, authenticated;
grant all on table public.source_site_roles to service_role;

comment on table public.source_site_roles is
  'Source signals (00579): the role a cited site plays (commerce, publication, community, social, review, reference; unknown when the model doesn''t know it), read by the model from the address alone. Commerce and unknown sites raise no source signal. Kept 90 days (unknown, a day), shared by every workspace; server-only.';

notify pgrst, 'reload schema';
