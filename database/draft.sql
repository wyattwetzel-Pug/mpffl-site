-- MPFFL online rookie draft. Paste into Supabase: SQL Editor > New query, then press Run. Safe to run again.
-- (database/setup.sql must have been run first.) The last part tests the locks on a made-up season,
-- undoes everything the test did, and lists the results.

-- The draft order for a season.
create table if not exists public.draft_setup (
  season int primary key,
  from_order text[] not null,  -- the team each of picks 1 to 16 started with
  holders text[] not null,     -- the team that makes each of picks 1 to 32
  started_at timestamptz,      -- fixed once a pick or skip is recorded
  updated_at timestamptz not null default now()
);

-- Everything that happens: picks, picks the commissioner opens early, pauses and resumes.
create table if not exists public.draft_events (
  id bigint generated always as identity primary key,
  season int not null,
  kind text not null check (kind in ('pick', 'skip')),
  number int,
  team_id text,
  player_key text check (length(player_key) <= 80),
  player jsonb check (length(player::text) <= 600),
  at timestamptz not null default clock_timestamp()
);
alter table public.draft_events drop constraint if exists draft_events_kind_check;
alter table public.draft_events add constraint draft_events_kind_check check (kind in ('pick', 'skip', 'pause', 'resume'));
create unique index if not exists draft_one_pick on public.draft_events (season, number) where kind = 'pick';
create unique index if not exists draft_one_player on public.draft_events (season, player_key) where kind = 'pick';

-- Nobody reads or writes these tables directly. Only the functions below do, after checking who is asking.
alter table public.draft_setup enable row level security;
alter table public.draft_events enable row level security;
revoke all on public.draft_setup, public.draft_events from anon, authenticated;

-- When the draft starts: the saved start time, until something has happened.
create or replace function public.draft_starts(p_season int) returns timestamptz
language plpgsql security definer set search_path = '' as $$
declare
  fixed timestamptz;
  saved jsonb;
begin
  select s.started_at into fixed from public.draft_setup s where s.season = p_season;
  if fixed is not null then return fixed; end if;
  select l.data into saved from public.league_state l where l.kind = 'dates';
  if saved->>'season' = p_season::text and coalesce(saved->>'draft', '') <> '' then
    return (saved->>'draft')::timestamptz;
  end if;
  return null;
end $$;

-- Whether the commissioner has the draft paused.
create or replace function public.draft_paused(p_season int) returns boolean
language sql security definer set search_path = '' as $$
  select coalesce((select d.kind = 'pause' from public.draft_events d
    where d.season = p_season and d.kind in ('pause', 'resume') order by d.id desc limit 1), false)
$$;

-- How far the draft has got at a moment: the latest pick that has opened, and when its 12 hours began.
-- The next pick opens when the 12 hours run out, or as soon as every open pick has been made.
-- A pick that has opened stays open until it is made. While the draft is paused the 12 hours stand still.
-- site/draft-engine.js (timeline) takes the same steps.
create or replace function public.draft_clock(p_season int, p_now timestamptz)
returns table (starts timestamptz, opened int, clock_from timestamptz)
language plpgsql security definer set search_path = '' as $$
declare
  v_starts timestamptz := public.draft_starts(p_season);
  v_opened int := 1;
  v_from timestamptz;
  v_made int[] := '{}';
  v_paused timestamptz;
  e record;
