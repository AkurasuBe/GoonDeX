-- GOON-DEX · Installation groupée des bibliothèques, de la communauté et des vidéos.
begin;

-- À exécuter une fois dans Supabase pour activer la synchronisation des bibliothèques.
create table if not exists public.user_libraries (
  user_id uuid primary key references auth.users(id) on delete cascade,
  favorites jsonb not null default '[]' check (jsonb_typeof(favorites) = 'array'),
  collections jsonb not null default '[]' check (jsonb_typeof(collections) = 'array'),
  revision integer not null default 1
);
alter table public.user_libraries enable row level security;
revoke all on public.user_libraries from anon, authenticated;
grant select, insert, update on public.user_libraries to authenticated;
drop policy if exists "own library" on public.user_libraries;
create policy "own library" on public.user_libraries for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- Après library.sql. Le script ne modifie ni les fiches ni les notes d'origine.

create table if not exists public.gx_votes (
  voter uuid not null default auth.uid() references auth.users(id) on delete cascade,
  item_key text not null check (length(item_key) between 3 and 512),
  score smallint not null check (score between 1 and 5),
  created_at timestamptz not null default now(),
  primary key (voter, item_key)
);

create table if not exists public.gx_moderators (
  user_id uuid primary key references auth.users(id) on delete cascade
);

create table if not exists public.gx_reports (
  id bigint generated always as identity primary key,
  reporter uuid not null default auth.uid() references auth.users(id) on delete cascade,
  item_key text not null check (length(item_key) between 3 and 512),
  reason text not null check (reason in ('image','link','duplicate','content','other')),
  details text not null default '' check (length(details) <= 500),
  status text not null default 'open' check (status in ('open','resolved','dismissed')),
  created_at timestamptz not null default now()
);
create unique index if not exists gx_one_open_report on public.gx_reports(reporter,item_key,reason) where status='open';
create index if not exists gx_reports_status on public.gx_reports(status,created_at desc);

alter table public.gx_votes enable row level security;
alter table public.gx_moderators enable row level security;
alter table public.gx_reports enable row level security;
revoke all on public.gx_votes, public.gx_reports, public.gx_moderators from public, anon, authenticated;
grant select on public.gx_moderators to authenticated;
grant select (id,item_key,reason,details,status,created_at), update(status) on public.gx_reports to authenticated;
drop policy if exists gx_self on public.gx_moderators;
create policy gx_self on public.gx_moderators for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists gx_staff on public.gx_reports;
create policy gx_staff on public.gx_reports for all to authenticated
  using (exists (select 1 from public.gx_moderators where user_id = (select auth.uid())))
  with check (exists (select 1 from public.gx_moderators where user_id = (select auth.uid())));

-- Clé identique à keyFor dans le client, y compris les tables sans colonne id.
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

create or replace function public.gx_rate(p_key text, p_score integer) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.gx_check_item(p_key);
  insert into public.gx_votes(voter, item_key, score) values(auth.uid(), p_key, p_score)
    on conflict (voter,item_key) do update set score = excluded.score;
end $$;

