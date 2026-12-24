-- ============================================================================
-- 00581: Every page a brand's sitemap lists
-- ============================================================================
-- site_pages (00104) keeps 500 pages a brand, read for their title and
-- headings, and many screens count on that list. A shop's sitemap lists
-- thousands, so "your site has a similar page" and the catalog's category
-- pages missed most of them. This keeps the sitemap's addresses alone, up to
-- 5,000 a brand, written when the page inventory refreshes; nothing is read
-- from the pages themselves.
--
-- A new, empty table: it applies in seconds. Server only.

create table public.site_sitemap_urls (
  brand_id uuid not null references public.brands(id) on delete cascade,
  -- In site_pages' canonical form (site-pages.js normalizePageUrl).
  url text not null,
  -- From the sitemap, when it gives one.
  lastmod timestamptz,
  updated_at timestamptz not null default now(),
  primary key (brand_id, url)
);

comment on table public.site_sitemap_urls is
  'Page inventory (00581): every page address a brand''s sitemap lists, up to 5,000, written with site_pages. Server only.';

alter table public.site_sitemap_urls enable row level security;

revoke all on table public.site_sitemap_urls from public, anon, authenticated;
grant all on table public.site_sitemap_urls to service_role;
-- No grant and no policy for a session (anon, authenticated): it reads no row.

notify pgrst, 'reload schema';
