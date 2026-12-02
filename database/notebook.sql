-- MPFFL notebook: the players an account has flagged, with its notes and ranking, kept private to that account and the
-- same on every device.
-- Paste into Supabase: SQL Editor > New query, then press Run. Safe to run again.
-- (database/setup.sql must have been run first.) The last part tests the locks, undoes everything the test did,
-- and lists the results.

-- One row for each flagged player. details holds what the website needs to show it (name, position, team, school),
-- the account's note about the player and its place in the account's own ranking.
create table if not exists public.notebook (
  user_id uuid not null references auth.users (id) on delete cascade,
  player_key text not null check (length(player_key) between 1 and 80),
  details jsonb not null check (jsonb_typeof(details) = 'object' and length(details::text) <= 1000),
  added_at timestamptz not null default clock_timestamp(),
  primary key (user_id, player_key)
);

-- Nobody reads or writes this table directly. Only the functions below do, and only for the account asking.
alter table public.notebook enable row level security;
revoke all on public.notebook from anon, authenticated;

-- The asker's own flags, newest first. There is no way to ask for anyone else's.
create or replace function public.notebook_view() returns jsonb
language sql security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('key', n.player_key, 'details', n.details,
    'at', floor(extract(epoch from n.added_at) * 1000)::bigint) order by n.added_at desc), '[]'::jsonb)
  from public.notebook n where n.user_id = (select auth.uid())
$$;

