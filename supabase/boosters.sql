begin;
create table if not exists public.gx_rarities (
  entry_key text primary key check (length(entry_key) between 1 and 512),
  rarity smallint not null check (rarity between 0 and 5)
);
alter table public.gx_rarities enable row level security;
revoke all on public.gx_rarities from public, anon, authenticated;
grant select on public.gx_rarities to anon, authenticated;
grant insert, update, delete on public.gx_rarities to authenticated;
drop policy if exists gx_rarities_read on public.gx_rarities;
create policy gx_rarities_read on public.gx_rarities for select using (true);
drop policy if exists gx_rarities_mod on public.gx_rarities;
create policy gx_rarities_mod on public.gx_rarities for all to authenticated
  using (exists (select 1 from public.gx_moderators where user_id = (select auth.uid())))
  with check (exists (select 1 from public.gx_moderators where user_id = (select auth.uid())));

create table if not exists public.gx_pack_history (
  user_id uuid not null references auth.users(id) on delete cascade,
  opened_at timestamptz not null,
  cards jsonb not null
);
create index if not exists gx_pack_recent on public.gx_pack_history(user_id,opened_at desc);
alter table public.gx_pack_history enable row level security;
revoke all on public.gx_pack_history from public,anon,authenticated;

-- The history is private. All RPCs derive the owner from the session.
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
    where user_id=owner_id and opened_at > stamp - interval '1 hour'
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
    'remaining',10-used,'album',album,
    'wait',case when used>=10 then ceil(extract(epoch from oldest + interval '1 hour' - stamp)) else 0 end);
end $$;

create or replace function public.gx_pack_has_tag(tags jsonb, wanted text)
returns boolean language plpgsql immutable set search_path = '' as $$
declare raw text;
begin
  if wanted='' then return true; end if;
  if jsonb_typeof(tags)='string' then
    raw := tags #>> '{}';
    begin
      tags := raw::jsonb;
    exception when invalid_text_representation then tags := null;
    end;
    if jsonb_typeof(tags) is distinct from 'array' then tags := to_jsonb(string_to_array(raw,',')); end if;
  end if;
  if jsonb_typeof(tags) is distinct from 'array' then return false; end if;
  return exists(select 1 from jsonb_array_elements_text(tags) t(tag)
    where trim(regexp_replace(tag,'[_[:space:]]+',' ','g'))=wanted);
end $$;

-- Stable image identity, even when an artist reorders their gallery.
create or replace function public.gx_artist_cards()
returns table (artist_key text, card_key text, tags jsonb, position_in_artist bigint)
language sql stable set search_path = '' as $$
  with artists as (
    select 'artists:' || coalesce(to_jsonb(a)->>'id',to_jsonb(a)->>'name') as base,
      to_jsonb(a)->'tags' as artist_tags, to_jsonb(a)->'images' as images
    from public.artists a
  ), pictures as (
    select base,artist_tags,p.url,min(p.n) as first_pos
    from artists cross join lateral jsonb_array_elements_text(
      case when jsonb_typeof(images)='array' then images else '[]'::jsonb end
    ) with ordinality as p(url,n)
    where base is not null and length(trim(p.url))>0 and p.url not like 'data:image/svg+xml%'
    group by base,artist_tags,p.url
  )
  select base,'artists:img:' || encode(sha256(convert_to(base || chr(10) || url,'UTF8')),'hex'),
    artist_tags,row_number() over(partition by base order by first_pos)
  from pictures
$$;
revoke execute on function public.gx_artist_cards() from public,anon,authenticated;

-- Transfer old ranks and copies once, retaining the rank earned at opening.
with moved as (
  delete from public.gx_rarities r using public.gx_artist_cards() a
  where a.position_in_artist=1 and r.entry_key=a.artist_key
  returning a.card_key,r.rarity
)
insert into public.gx_rarities(entry_key,rarity)
select card_key,rarity from moved on conflict do nothing;

