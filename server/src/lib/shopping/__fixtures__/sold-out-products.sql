-- Products whose title starts with YES must be listed, the others not.
insert into brands(id) values ('00000000-0000-0000-0000-00000000000d');
insert into catalog_sources(id, brand_id, last_synced_at, last_status) values
  ('aaaaaaaa-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000d', now() - interval '9 days', 'ok'),
  ('aaaaaaaa-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000d', now(), 'ok');
-- Two failed reads in a row: the stock is still the last full read's.
update catalog_sources set last_synced_at = now(), last_status = 'failed' where id = 'aaaaaaaa-0000-0000-0000-000000000001';
update catalog_sources set last_synced_at = now(), last_status = 'failed' where id = 'aaaaaaaa-0000-0000-0000-000000000001';
insert into prompts select ('40000000-0000-0000-0000-00000000000' || n)::uuid, 'Q' || n from generate_series(1, 4) n;

-- A product with one variant per stock value, which has had it for p_since.
create function item(n int, t text, stock text[], p_since interval default '30 days', cats text[] default '{}', src int default 2)
returns void language sql as $$
  insert into catalog_products(id, brand_id, source, external_id, title, url, content_hash)
  values (pid(n), '00000000-0000-0000-0000-00000000000d', 'src_aaaaaaaa00000000000000000000000' || src, n::text, t, 'https://s.example/' || n, repeat('a', 40));
  insert into catalog_variants(brand_id, product_id, source, external_id, price, currency, availability, content_hash, updated_at, stock_changed_at)
  select '00000000-0000-0000-0000-00000000000d', pid(n), 'src_x1', n || '-' || i, 10, 'TRY', nullif(a, '-'), repeat('a', 40), now(), now() - p_since
  from unnest(stock) with ordinality u(a, i);
  insert into catalog_categories(brand_id, name)
  select '00000000-0000-0000-0000-00000000000d', c from unnest(cats) c on conflict do nothing;
  insert into catalog_product_categories
  select '00000000-0000-0000-0000-00000000000d', pid(n), k.id from catalog_categories k where k.name = any (cats);
$$;
-- An answer `d` days ago showing the product, for question `q`.
create function shown(n int, d numeric, q int default 1, plat text default 'chatgpt-shopping', match text default 'url') returns void language sql as $$
  with r as (
    insert into prompt_results values (gen_random_uuid(), ('40000000-0000-0000-0000-00000000000' || q)::uuid, '00000000-0000-0000-0000-00000000000d')
    returning id)
  insert into prompt_result_shopping_cards(prompt_result_id, brand_id, catalog_product_id, catalog_match, platform, region, created_at)
  select id, '00000000-0000-0000-0000-00000000000d', pid(n), match, plat, 'TR', now() - d * interval '1 day' from r;
$$;

do $$ begin
  perform item(41, 'YES gone all along', '{Out of Stock,sold-out}', '30 days', '{Coats,Down}');
  perform shown(41, 0.1), shown(41, 1.1), shown(41, 2.1, 2), shown(41, 2.1, 3);
  perform item(42, 'no: one size left', '{out of stock,in stock}', '30 days', '{Coats}'), shown(42, 0.1);
  perform item(43, 'no: pre-order', '{out_of_stock,preorder}'), shown(43, 0.1);
  perform item(44, 'no: backorder', '{BACKORDER}'), shown(44, 0.1);
  perform item(45, 'no: a size with no stock given', '{-,out_of_stock}'), shown(45, 0.1);
  perform item(46, 'no: not shown', '{out_of_stock}');
  perform item(47, 'no: shown long ago', '{out_of_stock}'), shown(47, 9);
  perform item(48, 'YES old stock, no category', '{OUT_OF_STOCK}', '30 days', '{}', 1), shown(48, 0.1);
  perform item(49, 'no: down in stock', '{in_stock}', '30 days', '{Coats,Down}');
  perform item(50, 'no: coat in stock', '{in_stock}', '30 days', '{Coats}');
  -- Seven days of answers, sold out in the last read.
  perform item(51, 'no: bestseller sold out last night', '{in_stock}');
  perform shown(51, i + 0.01) from generate_series(0, 6) i;
  update catalog_variants set availability = 'out_of_stock' where product_id = pid(51);
  -- The same, and one answer since.
  perform item(52, 'YES bestseller, one answer since', '{in_stock}');
  perform shown(52, i + 0.01) from generate_series(0, 6) i;
  update catalog_variants set availability = 'out_of_stock' where product_id = pid(52);
  perform shown(52, 0, 4);
  -- Sold out for two and a half days, then only its price changed.
  perform item(53, 'YES since two and a half days', '{sold out}', '60 hours');
  perform shown(53, i + 0.1) from generate_series(0, 6) i;
  update catalog_variants set price = 12, availability = 'out of stock' where product_id = pid(53);
  -- Its last size in stock left the catalog a day and a half ago.
  perform item(54, 'YES since its last size left', '{out_of_stock,in_stock}');
  perform shown(54, i + 0.1) from generate_series(0, 6) i;
  update catalog_variants set removed_at = now() - interval '36 hours' where external_id = '54-2';
  perform item(55, 'YES eight dates of answers', '{out_of_stock}');
  perform shown(55, i) from generate_series(0, 8) i;
  perform item(56, 'no: matched by a similar title', '{out_of_stock}'), shown(56, 0.1, 1, 'chatgpt-shopping', 'title');
  perform item(57, 'YES two platforms on one day', '{out_of_stock}'), shown(57, 0), shown(57, 0, 1, 'copilot', 'gtin');
end $$;
