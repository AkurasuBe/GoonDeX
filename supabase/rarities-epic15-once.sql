-- Nouvelle répartition unique, indépendante de rarities-once.sql.
-- Réattribue les rangs 0 à 3, même manuels, et les cartes sans rang.
-- Les rangs 4 et 5 sont exclus. Les collections ne sont pas modifiées.
begin;

create table if not exists public.gx_rarity_epic15_seed (
  done boolean primary key default true check (done),
  applied_at timestamptz not null default now()
);
alter table public.gx_rarity_epic15_seed enable row level security;
revoke all on public.gx_rarity_epic15_seed from public, anon, authenticated;

lock table public.gx_rarities in share row exclusive mode;

with catalog(entry_key) as (
  select card_key from public.gx_artist_cards()
  union
  select 'manhwas:' || coalesce(to_jsonb(m)->>'id',to_jsonb(m)->>'name') from public.manhwas m
  union
  select 'doujinshis:' || coalesce(to_jsonb(d)->>'id',to_jsonb(d)->>'name') from public.doujinshis d
  union
  select 'cosplayeuses:' || coalesce(to_jsonb(c)->>'id',to_jsonb(c)->>'name') from public.cosplayeuses c
), eligible as (
  select entry_key from catalog c
  where entry_key is not null
    and not exists (select 1 from public.gx_rarities r where r.entry_key=c.entry_key and r.rarity in (4,5))
), first_run as (
  insert into public.gx_rarity_epic15_seed(done)
  select true where exists (select 1 from eligible)
  on conflict do nothing returning done
), shuffled as (
  select entry_key, row_number() over (order by random()) as pos
  from eligible cross join first_run
), weights(rarity,label,pct) as (
  values (0,'Commune',50), (1,'Peu commune',20), (2,'Rare',15), (3,'Épique',15)
), quotas as (
  select w.*, n, n*pct/100 as base, n*pct%100 as remainder
  from weights w cross join (select count(*) n from shuffled) totals
), sizes as (
  -- Méthode des plus grands restes pour conserver un nombre entier de cartes.
  select rarity, base + case when row_number() over (order by remainder desc, rarity)
    <= n - sum(base) over () then 1 else 0 end as quantity
  from quotas
), bounds as (
  select rarity, quantity, sum(quantity) over (order by rarity) as last_pos from sizes
), assigned as (
  insert into public.gx_rarities(entry_key,rarity)
  select s.entry_key,b.rarity from shuffled s join bounds b
    on s.pos > b.last_pos-b.quantity and s.pos <= b.last_pos
  on conflict (entry_key) do update set rarity=excluded.rarity
    where gx_rarities.rarity between 0 and 3 and excluded.rarity between 0 and 3
  returning rarity
)
select w.label as rarete, w.pct as pourcentage_cible, count(a.rarity) as cartes_attribuees
from weights w left join assigned a using (rarity)
group by w.rarity,w.label,w.pct order by w.rarity;

commit;
