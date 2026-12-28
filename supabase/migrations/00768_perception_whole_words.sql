-- 00768: What AI associates with a brand: whole words, from what it says
--
-- Perception (00161) listed broken and empty words on a Turkish brand:
--
--   * "lanları", "kinci": PostgreSQL's lower() turns the capital dotted I
--     into an i and a combining dot, which isn't a letter, so "İlanları" was
--     split after its first letter. It is read as an i now, in the answers,
--     the questions and the names alike (mention_lower).
--   * "göre", "üzerinden": words the Snowball list for Turkish leaves in.
--     They are stop words now. "geniş" or "yüksek" say nothing alone: they
--     count only in a phrase (mention_weak_word).
--   * "fiyatları modelleri": the titles of the pages Google AI Mode cites,
--     which its answers carry in their text. They are the pages' words, not
--     what AI says of the brand, and are left out (mention_prose; the same
--     reading as server/src/lib/answer-sources.js, for the mention counts).
--
-- Functions only: no table, index or data is touched. Stored days change
-- when their terms are read again, after a run or by the nightly sweep.

create or replace function public.mention_lower(p_text text)
returns text
language sql
immutable
parallel safe
set search_path to 'public', 'pg_catalog'
as $$
  select replace(lower(translate(p_text, 'İ', 'i')), U&'\0307', '');
$$;

create or replace function public.mention_weak_word(p_word text)
returns boolean
language sql
immutable
parallel safe
set search_path to 'public', 'pg_catalog'
as $$
  select p_word = any (array[
    'large', 'big', 'wide', 'small', 'high', 'low', 'full', 'current',
    'geniş', 'büyük', 'küçük', 'yüksek', 'düşük', 'yeni', 'güncel', 'uygun', 'ikinci',
    'model', 'önemli', 'güçlü', 'kapsamlı', 'temel']);
$$;

-- An answer without the sources written into it: the chips after a word
-- joiner, the closing "## Sources" list of links, and the lines above it that
-- are a listed page's title, whole or cut short, a snippet cut short, or a
-- title closing with its site's name. Any other answer is read as it is.
create or replace function public.mention_prose(p_text text)
returns text
language plpgsql
immutable
parallel safe
set search_path to 'public', 'pg_catalog'
as $$
declare
  v_text   text;
  v_head   text;
  v_list   text;
  v_titles text[];
begin
  if position(U&'\2060' in p_text) = 0 and position('# Sources' in p_text) = 0 then
    return p_text;
  end if;
  v_text := regexp_replace(p_text, U&'\2060' || '[^\n]{0,80}(?=\n|$)', '', 'g');
  -- The last "Sources" heading, with nothing but links under it.
  v_list := (regexp_match(v_text,
    '(?:^|\n)#{1,6}[ \t]+Sources[ \t]*((?:\n[ \t]*|\n[ \t]*[-*][ \t]+\[[^\n]*\]\([^\n]*\)[ \t]*)+)$'))[1];
  if v_list is null or position('](' in v_list) = 0 then
    return v_text;
  end if;
  v_head := left(v_text, length(v_text) - length(v_list));
  select coalesce(array_agg(distinct x.k), '{}') into v_titles
  from (
    select public.mention_lower(btrim(m[1])) as k
    from regexp_matches(v_list, '\n[ \t]*[-*][ \t]+\[([^\n]*)\]\(', 'g') m
  ) x
  where length(x.k) >= 8;

  return (
    select coalesce(string_agg(l.line, E'\n' order by l.n), '')
    from (
      select s.line, s.n,
             public.mention_lower(btrim(regexp_replace(s.line, '^[ \t]*(?:[-*#]+[ \t]+)?', ''))) as k
      from regexp_split_to_table(v_head, '\n') with ordinality as s(line, n)
    ) l
    where not (l.k = any (v_titles))
      and l.k !~ '(\.{3}|…)$'
      -- "Flats for sale - Acme": short, no sentence's end, a site's name last.
      and not (length(l.k) <= 140
               and l.k ~ '[^[:space:]][[:space:]]+[-–|·»][[:space:]]+[^-–|·»]{2,40}$'
               and l.k !~ '[.:;!?]$|\*\*')
  );
