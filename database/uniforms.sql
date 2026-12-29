-- Lets the Branding pages (MPFFL's and every added league's) keep helmet and pants photos beside the jerseys.
-- Paste into Supabase: SQL Editor > New query, then press Run. Safe to run again. Nothing already saved changes.
-- (database/branding.sql and database/leagues.sql must have been run first. Both already include this for a new database.)

alter table public.mpffl_photos drop constraint if exists mpffl_photos_spot_check;
alter table public.mpffl_photos add constraint mpffl_photos_spot_check check (spot ~ '^(logo|team-[a-z0-9-]{1,30}-(logo|coach|(kit|helmet|pants)[1-3])|(awards|champions)-[a-z0-9]{6,12})$');
alter table public.league_photos drop constraint if exists league_photos_spot_check;
alter table public.league_photos add constraint league_photos_spot_check check (spot ~ '^(logo|banner|team-[0-9]{1,10}-(logo|coach|(kit|helmet|pants)[1-3])|(news|awards|champions)-[a-z0-9]{6,12})$');

select t.what as checked, case when t.ok then 'OK' else 'PROBLEM' end as result from (values
  ('MPFFL can keep helmets and pants', exists (select 1 from pg_constraint where conrelid = 'public.mpffl_photos'::regclass and pg_get_constraintdef(oid) like '%helmet%')),
  ('added leagues can too', exists (select 1 from pg_constraint where conrelid = 'public.league_photos'::regclass and pg_get_constraintdef(oid) like '%helmet%'))
) t(what, ok);
