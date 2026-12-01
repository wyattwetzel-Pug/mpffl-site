-- MPFFL Game of the Week voting.
-- Paste into Supabase: SQL Editor > New query, then press Run. Safe to run again.
-- (database/setup.sql must have been run first.) The last part tests the locks on a made-up season,
-- undoes everything the test did, and lists the results.
--
-- The website picks the game of the week from the standings (site/gotw.js). The first vote of a week writes
-- that game down, and every later vote has to be about the same game. The database decides who may vote and
-- when: one vote for each team, never changed, from the week's opening until its first NFL kickoff.

-- The first NFL kickoff of each week. Voting closes then. Add each new season here.
create table if not exists public.gotw_weeks (
  season int not null,
  week int not null,
  kickoff timestamptz not null,
  primary key (season, week)
);
insert into public.gotw_weeks (season, week, kickoff) values
  (2026, 1, '2026-09-10 00:20+00'), (2026, 2, '2026-09-18 00:15+00'), (2026, 3, '2026-09-25 00:15+00'),
  (2026, 4, '2026-10-02 00:15+00'), (2026, 5, '2026-10-09 00:15+00'), (2026, 6, '2026-10-16 00:15+00'),
  (2026, 7, '2026-10-23 00:15+00'), (2026, 8, '2026-10-30 00:15+00'), (2026, 9, '2026-11-06 01:15+00'),
  (2026, 10, '2026-11-13 01:15+00'), (2026, 11, '2026-11-20 01:15+00'), (2026, 12, '2026-11-26 01:00+00'),
  (2026, 13, '2026-12-04 01:15+00'), (2026, 14, '2026-12-11 01:15+00'), (2026, 15, '2026-12-18 01:15+00'),
  (2026, 16, '2026-12-25 01:15+00'), (2026, 17, '2027-01-01 01:15+00')
on conflict (season, week) do update set kickoff = excluded.kickoff;

-- The game being voted on.
create table if not exists public.gotw_games (
  season int not null,
  week int not null,
  team_a text not null,
  team_b text not null,
  set_by text not null,  -- the team that voted first
  set_at timestamptz not null default clock_timestamp(),
  primary key (season, week)
);
-- One row for each team and week, so a team can only ever vote once.
create table if not exists public.gotw_votes (
  season int not null,
  week int not null,
  team_id text not null,
  pick text not null,
  voted_at timestamptz not null default clock_timestamp(),
  primary key (season, week, team_id),
  foreign key (season, week) references public.gotw_games (season, week) on delete cascade
);

-- Marks a vote the commissioner entered or changed for a team.
alter table public.gotw_votes add column if not exists by_commissioner boolean not null default false;

-- Nobody reads or writes these tables directly. Only the functions below do, after checking who is asking.
alter table public.gotw_weeks enable row level security;
alter table public.gotw_games enable row level security;
alter table public.gotw_votes enable row level security;
revoke all on public.gotw_weeks, public.gotw_games, public.gotw_votes from anon, authenticated;

-- Voting opens at 6 in the morning, Eastern time, on the Tuesday before the week's first kickoff.
-- Week 1 is open as soon as this is set up.
create or replace function public.gotw_opens(p_week int, p_kickoff timestamptz) returns timestamptz
language sql stable set search_path = '' as $$
  select case when p_week = 1 then '2000-01-01 00:00+00'::timestamptz
    else (date_trunc('week', p_kickoff at time zone 'America/New_York') + interval '1 day 6 hours') at time zone 'America/New_York' end
$$;

-- What the asker may see. Until kickoff, a team sees only its own vote; the commissioner sees all of them.
create or replace function public.gotw_view(p_season int) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  mine text := coalesce(public.my_team(), '');
  boss boolean := coalesce(public.is_admin(), false);
  right_now timestamptz := clock_timestamp();