begin
  if v_starts is null or p_now < v_starts or not exists (select 1 from public.draft_setup s where s.season = p_season) then
    return query select v_starts, 0, null::timestamptz;
    return;
  end if;
  v_from := v_starts;
  for e in select d.kind, d.number, d.at from public.draft_events d where d.season = p_season order by d.id loop
    while v_paused is null and v_opened < 32 and v_from + interval '12 hours' <= e.at loop
      v_opened := v_opened + 1;
      v_from := v_from + interval '12 hours';
    end loop;
    if e.kind = 'pause' then
      v_paused := coalesce(v_paused, e.at);
    elsif e.kind = 'resume' then
      v_from := v_from + coalesce(e.at - v_paused, interval '0');
      v_paused := null;
    elsif e.kind = 'pick' then
      v_made := v_made || e.number;
      if v_opened < 32 and not exists (select 1 from generate_series(1, v_opened) g (n) where not (g.n = any (v_made))) then
        v_opened := v_opened + 1;
        v_from := e.at;
      end if;
    elsif v_opened < 32 then
      v_opened := v_opened + 1;
      v_from := e.at;
    end if;
  end loop;
  while v_opened < 32 and v_from + interval '12 hours' <= coalesce(v_paused, p_now) loop
    v_opened := v_opened + 1;
    v_from := v_from + interval '12 hours';
  end loop;
  return query select v_starts, v_opened, v_from;
end $$;

-- What everyone may see. Times are in milliseconds; "now" lets each device match the server's clock.
create or replace function public.draft_view(p_season int) returns jsonb
language sql security definer set search_path = '' as $$
  select jsonb_build_object(
    'now', floor(extract(epoch from clock_timestamp()) * 1000),
    'starts', floor(extract(epoch from public.draft_starts(p_season)) * 1000),
    'order', (select to_jsonb(s.from_order) from public.draft_setup s where s.season = p_season),
    'holders', (select to_jsonb(s.holders) from public.draft_setup s where s.season = p_season),
    'events', coalesce((select jsonb_agg(jsonb_build_object('kind', d.kind, 'number', d.number, 'team', d.team_id,
        'player', d.player, 'at', floor(extract(epoch from d.at) * 1000)) order by d.id)
      from public.draft_events d where d.season = p_season), '[]'::jsonb))
$$;

