-- For shopping_best_sellers (00806). Products whose title starts with YES must
-- be listed, the others not. Tables this rule alone reads, cut to what it uses.
alter table brands add column ga_currency text;
alter table prompts add column prompt_set_id uuid, add column is_active boolean default true, add column source_data jsonb;
alter table catalog_sources add column kind text, add column last_orders_synced_at timestamptz;
create table prompt_sets(id uuid primary key, brand_id uuid);
create table catalog_images(id uuid primary key default gen_random_uuid(), brand_id uuid, product_id uuid, url text, position int default 0);
create table catalog_orders(id uuid primary key default gen_random_uuid(), brand_id uuid, source text, placed_at timestamptz, status text default '', currency text);
create table catalog_order_items(id uuid primary key default gen_random_uuid(), order_id uuid, external_product_id text, external_variation_id text, quantity int, revenue numeric);
create table ga_item_stats(brand_id uuid, date date, item_id text default '', item_name text default '', items_purchased int, item_revenue double precision default 0);
create table catalog_item_matches(brand_id uuid, item_id text, item_name text, product_id uuid);
create table mentions_prompt_daily(brand_id uuid, day date, prompt_id uuid, answer_count int);

create function bs_brand(b text) returns uuid language sql immutable as $$select ('00000000-0000-0000-0000-00000000000' || b)::uuid$$;
create function bs_id(n int) returns uuid language sql immutable as $$select ('50000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid$$;
create function bs_src(b text, kind text) returns text language sql stable as $$
  select 'src_' || replace(s.id::text, '-', '') from catalog_sources s where s.brand_id = bs_brand(b) and s.kind = bs_src.kind$$;
-- A product of brand `b`, with one variant (its id: v<n>, its SKU: sku-<n>) per stock value.
create function bs_product(b text, kind text, n int, t text, stock text[] default '{in stock}', gtin text default null, gone boolean default false)
returns void language sql as $$
  insert into catalog_products(id, brand_id, source, external_id, title, content_hash, removed_at)
  values (bs_id(n), bs_brand(b), bs_src(b, kind), n::text, t, repeat('a', 40), case when gone then now() end);
  insert into catalog_variants(brand_id, product_id, source, external_id, sku, gtin, url, availability, content_hash)
  select bs_brand(b), bs_id(n), bs_src(b, kind), 'v' || n || case when i > 1 then '-' || i else '' end,
    'sku-' || n, bs_product.gtin, 'https://s.example/' || n, a, repeat('a', 40)
  from unnest(stock) with ordinality u(a, i);
$$;
create function bs_order(b text, kind text, item text, variation text, units int, amount numeric, cur text default 'TRY', status text default 'completed', ago numeric default 1)
returns void language sql as $$
  with o as (
    insert into catalog_orders(brand_id, source, placed_at, status, currency)
    values (bs_brand(b), bs_src(b, kind), now() - ago * interval '1 day', bs_order.status, cur) returning id)
  insert into catalog_order_items(order_id, external_product_id, external_variation_id, quantity, revenue)
  select id, item, variation, units, amount from o;
$$;
create function bs_ga(b text, n int, item text, units int, amount float default 0, ago int default 1) returns void language sql as $$
  insert into ga_item_stats values (bs_brand(b), (now() at time zone 'utc')::date - ago, item, item, units, amount);
  insert into catalog_item_matches select bs_brand(b), item, item, bs_id(n) where n is not null;
$$;
create function bs_card(b text, n int, ago numeric) returns void language sql as $$
  insert into prompt_result_shopping_cards(prompt_result_id, brand_id, catalog_product_id, platform, created_at)
  values (gen_random_uuid(), bs_brand(b), bs_id(n), 'copilot', now() - ago * interval '1 day');
$$;

-- e: its own store's orders, with Analytics and a marketplace beside them.
insert into brands(id, ga_currency) values (bs_brand('e'), 'USD'), (bs_brand('f'), 'USD'), (bs_brand('1'), null), (bs_brand('2'), null);
insert into catalog_sources(brand_id, kind, last_orders_synced_at) values
  (bs_brand('e'), 'woocommerce', now()), (bs_brand('e'), 'trendyol', now()),
  -- f: a store whose first sync is still on last year's orders.
  (bs_brand('f'), 'woocommerce', now() - interval '300 days'), (bs_brand('f'), 'trendyol', now()),
  (bs_brand('1'), 'hepsiburada', now()), (bs_brand('1'), 'feed_url', null);

do $$ begin
  perform bs_product('e', 'woocommerce', 1, 'YES top', '{in stock}'), bs_order('e', 'woocommerce', '1', null, 9, 900);
  perform bs_order('e', 'woocommerce', '1', null, 1, 100), bs_order('e', 'woocommerce', '1', null, 2, 50, 'EUR');
  perform bs_product('e', 'woocommerce', 2, 'YES by its variant', '{limited availability,out of stock}'), bs_order('e', 'woocommerce', 'x2', 'v2', 8, 0);
  perform bs_product('e', 'woocommerce', 3, 'YES by its SKU', '{preorder}'), bs_order('e', 'woocommerce', 'x3', 'sku-3', 7, 70);
  perform bs_product('e', 'woocommerce', 4, 'YES shown long ago'), bs_order('e', 'woocommerce', '4', null, 6, 60), bs_card('e', 4, 31);
  perform bs_product('e', 'woocommerce', 5, 'no: shown'), bs_order('e', 'woocommerce', '5', null, 20, 200), bs_card('e', 5, 3);
  perform bs_product('e', 'woocommerce', 6, 'no: sold out', '{out of stock,sold-out}'), bs_order('e', 'woocommerce', '6', null, 19, 190);
  perform bs_product('e', 'woocommerce', 7, 'no: removed', '{in stock}', null, true), bs_order('e', 'woocommerce', '7', null, 18, 180);
  perform bs_product('e', 'woocommerce', 8, 'no: cancelled'), bs_order('e', 'woocommerce', '8', null, 17, 170, 'TRY', 'cancelled');
  perform bs_order('e', 'woocommerce', '8', null, 17, 170, 'TRY', 'checkout-draft');
  perform bs_product('e', 'woocommerce', 9, 'no: sold long ago'), bs_order('e', 'woocommerce', '9', null, 16, 160, 'TRY', 'completed', 31);
  -- One product in the store and in a feed: the feed's was on a card.
  perform bs_product('e', 'woocommerce', 10, 'no: Twin, by title!'), bs_order('e', 'woocommerce', '10', null, 5, 50);
  perform bs_product('e', 'trendyol', 11, 'No  twin by title'), bs_card('e', 11, 1);
  perform bs_product('e', 'woocommerce', 12, 'no: twin by GTIN', '{in stock}', '0123456789012'), bs_order('e', 'woocommerce', '12', null, 5, 50);
  perform bs_product('e', 'trendyol', 13, 'no: another name', '{in stock}', '123456789012'), bs_card('e', 13, 1);
  -- Sold, and not in the catalog: two products, one of them twice.
  perform bs_order('e', 'woocommerce', '900', 'a', 3, 30), bs_order('e', 'woocommerce', '900', 'b', 3, 30), bs_order('e', 'woocommerce', '901', null, 1, 1);
  -- The other two sources: never added.
  perform bs_ga('e', 1, 'top', 500, 5000), bs_product('e', 'trendyol', 14, 'no: sold on the marketplace'), bs_order('e', 'trendyol', '14', null, 400, 1);

  -- f: Analytics, as the store's orders aren't read to today.
  perform bs_product('f', 'woocommerce', 21, 'YES by Analytics'), bs_ga('f', 21, 'red mug', 4, 40.5), bs_ga('f', 21, 'blue mug', 3, 30), bs_ga('f', null, '(not set)', 2);
  perform bs_product('f', 'woocommerce', 22, 'no: an old order'), bs_order('f', 'woocommerce', '22', null, 50, 500);
  perform bs_product('f', 'trendyol', 23, 'no: also on a marketplace'), bs_order('f', 'trendyol', '23', null, 60, 600);

  -- 1: a marketplace alone, Analytics' items matching nothing.
  perform bs_product('1', 'hepsiburada', 31, 'YES on the marketplace'), bs_order('1', 'hepsiburada', 'v31', null, 4, 40, 'TRY', 'Delivered'), bs_ga('1', null, 'unknown', 90);
end $$;

insert into catalog_categories(id, brand_id, name) values (bs_id(1), bs_brand('e'), 'Kitchen > Mugs');
insert into catalog_product_categories values (bs_brand('e'), bs_id(1), bs_id(1));
insert into prompt_sets values (bs_id(1), bs_brand('e')), (bs_id(2), bs_brand('f'));
insert into prompts(id, text, prompt_set_id, is_active) values
  (bs_id(1), 'best mugs', bs_id(1), true), (bs_id(2), 'paused, answered', bs_id(1), false),
  (bs_id(3), 'paused, silent', bs_id(1), false), (bs_id(4), 'waiting for its answers', bs_id(1), true),
  (bs_id(5), 'another brand', bs_id(2), true);
insert into mentions_prompt_daily values
  (bs_brand('e'), (now() at time zone 'utc')::date - 2, bs_id(1), 3), (bs_brand('e'), (now() at time zone 'utc')::date - 3, bs_id(1), 3),
  (bs_brand('e'), (now() at time zone 'utc')::date - 9, bs_id(2), 1), (bs_brand('e'), (now() at time zone 'utc')::date - 40, bs_id(4), 1);
