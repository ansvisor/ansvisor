-- Products whose title starts with YES must be listed, the others not.
insert into brands(id,region) values ('00000000-0000-0000-0000-00000000000a','US'),('00000000-0000-0000-0000-00000000000b','DE'),('00000000-0000-0000-0000-00000000000c','TR');
create function pid(n int) returns uuid language sql as $$select ('60000000-0000-0000-0000-'||lpad(n::text,12,'0'))::uuid$$;
create function prod(b text,n int,t text,price numeric,sale numeric,cur text,tc text[] default null,ago interval default '30 days') returns void language sql as $$
insert into catalog_products(id,brand_id,source,external_id,title,url,content_hash) values(pid(n),('00000000-0000-0000-0000-00000000000'||b)::uuid,'feed',n::text,t,'https://s.example/'||n,repeat('a',40)) on conflict do nothing;
insert into catalog_variants(brand_id,product_id,source,external_id,price,sale_price,currency,target_countries,content_hash,updated_at) values(('00000000-0000-0000-0000-00000000000'||b)::uuid,pid(n),'feed',gen_random_uuid()::text,price,sale,cur,tc,repeat('a',40),now()-ago)$$;
create function card(b text,n int,amt numeric,cur text,reg text,d numeric default 0.01,kind text default 'own',plat text default 'chatgpt-shopping',match text default 'url') returns void language sql as $$
insert into prompt_result_shopping_cards(prompt_result_id,brand_id,price_amount,price_currency,merchant_kind,catalog_product_id,catalog_match,platform,region,created_at) values(gen_random_uuid(),('00000000-0000-0000-0000-00000000000'||b)::uuid,amt,cur,kind,pid(n),match,plat,reg,now()-d*interval '1 day')$$;
do $$ begin
perform prod('a',1,'YES us 1299/1099',1099,null,'USD'),card('a',1,1299,'USD','US-CA');
perform prod('a',2,'no: bare dollar in Canada',99,null,'USD'),card('a',2,135,'USD','CA');
perform prod('a',3,'no: CAD card, USD catalog',99,null,'USD'),card('a',3,135,'CAD','CA');
perform prod('a',4,'no: regular price beside a sale',100,80,'USD'),card('a',4,100,'USD','US');
perform prod('a',5,'YES: neither price',100,80,'USD'),card('a',5,120,'USD','US');
perform prod('a',6,'YES: no location is US',100,null,'USD'),card('a',6,120,'USD',null);
perform prod('a',7,'no: reseller',100,null,'USD'),card('a',7,120,'USD','US',0.01,'reseller');
perform prod('a',8,'YES uk target, GB card',100,null,'GBP','{uk}'),card('a',8,120,'GBP','GB');
perform prod('a',9,'YES gb lower case, UK card',100,null,'GBP','{ gb }'),card('a',9,120,'GBP','UK');
perform prod('a',10,'YES GBP named country, US brand',100,null,'GBP'),card('a',10,120,'GBP','GB');
perform prod('a',11,'no: euro without countries, US brand',100,null,'EUR'),card('a',11,120,'EUR','FR');
perform prod('a',12,'YES 8 dates of cards',100,null,'USD');
for i in 0..8 loop perform card('a',12,120,'USD','US',i); end loop;
perform prod('a',13,'no: showed a variant that left',100,null,'USD'),prod('a',13,'x',120,null,'USD'),card('a',13,120,'USD','US',1);
update catalog_variants set removed_at=now() where product_id=pid(13) and price=120;
perform prod('a',14,'no: 0.5 pct',100,null,'USD'),card('a',14,100.5,'USD','US');
perform prod('a',15,'no: price changed since',100,null,'USD'),card('a',15,80,'USD','US',1);
update catalog_variants set price=110 where product_id=pid(15);
perform prod('a',16,'no: matched by a similar title',100,null,'USD'),card('a',16,120,'USD','US',0.01,'own','chatgpt-shopping','title');
perform prod('a',17,'YES by its GTIN',100,null,'USD'),card('a',17,120,'USD','US',0.01,'own','chatgpt-shopping','gtin');
-- ChatGPT was wrong on three days and is right now; Copilot is wrong today.
perform prod('a',18,'YES one platform still wrong',100,null,'USD'),card('a',18,100,'USD','US',0.01);
for i in 1..3 loop perform card('a',18,120,'USD','US',i); end loop;
perform card('a',18,120,'USD','US',0.01,'own','copilot');
-- The same, in two countries of one platform.
perform prod('a',19,'YES one country still wrong',100,null,'USD','{US,PR}'),card('a',19,100,'USD','US',0.01);
for i in 1..3 loop perform card('a',19,120,'USD','US',i); end loop;
perform card('a',19,120,'USD','PR',0.01);
-- Wrong on one platform one day and on another the next, both still.
perform prod('a',20,'YES two platforms still wrong',100,null,'USD'),card('a',20,120,'USD','US',1),card('a',20,120,'USD','US',0,'own','copilot');
perform prod('b',21,'no: other price in France',99,null,'EUR'),card('b',21,109,'EUR','FR'),card('b',21,99,'EUR','DE');
perform prod('b',22,'YES home',99,null,'EUR'),card('b',22,109,'EUR','DE-BY');
perform prod('b',23,'YES France is a target',99,null,'EUR','{de,fr}'),card('b',23,109,'EUR','FR');
perform prod('c',31,'YES lira',1099,null,'TRY'),card('c',31,1299,'TRY','TR');
end $$;
