-- MPFFL online live auction. Paste into Supabase: SQL Editor > New query, then press Run. Safe to run again.
-- (database/setup.sql and database/draft.sql must have been run first.) The last part tests the locks on a
-- made-up season, undoes everything the test did, and lists the results.
-- The auction's rules here follow site/auction-engine.js.

-- What the commissioner saves before the auction: the order, the settings and the league's money and contracts.
create table if not exists public.auction_setup (
  season int primary key,
  nomination_order text[] not null,
  settings jsonb not null,   -- { spots, fill, buyBackExtra, clock }
  base jsonb not null,       -- team: { money (cap less cut charges and contracts), players (contracts), tokens (BUK) }
  contracts jsonb not null,  -- player key: { team, salary }, contracts that run into the season
  expiring jsonb not null,   -- player key: { team, price, name, pos, nfl, sleeper }, who can be held over or topped
  one_year jsonb not null,   -- player key: { team, price, salary, name, pos, nfl, sleeper }, who a BUK Token can keep
  saved_at timestamptz not null default now()
);

-- Where the auction stands now.
create table if not exists public.auction_state (
  season int primary key,
  version bigint not null default 1,   -- goes up with every change
  opened_at timestamptz,               -- when the auction began
  held jsonb not null default '[]',    -- the holdovers, counted when it began
  turn int not null default 0,
  block jsonb,                         -- the player taking bids
  deadline timestamptz,                -- when the bid clock, or a topper's time to answer, runs out
  paused_at timestamptz,
  timeouts jsonb not null default '{}', -- team: when its timeout ends (in milliseconds)
  timeout_until timestamptz,
  timeout_team text
);

create table if not exists public.auction_sales (
  id bigint generated always as identity primary key,
  season int not null,
  player_key text not null,
  player jsonb not null,
  team_id text not null,
  price int not null,
  how text not null check (how in ('bid', 'topper', 'buyback', 'stays')),
  from_team text not null default '',
  turn int not null,
  bids jsonb not null default '[]',
  at timestamptz not null default clock_timestamp(),
  unique (season, player_key)
);

-- Contracted players their owner has opened to bidding, and players ticked for a 3-year contract afterwards.
create table if not exists public.auction_opened (season int, player_key text, primary key (season, player_key));
create table if not exists public.auction_long (season int, player_key text, primary key (season, player_key));

-- Nobody reads or writes these tables directly. Only the functions below do, after checking who is asking.
alter table public.auction_setup enable row level security;
alter table public.auction_state enable row level security;
alter table public.auction_sales enable row level security;
alter table public.auction_opened enable row level security;
alter table public.auction_long enable row level security;
revoke all on public.auction_setup, public.auction_state, public.auction_sales, public.auction_opened, public.auction_long
  from anon, authenticated;

create or replace function public.auction_ms(p_at timestamptz) returns bigint
language sql immutable set search_path = '' as $$ select floor(extract(epoch from p_at) * 1000)::bigint $$;

-- When the auction starts: when it began, or else the saved start time.
create or replace function public.auction_starts(p_season int) returns timestamptz
language plpgsql security definer set search_path = '' as $$
declare
  began timestamptz;
  saved jsonb;
begin
  select s.opened_at into began from public.auction_state s where s.season = p_season;
  if began is not null then return began; end if;
  select l.data into saved from public.league_state l where l.kind = 'dates';
  if saved->>'season' = p_season::text and coalesce(saved->>'auction', '') <> '' then
    return (saved->>'auction')::timestamptz;
  end if;
  return null;
end $$;

-- Whether holdover choices are closed: the auction is set up and its start time has come.
create or replace function public.auction_begun(p_season int) returns boolean
language sql security definer set search_path = '' as $$
  select exists (select 1 from public.auction_state s where s.season = p_season
    and (s.opened_at is not null or coalesce(public.auction_starts(p_season) <= clock_timestamp(), false)))
$$;

-- The BUK Tokens that count, whether used as a holdover or a topper: each on a 1-year player the team really has, and
-- no more of them than the team has tokens (the earliest are kept).
create or replace function public.auction_buk(p_season int) returns table (team_id text, player_key text, choice text)
language sql security definer set search_path = '' as $$
  select x.team_id, x.player_key, x.choice from (
    select c.team_id, c.player_key, c.details->>'choice' as choice,
      coalesce((s.base->c.team_id->>'tokens')::int, 0) as tokens,
      row_number() over (partition by c.team_id order by c.updated_at, c.player_key) as n
    from public.team_choices c join public.auction_setup s on s.season = c.season
    where c.season = p_season and c.details->>'buk' = 'true' and c.details->>'choice' in ('holdover', 'topper')
      and s.one_year->c.player_key->>'team' = c.team_id
  ) x where x.n <= x.tokens
$$;

-- The holdovers that count: each is checked against who really holds the player, and priced from the saved data.
create or replace function public.auction_holdovers(p_season int) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  setup public.auction_setup;
  choice record;
  drafted record;
  info jsonb;
  held jsonb := '[]';
  price int;
