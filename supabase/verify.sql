-- Diagnostic en lecture seule à exécuter dans le SQL Editor de Supabase.
-- Compare les objets présents aux versions du dépôt, sans lire les collections.
with modules(script,tables,fonctions) as (
  values
  ('library.sql','user_libraries',''),
  ('actrices.sql','actrices',''),
  ('open-five.sql','','gx_open_five()'),
  ('open-ten.sql','','gx_open_ten() gx_spend_booster()'),
  ('videos.sql','videos video_watchlist',''),
  ('profiles-plus.sql','gx_profile_options','gx_public_profile(text) gx_save_options(boolean,text[])'),
  ('social.sql','gx_following gx_inbox gx_shares','gx_shared(uuid)'),
  ('community.sql','gx_votes gx_moderators gx_reports','gx_community() gx_rate(text,integer) gx_report(text,text,text) gx_check_item(text)'),
  ('admin.sql','gx_activity','gx_log_activity() gx_delete_entry(text,text,text)'),
  ('fapometer.sql','profiles','check_fap_cooldown()'),
  ('boosters.sql','gx_pack_wallet gx_pack_history gx_rarities',
   'gx_showcase(text) gx_pin_card(text,integer,boolean,boolean) gx_recycle_all(integer) gx_recycle(text,integer,boolean,integer) gx_open_pack(text,text) gx_pack_state(boolean) gx_rank_selection(text[]) gx_remove_pack_card(text,integer,boolean) gx_clear_pack_album() gx_artist_cards() gx_pack_has_tag(jsonb,text)')
), checks(script,objet,ok) as (
  select script,t,to_regclass('public.'||t) is not null
  from modules cross join lateral unnest(string_to_array(tables,' ')) x(t)
  union all
  select script,f,to_regprocedure('public.'||f) is not null
  from modules cross join lateral unnest(string_to_array(fonctions,' ')) x(f)
  union all
  select 'boosters.sql',label,position(fragment in pg_get_functiondef(to_regprocedure('public.gx_open_pack(text,text)'))) > 0
  from (values ('Holo 8 %','random() < 0.08'),('Garanties 50 et 150','then 49 else 149'),
    ('Cartes classées uniquement','eligible e join public.gx_rarities')) v(label,fragment)
  union all
  select 'premium.sql','Prisme 30 éclats',position('when ''premium30'' then 30' in pg_get_functiondef(to_regprocedure('public.gx_open_pack(text,text)'))) > 0
  union all
  select 'premium.sql','Taux Prisme',position('array[25,22,20,18,12,3]' in pg_get_functiondef(to_regprocedure('public.gx_open_pack(text,text)'))) > 0
  union all
  select 'actrices.sql','Actrices dans les boosters',position('public.actrices' in pg_get_functiondef(to_regprocedure('public.gx_open_pack(text,text)'))) > 0
  union all
  select 'open-ten.sql','Recharge 8 minutes',position('''refill'',480' in pg_get_functiondef(to_regprocedure('public.gx_pack_state(boolean)'))) > 0
  union all
  select 'open-ten.sql','Déclencheur de recharge',exists(
    select 1 from pg_trigger where tgrelid=to_regclass('public.gx_pack_history')
    and tgname='gx_spend_booster' and tgenabled in ('O','A'))
  union all
  select script,t||'.'||col,exists(
    select 1 from pg_attribute where attrelid=to_regclass('public.'||t) and attname=col and not attisdropped)
  from (values ('porndex.sql','videos','catalog'),('open-ten.sql','gx_pack_wallet','full_at')) v(script,t,col)
  union all
  select 'porndex.sql',idx,to_regclass('public.'||idx) is not null
  from unnest(array['videos_catalog_url_unique','videos_catalog_newest']) x(idx)
  union all
  select case when t='profiles' then 'fapometer.sql' else 'admin.sql' end,
    'Déclencheur sur '||t,exists(select 1 from pg_trigger where tgrelid=to_regclass('public.'||t)
      and tgname=case when t='profiles' then 'check_fap_cooldown' else 'gx_activity_log' end
      and tgenabled in ('O','A'))
  from unnest(array['profiles','artists','manhwas','doujinshis','cosplayeuses','actrices','videos','gx_reports']) x(t)
)
select script,coalesce(string_agg(objet,', ' order by objet) filter(where ok is not true),'OK') as a_verifier
from checks group by script order by script;
