begin;
do $legacy$
begin
  if to_regprocedure('public.gx_recycle_all(integer)') is not null then
    raise exception 'Legacy patch. Use boosters.sql to preserve showcase and guarantees.';
  end if;
end $legacy$;
alter table public.gx_pack_history add column if not exists bonus boolean not null default false;
create table if not exists public.gx_pack_wallet (
  user_id uuid primary key references auth.users(id) on delete cascade,
  credits integer not null check (credits >= 0)
);
alter table public.gx_pack_wallet enable row level security;
revoke all on public.gx_pack_wallet from public,anon,authenticated;

create or replace function public.gx_recycle(p_key text,p_rank integer,p_holo boolean,p_count integer)
returns void language plpgsql security definer set search_path = '' as $$
declare
  owner_id uuid := auth.uid();
  target jsonb := jsonb_build_object('key',p_key,'rank',p_rank);
  recycled integer;
begin
  if owner_id is null or coalesce(p_count,0)<1 then raise exception 'invalid request'; end if;
  if p_holo then target := target || '{"holo":true}'::jsonb; end if;
  perform pg_advisory_xact_lock(hashtextextended(owner_id::text,938));
  -- Each draw has distinct images. Always retain the newest copy.
  with surplus as (
    select h.ctid row_id,(c.pos-1)::integer slot
    from public.gx_pack_history h cross join lateral jsonb_array_elements(h.cards)
      with ordinality as c(card,pos)
    where h.user_id=owner_id and c.card=target
    order by h.opened_at desc offset 1 limit p_count
  )
  update public.gx_pack_history h set cards=h.cards-s.slot
    from surplus s where h.ctid=s.row_id and h.user_id=owner_id;
  get diagnostics recycled = row_count;
  if recycled <> p_count then raise exception 'collection changed'; end if;
  insert into public.gx_pack_wallet as w values(owner_id,recycled)
    on conflict(user_id) do update set credits=w.credits+excluded.credits;
end $$;
revoke execute on function public.gx_recycle(text,integer,boolean,integer) from public,anon,authenticated;
grant execute on function public.gx_recycle(text,integer,boolean,integer) to authenticated;
create or replace function public.gx_pack_state(p_album boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  owner_id uuid := auth.uid();
  moderator boolean;
  used integer;
  oldest timestamptz;
  album jsonb;
  stamp timestamptz := clock_timestamp();
begin
  if owner_id is null then raise exception 'authentication required'; end if;
  select exists(select 1 from public.gx_moderators where user_id=owner_id) into moderator;
  select count(*), min(opened_at) into used, oldest from (
    select opened_at from public.gx_pack_history
    where not moderator and not bonus and user_id=owner_id and opened_at > stamp - interval '1 hour'
    order by opened_at desc limit 10
  ) recent;
  if p_album then
    select coalesce(jsonb_agg(owned.card || jsonb_build_object('copies',owned.copies)
      order by owned.latest desc),'[]'::jsonb) into album
    from (
      select c.card, count(*) copies, max(h.opened_at) latest
      from public.gx_pack_history h cross join lateral jsonb_array_elements(h.cards) c(card)
      where h.user_id=owner_id group by c.card
    ) owned;
  end if;
  return jsonb_build_object('moderator',moderator,
    'unlimited',moderator,'remaining',10-used,'album',album,
    'credits',coalesce((select credits from public.gx_pack_wallet where user_id=owner_id),0),
    'wait',case when used>=10 then ceil(extract(epoch from oldest + interval '1 hour' - stamp)) else 0 end);
end $$;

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