begin
  select * into setup from public.auction_setup s where s.season = p_season;
  for choice in select c.team_id, c.player_key, c.details from public.team_choices c
      where c.season = p_season order by c.updated_at, c.team_id, c.player_key loop
    if coalesce(choice.details->>'choice', '') <> 'holdover' or not setup.base ? choice.team_id
       or held @> jsonb_build_array(jsonb_build_object('key', choice.player_key)) then
      continue;
    end if;
    if choice.details->>'rookie' = 'true' then
      select e.number, e.player into drafted from public.draft_events e where e.season = p_season and e.kind = 'pick'
        and e.player_key = choice.player_key and e.team_id = choice.team_id;
      if not found then continue; end if;
      price := greatest(10, (case drafted.player->>'pos' when 'QB' then 60 when 'RB' then 50 when 'WR' then 40 when 'TE' then 30 else 16 end)
        - 2 * (drafted.number - 1));
      held := held || jsonb_build_array(drafted.player || jsonb_build_object('key', choice.player_key, 'team', choice.team_id,
        'price', price, 'rookie', true, 'pick', drafted.number, 'choice', 'holdover'));
    elsif choice.details->>'buk' = 'true' then
      info := setup.one_year->choice.player_key;
      if not exists (select 1 from public.auction_buk(p_season) b
          where b.team_id = choice.team_id and b.player_key = choice.player_key) then
        continue;
      end if;
      held := held || jsonb_build_array(info || jsonb_build_object('key', choice.player_key, 'buk', true, 'choice', 'holdover'));
    else
      info := setup.expiring->choice.player_key;
      if info is null or info->>'team' <> choice.team_id then continue; end if;
      held := held || jsonb_build_array(info || jsonb_build_object('key', choice.player_key, 'choice', 'holdover'));
    end if;
  end loop;
  return held;
end $$;

-- A team's money: what is left, the most it can bid, and how many players it has.
create or replace function public.auction_money(p_season int, p_team text, out remaining int, out most int, out players int)
language plpgsql security definer set search_path = '' as $$
declare
  setup public.auction_setup;
  held_cost int; held_count int; won_cost int; won_count int; freed int; freed_count int;
begin
  select * into setup from public.auction_setup s where s.season = p_season;
  select coalesce(sum((h->>'price')::int), 0), count(*) into held_cost, held_count
    from public.auction_state st, jsonb_array_elements(st.held) h where st.season = p_season and h->>'team' = p_team;
  select coalesce(sum(s.price), 0), count(*) into won_cost, won_count
    from public.auction_sales s where s.season = p_season and s.team_id = p_team and s.how <> 'stays';
  -- A contracted player sold again no longer costs the old salary.
  select coalesce(sum((setup.contracts->s.player_key->>'salary')::int), 0), count(*) into freed, freed_count
    from public.auction_sales s where s.season = p_season and s.how <> 'stays' and setup.contracts->s.player_key->>'team' = p_team;
  remaining := coalesce((setup.base->p_team->>'money')::int, 0) - held_cost - won_cost + freed;
  players := coalesce((setup.base->p_team->>'players')::int, 0) + held_count + won_count - freed_count;
  most := greatest(0, remaining - case when (setup.settings->>'fill')::boolean
    then greatest(0, (setup.settings->>'spots')::int - players - 1) else 0 end);
end $$;

