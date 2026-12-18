-- À exécuter après la création de profiles et de la RPC increment_fap.
begin;
alter table public.profiles add column if not exists last_fap_at timestamptz;

create or replace function public.check_fap_cooldown()
returns trigger language plpgsql set search_path = '' as $$
declare
  instant timestamptz := clock_timestamp();
  remaining integer;
begin
  new.last_fap_at := old.last_fap_at;
  if coalesce(new.fap_count, 0) > coalesce(old.fap_count, 0) then
    remaining := ceil(extract(epoch from (old.last_fap_at + interval '5 minutes' - instant)));
    if remaining > 0 then
      raise exception 'fap_cooldown' using detail = remaining::text;
    end if;
    new.fap_count := coalesce(old.fap_count, 0) + 1;
    new.last_fap_at := instant;
  end if;
  return new;
end;
$$;

drop trigger if exists check_fap_cooldown on public.profiles;
create trigger check_fap_cooldown before update of fap_count, last_fap_at
on public.profiles for each row execute function public.check_fap_cooldown();
commit;
