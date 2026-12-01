-- MPFFL accounts and saved choices.
-- Run once in Supabase: SQL Editor > New query, paste all of this, press Run. Running it again is safe.

-- One row for each account. The commissioner gives it a team; several accounts can share a team.
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null default '',
  team_id text check (team_id in (
    'wyatt', 'xavier', 'leif', 'zane-x-charlie', 'adrian', 'dalton', 'rob-t', 'trey',
    'robby', 'griff-x-lucca', 'marco', 'ludda', 'qasim', 'dylan', 'will-t', 'diego')),
  is_admin boolean not null default false,
  created_at timestamptz not null default now()
);

-- Make that row as soon as someone signs up.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, email) values (new.id, coalesce(new.email, '')) on conflict (id) do nothing;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- Accounts made before this script ran.
insert into public.profiles (id, email)
  select id, coalesce(email, '') from auth.users on conflict (id) do nothing;

-- Who is asking.
create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles where id = (select auth.uid()) and is_admin)
$$;

create or replace function public.my_team() returns text
language sql stable security definer set search_path = '' as $$
  select team_id from public.profiles where id = (select auth.uid())
$$;

-- Holdovers, toppers, BUK Tokens and rookie holdovers: one row for each player a team keeps.
create table if not exists public.team_choices (
  season int not null,
  player_key text not null check (length(player_key) <= 80),
  team_id text not null,
  details jsonb not null check (length(details::text) <= 2000),
  updated_at timestamptz not null default now(),
  primary key (season, team_id, player_key)
);
-- One row for each team and player, so that no team's row can get in another team's way.
alter table public.team_choices drop constraint if exists team_choices_pkey;
alter table public.team_choices add constraint team_choices_pkey primary key (season, team_id, player_key);

-- Things the commissioner saves for everyone to see: the team ranks, and when the auction and draft start.
create table if not exists public.league_state (
  kind text primary key check (kind in ('ranks', 'dates')),
  data jsonb not null check (length(data::text) <= 100000),
  updated_at timestamptz not null default now()
);
alter table public.league_state drop constraint if exists league_state_kind_check;
alter table public.league_state add constraint league_state_kind_check check (kind in ('ranks', 'dates'));

-- Locks: without a rule below that allows it, nobody can read or change anything.
alter table public.profiles enable row level security;
alter table public.team_choices enable row level security;
alter table public.league_state enable row level security;

revoke all on public.profiles, public.team_choices, public.league_state from anon, authenticated;
grant select on public.profiles to authenticated;
grant update (team_id) on public.profiles to authenticated; -- admin status can only be set here, in the SQL Editor
grant select, insert, update, delete on public.team_choices to authenticated;
grant select on public.league_state to anon, authenticated;
grant insert, update on public.league_state to authenticated;

-- Accounts: you see your own; the commissioner sees all and assigns teams.
drop policy if exists "see own account" on public.profiles;
create policy "see own account" on public.profiles for select to authenticated
  using (id = (select auth.uid()) or public.is_admin());

drop policy if exists "commissioner assigns teams" on public.profiles;
create policy "commissioner assigns teams" on public.profiles for update to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- Choices: league members can see them; only that team (or the commissioner) can change them.
drop policy if exists "members see choices" on public.team_choices;
create policy "members see choices" on public.team_choices for select to authenticated
  using (public.my_team() is not null or public.is_admin());

drop policy if exists "team adds its choices" on public.team_choices;
create policy "team adds its choices" on public.team_choices for insert to authenticated
  with check (team_id = public.my_team() or public.is_admin());

drop policy if exists "team changes its choices" on public.team_choices;
create policy "team changes its choices" on public.team_choices for update to authenticated
  using (team_id = public.my_team() or public.is_admin())
  with check (team_id = public.my_team() or public.is_admin());

drop policy if exists "team removes its choices" on public.team_choices;
create policy "team removes its choices" on public.team_choices for delete to authenticated
  using (team_id = public.my_team() or public.is_admin());

-- League settings: everyone reads, only the commissioner writes.
drop policy if exists "everyone reads" on public.league_state;
create policy "everyone reads" on public.league_state for select to anon, authenticated using (true);

drop policy if exists "commissioner adds" on public.league_state;
create policy "commissioner adds" on public.league_state for insert to authenticated with check (public.is_admin());

drop policy if exists "commissioner changes" on public.league_state;
create policy "commissioner changes" on public.league_state for update to authenticated
  using (public.is_admin()) with check (public.is_admin());
