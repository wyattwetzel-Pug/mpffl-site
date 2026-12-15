-- MPFFL awards voting: each owner votes once for each award's nominees (a team with two owners has two votes). The commissioner opens voting one award at a
-- time (the two All Pro ballots together), which locks its nominees as they stand. Voting on an award ends, and shows
-- the results, by itself once every owner has voted; the commissioner can also end it early.
-- Paste into Supabase: SQL Editor > New query, then press Run. Safe to run again.
-- (database/setup.sql must have been run first.) The last part tests the locks on a made-up season, undoes
-- everything the test did, and lists the results.
--
-- The website works out the nominees from the season's stats while voting is off. When the commissioner opens
-- voting it sends the nominees it is showing, and the database keeps them: only those can be voted for.

-- off: not open yet (nominees still change), open: teams vote, done: voting is over and the totals are shown.
create table if not exists public.award_settings (
  season int primary key,
  status text not null default 'off' check (status in ('off', 'open', 'done')),
  nominees jsonb not null default '{}'::jsonb check (length(nominees::text) <= 60000),
  changed_at timestamptz not null default clock_timestamp()
);
create table if not exists public.award_votes (
  season int not null,
  award text not null check (length(award) between 1 and 60),
  team_id text not null,
  voter text not null, -- who voted: the team id, or the team id and ":2" for the second owner of a team with two
  nominee text not null check (length(nominee) between 1 and 120),
  voted_at timestamptz not null default clock_timestamp(),
  primary key (season, award, voter)
);
-- Votes made before each owner had a vote belong to the team's first owner.
alter table public.award_votes add column if not exists voter text;
update public.award_votes set voter = team_id where voter is null;
alter table public.award_votes alter column voter set not null;
do $$ begin
  if exists (select 1 from pg_constraint where conrelid = 'public.award_votes'::regclass and contype = 'p'
      and pg_get_constraintdef(oid) not like '%voter%') then
    alter table public.award_votes drop constraint award_votes_pkey;
    alter table public.award_votes add primary key (season, award, voter);
  end if;
end $$;

-- An account of a team with two owners says which of the two it is: the second owner's account has co_owner set.
alter table public.profiles add column if not exists co_owner boolean not null default false;
grant update (co_owner) on public.profiles to authenticated;
create or replace function public.my_voter() returns text
language sql stable security definer set search_path = '' as $$
  select case when p.team_id is null then null when p.co_owner then p.team_id || ':2' else p.team_id end
  from public.profiles p where p.id = (select auth.uid())
$$;

-- Where each award stands, when it differs from status: {"MVP": "open", "All Pro": "done", ...}.
alter table public.award_settings add column if not exists states jsonb not null default '{}'::jsonb;

-- The award a pick belongs to: the All Pro picks all open and close as one.
create or replace function public.award_unit(p_award text) returns text
language sql immutable set search_path = '' as $$
  select case when p_award like 'All Pro%' then 'All Pro' else p_award end
$$;

-- Awards that were ended and then shown, under an earlier version of this file, are simply over.
update public.award_settings set states = replace(states::text, '"shown"', '"done"')::jsonb where states::text like '%"shown"%';

-- Nobody reads or writes these tables directly. Only the functions below do, after checking who is asking.
alter table public.award_settings enable row level security;
alter table public.award_votes enable row level security;
revoke all on public.award_settings, public.award_votes from anon, authenticated;

-- What the asker may see. Until voting is over, a team sees only its own votes; the commissioner sees every ballot.
create or replace function public.award_view(p_season int) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  mine text := coalesce(public.my_voter(), '');
  boss boolean := coalesce(public.is_admin(), false);
  setting public.award_settings;