end;
$$;

revoke all on function public.mention_lower(text) from public, anon, authenticated;
revoke all on function public.mention_weak_word(text) from public, anon, authenticated;
revoke all on function public.mention_prose(text) from public, anon, authenticated;
grant execute on function public.mention_lower(text) to service_role;
grant execute on function public.mention_weak_word(text) to service_role;
grant execute on function public.mention_prose(text) to service_role;

create or replace function public.mention_stopword(p_word text)
returns boolean
language sql
stable
parallel safe
set search_path to 'public', 'pg_catalog'
as $$
  select p_word = any (array[
           'best', 'top', 'also', 'like', 'well', 'great', 'good', 'better', 'many', 'much',
           'more', 'most', 'other', 'others', 'one', 'two', 'three', 'first', 'second',
           'third', 'new', 'known', 'popular', 'option', 'options', 'choice', 'choices',
           'alternative', 'alternatives', 'include', 'includes', 'including', 'offer',
           'offers', 'offering', 'provide', 'provides', 'providing', 'list', 'lists',
           'brand', 'brands', 'company', 'companies', 'service', 'services', 'product',
           'products', 'platform', 'platforms', 'tool', 'tools', 'solution', 'solutions',
           'feature', 'features', 'use', 'used', 'using', 'user', 'users', 'customer',
           'customers', 'help', 'helps', 'make', 'makes', 'get', 'gets', 'often',
           'especially', 'consider', 'considered', 'overall', 'recommend', 'recommended',
           'highly', 'rated', 'review', 'reviews', 'www', 'com', 'http', 'https', 'etc',
           'whether', 'however', 'although', 'though', 'still', 'even', 'just', 'really',
           'various', 'several', 'number', 'way', 'ways', 'thing', 'things', 'look',
           'looking', 'want', 'need', 'needs', 'depending', 'depends', 'based', 'pick',
           'picks', 'stand', 'stands', 'out', 'here', 'there', 'below', 'above',
           -- Where a brand sits in a list, not what it is.
           'ahead', 'behind', 'leads', 'lead', 'leading', 'comes', 'come', 'close',
           'closely', 'rank', 'ranks', 'ranked', 'spot', 'place', 'placed', 'followed',
           'follows', 'next', 'usual',
           -- How answers talk about anything.
           'solid', 'say', 'says', 'said', 'buyer', 'buyers', 'people', 'focus', 'focuses',
           'focused', 'mention', 'mentions', 'mentioned', 'reviewer', 'reviewers', 'start',
           'starts', 'starting', 'wants', 'worth', 'available',
           -- Turkish: what its Snowball list leaves in, and how answers talk
           -- about any site there.
           'göre', 'üzerinden', 'üzerinde', 'üzerine', 'tarafından', 'olarak', 'olan',
           'olup', 'olduğu', 'olduğunu', 'olabilir', 'arasında', 'arasındaki', 'ayrıca',
           'başka', 'bazı', 'birçok', 'birkaç', 'özellikle', 'genellikle', 'genelde',
           'yaklaşık', 'itibaren', 'itibarıyla', 'kadar', 'önce', 'sonra', 'sırada',
           'şekilde', 'şeklinde', 'sayesinde', 'sahip', 'ilgili', 'doğrudan', 'bulunan',
           'bulunur', 'bulunmaktadır', 'sunan', 'sunar', 'sunuyor', 'sunmaktadır', 'yer',
           'alan', 'alır', 'alıyor', 'almaktadır', 'öne', 'çıkan', 'çıkıyor', 'gelen',
           'bilinen', 'mevcut', 'farklı', 'çeşitli', 'tüm', 'diğer', 'ilk', 'popüler',
           'seçenek', 'seçenekler', 'seçenekleri', 'site', 'siteler', 'siteleri',
           'sitesi', 'sitesinde', 'sitelerinde', 'sitelerini', 'platformu', 'platformlar',
           'platformları', 'platformlarda', 'platformlarında', 'platformlarını', 'marka',
           'markalar', 'şirket', 'şirketler', 'firma', 'firmalar', 'hizmet', 'hizmetler',
           'hizmetleri', 'ürün', 'ürünler', 'ürünleri', 'kullanıcı', 'kullanıcılar',
           'kaynak', 'kaynaklar', 'inceleyebilirsiniz', 'bulabilirsiniz',
           'bakabilirsiniz', 'edebilirsiniz', 'kullanabilirsiniz', 'ulaşabilirsiniz',
           'karşılaştırabilirsiniz', 'yapabilirsiniz', 'edilebilir', 'gösterir',
           'gösterebilir', 'değişir', 'değişebilir', 'gerekir', 'önerilir'])
      or ts_lexize('english_stem', p_word) = '{}'
      or ts_lexize('german_stem', p_word) = '{}'
      or ts_lexize('french_stem', p_word) = '{}'
      or ts_lexize('spanish_stem', p_word) = '{}'
      or ts_lexize('italian_stem', p_word) = '{}'
      or ts_lexize('portuguese_stem', p_word) = '{}'
      or ts_lexize('dutch_stem', p_word) = '{}'
      or ts_lexize('turkish_stem', p_word) = '{}'
      or ts_lexize('swedish_stem', p_word) = '{}'
      or ts_lexize('danish_stem', p_word) = '{}'
      or ts_lexize('norwegian_stem', p_word) = '{}'
      or ts_lexize('finnish_stem', p_word) = '{}'
      or ts_lexize('russian_stem', p_word) = '{}';