create or replace function public.gx_report(p_key text, p_reason text, p_details text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.gx_check_item(p_key);
  insert into public.gx_reports(reporter,item_key,reason,details)
    values(auth.uid(),p_key,p_reason,trim(p_details));
end $$;

-- Ne publie que des totaux. Chaque compte ne reçoit que sa propre note individuelle.
create or replace function public.gx_community() returns jsonb
language sql stable security definer set search_path = '' as $$
  with scores as (
    select item_key, count(*) as votes, round(avg(score),2) as average,
      count(*) filter (where created_at >= now() - interval '7 days') as weekly,
      max(score) filter (where voter = auth.uid()) as mine
    from public.gx_votes group by item_key
  ), hearts as (
    select k as item_key, count(distinct user_id) as favorites
    from public.user_libraries cross join lateral jsonb_array_elements_text(favorites) as f(k)
    group by k
  )
  select jsonb_build_object(
    'moderator', exists(select 1 from public.gx_moderators where user_id = auth.uid()),
    'items', coalesce(jsonb_agg(jsonb_build_object('key',item_key,'votes',coalesce(votes,0),
      'average',average,'weekly',coalesce(weekly,0),'mine',mine,'favorites',coalesce(favorites,0))), '[]'::jsonb)
  ) from scores full join hearts using (item_key);
$$;
revoke execute on function public.gx_check_item(text), public.gx_rate(text,integer),
  public.gx_report(text,text,text), public.gx_community() from public, anon, authenticated;
grant execute on function public.gx_rate(text,integer), public.gx_report(text,text,text) to authenticated;
grant execute on function public.gx_community() to anon, authenticated;

-- Pour désigner un modérateur, exécuter séparément depuis l'éditeur SQL administrateur
-- insert into public.gx_moderators(user_id) values ('UUID_DU_COMPTE') on conflict do nothing;

-- Liens et métadonnées publics. Publications réservées aux comptes connectés.

create table if not exists public.videos (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  owner_id uuid default auth.uid() references auth.users(id) on delete set null,
  title text not null check (length(btrim(title)) between 1 and 160),
  url text not null check (url ~* '^https?://[^[:space:]]+$'),
  poster text not null default '' check (poster = '' or poster ~* '^https?://[^[:space:]]+$'),
  preview text not null default '' check (preview = '' or preview ~* '^https?://[^[:space:]]+$'),
  artist text not null default '',
  tags text not null default '',
  duration text not null default '' check (length(duration) <= 12),
  rating smallint check (rating between 1 and 5),
  description text not null default ''
);
alter table public.videos add column if not exists catalog text not null default 'goondex'
  check (catalog in ('goondex','porndex'));
create unique index if not exists videos_catalog_url_unique on public.videos (catalog,md5(url));
drop index if exists public.videos_url_unique;
create index if not exists videos_catalog_newest on public.videos (catalog,created_at desc,id desc);
create index if not exists videos_newest on public.videos (created_at desc, id desc);

create table if not exists public.video_watchlist (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  video_id uuid not null references public.videos(id) on delete cascade,
  primary key(user_id,video_id)
);
create index if not exists video_watchlist_video on public.video_watchlist(video_id);

alter table public.videos enable row level security;
alter table public.video_watchlist enable row level security;
revoke all on public.videos, public.video_watchlist from public, anon, authenticated;
grant select on public.videos to anon, authenticated;
grant insert (catalog,title,url,poster,preview,artist,tags,duration,rating,description),
      update (title,url,poster,preview,artist,tags,duration,rating,description),
      delete on public.videos to authenticated;
grant select, insert(video_id), delete on public.video_watchlist to authenticated;

drop policy if exists gx_videos_read on public.videos;
create policy gx_videos_read on public.videos for select to anon, authenticated using (true);
drop policy if exists gx_videos_owner on public.videos;
create policy gx_videos_owner on public.videos for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
drop policy if exists gx_watchlist_private on public.video_watchlist;
create policy gx_watchlist_private on public.video_watchlist for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));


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
alter table public.gx_pack_history enable row level security;
revoke all on public.gx_pack_history from public,anon,authenticated;

alter table public.gx_pack_wallet
  add column if not exists showcase jsonb not null default '[]',
  add column if not exists legendary integer,
  add column if not exists mythic integer;

-- Seed once from the last 150 openings. Later removals never change the counters.
with recent as (
  select user_id,cards,row_number() over(partition by user_id order by opened_at desc) n
  from public.gx_pack_history
), streaks as (
  select user_id,
    coalesce(min(n-1) filter(where cards @> '[{"rank":4}]'),count(*)) l,
    coalesce(min(n-1) filter(where cards @> '[{"rank":5}]'),count(*)) m
  from recent where n<=150 group by user_id
)
insert into public.gx_pack_wallet as w(user_id,credits,legendary,mythic)
select user_id,0,least(l,49),least(m,149) from streaks
on conflict(user_id) do update set legendary=excluded.legendary,mythic=excluded.mythic
where w.legendary is null;

