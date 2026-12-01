-- MPFFL transactions entered by teams: cuts, drops, claims and trades.
-- Paste into Supabase: SQL Editor > New query, then press Run. Safe to run again.
-- (database/setup.sql must have been run first.) The last part tests the locks on a made-up season,
-- undoes everything the test did, and lists the results.
--
-- The database decides who may enter, accept, object to and undo a move. Whether a move fits the rules
-- (who has the player, deadlines, cut limits) is worked out by the website for every reader the same way,
-- from the times recorded here (site/team-moves.js and site/engine.js).

create table if not exists public.team_moves (
  id bigint generated always as identity primary key,
  season int not null,
  kind text not null check (kind in ('cut', 'drop', 'claim', 'trade')),
  team_id text not null,
  partner_id text not null default '',  -- the other team in a trade
  data jsonb not null check (length(data::text) <= 4000),
  status text not null check (status in ('done', 'proposed', 'accepted', 'declined', 'cancelled', 'vote', 'vetoed', 'undone')),
  override boolean not null default false,  -- the commissioner entered it, outside the usual dates
  created_at timestamptz not null default clock_timestamp(),
  accepted_at timestamptz,
  decided_at timestamptz
);
create table if not exists public.team_move_objections (
  move_id bigint not null references public.team_moves (id) on delete cascade,
  team_id text not null,
  primary key (move_id, team_id)
);

-- Nobody reads or writes these tables directly. Only the functions below do, after checking who is asking.
alter table public.team_moves enable row level security;
alter table public.team_move_objections enable row level security;
revoke all on public.team_moves, public.team_move_objections from anon, authenticated;

create or replace function public.move_is_team(p_team text) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(p_team = any (array['wyatt', 'xavier', 'leif', 'zane-x-charlie', 'adrian', 'dalton', 'rob-t', 'trey',
    'robby', 'griff-x-lucca', 'marco', 'ludda', 'qasim', 'dylan', 'will-t', 'diego']), false)
$$;

create or replace function public.move_own(p_team text) returns boolean
language sql security definer set search_path = '' as $$
  select coalesce(public.is_admin() or public.my_team() = p_team, false)
$$;

create or replace function public.move_ms(p_at timestamptz) returns bigint
language sql immutable set search_path = '' as $$ select floor(extract(epoch from p_at) * 1000)::bigint $$;

-- Whether a trade's 3 days for objections are over, so that it counts.
create or replace function public.move_settled(m public.team_moves) returns boolean
language sql stable set search_path = '' as $$
  select m.status = 'done' or (m.status = 'accepted' and m.accepted_at + interval '3 days' <= clock_timestamp())
$$;

-- What the asker may see. Offers that were never agreed are private to the two teams and the commissioner.
create or replace function public.move_view(p_season int) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  mine text := coalesce(public.my_team(), '');
  boss boolean := coalesce(public.is_admin(), false);
begin
  return jsonb_build_object('now', public.move_ms(clock_timestamp()), 'moves', coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', m.id, 'season', m.season, 'kind', m.kind, 'team', m.team_id, 'partner', m.partner_id, 'data', m.data,
      'status', case when public.move_settled(m) then 'done' else m.status end, 'override', m.override,
      'created', public.move_ms(m.created_at), 'accepted', public.move_ms(m.accepted_at),
      -- When it counts: at once, when the commissioner approved it, or 3 days after it was accepted.
      'counts', public.move_ms(coalesce(m.decided_at, m.accepted_at + interval '3 days', m.created_at)),
      'objections', coalesce((select jsonb_agg(o.team_id order by o.team_id) from public.team_move_objections o where o.move_id = m.id), '[]'::jsonb))
      order by m.id)
    from public.team_moves m
    where m.season = p_season and (m.status in ('done', 'accepted', 'vote') or boss or m.team_id = mine or m.partner_id = mine)),
    '[]'::jsonb));
end $$;

-- Whether a player is in a trade that has been accepted but does not count yet.
create or replace function public.move_waiting(p_season int, p_team text, p_player text) returns boolean
language sql security definer set search_path = '' as $$
  select exists (select 1 from public.team_moves m, jsonb_array_elements(m.data->'sides') s
    where m.season = p_season and m.kind = 'trade' and m.status in ('accepted', 'vote') and not public.move_settled(m)
      and s->>'team' = p_team and s->'players' ? p_player)
$$;

