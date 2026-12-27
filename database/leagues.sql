-- Join / Add a League (site/leagues): leagues, league passwords and requests to join.
-- Run in the MPFFL Supabase project: SQL Editor > New query, paste all of this, press Run.
-- It only adds its own tables and functions. No MPFFL table, rule, vote or team is changed.
-- Running it again is safe. Every row of the answer should start with OK.

do $$ begin
  if to_regclass('public.profiles') is null or to_regclass('public.team_choices') is null then
    raise exception 'STOP: this is not the MPFFL project. Open the mpffl project and run it there. Nothing was changed.';
  end if;
end $$;

create table if not exists public.leagues (
  id uuid primary key default gen_random_uuid(),
  site text not null check (site in ('sleeper', 'espn')),
  site_id text not null check (site_id ~ '^[0-9]{1,25}$'),
  name text not null check (length(name) between 1 and 100),
  season int not null check (season between 2000 and 2100),
  password text not null unique, -- eight letters and numbers, made by the site; only the league's admin is ever shown it
  created_by uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (created_by, site, site_id)
);
-- What the admin has set: pages on or off, names, colors, awards, news and so on. The site knows what each part means.
alter table public.leagues add column if not exists settings jsonb not null default '{}';
create table if not exists public.members (
  league_id uuid not null references public.leagues (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null check (length(name) between 1 and 40),
  is_admin boolean not null default false,
  team_id text check (team_id ~ '^[0-9]{1,10}$'), -- the team's number on Sleeper or ESPN; two people can share a team
  joined_at timestamptz not null default now(),
  primary key (league_id, user_id)
);
create table if not exists public.join_requests (
  id uuid primary key default gen_random_uuid(),
  league_id uuid not null references public.leagues (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null check (length(name) between 1 and 40),
  status text not null default 'waiting' check (status in ('waiting', 'declined')),
  asked_at timestamptz not null default now(),
  unique (league_id, user_id)
);
create table if not exists public.password_tries (
  user_id uuid not null references auth.users (id) on delete cascade,
  at timestamptz not null default now()
);
alter table public.password_tries add column if not exists mpffl boolean not null default false; -- this try was MPFFL's right password
create index if not exists password_tries_user on public.password_tries (user_id, at);
-- Photos an admin uploads, made small by the site first. Kept here and not in public storage, so only the league's people see them.
create table if not exists public.league_photos (
  league_id uuid not null references public.leagues (id) on delete cascade,
  spot text not null check (spot ~ '^(logo|banner|team-[0-9]{1,10}-(logo|coach|kit[1-3])|(news|awards|champions)-[a-z0-9]{6,12})$'),
  data text not null check (length(data) <= 400000 and data ~ '^data:image/(webp|png|jpeg);base64,[A-Za-z0-9+/]+=*$'),
  size int not null,
  at timestamptz not null default clock_timestamp(),
  primary key (league_id, spot)
);
-- site_url: the site's address; sender_email: the address the emails come from. Filled in by leagues_email.sql.
-- mpffl_password: MPFFL's own league password, made the first time the commissioner opens their Account page.
create table if not exists public.site_settings (key text primary key, value text not null);

-- Nobody can read or change a table directly. Everything goes through the functions below, which check who is asking.
alter table public.leagues enable row level security;
alter table public.members enable row level security;
alter table public.join_requests enable row level security;
alter table public.password_tries enable row level security;
alter table public.site_settings enable row level security;
alter table public.league_photos enable row level security;
revoke all on public.league_photos, public.leagues, public.members, public.join_requests, public.password_tries, public.site_settings from public, anon, authenticated;

/* ---------- helpers, not callable from the site ---------- */

create or replace function public.x_me() returns uuid language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  -- MPFFL's email sign-ups are not checked, so an address typed there proves nothing. Google's are.
  if not exists (select 1 from auth.identities where user_id = auth.uid() and provider = 'google') then
    raise exception 'Sign in with Google to use this page.';
  end if;
  return auth.uid();
end $$;

create or replace function public.x_admin(p_league uuid) returns uuid language plpgsql stable security definer set search_path = '' as $$
declare me uuid := public.x_me();
begin
  if not exists (select 1 from public.members where league_id = p_league and user_id = me and is_admin) then
    raise exception 'Only the league''s admin can do that.';
  end if;
  return me;
end $$;

create or replace function public.x_member(p_league uuid) returns uuid language plpgsql stable security definer set search_path = '' as $$
declare me uuid := public.x_me();
begin
  if not exists (select 1 from public.members where league_id = p_league and user_id = me) then
    raise exception 'You are not in this league.';
  end if;
  return me;
end $$;

create or replace function public.x_password() returns text language plpgsql volatile security definer set search_path = '' as $$
declare
  letters constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; -- nothing that looks like something else
  bytes bytea;
  made text;
begin
  loop
    bytes := uuid_send(gen_random_uuid());
    made := (select string_agg(substr(letters, 1 + get_byte(bytes, i) % 31, 1), '') from unnest(array[0, 1, 2, 3, 4, 5, 10, 11]) i);
    exit when not exists (select 1 from public.leagues where password = made)
      and not exists (select 1 from public.site_settings where key = 'mpffl_password' and value = made);
  end loop;
  return made;
end $$;

create or replace function public.x_name(p_name text) returns text language plpgsql immutable set search_path = '' as $$
declare found text := btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g'));
begin
  if length(found) not between 1 and 40 then raise exception 'Type your name (40 letters at most).'; end if;
  return found;
end $$;

create or replace function public.x_team(p_team text) returns text language plpgsql immutable set search_path = '' as $$
begin
  if p_team is null or p_team !~ '^[0-9]{1,10}$' then raise exception 'Choose a team.'; end if;
  return p_team;
end $$;

-- Tells the league's admins that someone wants in. A stand-in until email.sql is run, so requests work without email.
do $$ begin
  if to_regprocedure('public.x_email_admins(uuid)') is null then
    create function public.x_email_admins(p_request uuid) returns void language sql security definer set search_path = '' as 'select null::void';
  end if;
end $$;

-- Tells MPFFL's commissioner that someone typed MPFFL's password. Does nothing until leagues_email.sql has been run.
create or replace function public.x_email_mpffl(p_user uuid, p_name text) returns void language plpgsql security definer set search_path = '' as $$
declare
  api_key text := (select decrypted_secret from vault.decrypted_secrets where name = 'brevo_key');
  site_url text := (select value from public.site_settings where key = 'site_url');
  sender text := (select value from public.site_settings where key = 'sender_email');
  asker text := (select email from auth.users where id = p_user);
  r record;
begin
  if api_key is null or site_url is null or sender is null then return; end if;
  for r in select u.email from public.profiles p join auth.users u on u.id = p.id where p.is_admin loop
    perform net.http_post(
      url := 'https://api.brevo.com/v3/smtp/email',
      headers := jsonb_build_object('Content-Type', 'application/json', 'api-key', api_key),
      body := jsonb_build_object(
        'sender', jsonb_build_object('name', 'Pug Fantasy', 'email', sender),
        'to', jsonb_build_array(jsonb_build_object('email', r.email)),
        'subject', p_name || ' wants to join MPFFL',
        'htmlContent', '<html><body><p><b>' || public.x_html(p_name) || '</b> (' || public.x_html(asker) || ') typed the MPFFL password and wants to join.</p><p><a href="' ||
          public.x_html(regexp_replace(site_url, 'leagues/$', '') || '#account') || '">Choose their team</a> (turn Admin on, then look under League Accounts)</p>' ||
          '<p>Don''t know them? Leave them on No team. They cannot vote or make moves without one.</p></body></html>'));
  end loop;
end $$;

/* ---------- what the site calls ---------- */

-- The signed-in person's leagues, and the ones they are waiting to get into.
create or replace function public.my_home() returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare me uuid := public.x_me();
begin
  -- Signing up makes an MPFFL account row too. Someone who has only just signed up, here, is not waiting for an MPFFL team,
  -- so their empty row goes. mpffl_arrive makes it again if they ever sign in to MPFFL.
  delete from public.profiles p using auth.users u where p.id = me and u.id = me and u.created_at > now() - interval '10 minutes'
    and not exists (select 1 from public.password_tries t where t.user_id = me and t.mpffl) -- they typed MPFFL's password
    and p.team_id is null and not p.is_admin and coalesce(to_jsonb(p) ->> 'is_editor', 'false') = 'false';
  return jsonb_build_object(
    'leagues', coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'site', l.site, 'site_id', l.site_id, 'name', l.name, 'season', l.season,
        'is_admin', m.is_admin, 'team', m.team_id, 'person', m.name,
        'logo_at', (select extract(epoch from f.at)::text from public.league_photos f where f.league_id = l.id and f.spot = 'logo'),
        'waiting', case when m.is_admin then (select count(*) from public.join_requests r where r.league_id = l.id and r.status = 'waiting') else 0 end)
        order by m.joined_at) from public.members m join public.leagues l on l.id = m.league_id where m.user_id = me), '[]'),
    'requests', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'name', l.name, 'status', r.status) order by r.asked_at)
        from public.join_requests r join public.leagues l on l.id = r.league_id where r.user_id = me), '[]'));