with first_images as (
  select artist_key,card_key from public.gx_artist_cards() where position_in_artist=1
), converted as (
  select h.ctid row_id,jsonb_agg(case when a.card_key is null then c.card
    else jsonb_set(c.card,'{key}',to_jsonb(a.card_key)) end order by c.n) cards
  from public.gx_pack_history h cross join lateral jsonb_array_elements(h.cards)
    with ordinality as c(card,n)
  left join first_images a on a.artist_key=c.card->>'key'
  group by h.ctid having bool_or(a.card_key is not null)
)
update public.gx_pack_history h set cards=c.cards from converted c where h.ctid=c.row_id;

create or replace function public.gx_open_pack(p_category text, p_series text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  owner_id uuid := auth.uid();
  quota jsonb;
  pool jsonb;
  result jsonb := '[]';
  chosen jsonb;
  tier integer;
begin
  if owner_id is null then raise exception 'authentication required'; end if;
  perform pg_advisory_xact_lock(hashtextextended(owner_id::text, 938));
  quota := public.gx_pack_state(false);
  if quota->>'remaining'='0' then return quota; end if;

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
  select jsonb_object_agg(e.entry_key,coalesce(r.rarity,0)) into pool
    from eligible e left join public.gx_rarities r using(entry_key) where e.entry_key is not null;

  for i in 1..5 loop
    exit when pool is null or pool='{}'::jsonb;
    -- Exponential race over available ranks, then uniform choice within that rank.
    select value::integer into tier from jsonb_each_text(pool)
      group by value order by -ln(1-random()) / (array[45,28,16,8,2.5,0.5])[value::integer+1] limit 1;
    select jsonb_build_object('key',key,'rank',tier) into chosen
      from jsonb_each_text(pool) where value=tier::text order by random() limit 1;
    result := result || chosen;
    pool := pool - (chosen->>'key');
  end loop;
  if jsonb_array_length(result)>0 then
    insert into public.gx_pack_history values(owner_id,clock_timestamp(),result);
  end if;
  return public.gx_pack_state(false) || jsonb_build_object('cards',result);
end $$;
revoke execute on function public.gx_pack_state(boolean), public.gx_open_pack(text,text),
  public.gx_pack_has_tag(jsonb,text) from public,anon,authenticated;
grant execute on function public.gx_pack_state(boolean), public.gx_open_pack(text,text) to authenticated;
-- Remove a single copy without deleting the opening or changing its timestamp.
create or replace function public.gx_remove_pack_card(p_key text, p_rank integer)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  owner_id uuid := auth.uid();
  target jsonb := jsonb_build_object('key',p_key,'rank',p_rank);
begin
  if owner_id is null or not exists (
    select 1 from public.gx_moderators where user_id=owner_id
  ) then raise exception 'moderator required' using errcode='42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended(owner_id::text, 938));
  with selected as (
    select h.ctid row_id, (c.pos-1)::integer slot
    from public.gx_pack_history h
    cross join lateral jsonb_array_elements(h.cards) with ordinality as c(card,pos)
    where h.user_id=owner_id and c.card=target
    order by h.opened_at desc limit 1
  )
  update public.gx_pack_history h set cards=h.cards - s.slot
    from selected s where h.ctid=s.row_id and h.user_id=owner_id;
  return found;
end $$;
revoke execute on function public.gx_remove_pack_card(text,integer) from public,anon,authenticated;
grant execute on function public.gx_remove_pack_card(text,integer) to authenticated;

-- Empty only the signed-in moderator's album. Keep opening timestamps for quotas.
create or replace function public.gx_clear_pack_album()
returns void language plpgsql security definer set search_path = '' as $$
declare
  owner_id uuid := auth.uid();
begin
  if owner_id is null or not exists (
    select 1 from public.gx_moderators where user_id=owner_id
  ) then raise exception 'moderator required' using errcode='42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended(owner_id::text, 938));
  update public.gx_pack_history set cards='[]'::jsonb
    where user_id=owner_id and cards <> '[]'::jsonb;
end $$;
revoke execute on function public.gx_clear_pack_album() from public,anon,authenticated;
grant execute on function public.gx_clear_pack_album() to authenticated;
commit;
