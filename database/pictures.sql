-- MPFFL team photos: a photo an owner puts up for their team. It becomes that team's photo everywhere on the
-- website, and the circle by "Account" for the team's owners.
-- Paste into Supabase: SQL Editor > New query, then press Run. Safe to run again.
-- (database/setup.sql must have been run first.) The last part tests the locks, undoes everything the test did,
-- and lists the results.

-- One small square photo for each team, made small by the website before it is sent.
create table if not exists public.team_pictures (
  team_id text primary key check (team_id in (
    'wyatt', 'xavier', 'leif', 'zane-x-charlie', 'adrian', 'dalton', 'rob-t', 'trey',
    'robby', 'griff-x-lucca', 'marco', 'ludda', 'qasim', 'dylan', 'will-t', 'diego')),
  picture text not null check (length(picture) <= 100000 and picture ~ '^data:image/jpeg;base64,[A-Za-z0-9+/]+={0,2}$'),
  updated_at timestamptz not null default clock_timestamp(),
  updated_by uuid
);

-- Nobody reads or writes this table directly. Only the functions below do.
alter table public.team_pictures enable row level security;
revoke all on public.team_pictures from anon, authenticated;

-- Team photos are for everyone who opens the website. p_known lists the photos a visitor already has
-- ({"team": time saved}), so that only new ones are sent again.
create or replace function public.picture_view(p_known jsonb default '{}'::jsonb) returns jsonb
language sql security definer set search_path = '' as $$
  select jsonb_build_object('teams', coalesce(jsonb_object_agg(x.team_id, jsonb_build_object('at', x.at,
      'picture', case when p_known->>x.team_id is distinct from x.at::text then x.picture end)), '{}'::jsonb))
  from (select p.team_id, p.picture, floor(extract(epoch from p.updated_at) * 1000)::bigint as at from public.team_pictures p) x
$$;

