-- Après install.sql. Les droits de lecture, d'ajout et de modification restent inchangés.
begin;

create table if not exists public.gx_activity (
  id bigint generated always as identity primary key,
  happened_at timestamptz not null default now(),
  actor uuid,
  category text not null,
  item_key text not null,
  title text not null,
  operation text not null,
  changed text[] not null default '{}'
);
alter table public.gx_activity enable row level security;
revoke all on public.gx_activity from public, anon, authenticated;
grant select on public.gx_activity to authenticated;
drop policy if exists gx_read_activity on public.gx_activity;
create policy gx_read_activity on public.gx_activity for select to authenticated
  using (exists (select 1 from public.gx_moderators where user_id = (select auth.uid())));

-- Aucun contenu de formulaire, URL, motif privé ou ancienne valeur dans le journal.
create or replace function public.gx_log_activity() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  snapshot jsonb;
  fields text[] := '{}';
begin
  if tg_op = 'DELETE' then snapshot := to_jsonb(old);
  else snapshot := to_jsonb(new);
  end if;
  if tg_op = 'UPDATE' then
    select array_agg(k order by k) into fields from jsonb_object_keys(snapshot) as keys(k)
      where snapshot->k is distinct from to_jsonb(old)->k;
    if fields is null then return null; end if;
  end if;
  insert into public.gx_activity(actor,category,item_key,title,operation,changed)
    values(auth.uid(),tg_table_name,
      coalesce(snapshot->>'item_key',tg_table_name || ':' || coalesce(snapshot->>'id',snapshot->>'name')),
      coalesce(snapshot->>'name',snapshot->>'title',snapshot->>'item_key','—'),tg_op,fields);
  return null;
end $$;
revoke execute on function public.gx_log_activity() from public,anon,authenticated;

do $$
declare category text;
begin
  foreach category in array array['artists','manhwas','doujinshis','cosplayeuses','actrices','videos','gx_reports'] loop
    execute format('drop trigger if exists gx_activity_log on public.%I',category);
    execute format('create trigger gx_activity_log after insert or update or delete on public.%I
      for each row execute function public.gx_log_activity()',category);
    if category not in ('videos','gx_reports') then
      execute format('revoke delete, truncate on public.%I from public, anon, authenticated',category);
    end if;
  end loop;
end $$;

-- Une suppression exige le rôle de modérateur et une correspondance unique.
create or replace function public.gx_delete_entry(p_category text,p_id text,p_name text)
returns void language plpgsql security definer set search_path = '' as $$
declare affected integer;
begin
  if not exists (select 1 from public.gx_moderators where user_id = auth.uid()) then
    raise exception 'Moderator required' using errcode = '42501';
  end if;
  if p_category is null or p_category not in ('artists','manhwas','doujinshis','cosplayeuses','actrices') then
    raise exception 'Invalid category';
  end if;
  execute format('delete from public.%I as t where t.name = $1 and (to_jsonb(t)->>''id'') is not distinct from $2',p_category)
    using p_name,p_id;
  get diagnostics affected = row_count;
  if affected <> 1 then raise exception 'Entry changed or ambiguous'; end if;
end $$;
revoke execute on function public.gx_delete_entry(text,text,text) from public,anon,authenticated;
grant execute on function public.gx_delete_entry(text,text,text) to authenticated;
commit;