-- The player on the block goes to a team.
create or replace function public.auction_finish(p_season int, p_team text, p_price int, p_how text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  st public.auction_state;
begin
  select * into st from public.auction_state s where s.season = p_season;
  insert into public.auction_sales (season, player_key, player, team_id, price, how, from_team, turn, bids)
    values (p_season, st.block->>'key', st.block->'player', p_team, p_price, p_how,
      coalesce(st.block->'opened'->>'team', st.block->>'topper', ''), st.turn, coalesce(st.block->'bids', '[]'));
  update public.auction_state s set block = null, deadline = null, turn = s.turn + 1, version = s.version + 1
    where s.season = p_season;
end $$;

-- The bid clock has run out. A team with a topper, or the owner of an opened player, gets 30 seconds to answer.
create or replace function public.auction_hammer(p_season int) returns void
language plpgsql security definer set search_path = '' as $$
declare
  st public.auction_state;
  setup public.auction_setup;
  v_bid int;
  asked jsonb;
  money record;
begin
  select * into st from public.auction_state s where s.season = p_season;
  select * into setup from public.auction_setup s where s.season = p_season;
  v_bid := coalesce((st.block->>'bid')::int, 0);
  if v_bid = 0 then
    if jsonb_typeof(st.block->'opened') = 'object' then
      perform public.auction_finish(p_season, st.block->'opened'->>'team', (st.block->'opened'->>'salary')::int, 'stays');
    else -- nobody could bid: the player goes back to the pool
      update public.auction_state s set block = null, deadline = null, turn = s.turn + 1, version = s.version + 1
        where s.season = p_season;
    end if;
    return;
  end if;
  if jsonb_typeof(st.block->'opened') = 'object' then
    asked := jsonb_build_object('type', 'buyback', 'team', st.block->'opened'->>'team',
      'price', v_bid + (setup.settings->>'buyBackExtra')::int);
  elsif coalesce(st.block->>'topper', '') <> '' and st.block->>'topper' <> st.block->>'team' then
    asked := jsonb_build_object('type', 'topper', 'team', st.block->>'topper', 'price', v_bid + 1);
  end if;
  if asked is not null then
    select * into money from public.auction_money(p_season, asked->>'team');
    -- Only a team that can afford the player is asked.
    if (asked->>'price')::int <= (case when asked->>'type' = 'buyback'
        then money.remaining + (st.block->'opened'->>'salary')::int else money.most end) then
      update public.auction_state s set block = s.block || jsonb_build_object('pending', asked),
        deadline = clock_timestamp() + interval '30 seconds', version = s.version + 1 where s.season = p_season;
      return;
    end if;
  end if;
  perform public.auction_finish(p_season, st.block->>'team', v_bid, 'bid');
end $$;

-- Brings the auction up to date: begins it at the start time, and acts on a clock that has run out.
create or replace function public.auction_tick(p_season int) returns void
language plpgsql security definer set search_path = '' as $$
declare
  st public.auction_state;
  moment timestamptz := clock_timestamp();
begin
  select * into st from public.auction_state s where s.season = p_season;
  if not found then return; end if;
  if st.opened_at is null then
    if not coalesce(public.auction_starts(p_season) <= moment, false) then return; end if;
  elsif st.paused_at is not null or st.block is null or st.deadline > moment then
    return;
  end if;
  -- Something is due. Take the row, so that it happens only once.
  select * into st from public.auction_state s where s.season = p_season for update;
  moment := clock_timestamp();
  if st.opened_at is null then
    if coalesce(public.auction_starts(p_season) <= moment, false) then
      update public.auction_state s set opened_at = moment, held = public.auction_holdovers(p_season), version = s.version + 1
        where s.season = p_season;
    end if;
  elsif st.paused_at is null and st.block is not null and st.deadline <= moment then
    if jsonb_typeof(st.block->'pending') = 'object' then -- no answer in time: the highest bidder wins
      perform public.auction_finish(p_season, st.block->>'team', (st.block->>'bid')::int, 'bid');
    else
      perform public.auction_hammer(p_season);
    end if;
  end if;
end $$;

-- What everyone may see. Send the version already shown to get a short answer when nothing has changed.
create or replace function public.auction_view(p_season int, p_version bigint default -1) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  st public.auction_state;
  setup public.auction_setup;
  head jsonb;
begin
  perform public.auction_tick(p_season);
  head := jsonb_build_object('now', public.auction_ms(clock_timestamp()), 'starts', public.auction_ms(public.auction_starts(p_season)));
  select * into st from public.auction_state s where s.season = p_season;
  if not found then return head || jsonb_build_object('version', 0, 'setup', false); end if;
  if st.version = p_version then return head || jsonb_build_object('version', st.version, 'same', true); end if;
  select * into setup from public.auction_setup s where s.season = p_season;
  return head || jsonb_build_object(
    'version', st.version, 'setup', true, 'open', st.opened_at is not null,
    'order', to_jsonb(setup.nomination_order), 'settings', setup.settings,
    'turn', st.turn, 'block', st.block, 'deadline', public.auction_ms(st.deadline), 'paused', public.auction_ms(st.paused_at),
    'timeouts', st.timeouts, 'timeoutUntil', public.auction_ms(st.timeout_until), 'timeoutTeam', st.timeout_team, 'held', st.held,
    'sales', coalesce((select jsonb_agg(s.player || jsonb_build_object('key', s.player_key, 'team', s.team_id, 'price', s.price,
        'how', s.how, 'from', s.from_team, 'turn', s.turn, 'bids', s.bids) order by s.id)
      from public.auction_sales s where s.season = p_season), '[]'::jsonb),
    'opened', coalesce((select jsonb_agg(o.player_key) from public.auction_opened o where o.season = p_season), '[]'::jsonb),
    'long', coalesce((select jsonb_agg(l.player_key) from public.auction_long l where l.season = p_season), '[]'::jsonb));
end $$;

-- Locks the auction for one change at a time, after bringing it up to date.
create or replace function public.auction_take(p_season int, p_running boolean) returns public.auction_state
language plpgsql security definer set search_path = '' as $$
declare
  st public.auction_state;
begin
  if (select auth.uid()) is null then raise exception 'Sign in first.'; end if;
  perform public.auction_tick(p_season);
  select * into st from public.auction_state s where s.season = p_season for update;
  if not found then raise exception 'The commissioner has not set up the auction yet.'; end if;
  if p_running then
    if st.opened_at is null then raise exception 'The auction has not started.'; end if;
    if st.paused_at is not null then raise exception 'The auction is paused.'; end if;
  end if;
  return st;
end $$;

create or replace function public.auction_own(p_team text) returns boolean
language sql security definer set search_path = '' as $$
  select coalesce(public.is_admin() or public.my_team() = p_team, false)
$$;

create or replace function public.auction_commissioner() returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not coalesce(public.is_admin(), false) then raise exception 'Only the commissioner can do that.'; end if;
end $$;

create or replace function public.auction_changed(p_season int) returns void
language sql security definer set search_path = '' as $$
  update public.auction_state s set version = s.version + 1 where s.season = p_season
$$;

-- Put a player up for bids: the team whose turn it is (or the commissioner). The team bids $1 by doing so,
-- except on an opened contract, where bidding starts over the salary.
create or replace function public.auction_nominate(p_season int, p_player jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  st public.auction_state := public.auction_take(p_season, true);
  setup public.auction_setup;
  v_key text := coalesce(p_player->>'key', '');
  v_name text := btrim(coalesce(p_player->>'name', ''));
  v_pos text := coalesce(p_player->>'pos', '');
  v_nfl text := coalesce(p_player->>'nfl', '');
  v_sleeper text := coalesce(p_player->>'sleeper', '');
  v_team text;
  v_opened jsonb;
  v_topper text;
  money record;
  first_bid int := 0;
begin
  select * into setup from public.auction_setup s where s.season = p_season;
  v_team := setup.nomination_order[st.turn % array_length(setup.nomination_order, 1) + 1];
  if not public.auction_own(v_team) then raise exception 'It is not your turn to nominate.'; end if;
  if st.block is not null then raise exception 'Finish the player on the block first.'; end if;
  if st.timeout_until > clock_timestamp() then raise exception 'A timeout is on.'; end if;
  if length(v_key) not between 1 and 80 or length(v_name) not between 1 and 60 or v_pos not in ('QB', 'RB', 'WR', 'TE', 'K')
     or length(v_nfl) > 5 or v_sleeper !~ '^[0-9]{0,12}$' then
    raise exception 'That player could not be read.';
  end if;
  if exists (select 1 from public.auction_sales s where s.season = p_season and s.player_key = v_key) then
    raise exception '% has already been sold.', v_name;
  end if;
  if st.held @> jsonb_build_array(jsonb_build_object('key', v_key)) then raise exception '% has been held over.', v_name; end if;
  if setup.contracts ? v_key then
    if not exists (select 1 from public.auction_opened o where o.season = p_season and o.player_key = v_key) then
      raise exception '% is under contract.', v_name;
    end if;
    v_opened := setup.contracts->v_key;
  end if;
  -- A BUK Token used as a topper, or else the topper that comes with an ending contract.
  v_topper := coalesce((select b.team_id from public.auction_buk(p_season) b where b.player_key = v_key and b.choice = 'topper' limit 1),
    setup.expiring->v_key->>'team', '');
  select * into money from public.auction_money(p_season, v_team);
  if v_opened is null and money.most >= 1 then first_bid := 1; end if;
  update public.auction_state s set version = s.version + 1,
    deadline = clock_timestamp() + make_interval(secs => (setup.settings->>'clock')::int),
    block = jsonb_build_object('key', v_key,
      'player', jsonb_build_object('name', v_name, 'pos', v_pos, 'nfl', v_nfl, 'sleeper', v_sleeper),
      'bid', first_bid, 'team', case when first_bid > 0 then v_team else '' end, 'opened', v_opened, 'topper', v_topper,
      'pending', null, 'bids', case when first_bid > 0
        then jsonb_build_array(jsonb_build_object('team', v_team, 'amount', first_bid)) else '[]'::jsonb end)
    where s.season = p_season;
end $$;

-- A bid, for the player named (so that a late bid cannot land on the next one).
create or replace function public.auction_bid(p_season int, p_key text, p_team text, p_amount int) returns void
language plpgsql security definer set search_path = '' as $$
declare
  st public.auction_state := public.auction_take(p_season, true);
  setup public.auction_setup;
  money record;
  lowest int;
begin
  select * into setup from public.auction_setup s where s.season = p_season;
  if not public.auction_own(p_team) or not setup.base ? p_team then raise exception 'You can only bid for your own team.'; end if;
  if st.block is null or st.block->>'key' <> p_key or jsonb_typeof(st.block->'pending') = 'object' then
    raise exception 'Bidding on that player is over.';
  end if;
  if st.block->'opened'->>'team' = p_team then raise exception 'You opened this player and answer after the bidding.'; end if;
  if st.block->>'team' = p_team then raise exception 'That team already has the high bid.'; end if;
  lowest := case when (st.block->>'bid')::int > 0 then (st.block->>'bid')::int + 1
    else coalesce((st.block->'opened'->>'salary')::int, 0) + 1 end;
  if p_amount is null or p_amount < lowest then raise exception 'The next bid is at least $%.', lowest; end if;
  select * into money from public.auction_money(p_season, p_team);
  if p_amount > money.most then raise exception 'The most that team can bid is $%.', money.most; end if;
  update public.auction_state s set version = s.version + 1,
    deadline = clock_timestamp() + make_interval(secs => (setup.settings->>'clock')::int),
    block = s.block || jsonb_build_object('bid', p_amount, 'team', p_team,
      'bids', (s.block->'bids') || jsonb_build_array(jsonb_build_object('team', p_team, 'amount', p_amount)))
    where s.season = p_season;
end $$;

-- The answer of the team with the topper, or of the owner of an opened player.
create or replace function public.auction_decide(p_season int, p_key text, p_take boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
  st public.auction_state := public.auction_take(p_season, true);
  asked jsonb := st.block->'pending';
  money record;
begin
  if st.block is null or st.block->>'key' <> p_key or asked is null or jsonb_typeof(asked) <> 'object' then
    raise exception 'The time to answer is over.';
  end if;
  if not public.auction_own(asked->>'team') then raise exception 'Only that team can answer.'; end if;
  if not coalesce(p_take, false) then
    perform public.auction_finish(p_season, st.block->>'team', (st.block->>'bid')::int, 'bid');
    return;
  end if;
  select * into money from public.auction_money(p_season, asked->>'team');
  if (asked->>'price')::int > (case when asked->>'type' = 'buyback'
      then money.remaining + (st.block->'opened'->>'salary')::int else money.most end) then
    raise exception 'That team cannot afford the player.';
  end if;
  perform public.auction_finish(p_season, asked->>'team', (asked->>'price')::int, asked->>'type');
end $$;

-- A team's one 5-minute timeout, between players.
create or replace function public.auction_timeout(p_season int, p_team text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  st public.auction_state := public.auction_take(p_season, true);
  ends timestamptz := clock_timestamp() + interval '5 minutes';
begin
  if not public.auction_own(p_team) or not exists (select 1 from public.auction_setup s where s.season = p_season and s.base ? p_team) then
    raise exception 'You can only call your own timeout.';
  end if;
  if st.block is not null then raise exception 'A timeout cannot be called once bidding on a player has started.'; end if;
  if st.timeouts ? p_team then raise exception 'That team has used its timeout.'; end if;
  if st.timeout_until > clock_timestamp() then raise exception 'A timeout is already on.'; end if;
  update public.auction_state s set version = s.version + 1, timeout_until = ends, timeout_team = p_team,
    timeouts = s.timeouts || jsonb_build_object(p_team, public.auction_ms(ends)) where s.season = p_season;
end $$;

-- Ends the running timeout early: the team that called it, or the commissioner.
create or replace function public.auction_timeout_end(p_season int) returns void
language plpgsql security definer set search_path = '' as $$
declare
  st public.auction_state := public.auction_take(p_season, false);
begin
  if st.timeout_until is null or st.timeout_until <= clock_timestamp() then raise exception 'No timeout is on.'; end if;
  if not public.auction_own(st.timeout_team) then raise exception 'Only that team can end its timeout.'; end if;
  update public.auction_state s set version = s.version + 1, timeout_until = null,
    timeouts = s.timeouts || jsonb_build_object(st.timeout_team, public.auction_ms(clock_timestamp())) where s.season = p_season;
end $$;

-- An owner opens one of their contracted players to bidding, or closes the player again.
create or replace function public.auction_open_player(p_season int, p_key text, p_open boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
  st public.auction_state := public.auction_take(p_season, false);
  v_team text;
begin
  select s.contracts->p_key->>'team' into v_team from public.auction_setup s where s.season = p_season;
  if v_team is null then raise exception 'That player has no contract.'; end if;
  if not public.auction_own(v_team) then raise exception 'Only the player''s owner can do that.'; end if;
  if st.block->>'key' = p_key or exists (select 1 from public.auction_sales s where s.season = p_season and s.player_key = p_key) then
    raise exception 'That player is already part of the live auction.';
  end if;
  if p_open then insert into public.auction_opened (season, player_key) values (p_season, p_key) on conflict do nothing;
  else delete from public.auction_opened o where o.season = p_season and o.player_key = p_key;
  end if;
  perform public.auction_changed(p_season);
end $$;

-- After the auction: a team ticks the players who get a 3-year contract.
create or replace function public.auction_set_long(p_season int, p_key text, p_long boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
  st public.auction_state := public.auction_take(p_season, false);
  v_team text;
begin
  select s.team_id into v_team from public.auction_sales s where s.season = p_season and s.player_key = p_key and s.how <> 'stays';
  if v_team is null then
    select h->>'team' into v_team from jsonb_array_elements(st.held) h where h->>'key' = p_key;
  end if;
  if v_team is null then raise exception 'That player was not won or held over.'; end if;
  if not public.auction_own(v_team) then raise exception 'Only that team can choose this.'; end if;
  if p_long then insert into public.auction_long (season, player_key) values (p_season, p_key) on conflict do nothing;
  else delete from public.auction_long l where l.season = p_season and l.player_key = p_key;
  end if;
  perform public.auction_changed(p_season);
end $$;

-- Commissioner: save the order, settings and league data. Also used after a trade during a break.
create or replace function public.auction_save(p_season int, p_order text[], p_settings jsonb, p_data jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  teams constant text[] := array['wyatt', 'xavier', 'leif', 'zane-x-charlie', 'adrian', 'dalton', 'rob-t', 'trey',
    'robby', 'griff-x-lucca', 'marco', 'ludda', 'qasim', 'dylan', 'will-t', 'diego'];
begin
  perform public.auction_commissioner();
  if coalesce(array_length(p_order, 1), 0) <> 16 or not (p_order @> teams) then
    raise exception 'Every team needs one place in the nomination order.';
  end if;
  if not coalesce((p_settings->>'spots')::int between 1 and 40 and (p_settings->>'clock')::int between 5 and 600
      and (p_settings->>'buyBackExtra')::int in (0, 1) and (p_settings->>'fill')::boolean is not null, false) then
    raise exception 'Check the settings: 1 to 40 roster spots and a bid clock of 5 to 600 seconds.';
  end if;
  if not coalesce(jsonb_typeof(p_data->'base') = 'object' and (p_data->'base') ?& teams and jsonb_typeof(p_data->'contracts') = 'object'
      and jsonb_typeof(p_data->'expiring') = 'object' and jsonb_typeof(p_data->'oneYear') = 'object', false) then
    raise exception 'The league data could not be read.';
  end if;
  insert into public.auction_setup (season, nomination_order, settings, base, contracts, expiring, one_year)
    values (p_season, p_order, p_settings, p_data->'base', p_data->'contracts', p_data->'expiring', p_data->'oneYear')
    on conflict (season) do update set nomination_order = excluded.nomination_order, settings = excluded.settings,
      base = excluded.base, contracts = excluded.contracts, expiring = excluded.expiring, one_year = excluded.one_year, saved_at = now();
  insert into public.auction_state (season) values (p_season) on conflict (season) do update set version = public.auction_state.version + 1;
end $$;

-- Commissioner: pause and resume. The clock picks up where it stopped.
create or replace function public.auction_pause(p_season int, p_paused boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
  st public.auction_state;
  gap interval;
begin
  perform public.auction_commissioner();
  st := public.auction_take(p_season, false);
  if st.opened_at is null then raise exception 'The auction has not started.'; end if;
  if p_paused and st.paused_at is null then
    update public.auction_state s set paused_at = clock_timestamp(), version = s.version + 1 where s.season = p_season;
  elsif not p_paused and st.paused_at is not null then
    gap := clock_timestamp() - st.paused_at;
    update public.auction_state s set paused_at = null, deadline = s.deadline + gap, version = s.version + 1 where s.season = p_season;
  end if;
end $$;

-- Commissioner: give a player to a team using a topper. Either while a team is being asked, or for the latest
-- sale if the answer came too late. Any team can be chosen, since toppers can be traded.
create or replace function public.auction_topper(p_season int, p_key text, p_team text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  st public.auction_state;
  setup public.auction_setup;
  last public.auction_sales;
  money record;
  own boolean;
  v_price int;
  held int := 0;
begin
  perform public.auction_commissioner();
  st := public.auction_take(p_season, false);
  select * into setup from public.auction_setup s where s.season = p_season;
  if st.opened_at is null then raise exception 'The auction has not started.'; end if;
  if p_team is null or not setup.base ? p_team then raise exception 'Choose a team.'; end if;
  -- An owner winning back their own opened player pays the buy-back price; anyone else pays $1 more.
  own := coalesce(setup.contracts->p_key->>'team' = p_team, false);
  select * into money from public.auction_money(p_season, p_team);
  if st.block->>'key' = p_key then
    if coalesce(jsonb_typeof(st.block->'pending'), '') <> 'object' then raise exception 'Wait until the bidding is over.'; end if;
    if st.block->>'team' = p_team then raise exception 'That team already has the high bid.'; end if;
    v_price := (st.block->>'bid')::int + case when own then (setup.settings->>'buyBackExtra')::int else 1 end;
    if v_price > (case when own then money.remaining + (setup.contracts->p_key->>'salary')::int else money.most end) then
      raise exception 'That team cannot afford the player.';
    end if;
    perform public.auction_finish(p_season, p_team, v_price, case when own then 'buyback' else 'topper' end);
    return;
  end if;
  select * into last from public.auction_sales s where s.season = p_season order by s.id desc limit 1;
  if last.player_key is distinct from p_key or last.how <> 'bid' then
    raise exception 'Only the latest player sold to a bidder can be topped.';
  end if;
  if last.team_id = p_team then raise exception 'That team already has the player.'; end if;
  v_price := last.price + case when own then (setup.settings->>'buyBackExtra')::int else 1 end;
  if st.block->>'team' = p_team then held := (st.block->>'bid')::int; end if; -- money already bid on the player now up
  if v_price + held > money.most then raise exception 'That team cannot afford the player.'; end if;
  update public.auction_sales s set team_id = p_team, price = v_price, how = case when own then 'buyback' else 'topper' end
    where s.id = last.id;
  delete from public.auction_long l where l.season = p_season and l.player_key = p_key;
  perform public.auction_changed(p_season);
end $$;

-- Commissioner: take the player off the block, or pass over the team that is up.
create or replace function public.auction_cancel(p_season int) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.auction_commissioner();
  perform public.auction_take(p_season, false);
  update public.auction_state s set block = null, deadline = null, version = s.version + 1 where s.season = p_season;
end $$;

create or replace function public.auction_skip(p_season int) returns void
language plpgsql security definer set search_path = '' as $$
declare
  st public.auction_state;
begin
  perform public.auction_commissioner();
  st := public.auction_take(p_season, false);
  if st.opened_at is null or st.block is not null then raise exception 'A turn can be skipped between players.'; end if;
  update public.auction_state s set turn = s.turn + 1, version = s.version + 1 where s.season = p_season;
end $$;

-- Commissioner: take back the last sale. That team is up again.
create or replace function public.auction_undo(p_season int) returns void
language plpgsql security definer set search_path = '' as $$
declare
  last public.auction_sales;
begin
  perform public.auction_commissioner();
  perform public.auction_take(p_season, false);
  select * into last from public.auction_sales s where s.season = p_season order by s.id desc limit 1;
  if not found then raise exception 'There is nothing to undo.'; end if;
  delete from public.auction_sales s where s.id = last.id;
  delete from public.auction_long l where l.season = p_season and l.player_key = last.player_key;
  update public.auction_state s set turn = last.turn, block = null, deadline = null, version = s.version + 1 where s.season = p_season;
end $$;

-- Commissioner: erase every sale. The auction begins again from the saved start time.
create or replace function public.auction_clear(p_season int) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.auction_commissioner();
  perform 1 from public.auction_state s where s.season = p_season for update;
  delete from public.auction_sales s where s.season = p_season;
  delete from public.auction_long l where l.season = p_season;
  update public.auction_state s set version = s.version + 1, opened_at = null, held = '[]', turn = 0, block = null,
    deadline = null, paused_at = null, timeouts = '{}', timeout_until = null, timeout_team = null where s.season = p_season;
end $$;

-- Holdovers are declared before the auction: once it begins, only the commissioner can change them.
drop policy if exists "team adds its choices" on public.team_choices;
create policy "team adds its choices" on public.team_choices for insert to authenticated
  with check ((team_id = public.my_team() and not public.auction_begun(season)) or public.is_admin());

drop policy if exists "team changes its choices" on public.team_choices;
create policy "team changes its choices" on public.team_choices for update to authenticated
  using ((team_id = public.my_team() and not public.auction_begun(season)) or public.is_admin())
  with check ((team_id = public.my_team() and not public.auction_begun(season)) or public.is_admin());

drop policy if exists "team removes its choices" on public.team_choices;
create policy "team removes its choices" on public.team_choices for delete to authenticated
  using ((team_id = public.my_team() and not public.auction_begun(season)) or public.is_admin());

-- Who may call what. Everything not listed is only used by the other functions.
do $$
declare
  f record;
begin
  for f in select p.oid::regprocedure as name from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'auction\_%' loop
    execute format('revoke all on function %s from public, anon, authenticated', f.name);
  end loop;
end $$;
grant execute on function public.auction_view(int, bigint) to anon, authenticated;
grant execute on function public.auction_nominate(int, jsonb), public.auction_bid(int, text, text, int),
  public.auction_decide(int, text, boolean), public.auction_timeout(int, text), public.auction_timeout_end(int),
  public.auction_open_player(int, text, boolean), public.auction_set_long(int, text, boolean),
  public.auction_save(int, text[], jsonb, jsonb), public.auction_pause(int, boolean), public.auction_cancel(int),
  public.auction_skip(int), public.auction_undo(int), public.auction_clear(int), public.auction_topper(int, text, text)
  to authenticated;
grant execute on function public.auction_begun(int) to authenticated; -- used by the rules for holdover choices

-- Make the new functions available to the website straight away.
notify pgrst, 'reload schema';

-- The test.
create or replace function pg_temp.auction_check()
returns table (check_number int, what_was_tried text, result text)
language plpgsql as $$
declare
  tester uuid;
  tried text[] := '{}';
  outcome text[] := '{}';
  teams text[] := array['wyatt', 'trey', 'xavier', 'leif', 'zane-x-charlie', 'adrian', 'dalton', 'rob-t',
    'robby', 'griff-x-lucca', 'marco', 'ludda', 'qasim', 'dylan', 'will-t', 'diego'];
  base jsonb;
  league jsonb;
  seen jsonb;
  n int;
  one jsonb := '{"key": "test-one", "name": "Test One", "pos": "QB"}';
  two jsonb := '{"key": "test-two", "name": "Test Two", "pos": "RB"}';
begin
  select p.id into tester from public.profiles p order by p.created_at limit 1;
  if tester is null then
    return query select 0, 'There is no account to test with'::text, 'PROBLEM'::text;
    return;
  end if;
  select jsonb_object_agg(t, jsonb_build_object('money', 100, 'players', 0, 'tokens', case when t = 'trey' then 1 else 0 end))
    into base from unnest(teams) t;
  -- Test One's old team is Xavier, which has the topper. Test Held can be held over by Trey for $20.
  -- Test Token is a 1-year player of Trey's, who has one BUK Token.
  league := jsonb_build_object('base', base, 'contracts', '{}'::jsonb, 'oneYear', jsonb_build_object(
    'test-token', jsonb_build_object('team', 'trey', 'price', 40, 'salary', 5, 'name', 'Test Token', 'pos', 'WR')), 'expiring', jsonb_build_object(
    'test-one', jsonb_build_object('team', 'xavier', 'price', 60, 'name', 'Test One', 'pos', 'QB'),
    'test-held', jsonb_build_object('team', 'trey', 'price', 20, 'name', 'Test Held', 'pos', 'WR')));

  begin -- everything in this block is undone by the error raised at its end
    -- Season 1900 is made up. This account starts as commissioner.
    insert into public.league_state (kind, data)
      values ('dates', jsonb_build_object('season', 1900, 'auction', now() + interval '1 hour'))
      on conflict (kind) do update set data = excluded.data;
    update public.profiles set is_admin = true, team_id = 'wyatt' where id = tester;
    perform set_config('request.jwt.claims', json_build_object('sub', tester, 'role', 'authenticated')::text, true);
    perform set_config('request.jwt.claim.sub', tester::text, true);
    set local role authenticated;
    perform public.auction_save(1900, teams, '{"spots": 20, "fill": false, "buyBackExtra": 0, "clock": 30}', league);

    reset role;
    update public.profiles set is_admin = false, team_id = 'trey' where id = tester;
    set local role authenticated;

    tried := tried || 'Before the start, an owner holds a player over (should work)'::text;
    begin
      insert into public.team_choices (season, team_id, player_key, details) values (1900, 'trey', 'test-held', '{"choice": "holdover"}');
      outcome := outcome || 'OK - allowed'::text;
    exception when others then outcome := outcome || ('PROBLEM - ' || sqlerrm)::text;
    end;

    tried := tried || 'Before the start, an owner uses a BUK Token as a topper (should work)'::text;
    begin
      insert into public.team_choices (season, team_id, player_key, details)
        values (1900, 'trey', 'test-token', '{"choice": "topper", "buk": true}');
      outcome := outcome || 'OK - allowed'::text;
    exception when others then outcome := outcome || ('PROBLEM - ' || sqlerrm)::text;
    end;

    tried := tried || 'Someone nominates before the start'::text;
    begin
      perform public.auction_nominate(1900, one);
      outcome := outcome || 'PROBLEM - allowed'::text;
    exception when raise_exception then outcome := outcome || 'OK - blocked'::text;
    end;

    reset role;
    update public.league_state set data = jsonb_set(data, '{auction}', to_jsonb(now() - interval '1 minute')) where kind = 'dates';
    set local role authenticated;
    seen := public.auction_view(1900);
    tried := tried || 'The auction opens by itself and counts the holdover'::text;
    outcome := outcome || (case when (seen->>'open')::boolean and jsonb_array_length(seen->'held') = 1 then 'OK' else 'PROBLEM' end)::text;

    tried := tried || 'An owner changes a holdover after the start'::text;
    delete from public.team_choices where season = 1900 and team_id = 'trey';
    get diagnostics n = row_count;
    outcome := outcome || (case when n = 0 then 'OK - blocked' else 'PROBLEM - allowed' end)::text;

    tried := tried || 'An owner nominates out of turn'::text;
    begin
      perform public.auction_nominate(1900, one);
      outcome := outcome || 'PROBLEM - allowed'::text;
    exception when raise_exception then outcome := outcome || 'OK - blocked'::text;
    end;

    reset role;
    update public.profiles set team_id = 'wyatt' where id = tester;
    set local role authenticated;
    tried := tried || 'The team whose turn it is nominates (should work, with a $1 bid)'::text;
    begin
      perform public.auction_nominate(1900, one);
      seen := public.auction_view(1900);
      outcome := outcome || (case when seen->'block'->>'team' = 'wyatt' and seen->'block'->>'bid' = '1' then 'OK - allowed' else 'PROBLEM' end)::text;
    exception when others then outcome := outcome || ('PROBLEM - ' || sqlerrm)::text;
    end;

    reset role;
    update public.profiles set team_id = 'trey' where id = tester;
    set local role authenticated;

    tried := tried || 'An owner bids for another team'::text;
    begin
      perform public.auction_bid(1900, 'test-one', 'leif', 5);
      outcome := outcome || 'PROBLEM - allowed'::text;
    exception when raise_exception then outcome := outcome || 'OK - blocked'::text;
    end;

    tried := tried || 'An owner bids more than the team has ($100 less a $20 holdover)'::text;
    begin
      perform public.auction_bid(1900, 'test-one', 'trey', 81);
      outcome := outcome || 'PROBLEM - allowed'::text;
    exception when raise_exception then outcome := outcome || 'OK - blocked'::text;
    end;

    tried := tried || 'An owner calls a timeout while a player is up'::text;
    begin
      perform public.auction_timeout(1900, 'trey');
      outcome := outcome || 'PROBLEM - allowed'::text;
    exception when raise_exception then outcome := outcome || 'OK - blocked'::text;
    end;

    tried := tried || 'An owner bids for their OWN team (should work)'::text;
    begin
      perform public.auction_bid(1900, 'test-one', 'trey', 40);
      outcome := outcome || 'OK - allowed'::text;
    exception when others then outcome := outcome || ('PROBLEM - ' || sqlerrm)::text;
    end;

    reset role;
    update public.auction_state set deadline = clock_timestamp() - interval '1 second' where season = 1900;
    set local role authenticated;
    seen := public.auction_view(1900);
    tried := tried || 'When the clock runs out, the team with the topper is asked, with 30 seconds'::text;
    outcome := outcome || (case when seen->'block'->'pending'->>'team' = 'xavier' and seen->'block'->'pending'->>'price' = '41'
      and (seen->>'deadline')::bigint - (seen->>'now')::bigint between 25000 and 30000 then 'OK' else 'PROBLEM' end)::text;

    tried := tried || 'Another team answers for the team with the topper'::text;
    begin
      perform public.auction_decide(1900, 'test-one', true);
      outcome := outcome || 'PROBLEM - allowed'::text;
    exception when raise_exception then outcome := outcome || 'OK - blocked'::text;
    end;

    reset role;
    update public.profiles set team_id = 'xavier' where id = tester;
    set local role authenticated;
    tried := tried || 'The team with the topper takes the player for $1 more (should work)'::text;
    begin
      perform public.auction_decide(1900, 'test-one', true);
      seen := public.auction_view(1900);
      outcome := outcome || (case when seen->'sales'->0->>'team' = 'xavier' and seen->'sales'->0->>'price' = '41' then 'OK - allowed' else 'PROBLEM' end)::text;
    exception when others then outcome := outcome || ('PROBLEM - ' || sqlerrm)::text;
    end;

    tried := tried || 'An owner pauses the auction'::text;
    begin
      perform public.auction_pause(1900, true);
      outcome := outcome || 'PROBLEM - allowed'::text;
    exception when raise_exception then outcome := outcome || 'OK - blocked'::text;
    end;

    tried := tried || 'An owner undoes a sale'::text;
    begin
      perform public.auction_undo(1900);
      outcome := outcome || 'PROBLEM - allowed'::text;
    exception when raise_exception then outcome := outcome || 'OK - blocked'::text;
    end;

    tried := tried || 'An owner gives a player away with a topper'::text;
    begin
      perform public.auction_topper(1900, 'test-one', 'trey');
      outcome := outcome || 'PROBLEM - allowed'::text;
    exception when raise_exception then outcome := outcome || 'OK - blocked'::text;
    end;

    tried := tried || 'An owner writes a sale directly'::text;
    begin
      insert into public.auction_sales (season, player_key, player, team_id, price, how, turn) values (1900, 'x', '{}', 'xavier', 1, 'bid', 0);
      outcome := outcome || 'PROBLEM - allowed'::text;
    exception when insufficient_privilege then outcome := outcome || 'OK - blocked'::text;
    end;

    tried := tried || 'An owner runs a hidden step directly'::text;
    begin
      perform public.auction_finish(1900, 'xavier', 1, 'bid');
      outcome := outcome || 'PROBLEM - allowed'::text;
    exception when insufficient_privilege then outcome := outcome || 'OK - blocked'::text;
    end;

    -- A player with no topper: the highest bidder simply wins.
    reset role;
    update public.profiles set team_id = 'trey' where id = tester;
    set local role authenticated;
    perform public.auction_nominate(1900, two);
    reset role;
    update public.auction_state set deadline = clock_timestamp() - interval '1 second' where season = 1900;
    set local role authenticated;
    seen := public.auction_view(1900);
    tried := tried || 'With no topper, the highest bidder wins when the clock runs out'::text;
    outcome := outcome || (case when seen->'sales'->1->>'team' = 'trey' and seen->'sales'->1->>'price' = '1' then 'OK' else 'PROBLEM' end)::text;

    -- The commissioner uses a topper after the sale, for a team that answered too late.
    reset role;
    update public.profiles set is_admin = true where id = tester;
    set local role authenticated;
    tried := tried || 'The commissioner tops the latest sale for another team (should work)'::text;
    begin
      perform public.auction_topper(1900, 'test-two', 'leif');
      seen := public.auction_view(1900);
      outcome := outcome || (case when seen->'sales'->1->>'team' = 'leif' and seen->'sales'->1->>'price' = '2'
        and seen->'sales'->1->>'how' = 'topper' then 'OK - allowed' else 'PROBLEM' end)::text;
    exception when others then outcome := outcome || ('PROBLEM - ' || sqlerrm)::text;
    end;

    tried := tried || 'A BUK Token topper gives that team the topper on its 1-year player'::text;
    begin
      perform public.auction_nominate(1900, '{"key": "test-token", "name": "Test Token", "pos": "WR"}');
      outcome := outcome || (case when public.auction_view(1900)->'block'->>'topper' = 'trey' then 'OK' else 'PROBLEM' end)::text;
      perform public.auction_cancel(1900);
    exception when others then outcome := outcome || ('PROBLEM - ' || sqlerrm)::text;
    end;

    -- A visitor who has not signed in.
    reset role;
    perform set_config('request.jwt.claims', '', true);
    perform set_config('request.jwt.claim.sub', '', true);
    set local role anon;

    tried := tried || 'A signed-out visitor watches the auction (should work)'::text;
    begin
      outcome := outcome || (case when jsonb_array_length(public.auction_view(1900)->'sales') = 2 then 'OK - allowed' else 'PROBLEM' end)::text;
    exception when others then outcome := outcome || ('PROBLEM - ' || sqlerrm)::text;
    end;

    tried := tried || 'A signed-out visitor bids'::text;
    begin
      perform public.auction_bid(1900, 'test-two', 'trey', 5);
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

select * from pg_temp.auction_check();