-- Saves a team's photo, or removes it when nothing is given. Only that team's owners and the commissioner may.
create or replace function public.picture_save(p_team text, p_picture text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null then raise exception 'Sign in first.'; end if;
  if p_team is null or not coalesce(public.is_admin() or public.my_team() = p_team, false) then
    raise exception 'You can only change your own team''s photo.';
  end if;
  if coalesce(p_picture, '') = '' then
    delete from public.team_pictures p where p.team_id = p_team;
    return;
  end if;
  if length(p_picture) > 100000 or p_picture !~ '^data:image/jpeg;base64,[A-Za-z0-9+/]+={0,2}$' then
    raise exception 'That photo could not be saved.';
  end if;
  insert into public.team_pictures (team_id, picture, updated_by) values (p_team, p_picture, (select auth.uid()))
    on conflict (team_id) do update set picture = excluded.picture, updated_at = clock_timestamp(), updated_by = excluded.updated_by;
end $$;

-- Who may call what.
revoke all on function public.picture_view(jsonb), public.picture_save(text, text) from public, anon, authenticated;
grant execute on function public.picture_view(jsonb) to anon, authenticated;
grant execute on function public.picture_save(text, text) to authenticated;

-- Make the new functions available to the website straight away.
notify pgrst, 'reload schema';

-- The test.
create or replace function pg_temp.pictures_check()
returns table (check_number int, what_was_tried text, result text)
language plpgsql as $$
declare
  tester uuid;
  tried text[] := '{}';
  outcome text[] := '{}';
  photo constant text := 'data:image/jpeg;base64,AAAA';
  seen jsonb;
begin
  select p.id into tester from public.profiles p order by p.created_at limit 1;
  if tester is null then
    return query select 0, 'There is no account to test with'::text, 'PROBLEM'::text;
    return;
  end if;

  begin -- everything in this block is undone by the error raised at its end
    delete from public.team_pictures p where p.team_id in ('trey', 'leif');
    -- This account becomes an ordinary Trey owner.
    update public.profiles set is_admin = false, team_id = 'trey' where id = tester;
    perform set_config('request.jwt.claims', json_build_object('sub', tester, 'role', 'authenticated')::text, true);
    perform set_config('request.jwt.claim.sub', tester::text, true);
    set local role authenticated;

    tried := tried || 'An owner saves their team''s photo (should work)'::text;
    begin
      perform public.picture_save('trey', photo);
      outcome := outcome || (case when public.picture_view()->'teams'->'trey'->>'picture' = photo then 'OK - saved' else 'PROBLEM' end)::text;
    exception when others then outcome := outcome || ('PROBLEM - ' || sqlerrm)::text;
    end;

    tried := tried || 'A photo the website already has is not sent again'::text;
    seen := public.picture_view()->'teams'->'trey';
    seen := public.picture_view(jsonb_build_object('trey', seen->'at'))->'teams'->'trey';
    outcome := outcome || (case when seen->>'picture' is null and seen->>'at' is not null then 'OK' else 'PROBLEM' end)::text;

    tried := tried || 'An owner changes another team''s photo'::text;
    begin
      perform public.picture_save('leif', photo);
      outcome := outcome || 'PROBLEM - allowed'::text;
    exception when raise_exception then outcome := outcome || 'OK - blocked'::text;
    end;

    tried := tried || 'Something that is not a photo is saved'::text;
    begin
      perform public.picture_save('trey', '<script>alert(1)</script>');
      outcome := outcome || 'PROBLEM - allowed'::text;
    exception when raise_exception then outcome := outcome || 'OK - blocked'::text;
    end;

    tried := tried || 'A photo that is far too big is saved'::text;
    begin
      perform public.picture_save('trey', 'data:image/jpeg;base64,' || repeat('A', 200000));
      outcome := outcome || 'PROBLEM - allowed'::text;
    exception when raise_exception then outcome := outcome || 'OK - blocked'::text;
    end;

    tried := tried || 'An owner writes the photos table directly'::text;
    begin
      insert into public.team_pictures (team_id, picture) values ('leif', photo);
      outcome := outcome || 'PROBLEM - allowed'::text;
    exception when insufficient_privilege then outcome := outcome || 'OK - blocked'::text;
    end;

    reset role;
    update public.profiles set team_id = null where id = tester;
    set local role authenticated;
    tried := tried || 'An account with no team changes a photo'::text;
    begin
      perform public.picture_save('trey', photo);
      outcome := outcome || 'PROBLEM - allowed'::text;
    exception when raise_exception then outcome := outcome || 'OK - blocked'::text;
    end;

    reset role;
    update public.profiles set team_id = 'leif' where id = tester;
    set local role authenticated;
    tried := tried || 'Another team''s owner removes a photo'::text;
    begin
      perform public.picture_save('trey', null);
      outcome := outcome || 'PROBLEM - allowed'::text;
    exception when raise_exception then outcome := outcome || 'OK - blocked'::text;
    end;

    -- A visitor who has not signed in.
    reset role;
    perform set_config('request.jwt.claims', '', true);
    perform set_config('request.jwt.claim.sub', '', true);
    set local role anon;
    tried := tried || 'A signed-out visitor sees the team photos (should work)'::text;
    begin
      outcome := outcome || (case when public.picture_view()->'teams'->'trey'->>'picture' = photo then 'OK - visible' else 'PROBLEM' end)::text;
    exception when others then outcome := outcome || ('PROBLEM - ' || sqlerrm)::text;
    end;

    tried := tried || 'A signed-out visitor changes a photo'::text;
    begin
      perform public.picture_save('trey', photo);
      outcome := outcome || 'PROBLEM - allowed'::text;
    exception when insufficient_privilege or raise_exception then outcome := outcome || 'OK - blocked'::text;
    end;

    reset role;
    update public.profiles set is_admin = true, team_id = 'wyatt' where id = tester;
    perform set_config('request.jwt.claims', json_build_object('sub', tester, 'role', 'authenticated')::text, true);
    perform set_config('request.jwt.claim.sub', tester::text, true);
    set local role authenticated;
    tried := tried || 'The commissioner removes any team''s photo (should work)'::text;
    begin
      perform public.picture_save('trey', null);
      outcome := outcome || (case when public.picture_view()->'teams'->'trey' is null then 'OK - removed' else 'PROBLEM' end)::text;
    exception when others then outcome := outcome || ('PROBLEM - ' || sqlerrm)::text;
    end;

    reset role;
    raise exception using errcode = 'P0001', message = 'undo the test';
  exception when raise_exception then
    if sqlerrm <> 'undo the test' then raise; end if; -- the changes made above are now undone
  end;

  return query select i, tried[i], outcome[i] from generate_subscripts(tried, 1) as i;
end $$;

select * from pg_temp.pictures_check();
