-- Legacy patch only. Recycling already includes unlimited moderator packs.
begin;
do $guard$
begin
  if to_regclass('public.gx_pack_wallet') is not null then
    raise exception 'Recycling already includes unlimited moderator packs. Use recycling.sql instead.';
  end if;
end $guard$;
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
    where not moderator and user_id=owner_id and opened_at > stamp - interval '1 hour'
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
    'wait',case when used>=10 then ceil(extract(epoch from oldest + interval '1 hour' - stamp)) else 0 end);
end $$;
commit;