end $$;

create or replace function public.add_league(p_site text, p_site_id text, p_name text, p_season int, p_person text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare me uuid := public.x_me(); made uuid;
begin
  perform pg_advisory_xact_lock(hashtext(me::text));
  if exists (select 1 from public.leagues where created_by = me and site = p_site and site_id = p_site_id) then
    raise exception 'You have already added this league.';
  end if;
  if (select count(*) from public.leagues where created_by = me) >= 20 then raise exception 'You can add 20 leagues at most.'; end if;
  insert into public.leagues (site, site_id, name, season, password, created_by)
    values (p_site, p_site_id, left(coalesce(nullif(btrim(p_name), ''), 'My League'), 100), p_season, public.x_password(), me) returning id into made;
  insert into public.members (league_id, user_id, name, is_admin) values (made, me, public.x_name(p_person), true);
  return made;
end $$;

/* Asks to join the league with this password. A wrong password is an answer, not an error: an error would undo the
   note of the try, and tries are limited to 10 an hour. */
create or replace function public.join_league(p_password text, p_person text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := public.x_me();
  who text := public.x_name(p_person);
  typed text := upper(regexp_replace(coalesce(p_password, ''), '[^A-Za-z0-9]', '', 'g'));
  found public.leagues;
  asked public.join_requests;
  told boolean;
begin
  perform pg_advisory_xact_lock(hashtext(me::text));
  delete from public.password_tries where at < now() - interval '1 day';
  if (select count(*) from public.password_tries where user_id = me and at > now() - interval '1 hour') >= 10 then
    return jsonb_build_object('problem', 'Too many tries. Try again in an hour.');
  end if;
  if exists (select 1 from public.site_settings where key = 'mpffl_password' and value = typed) then
    if exists (select 1 from public.profiles where id = me and (team_id is not null or is_admin)) then
      return jsonb_build_object('problem', 'You are already in MPFFL. Press Open MPFFL on the Start page.');
    end if;
    told := exists (select 1 from public.password_tries where user_id = me and mpffl); -- asked already today: no second email
    insert into public.password_tries (user_id, mpffl) values (me, true);
    insert into public.profiles (id, email) select id, coalesce(email, '') from auth.users where id = me on conflict (id) do nothing;
    if not told then
      begin
        perform public.x_email_mpffl(me, who);
      exception when others then
        raise warning 'The email was not sent: %', sqlerrm; -- they still show under League Accounts
      end;
    end if;
    return jsonb_build_object('league', 'MPFFL', 'mpffl', true);
  end if;
  select * into found from public.leagues where password = typed;
  if found.id is null then
    insert into public.password_tries (user_id) values (me);
    return jsonb_build_object('problem', 'No league has that password. Check it with your league''s admin.');
  end if;
  if exists (select 1 from public.members where league_id = found.id and user_id = me) then
    return jsonb_build_object('problem', 'You are already in ' || found.name || '.');
  end if;
  select * into asked from public.join_requests where league_id = found.id and user_id = me;
  if asked.status = 'waiting' then return jsonb_build_object('league', found.name); end if; -- asked already: no second email
  if asked.status = 'declined' and asked.asked_at > now() - interval '1 day' then
    return jsonb_build_object('problem', 'The admin said no to your last request. You can ask again tomorrow.');
  end if;
  insert into public.password_tries (user_id) values (me); -- so asking and cancelling again and again cannot flood the admin with emails
  insert into public.join_requests (league_id, user_id, name) values (found.id, me, who)
    on conflict (league_id, user_id) do update set name = excluded.name, status = 'waiting', asked_at = now() returning * into asked;
  begin
    perform public.x_email_admins(asked.id);
  exception when others then
    raise warning 'The email was not sent: %', sqlerrm; -- the request still shows on the admin's page
  end;
  return jsonb_build_object('league', found.name);
end $$;

create or replace function public.cancel_request(p_request uuid) returns void language sql security definer set search_path = '' as $$
  -- A declined one is only hidden by the site's own list once its day is up, so asking again cannot skip the wait.
  delete from public.join_requests where id = p_request and user_id = public.x_me() and (status = 'waiting' or asked_at < now() - interval '1 day')
$$;

-- The admin's page: the password, who is waiting and who is in.
create or replace function public.league_people(p_league uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare me uuid := public.x_admin(p_league);
begin
  return jsonb_build_object(
    'password', (select substr(password, 1, 4) || '-' || substr(password, 5) from public.leagues where id = p_league),
    'requests', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'name', r.name, 'email', u.email, 'asked_at', r.asked_at) order by r.asked_at)
        from public.join_requests r join auth.users u on u.id = r.user_id where r.league_id = p_league and r.status = 'waiting'), '[]'),
    'members', coalesce((select jsonb_agg(jsonb_build_object('id', m.user_id, 'name', m.name, 'email', u.email, 'is_admin', m.is_admin, 'team', m.team_id, 'me', m.user_id = me)
        order by m.is_admin desc, m.joined_at) from public.members m join auth.users u on u.id = m.user_id where m.league_id = p_league), '[]'));