begin
  return jsonb_build_object('now', floor(extract(epoch from right_now) * 1000)::bigint, 'weeks', coalesce((
    select jsonb_agg(jsonb_build_object(
      'week', w.week,
      'opens', floor(extract(epoch from public.gotw_opens(w.week, w.kickoff)) * 1000)::bigint,
      'kickoff', floor(extract(epoch from w.kickoff) * 1000)::bigint,
      'a', g.team_a, 'b', g.team_b, 'setBy', case when boss or w.kickoff <= right_now then g.set_by end,
      'voted', (select count(*) from public.gotw_votes v where v.season = w.season and v.week = w.week),
      'votes', coalesce((select jsonb_agg(jsonb_build_object('team', v.team_id, 'pick', v.pick,
          'at', floor(extract(epoch from v.voted_at) * 1000)::bigint, 'entered', v.by_commissioner) order by v.voted_at, v.team_id)
        from public.gotw_votes v where v.season = w.season and v.week = w.week
          and (boss or w.kickoff <= right_now or v.team_id = mine)), '[]'::jsonb))
      order by w.week)
    from public.gotw_weeks w left join public.gotw_games g on g.season = w.season and g.week = w.week
    where w.season = p_season), '[]'::jsonb));
end $$;

-- A vote. It is always for the asker's own team: there is no way to name another one.
create or replace function public.gotw_vote(p_season int, p_week int, p_a text, p_b text, p_pick text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  mine text := public.my_team();
  teams constant text[] := array['wyatt', 'xavier', 'leif', 'zane-x-charlie', 'adrian', 'dalton', 'rob-t', 'trey',
    'robby', 'griff-x-lucca', 'marco', 'ludda', 'qasim', 'dylan', 'will-t', 'diego'];
  w public.gotw_weeks;
  g public.gotw_games;
begin
  if (select auth.uid()) is null then raise exception 'Sign in first.'; end if;
  if mine is null then raise exception 'Your account does not have a team yet.'; end if;
  select * into w from public.gotw_weeks x where x.season = p_season and x.week = p_week;
  if not found then raise exception 'There is no voting for that week.'; end if;
  if clock_timestamp() < public.gotw_opens(w.week, w.kickoff) then raise exception 'Voting for that week is not open yet.'; end if;
  if clock_timestamp() >= w.kickoff then raise exception 'Voting for that week is closed. The games have started.'; end if;
  if p_a is null or p_b is null or p_a = p_b or not (p_a = any (teams)) or not (p_b = any (teams)) then
    raise exception 'That game could not be read.';
  end if;
  if p_pick is distinct from p_a and p_pick is distinct from p_b then raise exception 'Pick one of the two teams in the game.'; end if;
  -- One vote at a time for a week, so that two votes cannot write down two different games.
  perform pg_advisory_xact_lock(hashtext('mpffl.gotw'), p_season * 100 + p_week);
  if exists (select 1 from public.gotw_votes v where v.season = p_season and v.week = p_week and v.team_id = mine) then
    raise exception 'Your team already voted. A vote cannot be changed.';
  end if;
  select * into g from public.gotw_games x where x.season = p_season and x.week = p_week;
  if not found then
    insert into public.gotw_games (season, week, team_a, team_b, set_by) values (p_season, p_week, p_a, p_b, mine);
  elsif not ((g.team_a = p_a and g.team_b = p_b) or (g.team_a = p_b and g.team_b = p_a)) then
    raise exception 'The game of the week has changed. Reload the page and vote again.';
  end if;
  insert into public.gotw_votes (season, week, team_id, pick) values (p_season, p_week, mine, p_pick);
end $$;

-- Commissioner: enters, changes or (with no pick) removes a team's vote while the week's voting is open. Such a
-- vote is marked. The commissioner's own team can be entered once, and then not changed, like any team's.
create or replace function public.gotw_admin_vote(p_season int, p_week int, p_team text, p_a text, p_b text, p_pick text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  teams constant text[] := array['wyatt', 'xavier', 'leif', 'zane-x-charlie', 'adrian', 'dalton', 'rob-t', 'trey',
    'robby', 'griff-x-lucca', 'marco', 'ludda', 'qasim', 'dylan', 'will-t', 'diego'];
  own boolean;
  w public.gotw_weeks;
  g public.gotw_games;
begin
  if not coalesce(public.is_admin(), false) then raise exception 'Only the commissioner can do that.'; end if;
  if p_team is null or not (p_team = any (teams)) then raise exception 'Choose a team.'; end if;
  own := coalesce(public.my_team() = p_team, false);
  select * into w from public.gotw_weeks x where x.season = p_season and x.week = p_week;
  if not found then raise exception 'There is no voting for that week.'; end if;
  if clock_timestamp() < public.gotw_opens(w.week, w.kickoff) then raise exception 'Voting for that week is not open yet.'; end if;
  if clock_timestamp() >= w.kickoff then raise exception 'Voting for that week is closed. The games have started.'; end if;
  perform pg_advisory_xact_lock(hashtext('mpffl.gotw'), p_season * 100 + p_week);
  if own and exists (select 1 from public.gotw_votes v where v.season = p_season and v.week = p_week and v.team_id = p_team) then
    raise exception 'Your own team already voted. A vote cannot be changed.';
  end if;
  if coalesce(p_pick, '') = '' then
    delete from public.gotw_votes v where v.season = p_season and v.week = p_week and v.team_id = p_team;
    -- With no votes left, the game is open to being chosen again.
    delete from public.gotw_games x where x.season = p_season and x.week = p_week
      and not exists (select 1 from public.gotw_votes v where v.season = p_season and v.week = p_week);
    return;
  end if;
  if p_a is null or p_b is null or p_a = p_b or not (p_a = any (teams)) or not (p_b = any (teams)) then
    raise exception 'That game could not be read.';
  end if;
  if p_pick is distinct from p_a and p_pick is distinct from p_b then raise exception 'Pick one of the two teams in the game.'; end if;
  select * into g from public.gotw_games x where x.season = p_season and x.week = p_week;
  if not found then
    insert into public.gotw_games (season, week, team_a, team_b, set_by) values (p_season, p_week, p_a, p_b, p_team);
  elsif not ((g.team_a = p_a and g.team_b = p_b) or (g.team_a = p_b and g.team_b = p_a)) then
    raise exception 'The game of the week has changed. Reload the page and try again.';
  end if;
  insert into public.gotw_votes (season, week, team_id, pick, by_commissioner) values (p_season, p_week, p_team, p_pick, not own)
    on conflict (season, week, team_id) do update set pick = excluded.pick, by_commissioner = true, voted_at = clock_timestamp()
    where public.gotw_votes.pick is distinct from excluded.pick;
end $$;

-- Commissioner: clears a week (its game and its votes), if the wrong game was written down.
create or replace function public.gotw_reset(p_season int, p_week int) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not coalesce(public.is_admin(), false) then raise exception 'Only the commissioner can do that.'; end if;
  delete from public.gotw_games g where g.season = p_season and g.week = p_week;
end $$;

-- Who may call what.
revoke all on function public.gotw_opens(int, timestamptz), public.gotw_view(int),
  public.gotw_vote(int, int, text, text, text), public.gotw_reset(int, int),
  public.gotw_admin_vote(int, int, text, text, text, text) from public, anon, authenticated;
grant execute on function public.gotw_view(int) to anon, authenticated;
grant execute on function public.gotw_vote(int, int, text, text, text), public.gotw_reset(int, int),
  public.gotw_admin_vote(int, int, text, text, text, text) to authenticated;

-- Make the new functions available to the website straight away.
notify pgrst, 'reload schema';

-- The test.
create or replace function pg_temp.gotw_check()
returns table (check_number int, what_was_tried text, result text)
language plpgsql as $$
declare
  tester uuid;
  tried text[] := '{}';
  outcome text[] := '{}';
  seen jsonb;
begin
  select p.id into tester from public.profiles p order by p.created_at limit 1;
  if tester is null then
    return query select 0, 'There is no account to test with'::text, 'PROBLEM'::text;
    return;
  end if;

  begin -- everything in this block is undone by the error raised at its end
    -- Season 1900 is made up: week 1 is open, week 2 has kicked off and week 3 has not opened.
    delete from public.gotw_games g where g.season = 1900;
    insert into public.gotw_weeks (season, week, kickoff) values
      (1900, 1, clock_timestamp() + interval '1 day'), (1900, 2, clock_timestamp() - interval '1 hour'),
      (1900, 3, clock_timestamp() + interval '30 days')
      on conflict (season, week) do update set kickoff = excluded.kickoff;
    insert into public.gotw_games (season, week, team_a, team_b, set_by) values (1900, 2, 'leif', 'xavier', 'marco');
    insert into public.gotw_votes (season, week, team_id, pick) values (1900, 2, 'marco', 'leif');
    -- This account becomes an ordinary Trey owner.
    update public.profiles set is_admin = false, team_id = 'trey' where id = tester;
    perform set_config('request.jwt.claims', json_build_object('sub', tester, 'role', 'authenticated')::text, true);
    perform set_config('request.jwt.claim.sub', tester::text, true);
    set local role authenticated;

    tried := tried || 'An owner votes for their team (should work)'::text;
    begin
      perform public.gotw_vote(1900, 1, 'trey', 'dalton', 'trey');
      outcome := outcome || 'OK - allowed'::text;
    exception when others then outcome := outcome || ('PROBLEM - ' || sqlerrm)::text;
    end;

    tried := tried || 'The same team votes a second time'::text;
    begin
      perform public.gotw_vote(1900, 1, 'trey', 'dalton', 'dalton');
      outcome := outcome || 'PROBLEM - allowed'::text;
    exception when raise_exception then outcome := outcome || 'OK - blocked'::text;
    end;

    tried := tried || 'An owner changes a vote directly'::text;
    begin
      update public.gotw_votes set pick = 'dalton' where season = 1900;
      outcome := outcome || 'PROBLEM - allowed'::text;
    exception when insufficient_privilege then outcome := outcome || 'OK - blocked'::text;
    end;

    tried := tried || 'An owner deletes a vote to vote again'::text;
    begin
      delete from public.gotw_votes where season = 1900;
      outcome := outcome || 'PROBLEM - allowed'::text;
    exception when insufficient_privilege then outcome := outcome || 'OK - blocked'::text;
    end;

    tried := tried || 'An owner adds a vote for another team directly'::text;
    begin
      insert into public.gotw_votes (season, week, team_id, pick) values (1900, 1, 'leif', 'trey');
      outcome := outcome || 'PROBLEM - allowed'::text;
    exception when insufficient_privilege then outcome := outcome || 'OK - blocked'::text;
    end;

    tried := tried || 'An owner moves the kickoff time to vote late'::text;
    begin
      update public.gotw_weeks set kickoff = clock_timestamp() + interval '1 day' where season = 1900 and week = 2;
      outcome := outcome || 'PROBLEM - allowed'::text;
    exception when insufficient_privilege then outcome := outcome || 'OK - blocked'::text;
    end;

    reset role;
    update public.profiles set team_id = 'xavier' where id = tester;
    set local role authenticated;

    tried := tried || 'Before kickoff, another team cannot see how a team voted'::text;
    seen := public.gotw_view(1900)->'weeks'->0;
    outcome := outcome || (case when jsonb_array_length(seen->'votes') = 0 and seen->>'voted' = '1'
      then 'OK - hidden' else 'PROBLEM - visible' end)::text;

    tried := tried || 'A vote about a different game than the one being voted on'::text;
    begin
      perform public.gotw_vote(1900, 1, 'xavier', 'leif', 'xavier');
      outcome := outcome || 'PROBLEM - allowed'::text;
    exception when raise_exception then outcome := outcome || 'OK - blocked'::text;
    end;

    tried := tried || 'A vote for a team that is not in the game'::text;
    begin
      perform public.gotw_vote(1900, 1, 'trey', 'dalton', 'xavier');
      outcome := outcome || 'PROBLEM - allowed'::text;
    exception when raise_exception then outcome := outcome || 'OK - blocked'::text;
    end;

    tried := tried || 'Another team votes on the same game (should work)'::text;
    begin
      perform public.gotw_vote(1900, 1, 'dalton', 'trey', 'dalton');
      outcome := outcome || 'OK - allowed'::text;
    exception when others then outcome := outcome || ('PROBLEM - ' || sqlerrm)::text;
    end;

    tried := tried || 'A vote after the games have started'::text;
    begin
      perform public.gotw_vote(1900, 2, 'leif', 'xavier', 'xavier');
      outcome := outcome || 'PROBLEM - allowed'::text;
    exception when raise_exception then outcome := outcome || 'OK - blocked'::text;
    end;

    tried := tried || 'A vote before the week has opened'::text;
    begin
      perform public.gotw_vote(1900, 3, 'leif', 'xavier', 'xavier');
      outcome := outcome || 'PROBLEM - allowed'::text;
    exception when raise_exception then outcome := outcome || 'OK - blocked'::text;
    end;

    tried := tried || 'After kickoff, everyone can see the votes (should work)'::text;
    outcome := outcome || (case when jsonb_array_length(public.gotw_view(1900)->'weeks'->1->'votes') = 1
      then 'OK - visible' else 'PROBLEM - hidden' end)::text;

    tried := tried || 'An owner clears a week''s votes'::text;
    begin
      perform public.gotw_reset(1900, 1);
      outcome := outcome || 'PROBLEM - allowed'::text;
    exception when raise_exception then outcome := outcome || 'OK - blocked'::text;
    end;

    tried := tried || 'An owner enters a vote for another team'::text;
    begin
      perform public.gotw_admin_vote(1900, 1, 'leif', 'trey', 'dalton', 'trey');
      outcome := outcome || 'PROBLEM - allowed'::text;
    exception when raise_exception then outcome := outcome || 'OK - blocked'::text;
    end;

    reset role;
    update public.profiles set team_id = null where id = tester;
    set local role authenticated;
    tried := tried || 'An account with no team votes'::text;
    begin
      perform public.gotw_vote(1900, 1, 'trey', 'dalton', 'trey');
      outcome := outcome || 'PROBLEM - allowed'::text;
    exception when raise_exception then outcome := outcome || 'OK - blocked'::text;
    end;

    reset role;
    update public.profiles set is_admin = true, team_id = 'wyatt' where id = tester;
    set local role authenticated;
    tried := tried || 'The commissioner sees every vote before kickoff (should work)'::text;
    outcome := outcome || (case when jsonb_array_length(public.gotw_view(1900)->'weeks'->0->'votes') = 2
      then 'OK - visible' else 'PROBLEM - hidden' end)::text;

    tried := tried || 'The commissioner enters a vote for another team (should work, and is marked)'::text;
    begin
      perform public.gotw_admin_vote(1900, 1, 'leif', 'trey', 'dalton', 'trey');
      outcome := outcome || (case when exists (select 1 from jsonb_array_elements(public.gotw_view(1900)->'weeks'->0->'votes') v
        where v->>'team' = 'leif' and v->>'pick' = 'trey' and v->>'entered' = 'true') then 'OK - entered' else 'PROBLEM' end)::text;
    exception when others then outcome := outcome || ('PROBLEM - ' || sqlerrm)::text;
    end;

    tried := tried || 'The commissioner changes that vote (should work)'::text;
    begin
      perform public.gotw_admin_vote(1900, 1, 'leif', 'trey', 'dalton', 'dalton');
      outcome := outcome || (case when exists (select 1 from jsonb_array_elements(public.gotw_view(1900)->'weeks'->0->'votes') v
        where v->>'team' = 'leif' and v->>'pick' = 'dalton') then 'OK - changed' else 'PROBLEM' end)::text;
    exception when others then outcome := outcome || ('PROBLEM - ' || sqlerrm)::text;
    end;

    reset role;
    update public.profiles set is_admin = false, team_id = 'leif' where id = tester;
    set local role authenticated;
    tried := tried || 'The team the commissioner voted for votes again'::text;
    begin
      perform public.gotw_vote(1900, 1, 'trey', 'dalton', 'trey');
      outcome := outcome || 'PROBLEM - allowed'::text;
    exception when raise_exception then outcome := outcome || 'OK - blocked'::text;
    end;
    reset role;
    update public.profiles set is_admin = true, team_id = 'wyatt' where id = tester;
    set local role authenticated;

    tried := tried || 'The commissioner removes that vote (should work)'::text;
    begin
      perform public.gotw_admin_vote(1900, 1, 'leif', null, null, null);
      outcome := outcome || (case when public.gotw_view(1900)->'weeks'->0->>'voted' = '2' then 'OK - removed' else 'PROBLEM' end)::text;
    exception when others then outcome := outcome || ('PROBLEM - ' || sqlerrm)::text;
    end;

    tried := tried || 'The commissioner changes their own team''s vote'::text;
    begin
      perform public.gotw_admin_vote(1900, 1, 'wyatt', 'trey', 'dalton', 'trey'); -- the first time is allowed
      begin
        perform public.gotw_admin_vote(1900, 1, 'wyatt', 'trey', 'dalton', 'dalton');
        outcome := outcome || 'PROBLEM - allowed'::text;
      exception when raise_exception then outcome := outcome || 'OK - blocked'::text;
      end;
    exception when others then outcome := outcome || ('PROBLEM - ' || sqlerrm)::text;
    end;

    tried := tried || 'The commissioner enters a vote after the games have started'::text;
    begin
      perform public.gotw_admin_vote(1900, 2, 'leif', 'leif', 'xavier', 'xavier');
      outcome := outcome || 'PROBLEM - allowed'::text;
    exception when raise_exception then outcome := outcome || 'OK - blocked'::text;
    end;

    -- A visitor who has not signed in.
    reset role;
    perform set_config('request.jwt.claims', '', true);
    perform set_config('request.jwt.claim.sub', '', true);
    set local role anon;

    tried := tried || 'A signed-out visitor sees the game but not the open votes'::text;
    begin
      seen := public.gotw_view(1900)->'weeks'->0;
      outcome := outcome || (case when seen->>'a' is not null and jsonb_array_length(seen->'votes') = 0
        then 'OK - hidden' else 'PROBLEM - visible' end)::text;
    exception when others then outcome := outcome || ('PROBLEM - ' || sqlerrm)::text;
    end;

    tried := tried || 'A signed-out visitor votes'::text;
    begin
      perform public.gotw_vote(1900, 1, 'trey', 'dalton', 'trey');
      outcome := outcome || 'PROBLEM - allowed'::text;
    exception when insufficient_privilege or raise_exception then outcome := outcome || 'OK - blocked'::text;
    end;

    reset role;
    update public.profiles set is_admin = true where id = tester;
    perform set_config('request.jwt.claims', json_build_object('sub', tester, 'role', 'authenticated')::text, true);
    perform set_config('request.jwt.claim.sub', tester::text, true);
    set local role authenticated;
    tried := tried || 'The commissioner clears a week (should work)'::text;
    begin
      perform public.gotw_reset(1900, 1);
      seen := public.gotw_view(1900)->'weeks'->0;
      outcome := outcome || (case when seen->>'a' is null and seen->>'voted' = '0' then 'OK - cleared' else 'PROBLEM' end)::text;
    exception when others then outcome := outcome || ('PROBLEM - ' || sqlerrm)::text;
    end;

    reset role;
    raise exception using errcode = 'P0001', message = 'undo the test';
  exception when raise_exception then
    if sqlerrm <> 'undo the test' then raise; end if; -- the changes made above are now undone
  end;

  return query select i, tried[i], outcome[i] from generate_subscripts(tried, 1) as i;
end $$;

select * from pg_temp.gotw_check();
