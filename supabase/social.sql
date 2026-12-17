-- Après install.sql et profiles-plus.sql
begin;
create table if not exists public.gx_shares (
 id uuid primary key default gen_random_uuid(),
 owner uuid not null default auth.uid() references auth.users(id) on delete cascade,
 name text not null check(length(name) between 1 and 200),
 items text[] not null check(cardinality(items) <= 2000),
 unique(owner,name)
);
create table if not exists public.gx_following (
 owner uuid not null default auth.uid() references auth.users(id) on delete cascade,
 author text not null check(length(author) between 1 and 200),
 primary key(owner,author)
);
create table if not exists public.gx_inbox (
 owner uuid primary key default auth.uid() references auth.users(id) on delete cascade,
 revision bigint not null default 1,
 payload jsonb not null check(jsonb_typeof(payload)='object' and pg_column_size(payload)<1000000)
);
alter table public.gx_shares enable row level security;
alter table public.gx_following enable row level security;
alter table public.gx_inbox enable row level security;
revoke all on public.gx_shares,public.gx_following,public.gx_inbox from public,anon,authenticated;
grant select,insert,update,delete on public.gx_shares,public.gx_inbox to authenticated;
grant select,insert,delete on public.gx_following to authenticated;
drop policy if exists gx_owner on public.gx_shares;
create policy gx_owner on public.gx_shares for all to authenticated using(owner=(select auth.uid())) with check(owner=(select auth.uid()));
drop policy if exists gx_owner on public.gx_following;
create policy gx_owner on public.gx_following for all to authenticated using(owner=(select auth.uid())) with check(owner=(select auth.uid()));
drop policy if exists gx_owner on public.gx_inbox;
create policy gx_owner on public.gx_inbox for all to authenticated using(owner=(select auth.uid())) with check(owner=(select auth.uid()));
create or replace function public.gx_shared(p_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
 select jsonb_build_object('name',name,'items',items) from public.gx_shares where id=p_id
$$;
revoke execute on function public.gx_shared(uuid) from public;
grant execute on function public.gx_shared(uuid) to anon,authenticated;
commit;