$$;

create or replace function public.mention_terms(p_text text, p_names text[], p_exclude text[])
returns text[]
language sql
stable
parallel safe
set search_path to 'public', 'pg_catalog'
as $$
  with clean as (
    -- ChatGPT's entity tags read as their names, links as their labels, bare
    -- URLs and markdown marks dropped.
    select regexp_replace(regexp_replace(regexp_replace(regexp_replace(public.mention_prose(coalesce(p_text, '')),
             '<Entity[^>]*?value="([^"]*)"[^>]*/>', '\1', 'g'),
             '\[([^\]]*)\]\([^)]*\)', '\1', 'g'),
             'https?://[^[:space:])>\]]+', ' ', 'g'),
             '[*_`#>]+', ' ', 'g') as t
  ),
  sentences as (
    select s.sentence, s.n
    from clean,
         regexp_split_to_table(clean.t, '[.!?]+[[:space:]]+|\n+') with ordinality as s(sentence, n)
    where exists (
      select 1 from unnest(p_names) nm
      where length(btrim(nm)) > 0
        and s.sentence ~* ('(^|[^[:alnum:]])'
             || regexp_replace(btrim(nm), '([.^$*+?()\[\]{}|\\-])', '\\\1', 'g')
             || '($|[^[:alnum:]])'))
  ),
  -- A phrase never spans a comma, a colon or a bracket.
  chunks as (
    select s.n as sn, c.chunk, c.cn
    from sentences s,
         regexp_split_to_table(s.sentence, '[,;:()"“”\[\]]+') with ordinality as c(chunk, cn)
  ),
  tokens as (
    select ch.sn, ch.cn, w.pos, btrim(w.word, '-') as word
    from chunks ch,
         regexp_split_to_table(public.mention_lower(ch.chunk), '[^[:alnum:]-]+') with ordinality as w(word, pos)
  ),
  -- Each distinct word is looked up once.
  words as (
    select word from (select distinct word from tokens) d
    where length(word) >= 3
      and word !~ '^[0-9-]+$'
      and not (word = any (coalesce(p_exclude, '{}')))
      and not public.mention_stopword(word)
  ),
  kept as (
    select t.sn, t.cn, t.pos, t.word from tokens t join words w on w.word = t.word
  )
  select coalesce(array_agg(distinct term order by term), '{}')
  from (
    -- A word that only colours another ("large") is no term alone.
    select word as term from kept where not public.mention_weak_word(word)
    union all
    select k1.word || ' ' || k2.word
    from kept k1
    join kept k2 on k2.sn = k1.sn and k2.cn = k1.cn and k2.pos = k1.pos + 1
    where not (public.mention_weak_word(k1.word) and public.mention_weak_word(k2.word))
  ) t;
$$;

