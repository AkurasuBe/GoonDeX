-- Apply after actrices.sql and open-ten.sql.
begin;
create or replace function public.gx_open_pack(p_category text, p_series text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  owner_id uuid := auth.uid();
  quota jsonb;
  pool jsonb;
  result jsonb := '[]';
  chosen jsonb;
  tier integer;
  cost integer := case p_category when 'premium' then 30 when 'premium30' then 30 when 'bonus' then 10 else 0 end;
  weights numeric[] := case when cost=30 then array[25,22,20,18,12,3]::numeric[]
                            else array[45,28,16,8,2.5,0.5] end;
  forced integer[] := '{}';
begin
  if owner_id is null then raise exception 'authentication required'; end if;
  perform pg_advisory_xact_lock(hashtextextended(owner_id::text, 938));
  quota := public.gx_pack_state(false);
  if cost>0 then
    if (quota->>'credits')::integer < cost then return quota; end if;
    p_category := '';
    p_series := '';
  elsif quota->>'remaining'='0' then return quota; end if;

  with catalog as (
    select 'manhwas' category,to_jsonb(m) row_data from public.manhwas m where p_category in ('','manhwas')
    union all select 'doujinshis',to_jsonb(d) from public.doujinshis d where p_category in ('','doujinshis')
    union all select 'cosplayeuses',to_jsonb(c) from public.cosplayeuses c where p_category in ('','cosplayeuses')
    union all select 'actrices',to_jsonb(c) from public.actrices c where p_category in ('','actrices')
  ), eligible as (
    select category || ':' || coalesce(row_data->>'id',row_data->>'name') entry_key
    from catalog where public.gx_pack_has_tag(row_data->'tags',p_series)
    union all
    select card_key from public.gx_artist_cards()
      where p_category in ('','artists') and public.gx_pack_has_tag(tags,p_series)
  )
  select jsonb_object_agg(e.entry_key,r.rarity) into pool
    from eligible e join public.gx_rarities r using(entry_key);

  -- Paid premium draws require five distinct cards and both advertised top ranks.
  if cost=30 and ((select count(*) from jsonb_each_text(pool))<5
      or not exists(select 1 from jsonb_each_text(pool) where value='4')
      or not exists(select 1 from jsonb_each_text(pool) where value='5')) then
    return quota || jsonb_build_object('premium_unavailable',true);
  end if;
  for i in reverse 5..4 loop
    if (quota->'pity'->>(i-4))::integer >= (case when i=4 then 49 else 149 end)
      and exists(select 1 from jsonb_each_text(pool) where value=i::text)
    then forced := array_append(forced,i); end if;
  end loop;
  for i in 1..5 loop
    exit when pool is null or pool='{}'::jsonb;
    -- Exponential race over available ranks, then uniform choice within that rank.
    tier := forced[i];
    if tier is null then
      select value::integer into tier from jsonb_each_text(pool)
        group by value order by -ln(1-random()) / weights[value::integer+1] limit 1;
    end if;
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
    if cost>0 then
      update public.gx_pack_wallet set credits=credits-cost where user_id=owner_id and credits>=cost;
      if not found then raise exception 'insufficient credits'; end if;
    end if;
    if cost=10 then
      result := jsonb_set(result,array[floor(random()*jsonb_array_length(result))::integer::text,'holo'],'true'::jsonb);
    end if;
    insert into public.gx_pack_history(user_id,opened_at,cards,bonus) values(owner_id,clock_timestamp(),result,cost>0);
    insert into public.gx_pack_wallet(user_id,credits,legendary,mythic)
      values(owner_id,0,
        case when result @> '[{"rank":4}]' then 0 else least(49,(quota->'pity'->>0)::integer+1) end,
        case when result @> '[{"rank":5}]' then 0 else least(149,(quota->'pity'->>1)::integer+1) end)
      on conflict(user_id) do update set legendary=excluded.legendary,mythic=excluded.mythic;
  end if;
  return public.gx_pack_state(false) || jsonb_build_object('cards',result);
end $$;
revoke execute on function public.gx_open_pack(text,text) from public,anon;
grant execute on function public.gx_open_pack(text,text) to authenticated;
notify pgrst, 'reload schema';
commit;
