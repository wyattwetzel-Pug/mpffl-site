-- MPFFL helmet choice: which helmet a team is wearing (Auto, Home, Away or Alternate). It shows for everyone who
-- opens the website, wherever that team's helmet is drawn. A team with no row here is on Auto (home or away, by
-- this week's game).
-- Paste into Supabase: SQL Editor > New query, then press Run. Safe to run again.
-- (database/setup.sql must have been run first.) The last part tests the locks, undoes everything the test did,
-- and lists the results.

create table if not exists public.team_helmets (
  team_id text primary key check (team_id in (
    'wyatt', 'xavier', 'leif', 'zane-x-charlie', 'adrian', 'dalton', 'rob-t', 'trey',
    'robby', 'griff-x-lucca', 'marco', 'ludda', 'qasim', 'dylan', 'will-t', 'diego')),
  choice text not null check (choice in ('home', 'away', 'alt')),
  updated_at timestamptz not null default clock_timestamp(),
  updated_by uuid
);

-- Nobody reads or writes this table directly. Only the functions below do.
alter table public.team_helmets enable row level security;
revoke all on public.team_helmets from anon, authenticated;

-- Everyone who opens the website sees the choices.
create or replace function public.helmet_view() returns jsonb
language sql security definer set search_path = '' as $$
  select jsonb_build_object('teams', coalesce(jsonb_object_agg(h.team_id, h.choice), '{}'::jsonb))
  from public.team_helmets h
$$;

-- Saves a team's helmet, or goes back to Auto when "auto" (or nothing) is given.
-- Only that team's owners and the commissioner may.
create or replace function public.helmet_save(p_team text, p_choice text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null then raise exception 'Sign in first.'; end if;
  if p_team is null or not coalesce(public.is_admin() or public.my_team() = p_team, false) then
    raise exception 'You can only change your own team''s helmet.';
  end if;
  if coalesce(p_choice, 'auto') = 'auto' then
    delete from public.team_helmets h where h.team_id = p_team;
    return;
  end if;
  if p_choice not in ('home', 'away', 'alt') then raise exception 'That helmet is not one of the choices.'; end if;
  insert into public.team_helmets (team_id, choice, updated_by) values (p_team, p_choice, (select auth.uid()))
    on conflict (team_id) do update set choice = excluded.choice, updated_at = clock_timestamp(), updated_by = excluded.updated_by;
end $$;

-- Who may call what.
revoke all on function public.helmet_view(), public.helmet_save(text, text) from public, anon, authenticated;
grant execute on function public.helmet_view() to anon, authenticated;
grant execute on function public.helmet_save(text, text) to authenticated;

-- Make the new functions available to the website straight away.
notify pgrst, 'reload schema';

-- The test.
create or replace function pg_temp.helmets_check()
returns table (check_number int, what_was_tried text, result text)
language plpgsql as $$
declare
  tester uuid;
  tried text[] := '{}';
  outcome text[] := '{}';
begin
  select p.id into tester from public.profiles p order by p.created_at limit 1;
  if tester is null then
    return query select 0, 'There is no account to test with'::text, 'PROBLEM'::text;
    return;
  end if;

  begin -- everything in this block is undone by the error raised at its end
    delete from public.team_helmets h where h.team_id in ('trey', 'leif');
    -- This account becomes an ordinary Trey owner.
    update public.profiles set is_admin = false, team_id = 'trey' where id = tester;
    perform set_config('request.jwt.claims', json_build_object('sub', tester, 'role', 'authenticated')::text, true);
    perform set_config('request.jwt.claim.sub', tester::text, true);
    set local role authenticated;

    tried := tried || 'An owner picks their team''s helmet (should work)'::text;
    begin
      perform public.helmet_save('trey', 'away');
      outcome := outcome || (case when public.helmet_view()->'teams'->>'trey' = 'away' then 'OK - saved' else 'PROBLEM' end)::text;
    exception when others then outcome := outcome || ('PROBLEM - ' || sqlerrm)::text;
    end;

    tried := tried || 'An owner changes another team''s helmet'::text;
    begin
      perform public.helmet_save('leif', 'home');
      outcome := outcome || 'PROBLEM - allowed'::text;
    exception when raise_exception then outcome := outcome || 'OK - blocked'::text;
    end;

    tried := tried || 'Something that is not a helmet choice is saved'::text;
    begin
      perform public.helmet_save('trey', '<script>alert(1)</script>');
      outcome := outcome || 'PROBLEM - allowed'::text;
    exception when raise_exception then outcome := outcome || 'OK - blocked'::text;
    end;

    tried := tried || 'An owner writes the helmets table directly'::text;
    begin
      insert into public.team_helmets (team_id, choice) values ('leif', 'home');
      outcome := outcome || 'PROBLEM - allowed'::text;
    exception when insufficient_privilege then outcome := outcome || 'OK - blocked'::text;
    end;

    tried := tried || 'An owner goes back to Auto (should work)'::text;
    begin
      perform public.helmet_save('trey', 'auto');
      outcome := outcome || (case when public.helmet_view()->'teams'->'trey' is null then 'OK - removed' else 'PROBLEM' end)::text;
    exception when others then outcome := outcome || ('PROBLEM - ' || sqlerrm)::text;
    end;

    reset role;
    update public.profiles set team_id = null where id = tester;
    set local role authenticated;
    tried := tried || 'An account with no team changes a helmet'::text;
    begin
      perform public.helmet_save('trey', 'home');
      outcome := outcome || 'PROBLEM - allowed'::text;
    exception when raise_exception then outcome := outcome || 'OK - blocked'::text;
    end;

    -- A visitor who has not signed in.
    reset role;
    perform set_config('request.jwt.claims', '', true);
    perform set_config('request.jwt.claim.sub', '', true);
    set local role anon;
    tried := tried || 'A signed-out visitor sees the helmets (should work)'::text;
    begin
      perform public.helmet_view();
      outcome := outcome || 'OK - visible'::text;
    exception when others then outcome := outcome || ('PROBLEM - ' || sqlerrm)::text;
    end;

    tried := tried || 'A signed-out visitor changes a helmet'::text;
    begin
      perform public.helmet_save('trey', 'home');
      outcome := outcome || 'PROBLEM - allowed'::text;
    exception when insufficient_privilege or raise_exception then outcome := outcome || 'OK - blocked'::text;
    end;

    reset role;
    update public.profiles set is_admin = true, team_id = 'wyatt' where id = tester;
    perform set_config('request.jwt.claims', json_build_object('sub', tester, 'role', 'authenticated')::text, true);
    perform set_config('request.jwt.claim.sub', tester::text, true);
    set local role authenticated;
    tried := tried || 'The commissioner picks any team''s helmet (should work)'::text;
    begin
      perform public.helmet_save('trey', 'alt');
      outcome := outcome || (case when public.helmet_view()->'teams'->>'trey' = 'alt' then 'OK - saved' else 'PROBLEM' end)::text;
    exception when others then outcome := outcome || ('PROBLEM - ' || sqlerrm)::text;
    end;

    reset role;
    raise exception using errcode = 'P0001', message = 'undo the test';
  exception when raise_exception then
    if sqlerrm <> 'undo the test' then raise; end if; -- the changes made above are now undone
  end;

  return query select i, tried[i], outcome[i] from generate_subscripts(tried, 1) as i;
end $$;

select * from pg_temp.helmets_check();