create or replace function public.refresh_mention_terms(
  p_brand_id uuid,
  p_day_from date,
  p_day_to   date
) returns void
language plpgsql
set search_path to 'public'
as $$
declare
  -- The range's bounds as instants, so the answers are found by range.
  v_from timestamptz := p_day_from::timestamp at time zone 'utc';
  v_to   timestamptz := (p_day_to + 1)::timestamp at time zone 'utc';
begin
  -- One refresh per brand at a time, as refresh_mentions_daily (00192): a
  -- run's refresh and the nightly sweep can cover the same days, and the
  -- second insert would fail on the (result_id, entity) key. The lock
  -- releases at commit.
  perform pg_advisory_xact_lock(
    hashtextextended('refresh_mention_terms:' || p_brand_id::text, 0));

  delete from public.mentions_answer_terms
    where brand_id = p_brand_id and created_at >= v_from and created_at < v_to;

  -- The terms next to each entity an answer names, matched by the same names
  -- tracking counts: the brand's name and domains, each competitor's name
  -- and domain, and (00543) the names and domains merged into it.
  with brand_names as (
    select array_remove(array[b.name] || coalesce(
             (select array_agg(bd.domain) from public.brand_domains bd where bd.brand_id = b.id),
             '{}'), null) as names
    from public.brands b
    where b.id = p_brand_id
  ),
  competitor_names as (
    select c.id::text as entity, array_remove(array[c.name, nullif(c.domain, '')], null) as names
    from public.competitors c
    where c.brand_id = p_brand_id
    -- 00543: a merged competitor, by its own names, for the answers that
    -- named it before the merge.
    union all
    select m.id::text, array_remove(array[m.name, nullif(m.domain, '')], null)
    from public.merged_competitors m
    where m.brand_id = p_brand_id
  ),
  -- 00543: the kept competitor's other names, each from its merge on.
  -- Materialized: read once, not once per answer.
  merged_names as materialized (
    select m.merged_into_id::text as entity, n.name, m.merged_at as since
    from public.merged_competitors m
    cross join lateral unnest(array_remove(array[m.name, nullif(m.domain, '')], null)) as n(name)
    where m.brand_id = p_brand_id
  ),
  name_words as (
    select coalesce(array_agg(distinct w), '{}') as words
    from (
      select regexp_split_to_table(public.mention_lower(n), '[^[:alnum:]-]+') as w
      from (
        select unnest(names) as n from brand_names
        union all
        select unnest(names) from competitor_names
      ) all_names
    ) split
    where w <> ''
  )
  insert into public.mentions_answer_terms (
    brand_id, result_id, created_at, prompt_id, platform, region, entity, terms)
  select
    p_brand_id, pr.id, pr.created_at, pr.prompt_id, pr.platform, pr.region, e.entity,
    public.mention_terms(
      pr.response,
      e.names,
      (select words from name_words) || regexp_split_to_array(public.mention_lower(p.text), '[^[:alnum:]-]+'))
  from public.prompt_results pr
  join public.prompts p on p.id = pr.prompt_id
  cross join lateral (
    select 'brand'::text as entity, (select names from brand_names) as names
    where pr.mention_count > 0
    union all
    select cn.entity,
           cn.names || coalesce(array(
             select mn.name from merged_names mn
             where mn.entity = cn.entity and pr.created_at >= mn.since), '{}')
    from competitor_names cn
    where exists (
      select 1
      from jsonb_array_elements(coalesce(pr.competitor_mentions, '[]'::jsonb)) cm
      where cm.value->>'competitor_id' = cn.entity
        and coalesce((cm.value->>'mention_count')::int, 0) > 0)
  ) e
  where pr.brand_id = p_brand_id
    and pr.prompt_id is not null
    and pr.platform <> 'chatgpt-shopping'
    and pr.created_at >= v_from
    and pr.created_at < v_to;

  -- The Perception tab's daily rollups of the same days (00231), in the
  -- same transaction, so they never lag the terms.
  perform public.refresh_mention_terms_daily(p_brand_id, p_day_from, p_day_to);
end;
$$;

revoke execute on function public.refresh_mention_terms(uuid, date, date)
  from public, anon, authenticated;

notify pgrst, 'reload schema';
