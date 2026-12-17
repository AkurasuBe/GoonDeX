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
  if auth.uid() is null or category is null or category not in ('artists','manhwas','doujinshis','cosplayeuses') then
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
create unique index if not exists videos_url_unique on public.videos (md5(url));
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
grant insert (title,url,poster,preview,artist,tags,duration,rating,description),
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


commit;
