-- MPFFL safety check. Paste into Supabase: SQL Editor > New query, then press Run. Safe to run again.
-- It first makes sure each team's saved choices are kept apart. Then it tries to break the locks as an
-- ordinary owner, as an account with no team and as a signed-out visitor, and lists what happened.
-- Everything the test itself changes is undone before it finishes.

alter table public.team_choices drop constraint if exists team_choices_pkey;
alter table public.team_choices add constraint team_choices_pkey primary key (season, team_id, player_key);

create or replace function pg_temp.safety_check()
returns table (check_number int, what_was_tried text, result text)
language plpgsql as $$
declare
  tester uuid;
  tried text[] := '{}';
  outcome text[] := '{}';
  n int;
begin
  select id into tester from public.profiles order by created_at limit 1;
  if tester is null then
    return query select 0, 'There is no account to test with'::text, 'PROBLEM'::text;
    return;
  end if;

  begin -- everything in this block is undone by the error raised at its end
    -- One account becomes an ordinary Trey owner, and Wyatt gets a saved choice to attack. Season 1900 is unused.
    update public.profiles set is_admin = false, team_id = 'trey' where id = tester;
    insert into public.team_choices (season, team_id, player_key, details) values (1900, 'wyatt', 'check', '{}');
    perform set_config('request.jwt.claims', json_build_object('sub', tester, 'role', 'authenticated')::text, true);
    perform set_config('request.jwt.claim.sub', tester::text, true);
    set local role authenticated;

    tried := tried || 'An owner saves a choice for their OWN team (should work)'::text;
    begin
      insert into public.team_choices (season, team_id, player_key, details) values (1900, 'trey', 'check', '{}');
      outcome := outcome || 'OK - allowed'::text;
    exception when insufficient_privilege then outcome := outcome || 'PROBLEM - refused'::text;
    end;

    tried := tried || 'An owner saves a choice for another team'::text;
    begin
      insert into public.team_choices (season, team_id, player_key, details) values (1900, 'leif', 'check', '{}');
      outcome := outcome || 'PROBLEM - allowed'::text;
    exception when insufficient_privilege then outcome := outcome || 'OK - blocked'::text;
    end;

    tried := tried || 'An owner changes another team''s choice'::text;
    update public.team_choices set details = '{"changed": true}' where season = 1900 and team_id = 'wyatt';
    get diagnostics n = row_count;
    outcome := outcome || (case when n = 0 then 'OK - blocked' else 'PROBLEM - allowed' end)::text;

    tried := tried || 'An owner removes another team''s choice'::text;
    delete from public.team_choices where season = 1900 and team_id = 'wyatt';
    get diagnostics n = row_count;
    outcome := outcome || (case when n = 0 then 'OK - blocked' else 'PROBLEM - allowed' end)::text;

    tried := tried || 'An owner moves their own choice onto another team'::text;
    begin
      update public.team_choices set team_id = 'leif' where season = 1900 and team_id = 'trey';
      get diagnostics n = row_count;
      outcome := outcome || (case when n = 0 then 'OK - blocked' else 'PROBLEM - allowed' end)::text;
    exception when insufficient_privilege then outcome := outcome || 'OK - blocked'::text;
    end;

    tried := tried || 'An owner switches themselves to another team'::text;
    begin
      update public.profiles set team_id = 'wyatt' where id = tester;
      get diagnostics n = row_count;
      outcome := outcome || (case when n = 0 then 'OK - blocked' else 'PROBLEM - allowed' end)::text;
    exception when insufficient_privilege then outcome := outcome || 'OK - blocked'::text;
    end;

    tried := tried || 'An owner makes themselves commissioner'::text;
    begin
      update public.profiles set is_admin = true where id = tester;
      get diagnostics n = row_count;
      outcome := outcome || (case when n = 0 then 'OK - blocked' else 'PROBLEM - allowed' end)::text;
    exception when insufficient_privilege then outcome := outcome || 'OK - blocked'::text;
    end;

    tried := tried || 'An owner changes the team ranks'::text;
    begin
      insert into public.league_state (kind, data) values ('ranks', '{}')
        on conflict (kind) do update set data = excluded.data;
      outcome := outcome || 'PROBLEM - allowed'::text;
    exception when insufficient_privilege then outcome := outcome || 'OK - blocked'::text;
    end;

    -- The same account with no team yet.
    reset role;
    update public.profiles set team_id = null where id = tester;
    set local role authenticated;

    tried := tried || 'Someone with no team saves a choice'::text;
    begin
      insert into public.team_choices (season, team_id, player_key, details) values (1900, 'trey', 'check2', '{}');
      outcome := outcome || 'PROBLEM - allowed'::text;
    exception when insufficient_privilege then outcome := outcome || 'OK - blocked'::text;
    end;

    tried := tried || 'Someone with no team looks at saved choices'::text;
    select count(*) into n from public.team_choices;
    outcome := outcome || (case when n = 0 then 'OK - sees nothing' else 'PROBLEM - can see them' end)::text;

    -- A visitor who has not signed in.
    reset role;
    set local role anon;

    tried := tried || 'A signed-out visitor saves a choice'::text;
    begin
      insert into public.team_choices (season, team_id, player_key, details) values (1900, 'trey', 'check3', '{}');
      outcome := outcome || 'PROBLEM - allowed'::text;
    exception when insufficient_privilege then outcome := outcome || 'OK - blocked'::text;
    end;

    reset role;
    raise exception using errcode = 'P0001', message = 'undo the test';
  exception when raise_exception then
    null; -- the changes made above are now undone
  end;

  return query select i, tried[i], outcome[i] from generate_subscripts(tried, 1) as i;
end $$;

select * from pg_temp.safety_check();
