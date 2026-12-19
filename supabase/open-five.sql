begin;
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
notify pgrst, 'reload schema';
commit;
