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
