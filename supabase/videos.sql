-- Liens et métadonnées publics. Publications réservées aux comptes connectés.
begin;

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
commit;