-- Make a pick: only for an open pick, only by the team holding it (or the commissioner).
create or replace function public.draft_pick(p_season int, p_number int, p_player jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  setup public.draft_setup;
  clock record;
  moment timestamptz;
  v_key text := coalesce(p_player->>'key', '');
  v_name text := btrim(coalesce(p_player->>'name', ''));
  v_pos text := coalesce(p_player->>'pos', '');
  v_nfl text := coalesce(p_player->>'nfl', '');
  v_sleeper text := coalesce(p_player->>'sleeper', '');
begin
  if (select auth.uid()) is null then raise exception 'Sign in to make a pick.'; end if;
  -- Picks are taken one at a time, so two people cannot take the same player.
  select * into setup from public.draft_setup s where s.season = p_season for update;
  if not found then raise exception 'The draft order has not been saved yet.'; end if;
  moment := clock_timestamp();
  select * into clock from public.draft_clock(p_season, moment);
  if clock.opened = 0 then raise exception 'The draft has not started.'; end if;
  if public.draft_paused(p_season) then raise exception 'The draft is paused.'; end if;
  if p_number is null or p_number < 1 or p_number > clock.opened then raise exception 'That pick is not open yet.'; end if;
  if not public.is_admin() and setup.holders[p_number] is distinct from public.my_team() then
    raise exception 'Only the team holding that pick can make it.';
  end if;
  if exists (select 1 from public.draft_events d where d.season = p_season and d.kind = 'pick' and d.number = p_number) then
    raise exception 'That pick has already been made.';
  end if;
  if length(v_key) not between 1 and 80 or length(v_name) not between 1 and 60 or v_pos not in ('QB', 'RB', 'WR', 'TE', 'K')
     or length(v_nfl) > 5 or v_sleeper !~ '^[0-9]{0,12}$' then
    raise exception 'That player could not be read.';
  end if;
  if exists (select 1 from public.draft_events d where d.season = p_season and d.kind = 'pick' and d.player_key = v_key) then
    raise exception '% has already been drafted.', v_name;
  end if;
  insert into public.draft_events (season, kind, number, team_id, player_key, player, at)
    values (p_season, 'pick', p_number, setup.holders[p_number], v_key,
      jsonb_build_object('key', v_key, 'name', v_name, 'pos', v_pos, 'nfl', v_nfl, 'sleeper', v_sleeper), moment);
  update public.draft_setup s set started_at = coalesce(s.started_at, clock.starts) where s.season = p_season;
end $$;

-- Commissioner: save the draft order.
create or replace function public.draft_set_order(p_season int, p_order text[], p_holders text[]) returns void
language plpgsql security definer set search_path = '' as $$
declare
  teams constant text[] := array['wyatt', 'xavier', 'leif', 'zane-x-charlie', 'adrian', 'dalton', 'rob-t', 'trey',
    'robby', 'griff-x-lucca', 'marco', 'ludda', 'qasim', 'dylan', 'will-t', 'diego'];
begin
  if not coalesce(public.is_admin(), false) then raise exception 'Only the commissioner can set the draft order.'; end if;
  if coalesce(array_length(p_order, 1), 0) <> 16 or coalesce(array_length(p_holders, 1), 0) <> 32
     or not (p_order @> teams) or not coalesce((select bool_and(coalesce(h = any (teams), false)) from unnest(p_holders) h), false) then
    raise exception 'Give every team one place in the draft order.';
  end if;
  insert into public.draft_setup (season, from_order, holders) values (p_season, p_order, p_holders)
    on conflict (season) do update set from_order = excluded.from_order, holders = excluded.holders, updated_at = now();
end $$;

-- Commissioner: open the next pick now. The picks before it stay open.
create or replace function public.draft_skip(p_season int) returns void
language plpgsql security definer set search_path = '' as $$
declare
  clock record;
  moment timestamptz;
begin
  if not coalesce(public.is_admin(), false) then raise exception 'Only the commissioner can do that.'; end if;
  perform 1 from public.draft_setup s where s.season = p_season for update;
  moment := clock_timestamp();
  select * into clock from public.draft_clock(p_season, moment);
  if clock.opened = 0 then raise exception 'The draft has not started.'; end if;
  if public.draft_paused(p_season) then raise exception 'The draft is paused.'; end if;
  if clock.opened >= 32 then raise exception 'Every pick is already open.'; end if;
  insert into public.draft_events (season, kind, at) values (p_season, 'skip', moment);
  update public.draft_setup s set started_at = coalesce(s.started_at, clock.starts) where s.season = p_season;
end $$;

-- Commissioner: pause the draft, or let it carry on with the time that was left.
create or replace function public.draft_pause(p_season int, p_paused boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
  clock record;
  moment timestamptz;
begin
  if not coalesce(public.is_admin(), false) then raise exception 'Only the commissioner can do that.'; end if;
  perform 1 from public.draft_setup s where s.season = p_season for update;
  moment := clock_timestamp();
  select * into clock from public.draft_clock(p_season, moment);
  if clock.opened = 0 then raise exception 'The draft has not started.'; end if;
  if public.draft_paused(p_season) = coalesce(p_paused, false) then return; end if;
  insert into public.draft_events (season, kind, at)
    values (p_season, case when p_paused then 'pause' else 'resume' end, moment);
  update public.draft_setup s set started_at = coalesce(s.started_at, clock.starts) where s.season = p_season;
end $$;

-- Commissioner: take back the last pick or skip.
create or replace function public.draft_undo(p_season int) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not coalesce(public.is_admin(), false) then raise exception 'Only the commissioner can do that.'; end if;
  perform 1 from public.draft_setup s where s.season = p_season for update;
  delete from public.draft_events d where d.id =
    (select max(x.id) from public.draft_events x where x.season = p_season and x.kind in ('pick', 'skip'));
  if not found then raise exception 'There is nothing to undo.'; end if;
  update public.draft_setup s set started_at = null
    where s.season = p_season and not exists (select 1 from public.draft_events d where d.season = p_season);
end $$;

-- Commissioner: erase every pick. The order is kept.
create or replace function public.draft_clear(p_season int) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not coalesce(public.is_admin(), false) then raise exception 'Only the commissioner can do that.'; end if;
  perform 1 from public.draft_setup s where s.season = p_season for update;
  delete from public.draft_events d where d.season = p_season;
  update public.draft_setup s set started_at = null where s.season = p_season;
end $$;

-- Who may call what. The clock functions are only used by the others.
revoke all on function public.draft_starts(int), public.draft_clock(int, timestamptz), public.draft_view(int),
  public.draft_pick(int, int, jsonb), public.draft_set_order(int, text[], text[]), public.draft_skip(int),
  public.draft_undo(int), public.draft_clear(int), public.draft_paused(int), public.draft_pause(int, boolean)
  from public, anon, authenticated;
grant execute on function public.draft_view(int) to anon, authenticated;
grant execute on function public.draft_pick(int, int, jsonb), public.draft_set_order(int, text[], text[]),
  public.draft_skip(int), public.draft_undo(int), public.draft_clear(int), public.draft_pause(int, boolean) to authenticated;

-- Make the new functions available to the website straight away.
notify pgrst, 'reload schema';

-- The test.
create or replace function pg_temp.draft_check()
returns table (check_number int, what_was_tried text, result text)
language plpgsql as $$
declare
  tester uuid;
  tried text[] := '{}';
  outcome text[] := '{}';
  holders text[];
  teams text[] := array['wyatt', 'trey', 'xavier', 'leif', 'zane-x-charlie', 'adrian', 'dalton', 'rob-t',
    'robby', 'griff-x-lucca', 'marco', 'ludda', 'qasim', 'dylan', 'will-t', 'diego'];
  opened int;
  rookie jsonb := '{"key": "test-one-qb", "name": "Test One", "pos": "QB"}';
  other jsonb := '{"key": "test-two-rb", "name": "Test Two", "pos": "RB"}';
begin
  select p.id into tester from public.profiles p order by p.created_at limit 1;
  if tester is null then
    return query select 0, 'There is no account to test with'::text, 'PROBLEM'::text;
    return;
  end if;
  holders := teams || teams;

  begin -- everything in this block is undone by the error raised at its end
    -- Season 1900 is made up. Its draft started 13 hours ago, so the first team (Wyatt) has run out of time.
    insert into public.draft_setup (season, from_order, holders) values (1900, teams, holders);
    insert into public.league_state (kind, data)
      values ('dates', jsonb_build_object('season', 1900, 'draft', now() - interval '13 hours'))
      on conflict (kind) do update set data = excluded.data;
    update public.profiles set is_admin = false, team_id = 'trey' where id = tester;
    perform set_config('request.jwt.claims', json_build_object('sub', tester, 'role', 'authenticated')::text, true);
    perform set_config('request.jwt.claim.sub', tester::text, true);

    select c.opened into opened from public.draft_clock(1900, clock_timestamp()) c;
    tried := tried || 'After 12 hours the second team may pick too'::text;
    outcome := outcome || (case when opened = 2 then 'OK' else 'PROBLEM' end)::text;

    set local role authenticated;

    tried := tried || 'An owner makes another team''s pick'::text;
    begin
      perform public.draft_pick(1900, 1, rookie);
      outcome := outcome || 'PROBLEM - allowed'::text;
    exception when raise_exception then outcome := outcome || 'OK - blocked'::text;
    end;

    tried := tried || 'An owner picks before their pick opens'::text;
    begin
      perform public.draft_pick(1900, 18, rookie);
      outcome := outcome || 'PROBLEM - allowed'::text;
    exception when raise_exception then outcome := outcome || 'OK - blocked'::text;
    end;

    tried := tried || 'An owner makes their OWN open pick (should work)'::text;
    begin
      perform public.draft_pick(1900, 2, rookie);
      outcome := outcome || 'OK - allowed'::text;
    exception when others then outcome := outcome || ('PROBLEM - ' || sqlerrm)::text;
    end;

    tried := tried || 'An owner makes the same pick twice'::text;
    begin
      perform public.draft_pick(1900, 2, other);
      outcome := outcome || 'PROBLEM - allowed'::text;
    exception when raise_exception then outcome := outcome || 'OK - blocked'::text;
    end;

    reset role;
    select c.opened into opened from public.draft_clock(1900, clock_timestamp()) c;
    tried := tried || 'The third team waits while the first has not picked'::text;
    outcome := outcome || (case when opened = 2 then 'OK' else 'PROBLEM' end)::text;
    set local role authenticated;

    tried := tried || 'An owner undoes a pick'::text;
    begin
      perform public.draft_undo(1900);
      outcome := outcome || 'PROBLEM - allowed'::text;
    exception when raise_exception then outcome := outcome || 'OK - blocked'::text;
    end;

    tried := tried || 'An owner changes the draft order'::text;
    begin
      perform public.draft_set_order(1900, teams, holders);
      outcome := outcome || 'PROBLEM - allowed'::text;
    exception when raise_exception then outcome := outcome || 'OK - blocked'::text;
    end;

    tried := tried || 'An owner pauses the draft'::text;
    begin
      perform public.draft_pause(1900, true);
      outcome := outcome || 'PROBLEM - allowed'::text;
    exception when raise_exception then outcome := outcome || 'OK - blocked'::text;
    end;

    tried := tried || 'An owner writes into the draft directly'::text;
    begin
      insert into public.draft_events (season, kind) values (1900, 'skip');
      outcome := outcome || 'PROBLEM - allowed'::text;
    exception when insufficient_privilege then outcome := outcome || 'OK - blocked'::text;
    end;

    -- The same account as commissioner.
    reset role;
    update public.profiles set is_admin = true where id = tester;
    set local role authenticated;

    tried := tried || 'The commissioner drafts a player who is already taken'::text;
    begin
      perform public.draft_pick(1900, 1, rookie);
      outcome := outcome || 'PROBLEM - allowed'::text;
    exception when raise_exception then outcome := outcome || 'OK - blocked'::text;
    end;

    tried := tried || 'While the commissioner has it paused, nobody can pick'::text;
    begin
      perform public.draft_pause(1900, true);
      begin
        perform public.draft_pick(1900, 1, other);
        outcome := outcome || 'PROBLEM - allowed'::text;
      exception when raise_exception then outcome := outcome || 'OK - blocked'::text;
      end;
      perform public.draft_pause(1900, false);
    exception when others then outcome := outcome || ('PROBLEM - ' || sqlerrm)::text;
    end;

    tried := tried || 'The commissioner makes the late pick (should work)'::text;
    begin
      perform public.draft_pick(1900, 1, other);
      outcome := outcome || 'OK - allowed'::text;
    exception when others then outcome := outcome || ('PROBLEM - ' || sqlerrm)::text;
    end;

    reset role;
    select c.opened into opened from public.draft_clock(1900, clock_timestamp()) c;
    tried := tried || 'Once both have picked, the third team is up'::text;
    outcome := outcome || (case when opened = 3 then 'OK' else 'PROBLEM' end)::text;

    -- A visitor who has not signed in.
    perform set_config('request.jwt.claims', '', true);
    perform set_config('request.jwt.claim.sub', '', true);
    set local role anon;

    tried := tried || 'A signed-out visitor watches the draft (should work)'::text;
    begin
      outcome := outcome || (case when jsonb_array_length(public.draft_view(1900)->'events') = 4 then 'OK - allowed' else 'PROBLEM' end)::text;
    exception when others then outcome := outcome || ('PROBLEM - ' || sqlerrm)::text;
    end;

    tried := tried || 'A signed-out visitor makes a pick'::text;
    begin
      perform public.draft_pick(1900, 3, '{"key": "test-three-wr", "name": "Test Three", "pos": "WR"}');
      outcome := outcome || 'PROBLEM - allowed'::text;
    exception when insufficient_privilege or raise_exception then outcome := outcome || 'OK - blocked'::text;
    end;

    reset role;
    raise exception using errcode = 'P0001', message = 'undo the test';
  exception when raise_exception then
    if sqlerrm <> 'undo the test' then raise; end if; -- the changes made above are now undone
  end;

  return query select i, tried[i], outcome[i] from generate_subscripts(tried, 1) as i;
end $$;

select * from pg_temp.draft_check();
