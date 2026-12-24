-- ============================================================================
-- 00577: A brand's shopping cards matched again
-- ============================================================================
-- A shopping card's brand (matched_brand_id, matched_brand_role: own,
-- competitor or other) was decided once, when the card was stored, with the
-- brand's names, domains and competitors of that moment. A brand renamed
-- ("Lacoste (Eren)" → "Lacoste"), given other names (00575) or another domain
-- kept its old matches, and the Shelf said "You're not on this shelf" beside
-- the brand's own product.
--
-- The API now matches a brand's stored cards again after such a change
-- (server/src/lib/shopping-card-rematch.js), a page at a time, and writes the
-- matches that changed through this function. Function only: nothing is
-- backfilled here; the API and server/src/scripts/rematch-shopping-cards.js
-- do it, chunked, per brand.
--
-- set_shopping_card_brand_matches(p_brand_id, p_matches): p_matches is
-- [{"id", "matched_brand_id", "role"}]. Only the brand's own cards change, and
-- only those whose match changed; returns how many did. A match must name the
-- brand itself (own), one of its competitors (competitor) or nothing (other):
-- any other entry is skipped. A card no longer the brand's own loses its
-- catalog product (00360), which only the brand's own cards have.

create or replace function public.set_shopping_card_brand_matches(p_brand_id uuid, p_matches jsonb)
returns integer
language sql
security definer
set search_path = public
as $$
  with m as (
    select
      (e->>'id')::uuid as id,
      nullif(e->>'matched_brand_id', '')::uuid as matched_id,
      e->>'role' as role
    from jsonb_array_elements(coalesce(p_matches, '[]'::jsonb)) as e
  ),
  valid as (
    select m.*
    from m
    where (m.role = 'own' and m.matched_id = p_brand_id)
       or (m.role = 'other' and m.matched_id is null)
       or (
         m.role = 'competitor'
         and exists (
           select 1 from public.competitors k
           where k.id = m.matched_id and k.brand_id = p_brand_id
         )
       )
  ),
  changed as (
    update public.prompt_result_shopping_cards c
    set matched_brand_id = v.matched_id,
        matched_brand_role = v.role,
        catalog_product_id = case when v.role = 'own' then c.catalog_product_id else null end,
        catalog_match = case when v.role = 'own' then c.catalog_match else null end
    from valid v
    where c.id = v.id
      and c.brand_id = p_brand_id
      and (
        c.matched_brand_id is distinct from v.matched_id
        or c.matched_brand_role is distinct from v.role
      )
    returning 1
  )
  select count(*)::integer from changed;
$$;

revoke all on function public.set_shopping_card_brand_matches(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.set_shopping_card_brand_matches(uuid, jsonb) to service_role;

notify pgrst, 'reload schema';