create or replace function public.gx_showcase(p_name text default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare uid uuid := auth.uid();
begin
  if p_name is not null then
    if to_regclass('public.gx_profile_options') is null then return '[]'; end if;
    select opt.user_id into uid from public.gx_profile_options opt join public.profiles p on p.id=opt.user_id
      where opt.visible and coalesce(to_jsonb(p)->>'pseudo',to_jsonb(p)->>'username')=p_name limit 1;
  end if;
  return coalesce((select showcase from public.gx_pack_wallet where user_id=uid),'[]');
end $$;
revoke execute on function public.gx_showcase(text) from public,anon,authenticated;
grant execute on function public.gx_showcase(text) to anon,authenticated;

create or replace function public.gx_pin_card(p_key text,p_rank integer,p_holo boolean,p_pin boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  target jsonb := jsonb_build_object('key',p_key,'rank',p_rank);
  pins jsonb;
begin
  if uid is null then raise exception 'authentication required'; end if;
  perform pg_advisory_xact_lock(hashtextextended(uid::text,938));
  if p_holo then target := target || '{"holo":true}'::jsonb; end if;
  pins := public.gx_showcase();
  if p_pin then
    if pins @> jsonb_build_array(target) then return; end if;
    if jsonb_array_length(pins)>=5 or not exists (
      select 1 from public.gx_pack_history h cross join lateral jsonb_array_elements(h.cards) c(card)
      where h.user_id=uid and c.card=target
    ) then raise exception 'invalid selection'; end if;
    pins := pins || target;
  else
    select coalesce(jsonb_agg(card order by n),'[]') into pins
      from jsonb_array_elements(pins) with ordinality c(card,n) where card<>target;
  end if;
  insert into public.gx_pack_wallet(user_id,credits,showcase) values(uid,0,pins)
    on conflict(user_id) do update set showcase=excluded.showcase;
end $$;
revoke execute on function public.gx_pin_card(text,integer,boolean,boolean) from public,anon,authenticated;
grant execute on function public.gx_pin_card(text,integer,boolean,boolean) to authenticated;

create or replace function public.gx_recycle_all(p_count integer)
returns integer language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); recycled integer;
begin
  if uid is null or coalesce(p_count,0)<1 then raise exception 'invalid request'; end if;
  perform pg_advisory_xact_lock(hashtextextended(uid::text,938));
  with copies as (
    select h.ctid rid,c.card,c.pos,row_number() over(partition by c.card order by h.opened_at desc,h.ctid,c.pos) n
    from public.gx_pack_history h cross join lateral jsonb_array_elements(h.cards) with ordinality c(card,pos)
    where h.user_id=uid
  ), kept as (
    select rid,coalesce(jsonb_agg(card order by pos) filter(where n=1),'[]') cards,
      count(*) filter(where n>1) surplus from copies group by rid having max(n)>1
  ), updated as (
    update public.gx_pack_history h set cards=k.cards from kept k where h.ctid=k.rid and h.user_id=uid
    returning k.surplus
  )
  select coalesce(sum(surplus),0) into recycled from updated;
  if recycled<>p_count then raise exception 'collection changed'; end if;
  insert into public.gx_pack_wallet as w(user_id,credits) values(uid,recycled)
    on conflict(user_id) do update set credits=w.credits+excluded.credits;
  return recycled;
end $$;
revoke execute on function public.gx_recycle_all(integer) from public,anon,authenticated;
grant execute on function public.gx_recycle_all(integer) to authenticated;

alter table public.gx_pack_wallet alter column legendary set default 0, alter column mythic set default 0;
-- The history is private. All RPCs derive the owner from the session.
-- Each normal opening pushes the time of a full reserve back by eight minutes.
alter table public.gx_pack_wallet add column if not exists full_at timestamptz;
with recent as (
  select user_id,opened_at,row_number() over(partition by user_id order by opened_at desc) n
  from public.gx_pack_history
  where not bonus and opened_at>now()-interval '1 hour'
)
insert into public.gx_pack_wallet as w(user_id,credits,full_at)
select user_id,0,max(opened_at+n*interval '8 minutes') from recent
where n<=10 and not exists(select 1 from public.gx_moderators m where m.user_id=recent.user_id)
group by user_id on conflict(user_id) do update set full_at=excluded.full_at where w.full_at is null;

create or replace function public.gx_spend_booster()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if not new.bonus and not exists(select 1 from public.gx_moderators where user_id=new.user_id) then
    insert into public.gx_pack_wallet as w(user_id,credits,full_at)
    values(new.user_id,0,new.opened_at+interval '8 minutes')
    on conflict(user_id) do update set full_at=greatest(w.full_at,new.opened_at)+interval '8 minutes';
  end if;
  return new;
end $$;
revoke execute on function public.gx_spend_booster() from public,anon,authenticated;
drop trigger if exists gx_spend_booster on public.gx_pack_history;
create trigger gx_spend_booster after insert on public.gx_pack_history
for each row execute function public.gx_spend_booster();

create or replace function public.gx_pack_state(p_album boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  owner_id uuid := auth.uid();
  moderator boolean;
  used integer;
  debt integer := 0;
  album jsonb;
  stamp timestamptz := clock_timestamp();
begin
  if owner_id is null then raise exception 'authentication required'; end if;
  select exists(select 1 from public.gx_moderators where user_id=owner_id) into moderator;
  if not moderator then
    debt := greatest(0,ceil(extract(epoch from (
      (select full_at from public.gx_pack_wallet where user_id=owner_id) - stamp
    )))::integer);
  end if;
  used := least(10,(debt+479)/480);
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
    'showcase',case when p_album then public.gx_showcase() end,
    'pity',coalesce((select jsonb_build_array(coalesce(legendary,0),coalesce(mythic,0))
      from public.gx_pack_wallet where user_id=owner_id),'[0,0]'::jsonb),
    'unlimited',moderator,'remaining',10-used,'album',album,
    'credits',coalesce((select credits from public.gx_pack_wallet where user_id=owner_id),0),
    'refill',480,'wait',case when used>0 then debt-(used-1)*480 else 0 end);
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
-- Remove a single copy without deleting the opening or changing its timestamp.
drop function if exists public.gx_remove_pack_card(text,integer);
create or replace function public.gx_remove_pack_card(p_key text, p_rank integer, p_holo boolean default false)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  owner_id uuid := auth.uid();
  target jsonb := jsonb_build_object('key',p_key,'rank',p_rank);
begin
  if p_holo then target := target || '{"holo":true}'::jsonb; end if;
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
  if not found then return false; end if;
  if not exists (select 1 from public.gx_pack_history h cross join lateral jsonb_array_elements(h.cards) c(card)
    where h.user_id=owner_id and c.card=target) then
    perform public.gx_pin_card(p_key,p_rank,p_holo,false);
  end if;
  return true;
end $$;
revoke execute on function public.gx_remove_pack_card(text,integer,boolean) from public,anon,authenticated;
grant execute on function public.gx_remove_pack_card(text,integer,boolean) to authenticated;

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
  update public.gx_pack_wallet set showcase='[]' where user_id=owner_id;
end $$;
revoke execute on function public.gx_clear_pack_album() from public,anon,authenticated;
grant execute on function public.gx_clear_pack_album() to authenticated;
-- One transaction and the same per-account lock as a single draw.
create or replace function public.gx_open_five()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  owner_id uuid := auth.uid();
  state jsonb;
  cards jsonb := '[]';
begin
  if owner_id is null then raise exception 'authentication required'; end if;
  perform pg_advisory_xact_lock(hashtextextended(owner_id::text,938));
  state := public.gx_pack_state(false);
  if (state->>'remaining')::integer < 5 then return state; end if;
  for i in 1..5 loop
    state := public.gx_open_pack('','');
    if coalesce(jsonb_array_length(state->'cards'),0)=0 then
      if i=1 then return state; end if;
      raise exception 'incomplete batch';
    end if;
    cards := cards || (state->'cards');
  end loop;
  return state || jsonb_build_object('cards',cards);
end $$;
revoke execute on function public.gx_open_five() from public,anon,authenticated;
grant execute on function public.gx_open_five() to authenticated;
-- One transaction and the same per-account lock as a single draw.
create or replace function public.gx_open_ten()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  owner_id uuid := auth.uid();
  state jsonb;
  cards jsonb := '[]';
begin
  if owner_id is null then raise exception 'authentication required'; end if;
  perform pg_advisory_xact_lock(hashtextextended(owner_id::text,938));
  state := public.gx_pack_state(false);
  if (state->>'remaining')::integer < 10 then return state; end if;
  for i in 1..10 loop
    state := public.gx_open_pack('','');
    if coalesce(jsonb_array_length(state->'cards'),0)=0 then
      if i=1 then return state; end if;
      raise exception 'incomplete batch';
    end if;
    cards := cards || (state->'cards');
  end loop;
  return state || jsonb_build_object('cards',cards);
end $$;
revoke execute on function public.gx_open_ten() from public,anon,authenticated;
grant execute on function public.gx_open_ten() to authenticated;
notify pgrst, 'reload schema';
commit;
