/* Reads the league from ESPN's public pages straight from the visitor's browser, so the online site is up to date
   whenever it is open, without waiting for GitHub to publish it again. It builds the same data as tools/espn.py and
   tools/transactions.py: a change to what those read belongs here too. No password or sign-in is used (the league is
   "viewable to the public") and only football information is kept. If ESPN cannot be read, the copy published with
   the site is used. */
(function () {
  "use strict";

  const G = window.GUEST?.espn || null; // set only for a league someone added (site/leagues/world.js)
  const LEAGUE_ID = G ? G.id : 1865381540;
  const SEASON = G ? G.season : 2026;
  // ESPN team number -> the team's id on this site.
  const TEAMS = G ? G.teams : {
    1: "wyatt", 2: "xavier", 3: "leif", 4: "zane-x-charlie", 5: "adrian", 6: "dalton", 7: "rob-t", 8: "trey",
    9: "robby", 10: "griff-x-lucca", 11: "marco", 12: "ludda", 13: "qasim", 14: "dylan", 15: "will-t", 16: "diego",
  };
  const API = `https://lm-api-reads.fantasy.espn.com/apis/v3/games/ffl/seasons/${SEASON}`;
  const LEAGUE_URL = `${API}/segments/0/leagues/${LEAGUE_ID}`;
  const SCOREBOARD = "https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard";
  // ESPN's numbers for lineup slots, in the order its team page lists them.
  const SLOT_ORDER = [[0, "QB"], [2, "RB"], [4, "WR"], [6, "TE"], [23, "FLEX"], [7, "SFLEX"], [16, "D/ST"], [17, "K"], [20, "Bench"], [21, "IR"]];
  const SLOTS = Object.fromEntries(SLOT_ORDER);
  const POSITIONS = { 1: "QB", 2: "RB", 3: "WR", 4: "TE", 5: "K", 16: "D/ST" };
  const INJURIES = { QUESTIONABLE: "Q", DOUBTFUL: "D", OUT: "O", INJURY_RESERVE: "IR", SUSPENSION: "SSPD" };
  const NICKNAMES = { "Chigoziem Okonkwo": "Chig Okonkwo" };
  const MINUTE = 60 * 1000;
  // How old each kind of data may be before it is read again.
  const AGE = { league: 2 * MINUTE - 5000, free: 3 * MINUTE, transactions: 5 * MINUTE, ratings: 60 * MINUTE, pro: 360 * MINUTE };

  async function fetchJson(url, selection) {
    const stop = new AbortController();
    const timer = setTimeout(() => stop.abort(), 20000);
    try {
      // ESPN's way of asking for part of a list is a header of its own.
      const headers = selection ? { "x-fantasy-filter": JSON.stringify(selection) } : {};
      const response = await fetch(url, { headers, cache: "no-store", credentials: "omit", signal: stop.signal });
      if (!response.ok) throw new Error(`ESPN answered ${response.status}`);
      return await response.json();
    } finally {
      clearTimeout(timer);
    }
  }

  const kept = {};
  // Reuses something that changes slowly instead of downloading it every time.
  async function cached(name, age, make) {
    const entry = kept[name];
    if (entry && Date.now() - entry.at < age) return entry.value;
    const value = await make();
    kept[name] = { at: Date.now(), value };
    return value;
  }

  const plain = (name) => String(name).toLowerCase().replace(/[^a-z ]/g, "").split(" ")
    .filter((word) => word && !["jr", "sr", "ii", "iii", "iv", "v"].includes(word)).join("");

  /* Sleeper's player numbers, for photos and profiles, looked up by name and position in what the site already has:
     the last data published (which was matched with Sleeper's full list) and the player list. */
  function sleeperIds(previous) {
    const found = new Map();
    const add = (name, pos, nfl, sleeper) => {
      if (!sleeper) return;
      const key = `${plain(NICKNAMES[name] || name)}|${pos}`;
      if (!found.has(key)) found.set(key, new Map());
      if (!found.get(key).has(String(sleeper))) found.get(key).set(String(sleeper), nfl);
    };
    for (const team of Object.values(previous?.teams || {})) for (const p of team.players) add(p.name, p.pos, p.nfl, p.sleeper);
    for (const p of previous?.free || []) add(p.name, p.pos, p.nfl, p.sleeper);
    for (const [name, pos, nfl, sleeper] of window.PLAYERS || []) add(name, pos, nfl, sleeper);
    return (name, pos, nfl) => {
      let matches = [...(found.get(`${plain(NICKNAMES[name] || name)}|${pos}`) || [])];
      const team = nfl === "WSH" ? "WAS" : nfl;
      if (matches.length > 1) matches = matches.filter(([, other]) => other === nfl || other === team); // namesakes
      return matches.length === 1 ? matches[0][0] : null;
    };
  }

  // Fantasy points from ESPN's list: source 0 is actual, 1 is projected.
  const stat = (player, source, period, split) => (player.stats || []).find((s) => s.seasonId === SEASON &&
    s.statSourceId === source && s.scoringPeriodId === period && s.statSplitTypeId === split);
  const round = (n) => Math.round(n * 100) / 100;
  const points = (entry, field = "appliedTotal") => (entry?.[field] === undefined || entry[field] === null ? null : round(entry[field]));

  // Playing time left in a game, counting 60 minutes before it starts and the clock alone in overtime.
  function minutesLeft(status) {
    const state = status.type.state;
    if (state !== "in") return state === "pre" ? 60 : 0;
    const after = Math.max(0, 4 - (status.period ?? 4));
    return round(after * 15 + (status.clock || 0) / 60);
  }

  const proTeams = async () => (await cached("pro", AGE.pro, () => fetchJson(`${API}?view=proTeamSchedules_wl`))).settings.proTeams;
  const codesOf = (pro) => Object.fromEntries(pro.map((t) => [t.id, t.abbrev.toUpperCase()]));

  // This week's NFL games for each team: kickoff, opponent and the live score.
  async function nflWeek(week) {
    const [pro, board] = await Promise.all([proTeams(), fetchJson(`${SCOREBOARD}?dates=${SEASON}&seasontype=2&week=${week}`)]);
    const live = new Map((board.events || []).map((event) => [Number(event.id), {
      state: event.status.type.state, detail: event.status.type.shortDetail || "", left: minutesLeft(event.status),
      scores: Object.fromEntries(event.competitions[0].competitors.map((c) => [Number(c.team.id), Number(c.score || 0)])),
    }]));
    const codes = codesOf(pro);
    const games = {};
    for (const team of pro) {
      for (const g of team.proGamesByScoringPeriod?.[String(week)] || []) {
        const home = g.homeProTeamId === team.id;
        const other = home ? g.awayProTeamId : g.homeProTeamId;
        const now = live.get(g.id) || { state: "pre", detail: "", scores: {}, left: 60 };
        games[team.id] = {
          opponent: other, opp: (home ? "" : "@") + (codes[other] || "?"), start: g.date, state: now.state, detail: now.detail,
          us: now.scores[team.id] ?? null, them: now.scores[other] ?? null, left: now.left,
        };
      }
    }
    return { codes, games };
  }

  // The season points of the top scorers nobody has, at each position: they count in the position ranks too.
  async function bestUnowned() {
    const lists = await Promise.all([[0, "QB"], [2, "RB"], [4, "WR"], [6, "TE"], [17, "K"]].map(async ([slot, pos]) => {
      const data = await fetchJson(`${LEAGUE_URL}?view=kona_player_info`, {
        players: {
          filterStatus: { value: ["FREEAGENT", "WAIVERS"] }, filterSlotIds: { value: [slot] }, limit: 150,
          sortAppliedStatTotal: { sortAsc: false, sortPriority: 1, value: `00${SEASON}` },
          filterStatsForSourceIds: { value: [0] }, filterStatsForSplitTypeIds: { value: [0] },
        },
      });
      return [pos, (data.players || []).map((e) => e.player).filter((p) => POSITIONS[p.defaultPositionId] === pos)
        .map((p) => points(stat(p, 0, 0, 0)) || 0)];
    }));
    return Object.fromEntries(lists);
  }

  // Each player's place at their position by season points. ESPN's own rank is only redone after a week is over.
  function rankByPoints(teams, unowned) {
    const scores = Object.fromEntries(Object.entries(unowned).map(([pos, found]) => [pos, [...found]]));
    const players = Object.values(teams).flatMap((team) => team.players).filter((p) => scores[p.pos]);
    for (const p of players) scores[p.pos].push(p.total || 0);
    for (const p of players) {
      const total = p.total || 0;
      p.rank = total > 0 ? 1 + scores[p.pos].filter((score) => score > total).length : null;
    }
  }

  // Everyone nobody in the league has (free agents and players on waivers), with this week's projection.
  async function freeAgents(idFor, week, codes, games) {
    const lists = await Promise.all([0, 2, 4, 6, 17].map((slot) => fetchJson(`${LEAGUE_URL}?view=kona_player_info&scoringPeriodId=${week}`, {
      players: {
        filterStatus: { value: ["FREEAGENT", "WAIVERS"] }, filterSlotIds: { value: [slot] }, limit: 1000,
        sortPercOwned: { sortPriority: 1, sortAsc: false },
        filterStatsForTopScoringPeriodIds: { value: 1, additionalValue: [`00${SEASON}`, `11${SEASON}${week}`] },
      },
    })));
    const found = new Map();
    for (const entry of lists.flatMap((list) => list.players || [])) {
      const p = entry.player;
      const pos = POSITIONS[p.defaultPositionId] || "";
      const projected = points(stat(p, 1, week, 1)) || 0;
      const team = p.proTeamId || 0;
      if (!["QB", "RB", "WR", "TE", "K"].includes(pos) || !(team || projected)) continue; // no NFL team and no projection
      const nfl = team ? codes[team] || "FA" : "FA";
      const season = stat(p, 0, 0, 0);
      const game = games[team];
      found.set(p.id, {
        id: p.id, name: p.fullName, pos, nfl, sleeper: idFor(p.fullName, pos, nfl), injury: INJURIES[p.injuryStatus] || "",
        waivers: entry.status === "WAIVERS", proj: projected, points: points(stat(p, 0, week, 1)),
        total: points(season), average: points(season, "appliedAverage"),
        game: game ? { opp: game.opp, start: game.start, state: game.state, detail: game.detail } : null,
      });
    }
    return [...found.values()].sort((a, b) => b.proj - a.proj);
  }

  // Each team's games in the same shape as the sheet's schedules. Unfinished games have no score.
  function schedules(league) {
    const regular = league.settings.scheduleSettings.matchupPeriodCount;
    const games = Object.fromEntries(Object.values(TEAMS).map((id) => [id, []]));
    for (const match of [...(league.schedule || [])].sort((a, b) => a.matchupPeriodId - b.matchupPeriodId)) {
      if (!match.home || !match.away) continue; // a playoff bye
      const week = match.matchupPeriodId;
      const done = (match.winner || "UNDECIDED") !== "UNDECIDED";
      let playoff = "";
      if (week > regular) {
        // Only the winners' bracket counts toward the title; the site names these three rounds.
        const rounds = G ? G.rounds : ["Round 1", "Round 2", "Title"];
        playoff = match.playoffTierType === "WINNERS_BRACKET" && week - regular <= rounds.length ? rounds[week - regular - 1] : "Consolation";
      }
      for (const [mine, theirs] of [[match.home, match.away], [match.away, match.home]]) {
        const game = {
          week, opponent: TEAMS[theirs.teamId],
          pf: done ? round(mine.totalPoints) : null, pa: done ? round(theirs.totalPoints) : null,
        };
        if (playoff) game.round = playoff;
        games[TEAMS[mine.teamId]].push(game);
      }
    }
    return games;
  }

  const now = () => new Date().toISOString().replace(/\.\d+Z$/, "Z");

  async function build(previous, wantFree) {
    const views = ["mRoster", "mMatchupScore", "mScoreboard", "mTeam", "mStatus", "mSettings"];
    const league = await fetchJson(`${LEAGUE_URL}?${views.map((v) => `view=${v}`).join("&")}`);
    const status = league.status;
    const week = Math.min(league.scoringPeriodId, status.finalScoringPeriod ?? 18);
    const [{ codes, games }, rated] = await Promise.all([
      nflWeek(week),
      cached(`ratings-${week}`, AGE.ratings, () => fetchJson(`${LEAGUE_URL}?view=mPositionalRatings`)).catch(() => ({})),
    ]);
    const ratings = rated.positionAgainstOpponent?.positionalRatings || {};
    const idFor = sleeperIds(previous);

    // The long list of free agents is read only while it is being looked at; otherwise the last one is kept.
    let free = previous?.week === week ? previous.free : null;
    if (wantFree) {
      try {
        free = await cached(`free-${week}`, AGE.free, () => freeAgents(idFor, week, codes, games));
      } catch { /* the rest of the site does not depend on it */ }
    }

    const gamesByTeam = schedules(league);
    const teams = {};
    for (const team of league.teams) {
      const id = TEAMS[team.id];
      if (!id) throw new Error(`ESPN team ${team.id} is not matched to a team on this site`);
      const players = (team.roster?.entries || []).map((entry) => {
        const pool = entry.playerPoolEntry;
        const p = pool.player;
        const pos = POSITIONS[p.defaultPositionId] || "";
        const game = games[p.proTeamId];
        const season = stat(p, 0, 0, 0);
        const nfl = codes[p.proTeamId] || "FA";
        const owned = p.ownership || {};
        const player = {
          id: p.id, name: p.fullName, slot: SLOTS[entry.lineupSlotId] || "Bench", pos, nfl, injury: INJURIES[p.injuryStatus] || "",
          sleeper: idFor(p.fullName, pos, nfl), proj: points(stat(p, 1, week, 1)), points: points(stat(p, 0, week, 1)),
          last: points(stat(p, 0, week - 1, 1)), total: points(season), average: points(season, "appliedAverage"),
          rank: pool.ratings?.["0"]?.positionalRanking || null,
          started: owned.percentStarted ?? null, rostered: owned.percentOwned ?? null, change: owned.percentChange ?? null,
        };
        if (game) {
          const { opponent, ...shown } = game;
          player.game = shown;
          player.against = ratings[String(p.defaultPositionId)]?.ratingsByOpponent?.[String(opponent)]?.rank ?? null;
        }
        return player;
      });
      const record = team.record?.overall || {};
      teams[id] = {
        name: (team.name || "").trim(), // what the owner calls the team on ESPN
        record: [record.wins || 0, record.losses || 0, record.ties || 0],
        seed: team.playoffSeed || 0, // ESPN's playoff seed (1 to 7 for the teams in; its own tie-breakers are applied)
        players, schedule: gamesByTeam[id],
        url: `https://fantasy.espn.com/football/team?leagueId=${LEAGUE_ID}&teamId=${team.id}`,
      };
    }

    try {
      rankByPoints(teams, await bestUnowned());
    } catch { /* ESPN's own ranks stay */ }

    const matchups = (league.schedule || []).filter((m) => m.matchupPeriodId === status.currentMatchupPeriod).map((match) => ({
      sides: [match.home, match.away].filter(Boolean).map((side) => ({
        team: TEAMS[side.teamId],
        score: round(side.totalPointsLive ?? side.totalPoints ?? 0),
        proj: side.totalProjectedPointsLive ?? null,
        win: side.winProbability ?? null,
      })),
      decided: (match.winner || "UNDECIDED") !== "UNDECIDED",
    }));

    const counts = league.settings.rosterSettings.lineupSlotCounts;
    return {
      updated: now(), season: SEASON, week,
      slots: SLOT_ORDER.filter(([n]) => counts[String(n)]).map(([n, label]) => [label, counts[String(n)]]),
      teams, matchups, rankings: previous?.rankings || {}, free,
    };
  }

  const published = async (file) => {
    if (G) { // an added league has no published copy
      if (file === "transactions") return { entries: [], missingTrades: 0 };
      throw new Error("ESPN did not answer");
    }
    const response = await fetch(`${file}.json?at=${Date.now()}`, { cache: "no-store" });
    if (!response.ok) throw new Error();
    return response.json();
  };

  let league = null; // { at, free, data }: the last good read
  let reading = null;

  /* The newest league data. previous is what the page shows now; free asks for the free agent list too.
     An answer marked stale is the published copy, used because ESPN could not be read. */
  async function latest(previous, { free = false } = {}) {
    if (league && Date.now() - league.at < AGE.league && (!free || league.free)) return league.data;
    if (reading) return reading;
    reading = (async () => {
      try {
        const data = await build(league?.data || previous, free);
        league = { at: Date.now(), free: free || Boolean(data.free), data };
        return data;
      } catch (problem) {
        console.warn("Could not read ESPN:", problem.message);
        if (league) return { ...league.data, stale: true };
        const saved = await published("espn");
        // Never go back to something older than what is on the page.
        return { ...(previous && previous.updated > saved.updated ? previous : saved), stale: true };
      } finally {
        reading = null;
      }
    })();
    return reading;
  }

  /* ---------- transactions ---------- */

  const when = (record) => record.processDate || record.proposedDate || 0;

  // The records that actually changed a roster, with what kind each is: "trade", "waiver", "free" or "drop".
  function completed(records) {
    // Owners' objections are also recorded as vetoes, so a trade is only called off if it was never upheld.
    const upheld = new Set(records.filter((r) => r.type === "TRADE_UPHOLD").map((r) => r.relatedTransactionId));
    const vetoed = new Set(records.filter((r) => r.type === "TRADE_VETO").map((r) => r.relatedTransactionId).filter((id) => !upheld.has(id)));
    const trades = new Set();
    const found = [];
    for (const r of records) {
      const moves = new Set((r.items || []).map((item) => item.type));
      if (r.status !== "EXECUTED") continue;
      if (r.type === "TRADE_ACCEPT" && moves.has("TRADE")) {
        const same = r.relatedTransactionId || r.id;
        if (vetoed.has(same) || vetoed.has(r.id) || trades.has(same)) continue;
        trades.add(same);
        found.push([r, "trade"]);
      } else if (["WAIVER", "FREEAGENT", "ROSTER"].includes(r.type) && (moves.has("ADD") || moves.has("DROP"))) {
        found.push([r, r.type === "WAIVER" ? "waiver" : moves.has("ADD") ? "free" : "drop"]);
      }
    }
    return found;
  }

  // What each team involved got and gave up.
  function sides(record, kind, players) {
    const teams = new Map();
    const side = (number) => {
      if (!teams.has(number)) teams.set(number, { team: TEAMS[number], got: [], dropped: [] });
      return teams.get(number);
    };
    for (const item of record.items || []) {
      const number = ["ADD", "TRADE"].includes(item.type) ? item.toTeamId : item.fromTeamId;
      if (!["ADD", "DROP", "TRADE"].includes(item.type) || !TEAMS[number]) continue;
      side(number)[item.type === "DROP" ? "dropped" : "got"].push(players.get(item.playerId) || { name: "Unknown player", pos: "", nfl: "" });
    }
    // A team that only sent players still appears, with nothing received.
    if (kind === "trade") for (const item of record.items || []) if (item.type === "TRADE" && TEAMS[item.fromTeamId]) side(item.fromTeamId);
    return [...teams.values()];
  }

  /* The published list is complete up to when it was made, so only the last two weeks are read again and anything
     new is added to it. */
  async function readTransactions(previous, espn) {
    const base = previous || await published("transactions");
    const status = await fetchJson(`${LEAGUE_URL}?view=mStatus`);
    const week = Math.min(status.scoringPeriodId, status.status.finalScoringPeriod ?? 18);
    const weeks = G && !base.entries.length ? Array.from({ length: week }, (_, i) => i + 1) : [week - 1, week].filter((n) => n > 0);
    const lists = await Promise.all(weeks.map((n) => fetchJson(`${LEAGUE_URL}?view=mTransactions2&scoringPeriodId=${n}`)));
    const records = new Map(lists.flatMap((list) => list.transactions || []).map((r) => [r.id, r]));
    const known = new Set(base.entries.map((e) => e.id));
    const fresh = [...records.values()].filter((r) => !known.has(r.id));
    // A new trade's players may be listed only in a player's own history, so those players are asked about.
    const wanted = [...new Set(fresh.filter((r) => (r.items || []).length || r.type === "TRADE_ACCEPT")
      .flatMap((r) => (r.items || []).map((item) => item.playerId).concat(r.playerId || [])).filter((id) => id > 0))];
    const players = new Map();
    if (wanted.length) {
      const codes = codesOf(await proTeams());
      const idFor = sleeperIds(espn);
      for (let start = 0; start < wanted.length; start += 50) {
        const cards = await fetchJson(`${LEAGUE_URL}?view=kona_playercard`, { players: { filterIds: { value: wanted.slice(start, start + 50) } } });
        for (const card of cards.players || []) {
          const p = card.player;
          const pos = POSITIONS[p.defaultPositionId] || "";
          const nfl = p.proTeamId ? codes[p.proTeamId] || "FA" : "FA";
          players.set(p.id, { name: p.fullName, pos, nfl, sleeper: idFor(p.fullName, pos, nfl) });
          for (const r of card.transactions || []) {
            // The history's copy of a trade lists the players; the weekly list's copy may not.
            if (r.type === "TRADE_ACCEPT" && (r.items || []).length && records.has(r.id) && !(records.get(r.id).items || []).length) records.set(r.id, r);
          }
        }
      }
    }
    const added = completed([...records.values()]).filter(([r]) => !known.has(r.id))
      .map(([r, kind]) => ({ id: r.id, at: when(r), week: r.scoringPeriodId, kind, sides: sides(r, kind, players) }))
      .filter((entry) => entry.sides.length);
    // A trade vetoed since the list was made is taken off it.
    const upheld = new Set([...records.values()].filter((r) => r.type === "TRADE_UPHOLD").map((r) => r.relatedTransactionId));
    const off = new Set([...records.values()].filter((r) => r.type === "TRADE_VETO" && !upheld.has(r.relatedTransactionId))
      .map((r) => r.relatedTransactionId));
    const entries = [...added, ...base.entries.filter((e) => !(e.kind === "trade" && off.has(e.id)))].sort((a, b) => b.at - a.at);
    return { updated: now(), season: SEASON, entries, missingTrades: base.missingTrades || 0 };
  }

  let list = null; // { at, data }

  async function transactions(espn) {
    if (list && Date.now() - list.at < AGE.transactions) return list.data;
    let base = list?.data;
    try {
      base ||= await published("transactions");
      const data = await readTransactions(base, espn);
      list = { at: Date.now(), data };
      return data;
    } catch (problem) {
      console.warn("Could not read ESPN transactions:", problem.message);
      if (base) return { ...base, stale: true };
      throw problem;
    }
  }

  /* Every rostered player's points in one week: { "Player Name": points }. A week that is over is kept for half an hour,
     the week being played for two minutes. */
  async function weekly(week, over) {
    return cached(`weekly-${week}`, over ? 30 * MINUTE : AGE.league, async () => {
      const data = await fetchJson(`${LEAGUE_URL}?view=mRoster&scoringPeriodId=${week}`);
      const found = {};
      for (const team of data.teams || []) {
        for (const entry of team.roster?.entries || []) {
          const player = entry.playerPoolEntry?.player;
          const score = player && points(stat(player, 0, week, 1));
          if (player && score !== null && score !== undefined) found[player.fullName] = score;
        }
      }
      return found;
    });
  }

  /* A week that is over, in the shape of latest(): both lineups of every game as they were, with each player's points and
     projection. "week" is the league's own week; "nfl" is the NFL week its lineups come from (the last one of a long round). */
  async function past(week, nfl = week) {
    return cached(`past-${week}`, 30 * MINUTE, async () => {
      const [league, { codes, games }] = await Promise.all([
        fetchJson(`${LEAGUE_URL}?view=mMatchup&view=mMatchupScore&view=mSettings&scoringPeriodId=${nfl}`), nflWeek(nfl)]);
      const idFor = sleeperIds(window.ESPN);
      const teams = {};
      const matchups = [];
      for (const match of league.schedule || []) {
        if (match.matchupPeriodId !== week || !match.home || !match.away) continue;
        for (const side of [match.home, match.away]) {
          teams[TEAMS[side.teamId]] = { players: ((side.rosterForCurrentScoringPeriod || {}).entries || []).map((entry) => {
            const p = entry.playerPoolEntry.player;
            const pos = POSITIONS[p.defaultPositionId] || "";
            const nflTeam = codes[p.proTeamId] || "FA";
            const { opponent, ...game } = games[p.proTeamId] || {};
            return { id: p.id, name: p.fullName, slot: SLOTS[entry.lineupSlotId] || "Bench", pos, nfl: nflTeam, injury: "", sleeper: idFor(p.fullName, pos, nflTeam),
              proj: points(stat(p, 1, nfl, 1)), points: points(stat(p, 0, nfl, 1)), ...(game.opp ? { game } : {}) };
          }) };
        }
        matchups.push({ decided: true, sides: [match.home, match.away].map((side) => ({ team: TEAMS[side.teamId], score: round(side.totalPoints || 0) })) });
      }
      if (!matchups.some((m) => m.sides.every((s) => teams[s.team].players.length))) throw new Error("ESPN sent no lineups for that week");
      const counts = league.settings.rosterSettings.lineupSlotCounts;
      return { season: SEASON, week: nfl, slots: SLOT_ORDER.filter(([n]) => counts[String(n)]).map(([n, label]) => [label, counts[String(n)]]), teams, matchups };
    });
  }

  /* One player under the league's own scoring, for their profile: { weeks: {week: points}, total, rank, projected }.
     projected is ESPN's figure for the week asked about. null if ESPN does not list the player at that position. */
  async function player(name, pos, week) {
    const slot = { QB: [0, 100], RB: [2, 200], WR: [4, 250], TE: [6, 150], K: [17, 60] }[pos];
    if (!slot) return null;
    // Everyone at the position, best first: it gives the player's ESPN number and their rank.
    const list = await cached(`position-${pos}`, AGE.league, async () => (await fetchJson(`${LEAGUE_URL}?view=kona_player_info`, {
      players: {
        filterSlotIds: { value: [slot[0]] }, limit: slot[1], sortAppliedStatTotal: { sortAsc: false, sortPriority: 1, value: `00${SEASON}` },
        filterStatsForSourceIds: { value: [0] }, filterStatsForSplitTypeIds: { value: [0] },
      },
    })).players.map((entry) => entry.player).filter((p) => POSITIONS[p.defaultPositionId] === pos).map((p) => ({ id: p.id, name: plain(p.fullName) })));
    const at = list.findIndex((p) => p.name === plain(NICKNAMES[name] || name));
    if (at < 0) return null;
    return cached(`player-${list[at].id}-${week}`, AGE.league, async () => {
      const data = await fetchJson(`${LEAGUE_URL}?view=kona_playercard${week ? `&scoringPeriodId=${week}` : ""}`, {
        players: {
          filterIds: { value: [list[at].id] },
          filterStatsForTopScoringPeriodIds: { value: 18, additionalValue: [`00${SEASON}`, ...(week ? [`11${SEASON}${week}`] : [])] },
        },
      });
      const found = data.players[0].player;
      const weeks = {};
      for (const s of found.stats || []) {
        if (s.seasonId === SEASON && s.statSourceId === 0 && s.statSplitTypeId === 1) weeks[s.scoringPeriodId] = points(s);
      }
      return { weeks, total: points(stat(found, 0, 0, 0)), rank: at + 1, projected: week ? points(stat(found, 1, week, 1)) : null };
    });
  }

  // ESPN's numbers for the stats the site compares players on. 210 is games played.
  const STATS = { games: "210", passAtt: "0", passComp: "1", passYards: "3", passTds: "4", interceptions: "20", carries: "23", rushYards: "24",
    rushTds: "25", recYards: "42", recTds: "43", receptions: "53", targets: "58", fg50: "74", fgMade: "83", fgAtt: "84", xpMade: "86" };

  /* Season figures for these ESPN player numbers: { id: { now, last, ahead } }, each { points, games, passYards, ... } or
     null. now is this season, last is the one before and ahead is ESPN's projection for the rest of this season. */
  async function statlines(ids) {
    const data = await fetchJson(`${LEAGUE_URL}?view=kona_playercard`, {
      players: {
        filterIds: { value: ids },
        filterStatsForTopScoringPeriodIds: { value: 1, additionalValue: [`00${SEASON}`, `10${SEASON}`, `00${SEASON - 1}`] },
      },
    });
    const found = {};
    for (const { player: p } of data.players || []) {
      const line = (season, source) => {
        const entry = (p.stats || []).find((s) => s.seasonId === season && s.statSourceId === source && s.statSplitTypeId === 0 && s.scoringPeriodId === 0);
        if (!entry) return null;
        const out = { points: points(entry) };
        for (const [name, key] of Object.entries(STATS)) out[name] = Math.round(entry.stats?.[key] || 0);
        return out;
      };
      found[p.id] = { now: line(SEASON, 0), last: line(SEASON - 1, 0), ahead: line(SEASON, 1) };
    }
    return found;
  }

  window.ESPN_LIVE = { latest, transactions, weekly, past, player, statlines, season: SEASON };
})();