begin
  select * into setting from public.award_settings s where s.season = p_season;
  if not found then
    return jsonb_build_object('status', 'off', 'states', '{}'::jsonb, 'nominees', '{}'::jsonb, 'mine', '{}'::jsonb, 'counts', '{}'::jsonb, 'voted', '{}'::jsonb, 'ballots', '[]'::jsonb);
  end if;
  return jsonb_build_object(
    'status', setting.status,
    'states', setting.states,
    'nominees', setting.nominees,
    'mine', coalesce((select jsonb_object_agg(v.award, v.nominee) from public.award_votes v where v.season = p_season and v.voter = mine), '{}'::jsonb),
    -- how many teams have voted for each award
    'voted', coalesce((select jsonb_object_agg(x.award, x.n) from (select v.award, count(*) as n from public.award_votes v
      where v.season = p_season group by v.award) x), '{}'::jsonb),
    -- totals: every award's for the commissioner, and for everyone else once that award's voting is over
    'counts', coalesce((select jsonb_object_agg(x.award, x.by) from (select v.award,
      jsonb_object_agg(v.nominee, v.n) as by from (select a.award, a.nominee, count(*) as n from public.award_votes a
        where a.season = p_season and (boss or coalesce(setting.states ->> public.award_unit(a.award), setting.status) = 'done')
        group by a.award, a.nominee) v group by v.award) x), '{}'::jsonb),
    'ballots', case when boss then coalesce((select jsonb_agg(jsonb_build_object('award', v.award, 'team', v.team_id, 'voter', v.voter, 'nominee', v.nominee)
      order by v.award, v.voter) from public.award_votes v where v.season = p_season), '[]'::jsonb) else '[]'::jsonb end);
end $$;