-- A cut, a drop or a claim. It counts at once.
create or replace function public.move_submit(p_season int, p_team text, p_kind text, p_data jsonb, p_override boolean default false)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_player text := btrim(coalesce(p_data->>'player', ''));
  v_how text := coalesce(p_data->>'how', '');
  v_pos text := coalesce(p_data->>'pos', '');
  v_nfl text := coalesce(p_data->>'nfl', '');
  v_sleeper text := coalesce(p_data->>'sleeper', '');
  v_bid text := coalesce(p_data->>'bid', '0');
  v_data jsonb;
  last text;
begin
  if (select auth.uid()) is null then raise exception 'Sign in first.'; end if;
  if not public.move_is_team(p_team) or not public.move_own(p_team) then raise exception 'You can only make moves for your own team.'; end if;
  if p_kind not in ('cut', 'drop', 'claim') or p_season is null then raise exception 'That move could not be read.'; end if;
  if length(v_player) not between 1 and 60 or length(v_pos) > 3 or length(v_nfl) > 5 or v_sleeper !~ '^[0-9]{0,12}$'
     or v_bid !~ '^[0-9]{1,4}$' then
    raise exception 'That player could not be read.';
  end if;
  if p_kind = 'cut' and v_how not in ('regular', 'buyout', 'conditional', 'unconditional') then raise exception 'Choose a type of cut.'; end if;
  -- One move for a team at a time, so that a double click cannot record it twice.
  perform pg_advisory_xact_lock(hashtext('mpffl.moves'), hashtext(p_team));
  select m.kind into last from public.team_moves m where m.season = p_season and m.team_id = p_team and m.status = 'done'
    and m.kind <> 'trade' and m.data->>'player' = v_player order by m.id desc limit 1;
  if (p_kind in ('cut', 'drop') and last in ('cut', 'drop')) or (p_kind = 'claim' and last = 'claim') then
    raise exception 'That move is already recorded.';
  end if;
  if p_kind <> 'claim' and public.move_waiting(p_season, p_team, v_player) then
    raise exception 'That player is in a trade that is still waiting.';
  end if;
  v_data := jsonb_build_object('player', v_player);
  if p_kind = 'cut' then v_data := v_data || jsonb_build_object('how', v_how);
  else v_data := v_data || jsonb_build_object('pos', v_pos, 'nfl', v_nfl, 'sleeper', v_sleeper);
  end if;
  if p_kind = 'claim' then v_data := v_data || jsonb_build_object('bid', v_bid::int); end if;
  insert into public.team_moves (season, kind, team_id, data, status, override)
    values (p_season, p_kind, p_team, v_data, 'done', coalesce(p_override and public.is_admin(), false));
end $$;

-- One side of a trade, keeping only what belongs in it.
create or replace function public.move_side(p_side jsonb) returns jsonb
language plpgsql immutable set search_path = '' as $$
declare
  out jsonb := jsonb_build_object('team', p_side->>'team');
  field text;
  item jsonb;
  list jsonb;