end $$;

create or replace function public.answer_request(p_request uuid, p_accept boolean, p_team text) returns void language plpgsql security definer set search_path = '' as $$
declare asked public.join_requests;
begin
  select * into asked from public.join_requests where id = p_request and status = 'waiting' for update;
  if asked.id is null then raise exception 'That request is no longer there.'; end if;
  perform public.x_admin(asked.league_id);
  if p_accept then
    insert into public.members (league_id, user_id, name, team_id) values (asked.league_id, asked.user_id, asked.name, public.x_team(p_team));
    delete from public.join_requests where id = asked.id;
  else
    update public.join_requests set status = 'declined', asked_at = now() where id = asked.id;
  end if;
end $$;

create or replace function public.assign_team(p_league uuid, p_member uuid, p_team text) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.x_admin(p_league);
  update public.members set team_id = public.x_team(p_team) where league_id = p_league and user_id = p_member;
  if not found then raise exception 'That person is not in the league.'; end if;
end $$;

create or replace function public.remove_member(p_league uuid, p_member uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.x_admin(p_league);
  delete from public.members where league_id = p_league and user_id = p_member and not is_admin;
  if not found then raise exception 'That person cannot be removed.'; end if;
end $$;

create or replace function public.new_password(p_league uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.x_admin(p_league);
  update public.leagues set password = public.x_password() where id = p_league;
end $$;

create or replace function public.leave_league(p_league uuid) returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := public.x_me();
begin
  delete from public.members where league_id = p_league and user_id = me and not is_admin;
  if not found then raise exception 'The admin cannot leave. Delete the league instead.'; end if;
end $$;

create or replace function public.delete_league(p_league uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.x_admin(p_league);
  delete from public.leagues where id = p_league;
end $$;

-- How the league looks: what its admin has set, and which photos there are. Each photo's time tells the site when to fetch it again.
create or replace function public.league_look(p_league uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.x_member(p_league);
  return jsonb_build_object('settings', (select settings from public.leagues where id = p_league),
    'photos', coalesce((select jsonb_object_agg(spot, extract(epoch from at)::text) from public.league_photos where league_id = p_league), '{}'));
end $$;

create or replace function public.league_photos(p_league uuid, p_spots text[]) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.x_member(p_league);
  return coalesce((select jsonb_object_agg(spot, data) from public.league_photos where league_id = p_league and spot = any (p_spots[1:20])), '{}');
end $$;

-- Changes only the parts that are sent.
create or replace function public.save_look(p_league uuid, p_change jsonb) returns void language plpgsql security definer set search_path = '' as $$
declare next jsonb; called text;
begin
  perform public.x_admin(p_league);
  if p_change is null or jsonb_typeof(p_change) <> 'object' or exists (select 1 from jsonb_object_keys(p_change) k
      where k not in ('name', 'color', 'banner', 'pages', 'labels', 'order', 'shows', 'teams', 'news', 'awards', 'champions', 'rules')) then
    raise exception 'That cannot be saved.';
  end if;
  update public.leagues set settings = settings || p_change where id = p_league returning settings into next;
  if length(next::text) > 200000 then raise exception 'That is too much to save. Delete some old posts or awards first.'; end if;
  called := btrim(p_change ->> 'name');
  if called <> '' then update public.leagues set name = left(called, 100) where id = p_league; end if; -- for the start page and emails
end $$;

/* Saves one photo, or removes it when p_data is null. The database also holds MPFFL and has a size limit, so photos have
   limits too: 20 MB for everything one person's leagues hold, 250 MB for the whole site. */
create or replace function public.save_photo(p_league uuid, p_spot text, p_data text) returns void language plpgsql security definer set search_path = '' as $$
declare owner uuid;
begin
  perform public.x_admin(p_league);
  if p_data is null then
    delete from public.league_photos where league_id = p_league and spot = p_spot;
    return;
  end if;
  if length(p_data) > 400000 then raise exception 'That photo is too big.'; end if;
  perform pg_advisory_xact_lock(hashtext('league_photos'));
  select created_by into owner from public.leagues where id = p_league;
  if (select coalesce(sum(f.size), 0) from public.league_photos f join public.leagues l on l.id = f.league_id
      where l.created_by = owner and not (f.league_id = p_league and f.spot = p_spot)) + length(p_data) > 20000000 then
    raise exception 'Your league is out of photo space. Remove some photos first.';
  end if;
  if (select coalesce(sum(size), 0) from public.league_photos) + length(p_data) > 250000000 then
    raise exception 'The site is out of photo space. Tell the person who runs it.';
  end if;
  insert into public.league_photos (league_id, spot, data, size) values (p_league, p_spot, p_data, length(p_data))
    on conflict (league_id, spot) do update set data = excluded.data, size = excluded.size, at = clock_timestamp();
end $$;

-- Called by MPFFL when someone without an account row signs in there: from then on the commissioner sees them as usual.
create or replace function public.mpffl_arrive() returns void language sql security definer set search_path = '' as $$
  insert into public.profiles (id, email) select id, coalesce(email, '') from auth.users where id = auth.uid() on conflict (id) do nothing
$$;

-- MPFFL's password, for its commissioner only. Made the first time it is asked for; p_new makes another, and the old one stops working.
create or replace function public.mpffl_password(p_new boolean default false) returns text language plpgsql security definer set search_path = '' as $$
declare now_is text;
begin
  if not public.is_admin() then raise exception 'Only the commissioner can see the password.'; end if;
  perform pg_advisory_xact_lock(hashtext('mpffl_password'));
  select value into now_is from public.site_settings where key = 'mpffl_password';
  if now_is is null or p_new then
    now_is := public.x_password();
    insert into public.site_settings (key, value) values ('mpffl_password', now_is) on conflict (key) do update set value = excluded.value;
  end if;
  return substr(now_is, 1, 4) || '-' || substr(now_is, 5);
end $$;

/* ---------- who may call what ---------- */

do $$
declare f record;
begin
  for f in select p.oid::regprocedure as name, p.proname from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in
    ('x_me', 'x_admin', 'x_member', 'league_look', 'league_photos', 'save_look', 'save_photo', 'x_password', 'x_name', 'x_team', 'x_email_admins', 'x_email_mpffl', 'mpffl_password', 'my_home', 'add_league', 'join_league', 'cancel_request', 'league_people',
     'answer_request', 'assign_team', 'remove_member', 'new_password', 'leave_league', 'delete_league', 'mpffl_arrive') loop
    execute format('revoke all on function %s from public, anon, authenticated', f.name);
    if f.proname not like 'x\_%' then execute format('grant execute on function %s to authenticated', f.name); end if;
  end loop;
end $$;

select case when count(*) = 6 and bool_and(relrowsecurity) then 'OK' else 'PROBLEM' end || ' tables are locked' as result
  from pg_class where relnamespace = 'public'::regnamespace and relname in ('leagues', 'members', 'join_requests', 'password_tries', 'site_settings', 'league_photos')
union all
select case when not has_table_privilege('authenticated', 'public.leagues', 'select') and not has_table_privilege('anon', 'public.leagues', 'select')
  and not has_table_privilege('authenticated', 'public.league_photos', 'select') and not has_table_privilege('anon', 'public.league_photos', 'select') then 'OK' else 'PROBLEM' end || ' passwords and photos cannot be read directly'
union all
select case when has_function_privilege('authenticated', 'public.join_league(text, text)', 'execute') and not has_function_privilege('anon', 'public.join_league(text, text)', 'execute')
  and not has_function_privilege('authenticated', 'public.x_email_admins(uuid)', 'execute') and not has_function_privilege('anon', 'public.mpffl_password(boolean)', 'execute') then 'OK' else 'PROBLEM' end || ' only signed-in people can use the site';
