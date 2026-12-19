begin;

create table if not exists public.actrices (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) > 0),
  description text not null default '',
  rating smallint not null default 5 check (rating between 1 and 5),
  tags text[] not null default '{}',
  images text[] not null default '{}',
  links jsonb not null default '[]' check (jsonb_typeof(links)='array'),
  created_at timestamptz not null default now(),
  created_by text
);
alter table public.actrices enable row level security;
revoke all on public.actrices from public,anon,authenticated;
grant select on public.actrices to anon,authenticated;
grant insert(name,description,rating,tags,images,links,created_at,created_by),
  update(name,description,rating,tags,images,links) on public.actrices to authenticated;
drop policy if exists gx_actrices_read on public.actrices;
create policy gx_actrices_read on public.actrices for select using (true);
drop policy if exists gx_actrices_add on public.actrices;
create policy gx_actrices_add on public.actrices for insert to authenticated with check (true);
drop policy if exists gx_actrices_edit on public.actrices;
create policy gx_actrices_edit on public.actrices for update to authenticated using (true) with check (true);

create or replace function public.gx_check_item(p_key text) returns void
language plpgsql security invoker set search_path = '' as $$
declare
  category text := split_part(p_key, ':', 1);
  found_item boolean;
begin
  if auth.uid() is null or category is null or category not in ('artists','manhwas','doujinshis','cosplayeuses','actrices') then
    raise exception 'Invalid item';
  end if;
  execute format('select exists(select 1 from public.%I t where coalesce(to_jsonb(t)->>''id'', t.name::text) = $1)', category)
    into found_item using substr(p_key, length(category)+2);
  if not found_item then raise exception 'Unknown item'; end if;
end $$;

revoke execute on function public.gx_check_item(text) from public,anon,authenticated;

drop trigger if exists gx_activity_log on public.actrices;
create trigger gx_activity_log after insert or update or delete on public.actrices for each row execute function public.gx_log_activity();

create or replace function public.gx_delete_entry(p_category text,p_id text,p_name text)
returns void language plpgsql security definer set search_path = '' as $$
declare affected integer;
begin
  if not exists (select 1 from public.gx_moderators where user_id = auth.uid()) then
    raise exception 'Moderator required' using errcode = '42501';
  end if;
  if p_category is null or p_category not in ('artists','manhwas','doujinshis','cosplayeuses','actrices') then
    raise exception 'Invalid category';
  end if;
  execute format('delete from public.%I as t where t.name = $1 and (to_jsonb(t)->>''id'') is not distinct from $2',p_category)
    using p_name,p_id;
  get diagnostics affected = row_count;
  if affected <> 1 then raise exception 'Entry changed or ambiguous'; end if;
end $$;
revoke execute on function public.gx_delete_entry(text,text,text) from public,anon,authenticated;
grant execute on function public.gx_delete_entry(text,text,text) to authenticated;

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
    union
    select 'actrices:' || coalesce(to_jsonb(c)->>'id',to_jsonb(c)->>'name') from public.actrices c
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
revoke execute on function public.gx_pack_state(boolean), public.gx_open_pack(text,text),
  public.gx_pack_has_tag(jsonb,text) from public,anon,authenticated;
grant execute on function public.gx_pack_state(boolean), public.gx_open_pack(text,text) to authenticated;

notify pgrst, 'reload schema';
commit;