-- Flags a player (flagging again just refreshes it).
create or replace function public.notebook_save(p_key text, p_details jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
begin
  if me is null then raise exception 'Sign in first.'; end if;
  if p_key is null or length(p_key) not between 1 and 80 or jsonb_typeof(p_details) is distinct from 'object'
     or length(p_details::text) > 1000 then
    raise exception 'That player could not be saved.';
  end if;
  perform pg_advisory_xact_lock(hashtext('mpffl.notebook'), hashtext(me::text));
  if not exists (select 1 from public.notebook n where n.user_id = me and n.player_key = p_key)
     and (select count(*) from public.notebook n where n.user_id = me) >= 300 then
    raise exception 'The notebook is full (300 players). Remove some first.';
  end if;
  insert into public.notebook (user_id, player_key, details) values (me, p_key, p_details)
    on conflict (user_id, player_key) do update set details = excluded.details;
end $$;

-- Puts the players in the order given: the first key becomes rank 1, the next rank 2, and so on.
create or replace function public.notebook_rank(p_keys text[]) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null then raise exception 'Sign in first.'; end if;
  if p_keys is null or coalesce(array_length(p_keys, 1), 0) > 300 then raise exception 'That order could not be saved.'; end if;
  update public.notebook n set details = jsonb_set(n.details, '{rank}', to_jsonb(k.place::int))
    from unnest(p_keys) with ordinality as k(player_key, place)
    where n.user_id = (select auth.uid()) and n.player_key = k.player_key;
end $$;

create or replace function public.notebook_remove(p_key text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null then raise exception 'Sign in first.'; end if;
  delete from public.notebook n where n.user_id = (select auth.uid()) and n.player_key = p_key;
end $$;

-- Who may call what: signed-in accounts only.
revoke all on function public.notebook_view(), public.notebook_save(text, jsonb), public.notebook_remove(text),
  public.notebook_rank(text[]) from public, anon, authenticated;
grant execute on function public.notebook_view(), public.notebook_save(text, jsonb), public.notebook_remove(text),
  public.notebook_rank(text[]) to authenticated;

-- Make the new functions available to the website straight away.
notify pgrst, 'reload schema';

-- The test.
create or replace function pg_temp.notebook_check()
returns table (check_number int, what_was_tried text, result text)
language plpgsql as $$
declare
  tester uuid;
  tried text[] := '{}';
  outcome text[] := '{}';
  one constant jsonb := '{"name": "Test Player", "pos": "WR", "kind": "auction"}';
begin
  select p.id into tester from public.profiles p order by p.created_at limit 1;
  if tester is null then
    return query select 0, 'There is no account to test with'::text, 'PROBLEM'::text;
    return;
  end if;

  begin -- everything in this block is undone by the error raised at its end
    delete from public.notebook n where n.user_id = tester;
    perform set_config('request.jwt.claims', json_build_object('sub', tester, 'role', 'authenticated')::text, true);
    perform set_config('request.jwt.claim.sub', tester::text, true);
    set local role authenticated;

    tried := tried || 'An account flags a player and sees it (should work)'::text;
    begin
      perform public.notebook_save('s123', one);
      outcome := outcome || (case when jsonb_array_length(public.notebook_view()) = 1
        and public.notebook_view()->0->>'key' = 's123' then 'OK - saved' else 'PROBLEM' end)::text;
    exception when others then outcome := outcome || ('PROBLEM - ' || sqlerrm)::text;
    end;

    tried := tried || 'The same player is flagged twice (still one entry)'::text;
    begin
      perform public.notebook_save('s123', one);
      outcome := outcome || (case when jsonb_array_length(public.notebook_view()) = 1 then 'OK' else 'PROBLEM' end)::text;
    exception when others then outcome := outcome || ('PROBLEM - ' || sqlerrm)::text;
    end;

    tried := tried || 'A note and a ranking are saved with a player (should work)'::text;
    begin
      perform public.notebook_save('s200', '{"name": "Second Player", "pos": "RB", "kind": "auction", "note": "Likes to run"}');
      perform public.notebook_rank(array['s200', 's123']);
      outcome := outcome || (case when (select (v->'details'->>'rank')::int from jsonb_array_elements(public.notebook_view()) v where v->>'key' = 's200') = 1
        and (select (v->'details'->>'rank')::int from jsonb_array_elements(public.notebook_view()) v where v->>'key' = 's123') = 2
        and (select v->'details'->>'note' from jsonb_array_elements(public.notebook_view()) v where v->>'key' = 's200') = 'Likes to run'
        then 'OK - saved' else 'PROBLEM' end)::text;
    exception when others then outcome := outcome || ('PROBLEM - ' || sqlerrm)::text;
    end;

    tried := tried || 'Something that is not a player is saved'::text;
    begin
      perform public.notebook_save('s124', '"just text"'::jsonb);
      outcome := outcome || 'PROBLEM - allowed'::text;
    exception when raise_exception then outcome := outcome || 'OK - blocked'::text;
    end;

    tried := tried || 'An entry that is far too big is saved'::text;
    begin
      perform public.notebook_save('s125', jsonb_build_object('name', repeat('x', 5000)));
      outcome := outcome || 'PROBLEM - allowed'::text;
    exception when raise_exception then outcome := outcome || 'OK - blocked'::text;
    end;

    tried := tried || 'An account reads the notebook table directly'::text;
    begin
      perform 1 from public.notebook;
      outcome := outcome || 'PROBLEM - allowed'::text;
    exception when insufficient_privilege then outcome := outcome || 'OK - blocked'::text;
    end;

    tried := tried || 'An account writes the notebook table directly'::text;
    begin
      insert into public.notebook (user_id, player_key, details) values (tester, 'x', '{}');
      outcome := outcome || 'PROBLEM - allowed'::text;
    exception when insufficient_privilege then outcome := outcome || 'OK - blocked'::text;
    end;

    -- A different account.
    perform set_config('request.jwt.claims', json_build_object('sub', gen_random_uuid(), 'role', 'authenticated')::text, true);
    perform set_config('request.jwt.claim.sub', '', true);
    tried := tried || 'Another account asks and sees none of those flags'::text;
    outcome := outcome || (case when jsonb_array_length(public.notebook_view()) = 0 then 'OK - hidden' else 'PROBLEM - visible' end)::text;
    tried := tried || 'Another account tries to put those players in an order'::text;
    begin
      perform public.notebook_rank(array['s123', 's200']);
      reset role;
      outcome := outcome || (case when (select (details->>'rank')::int from public.notebook where user_id = tester and player_key = 's200') = 1
        then 'OK - nothing changed' else 'PROBLEM - changed' end)::text;
      set local role authenticated;
    exception when others then outcome := outcome || ('PROBLEM - ' || sqlerrm)::text;
    end;

    perform set_config('request.jwt.claims', json_build_object('sub', tester, 'role', 'authenticated')::text, true);
    perform set_config('request.jwt.claim.sub', tester::text, true);
    tried := tried || 'An account removes a flag (should work)'::text;
    begin
      perform public.notebook_remove('s123');
      outcome := outcome || (case when not exists (select 1 from jsonb_array_elements(public.notebook_view()) v where v->>'key' = 's123')
        and jsonb_array_length(public.notebook_view()) = 1 then 'OK - removed' else 'PROBLEM' end)::text;
    exception when others then outcome := outcome || ('PROBLEM - ' || sqlerrm)::text;
    end;

    -- A visitor who has not signed in.
    reset role;
    perform set_config('request.jwt.claims', '', true);
    perform set_config('request.jwt.claim.sub', '', true);
    set local role anon;
    tried := tried || 'A signed-out visitor flags a player'::text;
    begin
      perform public.notebook_save('s126', one);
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

select * from pg_temp.notebook_check();
