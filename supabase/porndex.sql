begin;
alter table public.videos add column if not exists catalog text not null default 'goondex'
  check (catalog in ('goondex','porndex'));
create unique index if not exists videos_catalog_url_unique on public.videos (catalog,md5(url));
drop index if exists public.videos_url_unique;
create index if not exists videos_catalog_newest on public.videos (catalog,created_at desc,id desc);
grant insert(catalog) on public.videos to authenticated;
notify pgrst, 'reload schema';
commit;
