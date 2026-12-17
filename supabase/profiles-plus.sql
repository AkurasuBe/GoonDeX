-- Complément à install.sql. Les profils sont privés par défaut.
begin;
create table if not exists public.gx_profile_options (
  user_id uuid primary key references auth.users(id) on delete cascade,
  visible boolean not null default false,
  badges text[] not null default '{}'
);
alter table public.gx_profile_options enable row level security;
revoke all on public.gx_profile_options from public, anon, authenticated;
grant select on public.gx_profile_options to authenticated;
drop policy if exists gx_self_options on public.gx_profile_options;
create policy gx_self_options on public.gx_profile_options for select to authenticated
  using (user_id = (select auth.uid()));

-- Distinctions cosmétiques sans aucun effet sur les droits du compte.
create or replace function public.gx_save_options(p_visible boolean default null, p_badges text[] default '{}')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare result jsonb;
begin
  if auth.uid() is null or p_badges is null or not p_badges <@ array['sparkles','compass','heart','pencil','layers','crown'] then
    raise exception 'Invalid options';
  end if;
  insert into public.gx_profile_options as opt(user_id, visible, badges)
    values (auth.uid(),coalesce(p_visible,false),array(select distinct unnest(p_badges)))
    on conflict (user_id) do update set
      visible = coalesce(p_visible,opt.visible),
      badges = array(select distinct unnest(opt.badges || excluded.badges))
    returning jsonb_build_object('visible',visible,'badges',badges) into result;
  return result;
end $$;

-- Expose uniquement le pseudo et l’avatar choisis. Aucun historique, badge ou favori.
create or replace function public.gx_public_profile(p_name text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('name',p_name,'avatar',u.raw_user_meta_data->>'gx_avatar')
  from public.gx_profile_options opt join public.profiles p on p.id=opt.user_id
  join auth.users u on u.id=opt.user_id
  where opt.visible and coalesce(to_jsonb(p)->>'pseudo',to_jsonb(p)->>'username')=p_name
  limit 1;
$$;
revoke execute on function public.gx_save_options(boolean,text[]),public.gx_public_profile(text) from public,anon,authenticated;
grant execute on function public.gx_save_options(boolean,text[]) to authenticated;
grant execute on function public.gx_public_profile(text) to anon,authenticated;
commit;
