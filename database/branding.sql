-- MPFFL's Branding page: the league name, colors, team names, photos and pages the commissioner changes.
-- Paste into Supabase: SQL Editor > New query, then press Run. Safe to run again.
-- (database/setup.sql must have been run first.) The last lines check the locks.

create table if not exists public.mpffl_look (
  id int primary key default 1 check (id = 1),
  settings jsonb not null default '{}'::jsonb check (length(settings::text) <= 100000)
);
create table if not exists public.mpffl_photos (
  spot text primary key check (spot ~ '^(logo|team-[a-z0-9-]{1,30}-(logo|coach|kit[1-3]))$'),
  data text not null check (length(data) <= 230000 and data ~ '^data:image/(webp|png|jpeg);base64,[A-Za-z0-9+/]+={0,2}$'),
  at timestamptz not null default clock_timestamp()
);
-- Nobody reads or writes these tables directly. Only the functions below do.
alter table public.mpffl_look enable row level security;
alter table public.mpffl_photos enable row level security;
revoke all on public.mpffl_look, public.mpffl_photos from anon, authenticated;

create or replace function public.mpffl_view() returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('settings', coalesce((select l.settings from public.mpffl_look l), '{}'::jsonb),
    'photos', coalesce((select jsonb_object_agg(p.spot, extract(epoch from p.at)::text) from public.mpffl_photos p), '{}'::jsonb))
$$;
create or replace function public.mpffl_pictures(p_spots text[]) returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_object_agg(p.spot, p.data), '{}'::jsonb) from public.mpffl_photos p where p.spot = any (p_spots[1:20])
$$;
create or replace function public.mpffl_save(p_change jsonb) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not coalesce(public.is_admin(), false) then raise exception 'Only the commissioner can do that.'; end if;
  if p_change is null or jsonb_typeof(p_change) <> 'object' then raise exception 'That could not be saved.'; end if;
  insert into public.mpffl_look as l (id, settings) values (1, p_change)
    on conflict (id) do update set settings = l.settings || excluded.settings;
end $$;
create or replace function public.mpffl_save_photo(p_spot text, p_data text) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not coalesce(public.is_admin(), false) then raise exception 'Only the commissioner can do that.'; end if;
  if coalesce(p_data, '') = '' then
    delete from public.mpffl_photos p where p.spot = p_spot;
    return;
  end if;
  insert into public.mpffl_photos (spot, data) values (p_spot, p_data)
    on conflict (spot) do update set data = excluded.data, at = clock_timestamp();
end $$;

revoke all on function public.mpffl_view(), public.mpffl_pictures(text[]), public.mpffl_save(jsonb), public.mpffl_save_photo(text, text) from public, anon, authenticated;
grant execute on function public.mpffl_view(), public.mpffl_pictures(text[]) to anon, authenticated;
grant execute on function public.mpffl_save(jsonb), public.mpffl_save_photo(text, text) to authenticated;

notify pgrst, 'reload schema';

select t.what as checked, case when t.ok then 'OK' else 'PROBLEM' end as result from (values
  ('visitors can see the look', has_function_privilege('anon', 'public.mpffl_view()', 'execute')),
  ('visitors cannot change it', not has_function_privilege('anon', 'public.mpffl_save(jsonb)', 'execute')),
  ('visitors cannot change photos', not has_function_privilege('anon', 'public.mpffl_save_photo(text, text)', 'execute')),
  ('the tables are locked', not has_table_privilege('authenticated', 'public.mpffl_look', 'select'))
) t(what, ok);
