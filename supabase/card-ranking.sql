begin;
do $legacy$
begin
  if to_regprocedure('public.gx_recycle_all(integer)') is not null then
    raise exception 'Legacy patch. Use boosters.sql to preserve showcase and guarantees.';
  end if;
end $legacy$;
-- Upgrade an existing GoonMaster installation with recycling enabled.
do $check$
begin
  if to_regclass('public.gx_pack_wallet') is null then
    raise exception 'Apply recycling.sql first, or install the complete boosters.sql instead.';
  end if;
end $check$;
-- Explicit moderator action only. Keep the same largest-remainder quotas as epic15.
create or replace function public.gx_rank_selection(p_keys text[])
returns integer language plpgsql security definer set search_path = '' as $$
declare
  changed integer;
begin
  if not exists (select 1 from public.gx_moderators where user_id=auth.uid()) then
    raise exception 'moderator required' using errcode='42501';
  end if;
  if coalesce(cardinality(p_keys),0)=0 then return 0; end if;
  with catalog(entry_key) as (
    select card_key from public.gx_artist_cards()
    union
    select 'manhwas:' || coalesce(to_jsonb(m)->>'id',to_jsonb(m)->>'name') from public.manhwas m
    union
    select 'doujinshis:' || coalesce(to_jsonb(d)->>'id',to_jsonb(d)->>'name') from public.doujinshis d
    union
    select 'cosplayeuses:' || coalesce(to_jsonb(c)->>'id',to_jsonb(c)->>'name') from public.cosplayeuses c
  ), shuffled as (
    select c.entry_key,row_number() over(order by random()) pos
    from catalog c left join public.gx_rarities r using(entry_key)
    where c.entry_key=any(p_keys) and (r.rarity is null or r.rarity<4)
  ), quotas as (
    select rarity,n,n*pct/100 base,n*pct%100 remainder
    from (values (0,50),(1,20),(2,15),(3,15)) w(rarity,pct)
    cross join (select count(*) n from shuffled) totals
  ), sizes as (
    select rarity,base + case when row_number() over(order by remainder desc,rarity)
      <= n-sum(base) over() then 1 else 0 end quantity from quotas
  ), bounds as (
    select rarity,quantity,sum(quantity) over(order by rarity) last_pos from sizes
  )
  insert into public.gx_rarities as current_rank(entry_key,rarity)
    select s.entry_key,b.rarity from shuffled s join bounds b
      on s.pos>b.last_pos-b.quantity and s.pos<=b.last_pos
    order by s.entry_key
  on conflict(entry_key) do update set rarity=excluded.rarity where current_rank.rarity<4;
  get diagnostics changed = row_count;
  return changed;
end $$;
revoke execute on function public.gx_rank_selection(text[]) from public,anon,authenticated;
grant execute on function public.gx_rank_selection(text[]) to authenticated;

create or replace function public.gx_open_pack(p_category text, p_series text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  owner_id uuid := auth.uid();
  quota jsonb;
  pool jsonb;
  result jsonb := '[]';
  chosen jsonb;
  tier integer;
  special boolean := coalesce(p_category='bonus',false);
begin
  if owner_id is null then raise exception 'authentication required'; end if;
  perform pg_advisory_xact_lock(hashtextextended(owner_id::text, 938));
  quota := public.gx_pack_state(false);
  if special then
    if (quota->>'credits')::integer < 10 then return quota; end if;
    p_category := '';
    p_series := '';
  elsif quota->>'remaining'='0' then return quota; end if;

  with catalog as (
    select 'manhwas' category,to_jsonb(m) row_data from public.manhwas m where p_category in ('','manhwas')
    union all select 'doujinshis',to_jsonb(d) from public.doujinshis d where p_category in ('','doujinshis')
    union all select 'cosplayeuses',to_jsonb(c) from public.cosplayeuses c where p_category in ('','cosplayeuses')
  ), eligible as (
    select category || ':' || coalesce(row_data->>'id',row_data->>'name') entry_key
    from catalog where public.gx_pack_has_tag(row_data->'tags',p_series)
    union all
    select card_key from public.gx_artist_cards()
      where p_category in ('','artists') and public.gx_pack_has_tag(tags,p_series)
  )
  select jsonb_object_agg(e.entry_key,r.rarity) into pool
    from eligible e join public.gx_rarities r using(entry_key);

  for i in 1..5 loop
    exit when pool is null or pool='{}'::jsonb;
    -- Exponential race over available ranks, then uniform choice within that rank.
    select value::integer into tier from jsonb_each_text(pool)
      group by value order by -ln(1-random()) / (array[45,28,16,8,2.5,0.5])[value::integer+1] limit 1;
    select jsonb_build_object('key',key,'rank',tier) into chosen
      from jsonb_each_text(pool) where value=tier::text order by random() limit 1;
    -- Independent foil roll. Normal cards retain their original JSON shape.
    if random() < 0.08 then
      chosen := chosen || '{"holo":true}'::jsonb;
    end if;
    result := result || chosen;
    pool := pool - (chosen->>'key');
  end loop;
  if jsonb_array_length(result)>0 then
    if special then
      update public.gx_pack_wallet set credits=credits-10 where user_id=owner_id and credits>=10;
      if not found then raise exception 'insufficient credits'; end if;
      result := jsonb_set(result,array[floor(random()*jsonb_array_length(result))::integer::text,'holo'],'true'::jsonb);
    end if;
    insert into public.gx_pack_history(user_id,opened_at,cards,bonus) values(owner_id,clock_timestamp(),result,special);
  end if;
  return public.gx_pack_state(false) || jsonb_build_object('cards',result);
end $$;
commit;
