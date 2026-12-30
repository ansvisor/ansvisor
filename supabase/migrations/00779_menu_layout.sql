-- ============================================================================
-- 00779: how a person arranged their own left menu
-- ============================================================================
-- profiles.menu_layout: the rows a person moved and hid in the left menu,
--   { "order": { "<group>": ["<row>", …] }, "hidden": ["<row>", …] }
-- null until they change something, and the menu's own order applies. Per
-- person, never per workspace or brand, so every device shows the same menu.
-- Theirs to set, on their own row ("profiles: own row update", 00001):
-- 00228's guard keeps role, organization and menu access with the server and
-- leaves this column to the person. It never widens what they see: menu
-- access (00374) decides that first, and a hidden page still opens by link.
--
-- Schema only: one nullable column on a small table, no backfill. The check
-- only keeps a stray value out; which rows exist is the web app's list
-- (web/src/lib/menu-layout.ts), so a new row needs no migration.

alter table public.profiles
  add column if not exists menu_layout jsonb
    constraint profiles_menu_layout_format check (
      menu_layout is null
      or (jsonb_typeof(menu_layout) = 'object' and octet_length(menu_layout::text) <= 8192)
    );

comment on column public.profiles.menu_layout is
  'How the person arranged their own left menu: rows moved and hidden (web/src/lib/menu-layout.ts); null = the menu as it comes.';