begin
  foreach field in array array['players', 'pickups'] loop
    list := coalesce(p_side->field, '[]'::jsonb);
    if jsonb_typeof(list) <> 'array' or jsonb_array_length(list) > 30 then raise exception 'That trade could not be read.'; end if;
    for item in select * from jsonb_array_elements(list) loop
      if jsonb_typeof(item) <> 'string' or length(item #>> '{}') not between 1 and 60 then raise exception 'That trade could not be read.'; end if;
    end loop;
    out := out || jsonb_build_object(field, list);
  end loop;
  list := coalesce(p_side->'picks', '[]'::jsonb);
  if jsonb_typeof(list) <> 'array' or jsonb_array_length(list) > 20 then raise exception 'That trade could not be read.'; end if;
  for item in select * from jsonb_array_elements(list) loop
    if coalesce(item->>'year', '') !~ '^[0-9]{4}$' or coalesce(item->>'round', '') not in ('1', '2')
       or not public.move_is_team(item->>'from') then
      raise exception 'That trade could not be read.';
    end if;
  end loop;
  out := out || jsonb_build_object('picks', list);
  foreach field in array array['nextCap', 'fab', 'toppers', 'holdovers', 'practice', 'conditional', 'unconditional', 'buk'] loop
    if coalesce(p_side->>field, '0') !~ '^[0-9]{1,4}$' then raise exception 'Amounts must be whole numbers, 0 or more.'; end if;
    out := out || jsonb_build_object(field, coalesce(p_side->>field, '0')::int);
  end loop;
  return out;
end $$;

-- A team offers a trade to another.
create or replace function public.trade_propose(p_season int, p_team text, p_partner text, p_data jsonb, p_override boolean default false)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  sides jsonb := p_data->'sides';
begin
  if (select auth.uid()) is null then raise exception 'Sign in first.'; end if;
  if not public.move_is_team(p_team) or not public.move_own(p_team) then raise exception 'You can only offer trades for your own team.'; end if;
  if not public.move_is_team(p_partner) or p_partner = p_team then raise exception 'Choose the other team.'; end if;
  if p_season is null or jsonb_typeof(sides) is distinct from 'array' or jsonb_array_length(sides) <> 2
     or sides->0->>'team' is distinct from p_team or sides->1->>'team' is distinct from p_partner then
    raise exception 'That trade could not be read.';
  end if;
  if (select count(*) from public.team_moves m where m.season = p_season and m.team_id = p_team and m.status = 'proposed') >= 10 then
    raise exception 'That team already has 10 offers waiting. Cancel one first.';
  end if;
  insert into public.team_moves (season, kind, team_id, partner_id, data, status, override)
    values (p_season, 'trade', p_team, p_partner,
      jsonb_build_object('sides', jsonb_build_array(public.move_side(sides->0), public.move_side(sides->1))),
      'proposed', coalesce(p_override and public.is_admin(), false));
end $$;

create or replace function public.move_take(p_id bigint) returns public.team_moves
language plpgsql security definer set search_path = '' as $$
declare
  m public.team_moves;
begin
  if (select auth.uid()) is null then raise exception 'Sign in first.'; end if;
  select * into m from public.team_moves x where x.id = p_id for update;
  if not found then raise exception 'That move is no longer there.'; end if;
  return m;
end $$;

-- The team offered a trade accepts it (the 3 days for objections begin) or declines it.
create or replace function public.trade_answer(p_id bigint, p_accept boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
  m public.team_moves := public.move_take(p_id);
begin
  if not public.move_own(m.partner_id) then raise exception 'Only the team that was offered the trade can answer.'; end if;
  if m.status <> 'proposed' then raise exception 'That offer is no longer open.'; end if;
  update public.team_moves x set status = case when p_accept then 'accepted' else 'declined' end,
    accepted_at = case when p_accept then clock_timestamp() end where x.id = p_id;
end $$;

create or replace function public.trade_cancel(p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare
  m public.team_moves := public.move_take(p_id);
begin
  if not public.move_own(m.team_id) then raise exception 'Only the team that made the offer can cancel it.'; end if;
  if m.status <> 'proposed' then raise exception 'That offer is no longer open.'; end if;
  update public.team_moves x set status = 'cancelled' where x.id = p_id;
end $$;

-- A team outside the trade objects, or takes its objection back. Three objections send it to a league vote.
create or replace function public.trade_object(p_id bigint, p_object boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
  m public.team_moves := public.move_take(p_id);
  mine text := public.my_team();
begin
  if mine is null then raise exception 'Only a team can object.'; end if;
  if mine in (m.team_id, m.partner_id) then raise exception 'A team in the trade cannot object to it.'; end if;
  if m.kind <> 'trade' or m.status <> 'accepted' or public.move_settled(m) then raise exception 'The time to object is over.'; end if;
  if p_object then
    insert into public.team_move_objections (move_id, team_id) values (p_id, mine) on conflict do nothing;
    if (select count(*) from public.team_move_objections o where o.move_id = p_id) >= 3 then
      update public.team_moves x set status = 'vote' where x.id = p_id;
    end if;
  else
    delete from public.team_move_objections o where o.move_id = p_id and o.team_id = mine;
  end if;
end $$;

-- Commissioner: the result of a league vote (or an early decision), and undoing a move.
create or replace function public.trade_decide(p_id bigint, p_approve boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
  m public.team_moves;
begin
  if not coalesce(public.is_admin(), false) then raise exception 'Only the commissioner can do that.'; end if;
  m := public.move_take(p_id);
  if m.status not in ('accepted', 'vote') or public.move_settled(m) then raise exception 'That trade is not waiting.'; end if;
  update public.team_moves x set status = case when p_approve then 'done' else 'vetoed' end, decided_at = clock_timestamp()
    where x.id = p_id;
end $$;

create or replace function public.move_undo(p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare
  m public.team_moves;
begin
  if not coalesce(public.is_admin(), false) then raise exception 'Only the commissioner can do that.'; end if;
  m := public.move_take(p_id);
  if m.status not in ('done', 'accepted', 'vote') then raise exception 'That move does not count, so there is nothing to undo.'; end if;
  update public.team_moves x set status = 'undone' where x.id = p_id;
end $$;

-- Who may call what. Everything not listed is only used by the other functions.
revoke all on function public.move_is_team(text), public.move_own(text), public.move_ms(timestamptz),
  public.move_settled(public.team_moves), public.move_view(int), public.move_waiting(int, text, text),
  public.move_submit(int, text, text, jsonb, boolean), public.move_side(jsonb), public.trade_propose(int, text, text, jsonb, boolean),
  public.move_take(bigint), public.trade_answer(bigint, boolean), public.trade_cancel(bigint), public.trade_object(bigint, boolean),
  public.trade_decide(bigint, boolean), public.move_undo(bigint) from public, anon, authenticated;
grant execute on function public.move_view(int) to anon, authenticated;
grant execute on function public.move_submit(int, text, text, jsonb, boolean), public.trade_propose(int, text, text, jsonb, boolean),
  public.trade_answer(bigint, boolean), public.trade_cancel(bigint), public.trade_object(bigint, boolean),
  public.trade_decide(bigint, boolean), public.move_undo(bigint) to authenticated;

-- Make the new functions available to the website straight away.
notify pgrst, 'reload schema';

-- The test.
create or replace function pg_temp.moves_check()
returns table (check_number int, what_was_tried text, result text)
language plpgsql as $$
declare
  tester uuid;
  tried text[] := '{}';
  outcome text[] := '{}';
  offer jsonb := '{"sides": [{"team": "trey", "players": ["Test Player"]}, {"team": "xavier", "buk": 1}]}';
  one bigint;
  two bigint;
  seen jsonb;
  team text;
begin
  select p.id into tester from public.profiles p order by p.created_at limit 1;
  if tester is null then
    return query select 0, 'There is no account to test with'::text, 'PROBLEM'::text;
    return;
  end if;

  begin -- everything in this block is undone by the error raised at its end
    -- Season 1900 is made up. This account becomes an ordinary Trey owner.
    update public.profiles set is_admin = false, team_id = 'trey' where id = tester;
    perform set_config('request.jwt.claims', json_build_object('sub', tester, 'role', 'authenticated')::text, true);
    perform set_config('request.jwt.claim.sub', tester::text, true);
    set local role authenticated;

    tried := tried || 'An owner drops their OWN player (should work)'::text;
    begin
      perform public.move_submit(1900, 'trey', 'drop', '{"player": "Test Dropped"}', true);
      outcome := outcome || 'OK - allowed'::text;
    exception when others then outcome := outcome || ('PROBLEM - ' || sqlerrm)::text;
    end;

    tried := tried || 'An owner cannot count their own move as the commissioner''s'::text;
    outcome := outcome || (case when public.move_view(1900)->'moves'->0->>'override' = 'false' then 'OK' else 'PROBLEM' end)::text;

    tried := tried || 'The same drop is entered twice'::text;
    begin
      perform public.move_submit(1900, 'trey', 'drop', '{"player": "Test Dropped"}');
      outcome := outcome || 'PROBLEM - allowed'::text;
    exception when raise_exception then outcome := outcome || 'OK - blocked'::text;
    end;

    tried := tried || 'An owner cuts another team''s player'::text;
    begin
      perform public.move_submit(1900, 'leif', 'cut', '{"player": "Test Player", "how": "regular"}');
      outcome := outcome || 'PROBLEM - allowed'::text;
    exception when raise_exception then outcome := outcome || 'OK - blocked'::text;
    end;

    tried := tried || 'An owner offers a trade for another team'::text;
    begin
      perform public.trade_propose(1900, 'leif', 'xavier', '{"sides": [{"team": "leif"}, {"team": "xavier"}]}');
      outcome := outcome || 'PROBLEM - allowed'::text;
    exception when raise_exception then outcome := outcome || 'OK - blocked'::text;
    end;

    tried := tried || 'An owner offers a trade from their own team (should work)'::text;
    begin
      perform public.trade_propose(1900, 'trey', 'xavier', offer);
      perform public.trade_propose(1900, 'trey', 'xavier', offer);
      outcome := outcome || 'OK - allowed'::text;
    exception when others then outcome := outcome || ('PROBLEM - ' || sqlerrm)::text;
    end;
    reset role;
    select min(m.id), max(m.id) into one, two from public.team_moves m where m.season = 1900 and m.kind = 'trade';
    set local role authenticated;

    tried := tried || 'The team that offered a trade accepts it for the other team'::text;
    begin
      perform public.trade_answer(one, true);
      outcome := outcome || 'PROBLEM - allowed'::text;
    exception when raise_exception then outcome := outcome || 'OK - blocked'::text;
    end;

    reset role;
    update public.profiles set team_id = 'leif' where id = tester;
    set local role authenticated;
    tried := tried || 'Another team cannot see an offer that is not accepted'::text;
    seen := public.move_view(1900);
    outcome := outcome || (case when jsonb_array_length(seen->'moves') = 1 then 'OK - hidden' else 'PROBLEM - visible' end)::text;

    reset role;
    update public.profiles set team_id = 'xavier' where id = tester;
    set local role authenticated;
    tried := tried || 'The other team accepts (should work)'::text;
    begin
      perform public.trade_answer(one, true);
      perform public.trade_answer(two, true);
      outcome := outcome || 'OK - allowed'::text;
    exception when others then outcome := outcome || ('PROBLEM - ' || sqlerrm)::text;
    end;

    tried := tried || 'A team in the trade objects to it'::text;
    begin
      perform public.trade_object(one, true);
      outcome := outcome || 'PROBLEM - allowed'::text;
    exception when raise_exception then outcome := outcome || 'OK - blocked'::text;
    end;

    tried := tried || 'Three other teams object, and it goes to a vote'::text;
    begin
      foreach team in array array['leif', 'marco', 'ludda'] loop
        reset role;
        update public.profiles set team_id = team where id = tester;
        set local role authenticated;
        perform public.trade_object(one, true);
      end loop;
      reset role;
      outcome := outcome || (case when (select m.status from public.team_moves m where m.id = one) = 'vote' then 'OK' else 'PROBLEM' end)::text;
    exception when others then outcome := outcome || ('PROBLEM - ' || sqlerrm)::text;
    end;
    set local role authenticated;

    tried := tried || 'An owner decides the vote'::text;
    begin
      perform public.trade_decide(one, true);
      outcome := outcome || 'PROBLEM - allowed'::text;
    exception when raise_exception then outcome := outcome || 'OK - blocked'::text;
    end;

    tried := tried || 'An owner undoes a move'::text;
    begin
      perform public.move_undo(one);
      outcome := outcome || 'PROBLEM - allowed'::text;
    exception when raise_exception then outcome := outcome || 'OK - blocked'::text;
    end;

    reset role;
    update public.team_moves set accepted_at = clock_timestamp() - interval '4 days' where id = two;
    set local role authenticated;
    tried := tried || 'After 3 days without 3 objections, a trade counts'::text;
    seen := public.move_view(1900);
    outcome := outcome || (case when exists (select 1 from jsonb_array_elements(seen->'moves') m
      where (m->>'id')::bigint = two and m->>'status' = 'done') then 'OK' else 'PROBLEM' end)::text;

    tried := tried || 'An objection comes after the 3 days'::text;
    begin
      perform public.trade_object(two, true);
      outcome := outcome || 'PROBLEM - allowed'::text;
    exception when raise_exception then outcome := outcome || 'OK - blocked'::text;
    end;

    tried := tried || 'An owner writes a move directly'::text;
    begin
      insert into public.team_moves (season, kind, team_id, data, status) values (1900, 'cut', 'leif', '{}', 'done');
      outcome := outcome || 'PROBLEM - allowed'::text;
    exception when insufficient_privilege then outcome := outcome || 'OK - blocked'::text;
    end;

    reset role;
    update public.profiles set is_admin = true where id = tester;
    set local role authenticated;
    tried := tried || 'The commissioner decides the vote and undoes a move (should work)'::text;
    begin
      perform public.trade_decide(one, true);
      perform public.move_undo(one);
      outcome := outcome || 'OK - allowed'::text;
    exception when others then outcome := outcome || ('PROBLEM - ' || sqlerrm)::text;
    end;

    -- A visitor who has not signed in.
    reset role;
    perform set_config('request.jwt.claims', '', true);
    perform set_config('request.jwt.claim.sub', '', true);
    set local role anon;

    tried := tried || 'A signed-out visitor sees the moves that count (should work)'::text;
    begin
      outcome := outcome || (case when jsonb_array_length(public.move_view(1900)->'moves') = 2 then 'OK - allowed' else 'PROBLEM' end)::text;
    exception when others then outcome := outcome || ('PROBLEM - ' || sqlerrm)::text;
    end;

    tried := tried || 'A signed-out visitor makes a move'::text;
    begin
      perform public.move_submit(1900, 'trey', 'drop', '{"player": "Test Other"}');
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

select * from pg_temp.moves_check();
