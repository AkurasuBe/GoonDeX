begin;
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