-- A vote, always for the asker's own team: there is no way to name another one. Never for that team or its players.
-- The vote itself, for one owner: used by award_vote (an owner's own vote) and award_vote_for (the commissioner voting for an owner).
-- Nobody calls it directly.
-- An earlier version of these two took a team instead of a voter: replace them.
drop function if exists public.award_cast(int, text, text, text);
drop function if exists public.award_vote_for(int, text, text, text);
create or replace function public.award_cast(p_season int, p_award text, p_nominee text, p_voter text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  mine text := split_part(p_voter, ':', 1); -- the voter's team
  setting public.award_settings;
  unit text := public.award_unit(p_award);
  league constant int := 19; -- the owners in the league (16 teams, 3 of them with two owners): when all have voted, voting on the award ends
begin
  if mine = '' or split_part(p_voter, ':', 2) not in ('', '2') then raise exception 'That voter could not be read.'; end if;
  select * into setting from public.award_settings s where s.season = p_season;
  if not found or coalesce(setting.states ->> public.award_unit(p_award), setting.status) <> 'open' then
    raise exception 'Voting is not open.';
  end if;
  if not exists (select 1 from jsonb_array_elements(coalesce(setting.nominees -> p_award, '[]'::jsonb)) n where n ->> 'key' = p_nominee) then
    raise exception 'That is not one of the nominees.';
  end if;
  -- A team cannot vote for itself or for one of its own players.
  if exists (select 1 from jsonb_array_elements(setting.nominees -> p_award) n where n ->> 'key' = p_nominee and n ->> 'team' = mine) then
    raise exception 'A team cannot vote for itself or its own players.';
  end if;
  -- One vote at a time, so that the last two teams to vote cannot each miss the other's.
  perform pg_advisory_xact_lock(hashtext('mpffl.awards'), p_season);
  if exists (select 1 from public.award_votes v where v.season = p_season and v.award = p_award and v.voter = p_voter) then
    raise exception 'That owner already voted for this award. A vote cannot be changed.';
  end if;
  -- The All Pro ballot has two running back and two receiver picks: the same player cannot fill both.
  if p_award like 'All Pro %' and exists (select 1 from public.award_votes v where v.season = p_season and v.voter = p_voter
      and v.award like 'All Pro %' and v.nominee = p_nominee) then
    raise exception 'That owner already picked that player.';
  end if;
  insert into public.award_votes (season, award, team_id, voter, nominee) values (p_season, p_award, mine, p_voter, p_nominee);
  -- An owner has finished when they have made every pick open to them: one for most awards, every position on both
  -- All Pro ballots. A position where every nominee is the team's own player is not waited for.
  if (select count(*) from (select v.voter from public.award_votes v
        where v.season = p_season and public.award_unit(v.award) = unit
        group by v.voter
        having count(*) >= (select count(*) from jsonb_each(setting.nominees) e where public.award_unit(e.key) = unit
          and exists (select 1 from jsonb_array_elements(e.value) n where coalesce(n ->> 'team', '') <> split_part(v.voter, ':', 1)))) finished) >= league then
    update public.award_settings s set states = s.states || jsonb_build_object(unit, 'done'), changed_at = clock_timestamp()
      where s.season = p_season;
  end if;
end $$;

create or replace function public.award_vote(p_season int, p_award text, p_nominee text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null then raise exception 'Sign in first.'; end if;
  if public.my_voter() is null then raise exception 'Your account does not have a team yet.'; end if;
  perform public.award_cast(p_season, p_award, p_nominee, public.my_voter());
end $$;

-- The commissioner enters a vote for an owner who has not voted (p_voter: the team id, or the team id and ":2" for a second owner).
-- It counts as that owner's vote and cannot be changed.
create or replace function public.award_vote_for(p_season int, p_award text, p_nominee text, p_voter text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not coalesce(public.is_admin(), false) then raise exception 'Only the commissioner can do that.'; end if;
  if p_voter is null or p_voter = '' then raise exception 'Pick who is voting.'; end if;
  perform public.award_cast(p_season, p_award, p_nominee, p_voter);
end $$;

-- Commissioner: moves voting between off, open and done. Opening it from off keeps the nominees sent with it.
create or replace function public.award_set(p_season int, p_status text, p_nominees jsonb default null) returns void
language plpgsql security definer set search_path = '' as $$
declare
  setting public.award_settings;
  award text;
begin
  if not coalesce(public.is_admin(), false) then raise exception 'Only the commissioner can do that.'; end if;
  if p_status not in ('off', 'open', 'done') then raise exception 'That setting could not be read.'; end if;
  select * into setting from public.award_settings s where s.season = p_season;
  if p_nominees is not null then
    if jsonb_typeof(p_nominees) <> 'object' or length(p_nominees::text) > 60000 then raise exception 'The nominees could not be read.'; end if;
    for award in select k from jsonb_object_keys(p_nominees) k loop
      if length(award) not between 1 and 60 or jsonb_typeof(p_nominees -> award) <> 'array' or jsonb_array_length(p_nominees -> award) > 8
         or exists (select 1 from jsonb_array_elements(p_nominees -> award) n where jsonb_typeof(n) <> 'object' or coalesce(n ->> 'key', '') = '' or length(n ->> 'key') > 120) then
        raise exception 'The nominees could not be read.';
      end if;
    end loop;
  end if;
  if p_status = 'open' and (setting.season is null or setting.status = 'off') and (p_nominees is null or p_nominees = '{}'::jsonb) then
    raise exception 'There are no nominees to open voting with.';
  end if;
  insert into public.award_settings (season, status, nominees) values (p_season, p_status, coalesce(p_nominees, '{}'::jsonb))
    on conflict (season) do update set status = excluded.status, states = '{}'::jsonb, changed_at = clock_timestamp(),
      nominees = case when p_status = 'open' and public.award_settings.status = 'off' then excluded.nominees else public.award_settings.nominees end;
end $$;

-- Commissioner: the same for one award, leaving the others as they are. p_award is the award's name, or 'All Pro'.
create or replace function public.award_set_one(p_season int, p_award text, p_status text, p_nominees jsonb default null) returns void
language plpgsql security definer set search_path = '' as $$
declare
  setting public.award_settings;
  was text;
  slot text;
  kept jsonb;
  nobody boolean := true;
begin
  if not coalesce(public.is_admin(), false) then raise exception 'Only the commissioner can do that.'; end if;
  if p_status is null or p_status not in ('off', 'open', 'done') or p_award is null or p_award not in ('MVP', 'Coach of the Year',
      'League Winner of the Year', 'Game of the Year', 'Comeback Team of the Year', 'All Pro') then
    raise exception 'That setting could not be read.';
  end if;
  insert into public.award_settings (season) values (p_season) on conflict (season) do nothing;
  select * into setting from public.award_settings s where s.season = p_season for update;
  was := coalesce(setting.states ->> p_award, setting.status);
  if p_status = 'done' and was = 'off' then raise exception 'Open voting for this award first.'; end if;
  kept := setting.nominees;
  if p_status = 'open' and was = 'off' then
    if p_nominees is null or jsonb_typeof(p_nominees) <> 'object' or length(p_nominees::text) > 60000 then
      raise exception 'There are no nominees to open voting with.';
    end if;
    for slot in select k from jsonb_object_keys(p_nominees) k loop
      if length(slot) > 60 or public.award_unit(slot) <> p_award or jsonb_typeof(p_nominees -> slot) <> 'array' or jsonb_array_length(p_nominees -> slot) > 8
         or exists (select 1 from jsonb_array_elements(p_nominees -> slot) n where jsonb_typeof(n) <> 'object' or coalesce(n ->> 'key', '') = '' or length(n ->> 'key') > 120) then
        raise exception 'The nominees could not be read.';
      end if;
      if jsonb_array_length(p_nominees -> slot) > 0 then nobody := false; end if;
    end loop;
    if nobody then raise exception 'There are no nominees to open voting with.'; end if;
    kept := coalesce((select jsonb_object_agg(e.key, e.value) from jsonb_each(setting.nominees) e
      where public.award_unit(e.key) <> p_award), '{}'::jsonb) || p_nominees;
  end if;
  update public.award_settings s set states = s.states || jsonb_build_object(p_award, p_status), nominees = kept,
    changed_at = clock_timestamp() where s.season = p_season;
end $$;

-- Who may call what.
revoke all on function public.award_view(int), public.award_cast(int, text, text, text), public.award_vote(int, text, text), public.award_vote_for(int, text, text, text), public.award_set(int, text, jsonb), public.award_set_one(int, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.award_view(int) to anon, authenticated;
grant execute on function public.award_vote(int, text, text), public.award_vote_for(int, text, text, text), public.award_set(int, text, jsonb), public.award_set_one(int, text, text, jsonb) to authenticated;

-- Make the new functions available to the website straight away.
notify pgrst, 'reload schema';

-- The test.
create or replace function pg_temp.awards_check()
returns table (check_number int, what_was_tried text, result text)
language plpgsql as $$
declare
  tester uuid;
  tried text[] := '{}';
  outcome text[] := '{}';
  list constant jsonb := '{"MVP": [{"key": "s1", "name": "One"}, {"key": "s2", "name": "Two"}, {"key": "s3", "name": "Three", "team": "trey"}], "All Pro RB 1": [{"key": "s7", "name": "Seven"}], "All Pro RB 2": [{"key": "s7", "name": "Seven"}]}';
  seen jsonb;
begin
  select p.id into tester from public.profiles p order by p.created_at limit 1;
  if tester is null then
    return query select 0, 'There is no account to test with'::text, 'PROBLEM'::text;
    return;
  end if;

  begin -- everything in this block is undone by the error raised at its end
    -- Season 1900 is made up. This account becomes an ordinary Trey owner.
    delete from public.award_votes where season = 1900;
    delete from public.award_settings where season = 1900;
    update public.profiles set is_admin = false, team_id = 'trey' where id = tester;
    perform set_config('request.jwt.claims', json_build_object('sub', tester, 'role', 'authenticated')::text, true);
    perform set_config('request.jwt.claim.sub', tester::text, true);
    set local role authenticated;

    tried := tried || 'An owner votes before voting is open'::text;
    begin
      perform public.award_vote(1900, 'MVP', 's1');
      outcome := outcome || 'PROBLEM - allowed'::text;
    exception when raise_exception then outcome := outcome || 'OK - blocked'::text;
    end;

    tried := tried || 'An owner opens voting'::text;
    begin
      perform public.award_set(1900, 'open', list);
      outcome := outcome || 'PROBLEM - allowed'::text;
    exception when raise_exception then outcome := outcome || 'OK - blocked'::text;
    end;

    reset role;
    update public.profiles set is_admin = true, team_id = 'wyatt' where id = tester;
    set local role authenticated;
    tried := tried || 'The commissioner opens voting with no nominees'::text;
    begin
      perform public.award_set(1900, 'open', '{}');
      outcome := outcome || 'PROBLEM - allowed'::text;
    exception when raise_exception then outcome := outcome || 'OK - blocked'::text;
    end;

    tried := tried || 'The commissioner opens voting with nominees (should work)'::text;
    begin
      perform public.award_set(1900, 'open', list);
      outcome := outcome || (case when public.award_view(1900)->>'status' = 'open' and jsonb_array_length(public.award_view(1900)->'nominees'->'MVP') = 3
        then 'OK - open' else 'PROBLEM' end)::text;
    exception when others then outcome := outcome || ('PROBLEM - ' || sqlerrm)::text;
    end;

    tried := tried || 'Opening again does not swap the nominees'::text;
    begin
      perform public.award_set(1900, 'open', '{"MVP": [{"key": "x9", "name": "Nine"}]}');
      outcome := outcome || (case when jsonb_array_length(public.award_view(1900)->'nominees'->'MVP') = 3 then 'OK' else 'PROBLEM - changed' end)::text;
    exception when others then outcome := outcome || ('PROBLEM - ' || sqlerrm)::text;
    end;

    reset role;
    update public.profiles set is_admin = false, team_id = 'trey' where id = tester;
    set local role authenticated;

    tried := tried || 'An owner votes for a nominee (should work)'::text;
    begin
      perform public.award_vote(1900, 'MVP', 's1');
      outcome := outcome || (case when public.award_view(1900)->'mine'->>'MVP' = 's1' then 'OK - voted' else 'PROBLEM' end)::text;
    exception when others then outcome := outcome || ('PROBLEM - ' || sqlerrm)::text;
    end;

    tried := tried || 'The same team votes again'::text;
    begin
      perform public.award_vote(1900, 'MVP', 's2');
      outcome := outcome || 'PROBLEM - allowed'::text;
    exception when raise_exception then outcome := outcome || 'OK - blocked'::text;
    end;

    tried := tried || 'An owner votes for their own team''s player'::text;
    begin
      perform public.award_vote(1900, 'MVP', 's3');
      outcome := outcome || 'PROBLEM - allowed'::text;
    exception when raise_exception then outcome := outcome || 'OK - blocked'::text;
    end;

    tried := tried || 'A vote for someone who is not a nominee'::text;
    begin
      perform public.award_vote(1900, 'MVP', 'zzz');
      outcome := outcome || 'PROBLEM - allowed'::text;
    exception when raise_exception then outcome := outcome || 'OK - blocked'::text;
    end;

    tried := tried || 'A vote for an award that has no nominees'::text;
    begin
      perform public.award_vote(1900, 'Coach of the Year', 's1');
      outcome := outcome || 'PROBLEM - allowed'::text;
    exception when raise_exception then outcome := outcome || 'OK - blocked'::text;
    end;

    tried := tried || 'The same player for both All Pro running back picks'::text;
    begin
      perform public.award_vote(1900, 'All Pro RB 1', 's7');
      perform public.award_vote(1900, 'All Pro RB 2', 's7');
      outcome := outcome || 'PROBLEM - allowed'::text;
    exception when raise_exception then outcome := outcome || 'OK - blocked'::text;
    end;

    tried := tried || 'An owner writes or changes votes directly'::text;
    begin
      update public.award_votes set nominee = 's3' where season = 1900;
      outcome := outcome || 'PROBLEM - allowed'::text;
    exception when insufficient_privilege then outcome := outcome || 'OK - blocked'::text;
    end;

    tried := tried || 'While voting is open, another team cannot see how a team voted'::text;
    reset role;
    update public.profiles set team_id = 'leif' where id = tester;
    set local role authenticated;
    seen := public.award_view(1900);
    outcome := outcome || (case when seen->'mine' = '{}'::jsonb and seen->'counts' = '{}'::jsonb and seen->'ballots' = '[]'::jsonb
      and (seen->'voted'->>'MVP')::int = 1 then 'OK - hidden' else 'PROBLEM - visible' end)::text;

    tried := tried || 'An account with no team votes'::text;
    reset role;
    update public.profiles set team_id = null where id = tester;
    set local role authenticated;
    begin
      perform public.award_vote(1900, 'MVP', 's2');
      outcome := outcome || 'PROBLEM - allowed'::text;
    exception when raise_exception then outcome := outcome || 'OK - blocked'::text;
    end;

    reset role;
    update public.profiles set is_admin = true, team_id = 'wyatt' where id = tester;
    set local role authenticated;
    tried := tried || 'The commissioner sees every ballot while voting is open (should work)'::text;
    seen := public.award_view(1900);
    outcome := outcome || (case when jsonb_array_length(seen->'ballots') = 1 and (seen->'counts'->'MVP'->>'s1')::int = 1
      then 'OK - visible' else 'PROBLEM' end)::text;

    tried := tried || 'The commissioner ends voting (should work)'::text;
    begin
      perform public.award_set(1900, 'done');
      outcome := outcome || (case when public.award_view(1900)->>'status' = 'done' then 'OK - done' else 'PROBLEM' end)::text;
    exception when others then outcome := outcome || ('PROBLEM - ' || sqlerrm)::text;
    end;

    reset role;
    update public.profiles set is_admin = false, team_id = 'leif' where id = tester;
    set local role authenticated;
    tried := tried || 'A vote after voting is over'::text;
    begin
      perform public.award_vote(1900, 'MVP', 's2');
      outcome := outcome || 'PROBLEM - allowed'::text;
    exception when raise_exception then outcome := outcome || 'OK - blocked'::text;
    end;

    tried := tried || 'Once voting is over, everyone sees the totals (should work)'::text;
    outcome := outcome || (case when (public.award_view(1900)->'counts'->'MVP'->>'s1')::int = 1 then 'OK - visible' else 'PROBLEM' end)::text;

    -- A visitor who has not signed in.
    reset role;
    perform set_config('request.jwt.claims', '', true);
    perform set_config('request.jwt.claim.sub', '', true);
    set local role anon;
    tried := tried || 'A signed-out visitor sees the nominees (should work)'::text;
    begin
      outcome := outcome || (case when jsonb_array_length(public.award_view(1900)->'nominees'->'MVP') = 3 then 'OK - allowed' else 'PROBLEM' end)::text;
    exception when others then outcome := outcome || ('PROBLEM - ' || sqlerrm)::text;
    end;

    tried := tried || 'A signed-out visitor votes'::text;
    begin
      perform public.award_vote(1900, 'MVP', 's1');
      outcome := outcome || 'PROBLEM - allowed'::text;
    exception when insufficient_privilege or raise_exception then outcome := outcome || 'OK - blocked'::text;
    end;

    reset role;
    delete from public.award_votes where season = 1900;
    delete from public.award_settings where season = 1900;
    update public.profiles set is_admin = false, team_id = 'trey' where id = tester;
    perform set_config('request.jwt.claims', json_build_object('sub', tester, 'role', 'authenticated')::text, true);
    perform set_config('request.jwt.claim.sub', tester::text, true);
    set local role authenticated;
    tried := tried || 'An owner opens one award'::text;
    begin
      perform public.award_set_one(1900, 'MVP', 'open', jsonb_build_object('MVP', list->'MVP'));
      outcome := outcome || 'PROBLEM - allowed'::text;
    exception when raise_exception then outcome := outcome || 'OK - blocked'::text;
    end;

    reset role;
    update public.profiles set is_admin = true, team_id = 'wyatt' where id = tester;
    set local role authenticated;
    tried := tried || 'The commissioner opens only MVP (should work)'::text;
    begin
      perform public.award_set_one(1900, 'MVP', 'open', jsonb_build_object('MVP', list->'MVP'));
      seen := public.award_view(1900);
      outcome := outcome || (case when seen->'states'->>'MVP' = 'open' and seen->>'status' = 'off' then 'OK - open' else 'PROBLEM' end)::text;
    exception when others then outcome := outcome || ('PROBLEM - ' || sqlerrm)::text;
    end;

    reset role;
    update public.profiles set is_admin = false, team_id = 'trey' where id = tester;
    set local role authenticated;
    tried := tried || 'An owner votes for the open award (should work)'::text;
    begin
      perform public.award_vote(1900, 'MVP', 's1');
      outcome := outcome || 'OK - voted'::text;
    exception when others then outcome := outcome || ('PROBLEM - ' || sqlerrm)::text;
    end;

    tried := tried || 'A vote for an award that is still closed'::text;
    begin
      perform public.award_vote(1900, 'All Pro RB 1', 's7');
      outcome := outcome || 'PROBLEM - allowed'::text;
    exception when raise_exception then outcome := outcome || 'OK - blocked'::text;
    end;

    reset role;
    update public.profiles set is_admin = true, team_id = 'wyatt' where id = tester;
    set local role authenticated;
    tried := tried || 'Opening All Pro later keeps MVP as it was (should work)'::text;
    begin
      perform public.award_set_one(1900, 'All Pro', 'open', jsonb_build_object('All Pro RB 1', list->'All Pro RB 1'));
      seen := public.award_view(1900);
      outcome := outcome || (case when jsonb_array_length(seen->'nominees'->'MVP') = 3 and seen->'states'->>'MVP' = 'open'
        and seen->'states'->>'All Pro' = 'open' then 'OK' else 'PROBLEM' end)::text;
      perform public.award_vote(1900, 'All Pro RB 1', 's7');
      perform public.award_set_one(1900, 'MVP', 'done');
    exception when others then outcome := outcome || ('PROBLEM - ' || sqlerrm)::text;
    end;

    reset role;
    update public.profiles set is_admin = false, team_id = 'leif' where id = tester;
    set local role authenticated;
    tried := tried || 'Only the finished award shows its totals'::text;
    seen := public.award_view(1900);
    outcome := outcome || (case when seen->'counts' ? 'MVP' and not seen->'counts' ? 'All Pro RB 1' then 'OK' else 'PROBLEM' end)::text;

    -- Nineteen owners vote for Coach of the Year: the commissioner enters three, fourteen are made up, then Leif and Trey.
    reset role;
    update public.profiles set is_admin = true, team_id = 'wyatt' where id = tester;
    set local role authenticated;
    perform public.award_set_one(1900, 'Coach of the Year', 'open', '{"Coach of the Year": [{"key": "c1", "name": "One", "team": "c1"}, {"key": "c2", "name": "Two", "team": "c2"}]}');
    tried := tried || 'The commissioner votes for a team that has not voted (should work)'::text;
    begin
      perform public.award_vote_for(1900, 'Coach of the Year', 'c2', 'marco');
      seen := public.award_view(1900);
      outcome := outcome || (case when exists (select 1 from jsonb_array_elements(seen->'ballots') b where b->>'team' = 'marco' and b->>'nominee' = 'c2')
        then 'OK - voted' else 'PROBLEM' end)::text;
    exception when others then outcome := outcome || ('PROBLEM - ' || sqlerrm)::text;
    end;
    tried := tried || 'The commissioner votes for the same team again'::text;
    begin
      perform public.award_vote_for(1900, 'Coach of the Year', 'c1', 'marco');
      outcome := outcome || 'PROBLEM - allowed'::text;
    exception when raise_exception then outcome := outcome || 'OK - blocked'::text;
    end;
    tried := tried || 'The commissioner votes for a team''s own club'::text;
    begin
      perform public.award_vote_for(1900, 'Coach of the Year', 'c1', 'c1');
      outcome := outcome || 'PROBLEM - allowed'::text;
    exception when raise_exception then outcome := outcome || 'OK - blocked'::text;
    end;
    tried := tried || 'Both owners of a team with two owners can vote (should work)'::text;
    begin
      perform public.award_vote_for(1900, 'Coach of the Year', 'c2', 'zane-x-charlie');
      perform public.award_vote_for(1900, 'Coach of the Year', 'c2', 'zane-x-charlie:2');
      seen := public.award_view(1900);
      outcome := outcome || (case when (select count(*) from jsonb_array_elements(seen->'ballots') b where b->>'team' = 'zane-x-charlie') = 2
        then 'OK - two votes' else 'PROBLEM' end)::text;
    exception when others then outcome := outcome || ('PROBLEM - ' || sqlerrm)::text;
    end;
    tried := tried || 'A third owner of the same team votes'::text;
    begin
      perform public.award_vote_for(1900, 'Coach of the Year', 'c2', 'zane-x-charlie:3');
      outcome := outcome || 'PROBLEM - allowed'::text;
    exception when raise_exception then outcome := outcome || 'OK - blocked'::text;
    end;
    reset role;
    insert into public.award_votes (season, award, team_id, voter, nominee) select 1900, 'Coach of the Year', 'test' || i, 'test' || i, 'c1' from generate_series(1, 14) i;
    update public.profiles set is_admin = false, team_id = 'leif' where id = tester;
    set local role authenticated;
    tried := tried || 'An owner votes for another team'::text;
    begin
      perform public.award_vote_for(1900, 'Coach of the Year', 'c1', 'trey');
      outcome := outcome || 'PROBLEM - allowed'::text;
    exception when raise_exception then outcome := outcome || 'OK - blocked'::text;
    end;

    tried := tried || 'With 15 of 16 teams voted, voting stays open'::text;
    begin
      perform public.award_vote(1900, 'Coach of the Year', 'c2');
      seen := public.award_view(1900);
      outcome := outcome || (case when seen->'states'->>'Coach of the Year' = 'open' and not seen->'counts' ? 'Coach of the Year'
        then 'OK - open' else 'PROBLEM' end)::text;
    exception when others then outcome := outcome || ('PROBLEM - ' || sqlerrm)::text;
    end;

    reset role;
    update public.profiles set team_id = 'trey' where id = tester;
    set local role authenticated;
    tried := tried || 'The 16th team votes: voting ends and everyone sees the totals'::text;
    begin
      perform public.award_vote(1900, 'Coach of the Year', 'c1');
      seen := public.award_view(1900);
      outcome := outcome || (case when seen->'states'->>'Coach of the Year' = 'done' and (seen->'counts'->'Coach of the Year'->>'c1')::int = 15
        then 'OK - over' else 'PROBLEM' end)::text;
    exception when others then outcome := outcome || ('PROBLEM - ' || sqlerrm)::text;
    end;

    reset role;
    raise exception using errcode = 'P0001', message = 'undo the test';
  exception when raise_exception then
    if sqlerrm <> 'undo the test' then raise; end if; -- the changes made above are now undone
  end;

  return query select i, tried[i], outcome[i] from generate_subscripts(tried, 1) as i;
end $$;

select * from pg_temp.awards_check();
