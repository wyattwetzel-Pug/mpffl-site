/* Awards Voting: a page for each award with its three nominees. While voting is off the nominees are worked out from the
   season's stats and keep changing with it. The commissioner opens voting one award at a time (which locks its nominees
   as they stand), each team votes once for each award, and the commissioner ends it to show the totals
   (database/award_voting.sql). The two All Pro ballots open and close together.
   All Pro has two ballots, one on each of its tabs: each team picks 1 QB, 1 RB, 1 WR, 1 TE and 1 K on both (5 players a team). Picks can
   be changed until the whole ballot is submitted. The 2nd Team ballot opens once the 1st is in, and offers the players
   the team did not pick, with the next best by points taking the places of those it did. A 1st
   Team pick counts 2, a 2nd Team pick 1 and no pick 0; the best averages over the teams that voted make the 1st Team
   and the next best the 2nd. Each pick is kept as an award of its own ("All Pro RB", "All Pro 2nd RB"). */
(function () {
  "use strict";

  const REFRESH = 60 * 1000;
  const NOMINEES = 3;

  // The awards, in the order of their tabs.
  const AWARDS = [
    ["MVP", "The top scorers on the best teams. A player has to be on a playoff team. A traded player has to be with the new team for 75% of the regular season."],
    ["Coach of the Year", "The owner who won games and scored a lot, against opponents who scored a lot too."],
    ["League Winner of the Year", "A player on a winning team who beat his draft position. ADP value 37.5%, production 27.5%, edge over a typical starter 17.5%, availability 7.5%, and how he plays in weeks 15 to 17, 10%. A traded player has to be with the new team for 75% of the regular season."],
    ["Game of the Year", "A high scoring, close game that mattered: at least one playoff team, and playoff games count the most."],
    ["Comeback Team of the Year", "The team that improved the most on last season’s record."],
    ["All Pro 1st Team", "Pick 1 QB, 1 RB, 1 WR, 1 TE and 1 K, then press Submit. A pick here counts 2 and a 2nd Team pick counts 1; the best averages make the 1st Team."],
    ["All Pro 2nd Team", "After your 1st Team is in, pick 1 QB, 1 RB, 1 WR, 1 TE and 1 K from the rest, then press Submit. The next best averages make the 2nd Team."],
  ];
  // The ones this league votes on: an added league can turn some off.
  const given = () => AWARDS.filter(([award]) => !window.GUEST || window.GUEST.gives(award));
  // The All Pro ballot: [position, picks a team makes, nominees, full name].
  const SPOTS = [["QB", 1, 6, "Quarterback"], ["RB", 1, 8, "Running back"], ["WR", 1, 8, "Wide receiver"], ["TE", 1, 5, "Tight end"], ["K", 1, 4, "Kicker"]];
  const ALL_PRO = { "All Pro 1st Team": 0, "All Pro 2nd Team": 1 };
  // The names the picks at a position are voted under, on the 1st (0) or 2nd (1) Team ballot.
  const BALLOT = ["All Pro", "All Pro 2nd"];
  const slotsOf = (pos, picks, which) => (picks === 1 ? [`${BALLOT[which]} ${pos}`] : Array.from({ length: picks }, (_, i) => `${BALLOT[which]} ${pos} ${i + 1}`));
  const slotsOn = (which) => SPOTS.flatMap(([pos, picks]) => slotsOf(pos, picks, which));
  const SLOTS = [...slotsOn(0), ...slotsOn(1)];
  // To replace a nominee by hand: list the players’ names (or team ids for Coach and Comeback) to show for an award.
  const PICKS = {};

  /* { season, league, esc, face, avatar, team(id), teams(), record(team, season), find(name), espn(), signedIn(), isAdmin(),
       online, redraw(), nflColors, photoId(name) } */
  let ctx;
  let remote = null; // what the database said: { status, nominees, mine, voted, counts, ballots }
  let missing = false; // the database step has not been run
  let tab = AWARDS[0][0];
  let ask = null; // { award, key }: a vote waiting to be confirmed
  let adminAsk = null; // { award, voter, key }: a vote the commissioner is entering for a team, waiting to be confirmed
  let spot = "QB"; // the position open on the All Pro ballot
  let draft = {}; // All Pro picks not yet submitted: { slot: nominee key }
  let drafter = ""; // the team they belong to
  let confirming = false; // asking before a ballot is sent
  let sure = ""; // the change of status waiting to be confirmed
  let said = null; // the result of the last action: { text, bad }
  let busy = false;
  let checked = 0;
  const STRETCH = window.GUEST ? window.GUEST.roundWeeks.map((i) => window.LEAGUE.regularWeeks + 1 + i) : [15, 16, 17]; // the weeks that count toward the League Winner's finish
  let stretch = {}; // { week: { player name: points } } for the weeks of the stretch that have been played

  const esc = (v) => ctx.esc(v);
  const known = (n) => n !== null && n !== undefined;
  const name = (id) => ctx.team(id).name;
  /* Everyone who votes: one for each team, two for a team with two owners. voter is the team id, and the team id and ":2"
     for a second owner (as in the database); name is the owner's name. */
  const voters = () => ctx.teams().flatMap((t) => {
    const two = window.CO_OWNERS?.[t.id];
    return two ? [{ voter: t.id, team: t.id, name: two[0] }, { voter: `${t.id}:2`, team: t.id, name: two[1] }]
      : [{ voter: t.id, team: t.id, name: t.owner || t.name }];
  });
  const voterName = (voter) => voters().find((v) => v.voter === voter)?.name || voter;
  const points = (n) => n.toLocaleString("en-US", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  // Each award opens and closes by itself; the All Pro picks go together.
  const unitOf = (award) => (award.startsWith("All Pro") ? "All Pro" : award);
  const status = (award = tab) => remote?.states?.[unitOf(award)] || remote?.status || "off";

  /* ---------- working out the nominees ---------- */

  const regular = (team, season) => (team.seasons[season] || []).filter((g) => !g.round && g.pf !== null && g.week <= ctx.league.regularWeeks);
  const recordText = (r) => `${r.w}-${r.l}${r.t ? "-" + r.t : ""}`;

  // Every rostered player with their ESPN season figures.
  function everyPlayer() {
    const data = ctx.espn();
    if (!data || data.season !== ctx.season) return [];
    return Object.entries(data.teams).flatMap(([club, t]) => t.players.map((p) => ({ ...p, club })));
  }

  // The same plain form of a name that tools/preseason_adp.py uses.
  const plain = (n) => n.toLowerCase().replace(/-/g, " ").replace(/[^a-z ]/g, "").trim().replace(/\s+(jr|sr|ii|iii|iv|v)$/, "");
  // A traded player can win MVP or League Winner only with at least 75% of the regular season on the team he was traded to.
  const SHARE = 0.75;
  const SEASON_START = new Date(window.GUEST ? window.LEAGUE.season : 2026, 8, 9).getTime(); // the day of the first NFL game
  const WEEK = 7 * 24 * 60 * 60 * 1000;
  // The first week a new team has all of: a trade before a week's Thursday counts for that week.
  const firstWeek = (at) => Math.max(1, Math.floor((at - (SEASON_START + WEEK / 7)) / WEEK) + 2);
  // The players traded too late to count, going by their latest trade (trades before the season don't count).
  function traded(share = SHARE) {
    const length = ctx.league.regularWeeks;
    return new Set(ctx.trades().filter((row) => (row.type === "trade" || row.label === "Contract trade") && row.at >= SEASON_START
        && length - firstWeek(row.at) + 1 < share * length)
      .flatMap((row) => row.moves.flatMap((move) => move.players.map((p) => plain(p.name || "")))));
  }
  const eligible = () => { const out = traded(); return everyPlayer().filter((p) => !out.has(plain(p.name))); };

  // A nominee: info is the line under the name; stats are the figures on the card, each [figure, what it is].
  const player = (p, stats) => ({ key: p.sleeper ? `s${p.sleeper}` : p.name, name: p.name, info: [p.pos, p.nfl], stats, kind: "player", sleeper: p.sleeper || "", nfl: p.nfl, team: p.club });
  const team = (id, stats) => ({ key: id, name: name(id), info: [ctx.team(id).division], stats, kind: "team", team: id });
  const standing = (id) => { const r = ctx.record(ctx.team(id), ctx.season); return `${r.w} – ${r.l}${r.t ? " – " + r.t : ""}`; };
  const scoring = (p) => [[points(p.total || 0), "Points"], [points(p.average || 0), "PPG"], [standing(p.club), "Record"]];

  // Teams in the playoff places as things stand.
  const inPlayoffs = () => new Set(ctx.playoffs().map((t) => t.id));
  const pct = (id) => ctx.record(ctx.team(id), ctx.season).pct;

  /* An added league can set its own requirements for an award (site/leagues/criteria.js reads them into a plan): what counts
     and how much, and who can be picked. Each thing that counts is rated 0 to 1 against everyone else who can be picked.
     MPFFL has none, so for MPFFL everything below this goes by the site's own way. */
  let trial = null; // { award, plan }: requirements being tried out before they are saved
  const planFor = (award) => {
    const unit = unitOf(award);
    return trial?.award === unit ? trial.plan : (window.GUEST || window.BRAND)?.criteria?.(unit) || null;
  };
  function rated(rows, plan, parts) {
    const used = Object.entries(plan.weights).filter(([key]) => parts[key]).map(([key, weight]) => {
      const values = rows.map(parts[key]);
      const real = values.filter((v) => Number.isFinite(v));
      const lo = Math.min(...real), hi = Math.max(...real);
      const flip = plan.turned?.includes(key);
      return values.map((v) => (!Number.isFinite(v) || hi === lo ? 0 : weight * (flip ? hi - v : v - lo) / (hi - lo)));
    });
    return rows.map((row, i) => ({ row, score: used.reduce((sum, list) => sum + list[i], 0) })).sort((a, b) => b.score - a.score).map(({ row }) => row);
  }
  const gamesOf = (p) => (p.average > 0 ? Math.round((p.total || 0) / p.average) : 0);
  // The players a plan lets in. "playoffs" is whether a playoff team is needed when the plan doesn't say.
  function allowed(plan, playoffs, trades = true) {
    const set = inPlayoffs();
    const out = plan.traded === "any" ? new Set() : plan.traded === "none" ? traded(Infinity) : trades ? traded() : new Set();
    const pos = (p) => (/^(d\/?st|def)$/i.test(p.pos) ? "DEF" : p.pos);
    return (p) => (!(plan.playoffs ?? playoffs) || set.has(p.club)) && !out.has(plain(p.name)) && !plan.no?.includes(pos(p)) && (!plan.only || plan.only.includes(pos(p)))
      && gamesOf(p) >= (plan.games || 0) && (p.total || 0) >= (plan.points || 0) && (p.average || 0) >= (plan.ppg || 0);
  }
  const playedWeeks = () => STRETCH.filter((week) => stretch[week]);
  const lateAverage = (p) => {
    const scores = playedWeeks().map((week) => stretch[week][p.name]).filter(known);
    return scores.length ? scores.reduce((a, b) => a + b, 0) / scores.length : null;
  };
  function ratedPlayers(rows, plan) {
    const typical = {};
    for (const [pos, place] of Object.entries(STARTER)) typical[pos] = everyPlayer().find((p) => p.pos === pos && p.rank === place)?.average;
    return rated(rows, plan, {
      points: (p) => p.total || 0, ppg: (p) => p.average || 0, wins: (p) => pct(p.club), games: gamesOf, late: lateAverage,
      edge: (p) => (known(typical[p.pos]) ? (p.average || 0) - typical[p.pos] : NaN),
      value: (p) => (known(p.rank) && STARTER[p.pos] && preseason(p) !== null ? Math.max(0, preseason(p) - p.rank) : NaN),
    });
  }
  // The teams a plan lets in, best first, each { t, r (this season), before (last season) }.
  function ratedTeams(plan, usual) {
    const set = inPlayoffs();
    const rows = ctx.teams().map((t) => ({ t, r: ctx.record(t, ctx.season), before: ctx.record(t, ctx.season - 1) }))
      .filter(({ t, r }) => r.w + r.l + r.t > 0 && (!plan.playoffs || set.has(t.id)) && r.w >= (plan.wins || 0) && (!plan.winning || r.w > r.l) && r.pf >= (plan.points || 0));
    const streak = ({ t }) => { let best = 0, run = 0; for (const g of regular(t, ctx.season)) { run = g.pf > g.pa ? run + 1 : 0; best = Math.max(best, run); } return best; };
    return rated(rows, { ...plan, weights: plan.weights || usual }, { wins: ({ r }) => r.pct, pf: ({ r }) => r.pf, pa: ({ r }) => r.pa, diff: ({ r }) => r.pf - r.pa, streak,
      improve: ({ r, before }) => (before.w + before.l + before.t ? r.pct - before.pct : NaN) });
  }

  // The top scorers on the best teams: only players on playoff teams, and a better team counts for more.
  function mvp() {
    const set = inPlayoffs();
    const plan = planFor("MVP");
    if (plan) {
      const rows = everyPlayer().filter((p) => p.total > 0).filter(allowed(plan, true));
      const best = plan.weights ? ratedPlayers(rows, plan) : rows.sort((a, b) => b.total * (0.5 + pct(b.club)) - a.total * (0.5 + pct(a.club)));
      return best.slice(0, NOMINEES).map((p) => player(p, scoring(p)));
    }
    return eligible().filter((p) => known(p.total) && set.has(p.club))
      .map((p) => ({ p, score: p.total * (0.5 + pct(p.club)) })).sort((a, b) => b.score - a.score).slice(0, NOMINEES)
      .map(({ p }) => player(p, scoring(p)));
  }

  // Wins, points scored and points allowed all count: each is rated against the rest of the league.
  function coach() {
    const plan = planFor("Coach of the Year");
    if (plan) return ratedTeams(plan, { wins: 1, pf: 1, pa: 1 }).slice(0, NOMINEES)
      .map(({ t, r }) => team(t.id, [[standing(t.id), "Record"], [points(r.pf), "Points For"], [points(r.pa), "Points Against"]]));
    const rows = ctx.teams().map((t) => ({ t, r: ctx.record(t, ctx.season) })).filter(({ r }) => r.w + r.l + r.t > 0);
    const scale = (get) => { const v = rows.map(get); const lo = Math.min(...v), hi = Math.max(...v); return (x) => (hi === lo ? 0 : (x - lo) / (hi - lo)); };
    const wins = scale(({ r }) => r.pct), scored = scale(({ r }) => r.pf), allowed = scale(({ r }) => r.pa);
    return rows.map((x) => ({ ...x, score: wins(x.r.pct) + scored(x.r.pf) + allowed(x.r.pa) })).sort((a, b) => b.score - a.score).slice(0, NOMINEES)
      .map(({ t, r }) => team(t.id, [[standing(t.id), "Record"], [points(r.pf), "Points For"], [points(r.pa), "Points Against"]]));
  }

  // Where the player stood among players at his position in the preseason superflex draft rankings (not ranked = after the list).
  function preseason(p) {
    const data = window.PRESEASON;
    if (!data) return null;
    const found = data.players[plain(p.name)];
    return found && found[0] === p.pos ? found[1] : (data.ranked[p.pos] || 0) + 1;
  }
  // The typical starter at each position: the player at this place in the ranking (teams x starting spots, superflex counted).
  const STARTER = { QB: 24, RB: 32, WR: 32, TE: 16 };
  if (window.GUEST) for (const pos of Object.keys(STARTER)) STARTER[pos] = Math.max(1, Math.round((STARTER[pos] * window.LEAGUE.teams.length) / 16));

  /* The league winner is rated on five things, each from 0 to 1 against the other players on playoff teams:
     ADP value 37.5% (how far above his draft position he finished), fantasy production 27.5% (points and position rank),
     positional advantage 17.5% (points a game above the typical starter), availability 7.5% (games played) and the
     finish 10% (his points a game in weeks 15 to 17, above the typical starter). Until one of those weeks has been
     played there is nothing to rate, so the other four are scaled up to fill the whole score. */
  function leagueWinner() {
    const taken = new Set(nomineesOf("MVP").map((n) => n.name));
    const set = inPlayoffs();
    const plan = planFor("League Winner of the Year");
    if (plan?.weights) {
      const rows = everyPlayer().filter((p) => p.total > 0 && !taken.has(p.name) && p.slot !== "IR").filter(allowed(plan, true));
      return ratedPlayers(rows, plan).slice(0, NOMINEES).map((p) => player(p, [preseason(p) !== null ? [`${p.pos}${preseason(p)}`, "Preseason"] : [points(p.total), "Points"],
        [known(p.rank) ? `${p.pos}${p.rank}` : "—", "Rank Now"], [points(p.average || 0), "PPG"], [standing(p.club), "Record"]]));
    }
    const lets = plan && allowed(plan, true);
    const all = everyPlayer().filter((p) => STARTER[p.pos] && known(p.rank) && p.average > 0);
    const top = Math.max(1, ...all.map((p) => (p.total || 0) / p.average)); // the most games anyone has played
    const typical = {};
    for (const pos of Object.keys(STARTER)) typical[pos] = all.find((p) => p.pos === pos && p.rank === STARTER[pos])?.average
      ?? Math.min(...all.filter((p) => p.pos === pos).map((p) => p.average));
    const played = STRETCH.filter((week) => stretch[week]);
    const finish = (p) => { // his average over the weeks of the stretch he has points for
      const scores = played.map((week) => stretch[week][p.name]).filter(known);
      return scores.length ? scores.reduce((a, b) => a + b, 0) / scores.length : null;
    };
    const out = traded();
    const pool = all.filter((p) => (lets ? lets(p) : set.has(p.club) && !out.has(plain(p.name))) && !taken.has(p.name) && p.slot !== "IR" && preseason(p) !== null)
      .map((p) => ({ p, before: preseason(p), edge: p.average - typical[p.pos], games: Math.min(1, ((p.total || 0) / p.average) / top), late: finish(p) }))
      .map((x) => ({ ...x, jump: Math.max(0, x.before - x.p.rank), made: (x.p.total || 0) * (1 - Math.min(x.p.rank, STARTER[x.p.pos]) / (STARTER[x.p.pos] + 1)) }))
      .filter((x) => x.jump > 0);
    const scale = (get) => { const v = pool.map(get).filter(known); const hi = Math.max(...v, 1e-9); const lo = Math.min(...v); return (x) => (hi === lo ? 0 : (x - lo) / (hi - lo)); };
    const value = scale((x) => x.jump), made = scale((x) => x.made), edge = scale((x) => x.edge);
    const end = scale((x) => (known(x.late) ? x.late - typical[x.p.pos] : null));
    const counted = played.length && pool.some((x) => known(x.late));
    return pool.map((x) => ({ ...x, score: (0.375 * value(x.jump) + 0.275 * made(x.made) + 0.175 * edge(x.edge) + 0.075 * x.games
        + (counted ? 0.1 * (known(x.late) ? end(x.late - typical[x.p.pos]) : 0) : 0)) / (counted ? 1 : 0.9) }))
      .sort((a, b) => b.score - a.score).slice(0, NOMINEES)
      .map(({ p, before }) => player(p, [[`${p.pos}${before}`, "Preseason"], [`${p.pos}${p.rank}`, "Rank Now"], [points(p.average), "PPG"], [paid(p), "Paid"]]));
  }
  // What the team that has him pays on his contract; a dash for a player without one there.
  const paid = (p) => { const { owner, contract } = ctx.find(p.name); return owner?.id === p.club && known(contract.salary) ? `$${contract.salary}` : "—"; };

  /* High scoring, close games that matter: at least one team is in the playoffs. A playoff game counts the most, then a game
     between two playoff teams. Consolation games are played by teams already out, so they are left out. */
  function gameOfTheYear() {
    const set = inPlayoffs();
    const plan = planFor("Game of the Year");
    const games = ctx.teams().flatMap((t) => (t.seasons[ctx.season] || []).filter((g) => g.pf !== null && g.pf > g.pa && g.round !== "Consolation" && ctx.team(g.opponent))
      .map((g) => ({ winner: t.id, loser: g.opponent, week: g.week, round: g.round, pf: g.pf, pa: g.pa, margin: g.pf - g.pa, total: g.pf + g.pa })))
      .filter((g) => (plan?.playoffs === false || set.has(g.winner) || set.has(g.loser)) && (!plan?.playoffGame || g.round) && (!plan?.both || (set.has(g.winner) && set.has(g.loser)))
        && g.margin <= (plan?.within ?? Infinity) && g.total >= (plan?.combined || 0));
    if (!games.length) return [];
    const most = Math.max(...games.map((g) => g.total));
    const rate = (g) => (1 - Math.min(g.margin, 30) / 30) + g.total / most + (g.round ? 1 : set.has(g.winner) && set.has(g.loser) ? 0.7 : 0.35);
    const best = plan?.weights ? rated(games, plan, { close: (g) => -g.margin, total: (g) => g.total, late: (g) => g.week, upset: (g) => pct(g.loser) - pct(g.winner),
      stakes: (g) => (g.round ? 2 : 0) + (set.has(g.winner) && set.has(g.loser) ? 1 : 0) }) : games.sort((a, b) => rate(b) - rate(a));
    return best.slice(0, NOMINEES)
      .map((g) => ({ key: `w${g.week}|${g.winner}|${g.loser}`, name: `${name(g.winner)} over ${name(g.loser)}`, info: [g.round ? ctx.roundNames[g.round] || g.round : `Week ${g.week}`],
        stats: [[g.pf.toFixed(2), name(g.winner)], [g.pa.toFixed(2), name(g.loser)], [g.margin.toFixed(2), "Won By"]], kind: "game", teams: [g.winner, g.loser] }));
  }

  function comeback() {
    const plan = planFor("Comeback Team of the Year");
    if (plan) return ratedTeams(plan, { improve: 1 }).filter(({ before }) => before.w + before.l + before.t > 0).slice(0, NOMINEES)
      .map(({ t, r, before }) => team(t.id, [[recordText(before), "Last Season"], [recordText(r), "This Season"], [`${r.pct >= before.pct ? "+" : "-"}${Math.round(Math.abs(r.pct - before.pct) * 100)}%`, "Win Rate"]]));
    return ctx.teams().map((t) => ({ t, now: ctx.record(t, ctx.season), before: ctx.record(t, ctx.season - 1) }))
      .filter(({ now, before }) => now.w + now.l + now.t > 0 && before.w + before.l + before.t > 0)
      .sort((a, b) => (b.now.pct - b.before.pct) - (a.now.pct - a.before.pct) || b.now.pct - a.now.pct).slice(0, NOMINEES)
      .map(({ t, now, before }) => team(t.id, [[recordText(before), "Last Season"], [recordText(now), "This Season"],
        [`${now.pct >= before.pct ? "+" : "-"}${Math.round(Math.abs(now.pct - before.pct) * 100)}%`, "Win Rate"]]));
  }

  // The nominees at a position: the rostered players with the most points.
  function allPro(pos, count) {
    const plan = planFor("All Pro");
    const list = everyPlayer().filter((p) => p.pos === pos && p.total > 0).filter(plan ? allowed(plan, false, false) : () => true);
    return (plan?.weights ? ratedPlayers(list, plan) : list.sort((a, b) => b.total - a.total)).slice(0, count)
      .map((p) => player(p, [...scoring(p).slice(0, 2), [known(p.rank) ? `${p.pos}${p.rank}` : "—", "Rank"]]));
  }

  // The Super Bowl MVP is not voted on: the Awards page names the champion's top scorer in the Super Bowl.
  const MAKERS = { MVP: mvp, "Coach of the Year": coach, "League Winner of the Year": leagueWinner,
    "Game of the Year": gameOfTheYear, "Comeback Team of the Year": comeback,
    // The 2nd Team list is longer, so there is someone to take the place of each player already on a team's 1st.
    ...Object.fromEntries(SPOTS.flatMap(([pos, picks, count]) => [0, 1].flatMap((which) => slotsOf(pos, picks, which)
      .map((slot) => [slot, () => allPro(pos, Math.min(count + which * picks, 8))])))) }; // the database keeps at most 8 nominees an award

  // A hand-picked list (PICKS) takes the place of the automatic one.
  function chosen(award) {
    const picks = PICKS[award];
    if (!picks?.length) return MAKERS[award]();
    if (["Coach of the Year", "Comeback Team of the Year"].includes(award)) {
      return picks.filter((id) => ctx.team(id)).map((id) => team(id, [[standing(id), "Record"]]));
    }
    const all = eligible();
    return picks.map((n) => all.find((p) => p.name === n)).filter(Boolean).map((p) => player(p, scoring(p)));
  }

  // Once voting has opened the nominees are the ones the database kept; before that, the latest worked out.
  const nomineesOf = (award) => (status(award) === "off" ? chosen(award) : remote?.nominees?.[award] || []);
  const live = (unit) => Object.fromEntries((unit === "All Pro" ? SLOTS : [unit]).map((award) => [award, chosen(award)]));
  // A nominee's votes, added up over every pick at the position.
  const votesFor = (slots, key) => slots.reduce((sum, slot) => sum + (remote?.counts?.[slot]?.[key] || 0), 0);
  // How many teams have voted on these picks.
  const votersFor = (slots) => Math.max(0, ...slots.map((slot) => remote?.voted?.[slot] || 0));

  /* ---------- the database ---------- */

  // The points each player scored in the weeks of the stretch that have been played, from ESPN.
  async function loadStretch() {
    const now = ctx.espn()?.week;
    if (!window.ESPN_LIVE?.weekly || !now) return false;
    let changed = false;
    for (const week of STRETCH.filter((w) => w <= now)) {
      try {
        const found = await window.ESPN_LIVE.weekly(week, week < now);
        if (JSON.stringify(found) !== JSON.stringify(stretch[week])) { stretch[week] = found; changed = true; }
      } catch { /* the weeks already read stay */ }
    }
    return changed;
  }

  async function load() {
    if (await loadStretch() && status("League Winner of the Year") === "off") ctx.redraw();
    if (!ctx?.online) return;
    checked = Date.now();
    try {
      const next = await window.ACCOUNT.rpc("award_view", { p_season: ctx.season });
      missing = false;
      if (JSON.stringify(next) === JSON.stringify(remote)) return;
      remote = next;
      ctx.redraw();
    } catch (error) {
      if (/could not find the function|does not exist/i.test(error.message)) missing = true;
    }
  }

  async function send(fn, details, done) {
    if (busy) return;
    busy = true;
    said = null;
    ctx.redraw();
    try {
      await window.ACCOUNT.rpc(fn, details);
      said = { text: done };
    } catch (error) {
      said = { text: error.message, bad: true };
    }
    ask = null;
    adminAsk = null;
    sure = "";
    await load();
    busy = false;
    ctx.redraw();
  }

  /* ---------- the page ---------- */

  const icon = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  // The short name and picture on each award's tab.
  const TABS = {
    MVP: ["MVP", "M7 4h10v5a5 5 0 0 1-10 0ZM7 6H4v1a4 4 0 0 0 4 4M17 6h3v1a4 4 0 0 1-4 4M12 14v3M8 20h8M10 17h4v3h-4Z"],
    "Coach of the Year": ["Coach of the Year", "M5 11a7 7 0 0 1 14 0M3 12h4v5H5a2 2 0 0 1-2-2ZM21 12h-4v5h2a2 2 0 0 0 2-2ZM19 17c0 2-2 3-5 3h-2"],
    "League Winner of the Year": ["League Winner", "M4 17 3 7l5 4 4-6 4 6 5-4-1 10ZM4 20h16"],
    "Game of the Year": ["Game of the Year", "M4 10h16v10H4ZM4 10 3.4 6.5l15.4-3 .8 3.6ZM8 5.6l3 2.8M13 4.6l3 2.8M7 14h10M7 17h6"],
    "Comeback Team of the Year": ["Comeback Team", "M4 20h16M5 20v-4M10 20v-6M15 20v-8M4 12l6-5 4 2 6-6M15 3h5v5"],
    "All Pro 1st Team": ["All-Pro 1st Team", "m12 3 2.7 5.8 6.3.8-4.6 4.4 1.2 6.2-5.6-3.1-5.6 3.1 1.2-6.2L3 9.6l6.3-.8Z"],
    "All Pro 2nd Team": ["All-Pro 2nd Team", "M12 3 5 6v5c0 5 3 8 7 10 4-2 7-5 7-10V6Z"],
  };
  const CARD_COLOR = { HOU: "#a71930" }; // where a team's second colour makes the better card

  let slide = 0; // the card in view where the cards are side by side on a narrow screen

  function banner() {
    // The title, season and sentence are part of the picture (the season is 2026 for now).
    // An added league in another season has that season written over the picture's.
    const other = window.GUEST && Number(ctx.season) !== 2026;
    const art = '<image href="art/awards-banner-2.jpg" width="1328" height="288"/>' + (other ? '<defs><filter id="av-soft" x="-10%" y="-60%" width="120%" height="220%"><feGaussianBlur stdDeviation="5"/></filter></defs>' +
      `<rect x="502" y="197" width="280" height="30" rx="6" fill="#13241c" filter="url(#av-soft)"/><text x="642" y="220" text-anchor="middle" textLength="258" lengthAdjust="spacing" style="font: 600 24px var(--serif); fill: #f0ebe0">${ctx.season} SEASON</text>` : "");
    const words = "Cast your votes for the league’s biggest awards. Nominees are updated throughout the season.";
    return `<header class="avbanner"><h1 class="sr-only">Awards Voting, ${ctx.season} season</h1>` +
      `<svg class="avwide" viewBox="0 30 1328 258" aria-hidden="true">${art}</svg>` +
      `<svg class="avnarrow" viewBox="250 0 830 238" aria-hidden="true">${art}</svg><p class="avnarrow">${words}</p></header>`;
  }

  // The dot, words and second line at the top right of the panel.
  function pill(award) {
    let words = "Voting not open", under = "Nominees still changing", cls = "off";
    if (!ctx.online) under = "Vote on the league website";
    else if (missing) under = "Not set up yet";
    else if (status(award) === "open") { cls = "open"; words = "Voting open"; under = `${votersFor(award in ALL_PRO ? slotsOn(ALL_PRO[award]) : [award])} of ${voters().length} voted`; }
    else if (status(award) === "done") { cls = "done"; words = "Voting over"; under = "Final totals"; }
    return `<p class="avpill ${cls}"><b>${words}</b><span>${under}</span></p>`;
  }

  const photoOf = (t) => {
    const circle = (src) => `<span class="avowner">${esc([...t.name][0])}${src ? `<img src="${esc(src)}" alt="" onerror="this.remove()">` : ""}</span>`;
    // A team with two coaches shows both circles side by side.
    const duo = ctx.coCoaches?.(t.id) || [];
    if (duo.length > 1) return `<span class="avduo">${duo.map(([, src]) => circle(src)).join("")}</span>`;
    return circle(ctx.coachPhoto?.(t.id) || t.photo);
  };

  // The top of a card: the player over his NFL team's colour and logo, or team photos over their division colours
  // (a game is split between its two teams).
  function art(n) {
    const division = (id) => `var(--${esc(ctx.team(id)?.division || "")}, #17402a)`;
    const teamLogo = (id) => (ctx.team(id) ? `<img class="avlogo" src="${esc(window.HELMETS.logo(id))}" alt="">` : "");
    if (n.kind === "game") return `<div class="avart avgame" style="--team:${division(n.teams[0])};--other:${division(n.teams[1])}">${teamLogo(n.teams[0])}${photoOf(ctx.team(n.teams[0]))}<i>VS</i>${photoOf(ctx.team(n.teams[1]))}</div>`;
    if (n.kind === "team") return `<div class="avart avteam" style="--team:${division(n.team)}">${teamLogo(n.team)}${ctx.team(n.team) ? photoOf(ctx.team(n.team)) : ""}</div>`;
    const colors = ctx.nflColors[n.nfl];
    // A player on a team of the league sits on that team's color with its logo; one on no team keeps his NFL team's.
    const club = n.team && ctx.team(n.team) ? n.team : "";
    const color = (club && window.HELMETS.shade(club)) || CARD_COLOR[n.nfl] || (colors ? colors.split(" ")[0] : "#3c4a40");
    const id = n.sleeper || ctx.photoId(n.name);
    const initials = n.name.split(" ").slice(0, 2).map((word) => word[0]).join("");
    const logo = club ? teamLogo(club) : colors ? `<img class="avlogo" src="https://sleepercdn.com/images/team_logos/nfl/${n.nfl.toLowerCase()}.png" alt="" referrerpolicy="no-referrer" onerror="this.remove()">` : "";
    const photo = /^\d+$/.test(id || "") ? `<img class="avplayer" src="https://sleepercdn.com/content/nfl/players/${id}.jpg" alt="" referrerpolicy="no-referrer" onload="this.previousElementSibling.hidden = true" onerror="this.remove()">` : "";
    return `<div class="avart" style="--team:${color}">${logo}<span class="avinitials">${esc(initials)}</span>${photo}</div>`;
  }

  // slots: the picks this card can fill.
  // A player's first name and the rest, so the All Pro cards can put every name on two lines and line up.
  const nameParts = (full) => {
    const [first, ...rest] = String(full).split(" ");
    return rest.length ? `<span>${esc(first)}</span> <span>${esc(rest.join(" "))}</span>` : esc(full);
  };
  // All Pro passes its own button and whether the card is marked; tally is what to show in place of the votes.
  function nomineeCard(award, n, total, slots = [award], { tally, button, chosen: marked } = {}) {
    const picks = slots.map((slot) => remote?.mine?.[slot]).filter(Boolean);
    const free = slots.find((slot) => !remote?.mine?.[slot]); // the pick still to be made
    const mine = !free;
    // Totals show once voting is over, and to the commissioner while it is open; never while voting is off.
    const state = status(slots[0]);
    const seen = state === "done" || (state === "open" && ctx.isAdmin());
    const count = seen ? votesFor(slots, n.key) : undefined;
    const open = state === "open" && ctx.online && !missing;
    const own = !!n.team && n.team === window.ACCOUNT.team(); // a team's own club or player
    const picked = picks.includes(n.key);
    const canVote = open && window.ACCOUNT.team() && !mine && !own && !picked;
    const asking = canVote && ask?.award === free && ask.key === n.key;
    let action = "";
    if (picked) action = '<p class="avpicked">✓ Your vote</p>';
    else if (asking) {
      action = `<p class="avsure">Vote for <b>${esc(n.name)}</b>? It can’t be changed.</p><div class="avbuttons">` +
        `<button type="button" class="primary" data-av="yes"${busy ? " disabled" : ""}>Yes, vote</button><button type="button" data-av="no">Cancel</button></div>`;
    } else if (state !== "done") {
      const why = canVote ? "" : !open ? "Voting is not open yet" : own ? "A team cannot vote for itself or its own players" : mine ? (slots[0].startsWith("All Pro") ? "You have made your picks here" : "You already voted for this award") : "Only accounts with a team can vote";
      action = `<button type="button" class="avvote" data-av="ask" data-award="${esc(free || slots[0])}" data-key="${esc(n.key)}"${canVote ? "" : ` disabled title="${why}"`}><span aria-hidden="true">✓</span> Vote</button>`;
    }
    const bar = tally !== undefined ? tally : known(count) ? `<div class="avtotal"><b>${count}</b> ${count === 1 ? "vote" : "votes"}<span><i style="width:${total ? Math.round((count / total) * 100) : 0}%"></i></span></div>` : "";
    if (button !== undefined) action = button;
    return `<article class="avcard${marked ?? picked ? " picked" : ""}">${art(n)}<div class="avplate"><h3${n.name.length > 16 ? ' class="long"' : ""}>${n.kind === "player" ? `<button type="button" class="avprofile nohelm" data-player="${esc(n.name)}" data-sleeper="${esc(n.sleeper || "")}" title="See ${esc(n.name)}’s profile">${nameParts(n.name)}</button>` : esc(n.name)}</h3>` +
      `<p>${(n.info || []).map((x) => `<span>${esc(x)}</span>`).join("")}</p></div><div class="avbody">` +
      `<dl class="avstats">${(n.stats || []).map(([figure, label]) => `<div><dt>${esc(label)}</dt><dd>${esc(figure)}</dd></div>`).join("")}</dl>${bar}${action}</div></article>`;
  }

  function adminPanel() {
    if (!ctx.isAdmin() || !ctx.online) return "";
    if (missing) return '<div class="avadmin"><p>Run the awards voting database step (database/award_voting.sql) to set voting up.</p></div>';
    if (!remote) return "";
    if (!remote.states) return '<div class="avadmin"><p>One database step is left before awards can be opened one at a time: run database/award_voting.sql again.</p></div>';
    const state = status();
    const what = unitOf(tab);
    const go = (to, label, primary) => `<button type="button"${primary ? ' class="primary"' : ""} data-av="set" data-to="${to}"${busy ? " disabled" : ""}>${label}</button>`;
    const asks = (to, label, primary) => `<button type="button"${primary ? ' class="primary"' : ""} data-av="confirm" data-to="${to}">${label}</button>`;
    let buttons;
    if (sure) {
      const words = sure === "open" ? `Open ${what} voting? The nominees shown now are locked. The other awards stay as they are.`
        : sure === "done" ? `End ${what} voting and show everyone the totals?` : `Turn ${what} voting off? Votes are kept, but nobody can vote.`;
      buttons = `<p>${esc(words)}</p><div class="avbuttons">${go(sure, "Yes", true)}<button type="button" data-av="never">Cancel</button></div>`;
    } else {
      buttons = `<div class="avbuttons">${state === "off" ? asks("open", `Open ${esc(what)} voting`, true) : ""}` +
        `${state === "open" ? asks("done", "End voting, show results", true) + asks("off", "Turn voting off") : ""}` +
        `${state === "done" ? asks("open", "Open voting again") + asks("off", "Turn voting off") : ""}</div>`;
    }
    return `<div class="avadmin"><h3>Admin: ${esc(what)} voting is ${state === "off" ? "off" : state === "open" ? "open" : "over"}</h3>${buttons}</div>`;
  }

  /* Who has and has not voted for the award, for the commissioner, by the owner's name: those who voted with their vote on
     the left, those still to vote on the right. */
  function ballots(award) {
    if (!ctx.isAdmin() || !remote || status(award) === "off") return "";
    const all = voters();
    // One helmet for the team, then the owner's name (the site's own helmet-adding skips ".nohelm").
    const who = (v) => `<span class="avbwho">${window.HELMETS?.has(v.team) ? `<img class="helm" data-helm="${esc(v.team)}" src="${esc(window.HELMETS.now(v.team))}" alt="">` : ""}` +
      `<span class="avbtext"><b class="nohelm">${esc(v.name)}</b>${v.name === name(v.team) ? "" : ` <small class="nohelm">${esc(name(v.team))}</small>`}</span></span>`;
    // The commissioner can enter a vote for an owner who has not voted: pick the player, then confirm.
    const canEnter = status(award) === "open" && !(award in ALL_PRO);
    const enter = (v) => {
      const list = nomineesOf(award).filter((n) => n.team !== v.team);
      if (adminAsk && adminAsk.award === award && adminAsk.voter === v.voter) {
        const pick = list.find((n) => n.key === adminAsk.key);
        return `Vote for <b>${esc(pick ? pick.name : adminAsk.key)}</b> as ${esc(v.name)}? It can’t be changed. ` +
          `<span class="avbconfirm"><button type="button" class="primary" data-av="adminyes"${busy ? " disabled" : ""}>Yes, vote</button><button type="button" data-av="adminno">Cancel</button></span>`;
      }
      return `<select aria-label="Vote for ${esc(v.name)}">${list.map((n) => `<option value="${esc(n.key)}">${esc(n.name)}</option>`).join("")}</select> ` +
        `<button type="button" data-av="adminask" data-voter="${esc(v.voter)}" data-award="${esc(award)}">Vote</button>`;
    };
    const row = (v, text, waiting) => `<tr${waiting ? ' class="wait"' : ""}><td class="avbteam">${who(v)}</td>` +
      `<td>${waiting && canEnter && text === "Not Voted" ? enter(v) : esc(text)}</td></tr>`;
    const table = (rows) => `<table><thead><tr><th>Owner</th><th>Vote</th></tr></thead><tbody>${rows.join("")}</tbody></table>`;
    const find = (id) => all.find((v) => v.voter === id) || { voter: id, team: id.split(":")[0], name: id };
    let done = [], waiting = [];
    if (award in ALL_PRO) {
      const made = {};
      const slots = slotsOn(ALL_PRO[award]);
      (remote.ballots || []).filter((b) => slots.includes(b.award)).forEach((b) => { made[b.voter || b.team] = (made[b.voter || b.team] || 0) + 1; });
      done = all.filter((v) => made[v.voter] >= slots.length).map((v) => row(v, `All ${slots.length} picks`));
      waiting = all.filter((v) => !(made[v.voter] >= slots.length))
        .map((v) => row(v, made[v.voter] ? `${made[v.voter]} of ${slots.length} picks` : "Not Voted", true));
    } else {
      const mine = (remote.ballots || []).filter((b) => b.award === award);
      const voted = new Set(mine.map((b) => b.voter || b.team));
      done = mine.map((b) => row(find(b.voter || b.team), (nomineesOf(award).find((n) => n.key === b.nominee) || { name: b.nominee }).name));
      waiting = all.filter((v) => !voted.has(v.voter)).map((v) => row(v, "Not Voted", true));
    }
    return `<section class="avballots avbreak"><header><h3>Voting Breakdown <span class="tag">Admin view</span></h3>` +
      `<p>${all.length} Voters &bull; ${done.length} Voted &bull; ${all.length - done.length} Remaining</p></header>` +
      `<div class="avbtables">${table(done)}${table(waiting)}</div></section>`;
  }

  /* ---------- the All Pro ballots ---------- */

  const voter = () => (status("All Pro") === "open" && ctx.online && !missing && window.ACCOUNT?.team?.()) || "";
  const stored = (slot) => remote?.mine?.[slot] || ""; // submitted, so it cannot change
  const chosenFor = (slot) => stored(slot) || draft[slot] || "";

  // The players a team is offered at a position. The 2nd Team ballot leaves out the team's 1st Team picks.
  function offered(pos, picks, count, which) {
    const list = nomineesOf(slotsOf(pos, picks, which)[0]);
    if (!which) return list;
    const first = slotsOf(pos, picks, 0).map(stored);
    return list.filter((n) => !first.includes(n.key)).slice(0, count);
  }
  // How many picks a team can make at a position: fewer if too many of the players are its own.
  const possible = (pos, picks, count, which) => Math.min(picks, offered(pos, picks, count, which).filter((n) => n.team !== voter()).length);
  // Where a team's ballot stands.
  function progress(which) {
    return SPOTS.reduce((sum, [pos, picks, count]) => {
      const slots = slotsOf(pos, picks, which);
      return {
        need: sum.need + possible(pos, picks, count, which),
        have: sum.have + slots.filter(chosenFor).length,
        sent: sum.sent + slots.filter(stored).length,
      };
    }, { need: 0, have: 0, sent: 0 });
  }
  const submitted = (which) => { const p = progress(which); return p.sent > 0 && p.sent >= p.need; };

  // The words and Submit button beside the position buttons.
  function submitBar(which) {
    const team = which ? "2nd Team" : "1st Team";
    if (!voter()) return "";
    if (submitted(which)) return `<p class="avsubmit done">✓ Your ${team} is in</p>`;
    const { need, have } = progress(which);
    if (!need || have < need) return `<p class="avsubmit">${have} of ${need} picked</p>`;
    if (!confirming) return `<div class="avsubmit"><button type="button" class="go" data-av="submit">Submit</button></div>`;
    return `<div class="avsubmit"><span>Send your ${team}? It can’t be changed.</span><button type="button" class="go" data-av="send"${busy ? " disabled" : ""}>Yes, submit</button><button type="button" data-av="back">Go back</button></div>`;
  }

  // Picks are marked first and sent together with Submit; once both ballots are in there is nothing left to press.
  function pickButton(n, slots, picks, which) {
    if (slots.some((slot) => stored(slot) === n.key)) return '<p class="avpicked">✓ Your vote</p>';
    if (status("All Pro") === "done" || (voter() && submitted(which))) return "";
    const marked = slots.some((slot) => draft[slot] === n.key);
    const full = picks > 1 && slots.every(chosenFor);
    const why = status("All Pro") !== "open" ? "Voting is not open yet" : !voter() ? "Only accounts with a team can vote"
      : n.team === voter() ? "A team cannot vote for itself or its own players" : !marked && full ? "Take one of your picks off first" : "";
    return `<button type="button" class="avvote${marked ? " marked" : ""}" data-av="pick" data-key="${esc(n.key)}" aria-pressed="${marked}"${why ? ` disabled title="${why}"` : ""}>` +
      `<span aria-hidden="true">✓</span> ${marked ? "Picked" : "Pick"}</button>`;
  }

  function mark(key) {
    const which = ALL_PRO[tab];
    const [, picks] = SPOTS.find(([p]) => p === spot);
    const slots = slotsOf(spot, picks, which);
    const at = slots.find((slot) => !stored(slot) && draft[slot] === key);
    if (at) delete draft[at];
    else {
      const free = slots.find((slot) => !chosenFor(slot)) || (picks === 1 && !stored(slots[0]) ? slots[0] : "");
      if (free) draft[free] = key;
    }
    confirming = false;
    said = null;
    ctx.redraw();
  }

  async function submitBallot() {
    if (busy) return;
    const which = ALL_PRO[tab];
    const waiting = SPOTS.flatMap(([pos, picks]) => slotsOf(pos, picks, which)).filter((slot) => !stored(slot) && draft[slot]);
    busy = true;
    said = null;
    ctx.redraw();
    try {
      // One at a time: if one is refused, those already in stay in and the rest are still marked.
      for (const slot of waiting) await window.ACCOUNT.rpc("award_vote", { p_season: ctx.season, p_award: slot, p_nominee: draft[slot] });
      waiting.forEach((slot) => delete draft[slot]);
      said = { text: which ? "Your 2nd Team is in." : "Your 1st Team is in. Now pick your 2nd Team." };
      if (!which) { tab = "All Pro 2nd Team"; spot = "QB"; }
    } catch (error) {
      said = { text: error.message, bad: true };
    }
    confirming = false;
    await load();
    busy = false;
    ctx.redraw();
  }

  // Who the two ballots put on a team at a position. A 1st Team pick counts 2 and a 2nd Team pick 1; level players
  // go by 1st Team picks, then by points. The 2nd Team list holds everyone who was on either ballot.
  function madeTeam(pos, picks, which) {
    const first = slotsOf(pos, picks, 0), second = slotsOf(pos, picks, 1);
    const score = (n) => 2 * votesFor(first, n.key) + votesFor(second, n.key);
    return [...nomineesOf(second[0])].sort((a, b) => score(b) - score(a) || votesFor(first, b.key) - votesFor(first, a.key))
      .slice(which * picks, (which + 1) * picks)
      .map((n) => ({ n, score: score(n), firsts: votesFor(first, n.key), seconds: votesFor(second, n.key), slots: [...first, ...second] }));
  }

  // The two teams for the Awards page, each [position, player or null] in order. Empty until voting is over.
  function allProTeams(season) {
    const over = !!ctx && season === ctx.season && status("All Pro") === "done";
    return [0, 1].map((which) => SPOTS.flatMap(([pos, picks]) => {
      const made = over ? madeTeam(pos, picks, which).filter((m) => m.score > 0) : [];
      return Array.from({ length: picks }, (_, i) => [pos, made[i]?.n || null]);
    }));
  }

  // An All Pro tab: its ballot until voting is over, then the team the two ballots made.
  function allProCards(which) {
    const none = '<p class="avnone">There are no nominees yet. They appear as the season goes on.</p>';
    if (status("All Pro") === "done") {
      const voters = votersFor(SLOTS);
      const cards = SPOTS.flatMap(([pos, picks]) => madeTeam(pos, picks, which).map(({ n, score, firsts, seconds, slots }) => {
        const average = voters ? score / voters : 0;
        const tally = `<div class="avtotal"><b>${average.toFixed(2)}</b> average · ${firsts} 1st, ${seconds} 2nd` +
          `<span><i style="width:${Math.round(average * 50)}%"></i></span></div>`;
        return nomineeCard(slots[0], n, 0, slots, { tally });
      }));
      return cards.length ? `<div class="avgrid allpro">${cards.join("")}</div>` : none;
    }
    if (which && !(voter() && submitted(0))) {
      return '<p class="avnone">Submit your 1st Team first. Your 2nd Team choices appear here after that.<br>' +
        '<button type="button" class="avvote" data-av-tab="All Pro 1st Team">Go to the 1st Team</button></p>';
    }
    if (voter() !== drafter) { draft = {}; drafter = voter(); } // another account's picks are not this one's
    // One position at a time, picked with the small buttons. Each says how many to pick, or how many are picked.
    const buttons = SPOTS.map(([pos, picks, count, full]) => {
      const made = slotsOf(pos, picks, which).filter(chosenFor).length;
      const note = voter() ? `${made && made >= possible(pos, picks, count, which) ? "✓ " : ""}${made} of ${picks}` : `pick ${picks}`;
      return `<button type="button" data-av-pos="${pos}" aria-pressed="${pos === spot}" aria-label="${full}, ${note}"><b>${pos}</b><span>${note}</span></button>`;
    }).join("");
    const [pos, picks, count] = SPOTS.find(([p]) => p === spot);
    const slots = slotsOf(pos, picks, which);
    const pool = offered(pos, picks, count, which);
    const total = pool.reduce((sum, n) => sum + votesFor(slots, n.key), 0);
    const cards = pool.map((n) => nomineeCard(slots[0], n, total, slots,
      { button: pickButton(n, slots, picks, which), chosen: slots.some((slot) => chosenFor(slot) === n.key) }));
    return `<div class="avballotbar"><nav class="avposbar" aria-label="Position">${buttons}</nav>${submitBar(which)}</div>` +
      (pool.length ? `<div class="avgrid ballot" style="--n:${pool.length}">${cards.join("")}</div>` : none);
  }

  function render() {
    if (!given().length) return `<div class="votingpage"><div class="avpage">${banner()}<section class="avpanel"><p class="avnone">There are no awards to vote on.</p></section></div></div>`;
    if (!given().some(([award]) => award === tab)) tab = given()[0][0];
    const own = (window.GUEST || window.BRAND)?.criteriaWords?.(unitOf(tab));
    const about = own ? `Our league’s requirements: ${own}` : (AWARDS.find(([award]) => award === tab) || AWARDS[0])[1];
    const list = tab in ALL_PRO ? [] : nomineesOf(tab); // All Pro draws its own cards
    const total = list.reduce((n, x) => n + (remote?.counts?.[tab]?.[x.key] || 0), 0);
    const tabs = given().map(([award]) => `<button type="button" data-av-tab="${esc(award)}" aria-pressed="${award === tab}">${icon(TABS[award][1])}<span>${esc(TABS[award][0])}</span></button>`).join("");
    const cards = list.length ? list.map((n) => nomineeCard(tab, n, total)).join("")
      : '<p class="avnone">There are no nominees yet. They appear as the season goes on.</p>';
    if (!(tab in ALL_PRO)) slide = Math.min(slide, Math.max(0, list.length - 1));
    const message = said ? `<p class="notice${said.bad ? " bad" : ""}" role="status">${esc(said.text)}</p>` : "";
    const me = window.ACCOUNT?.signedIn?.() ? window.ACCOUNT.team() : "";
    const helper = status() === "open" && ctx.online && !missing
      ? (!window.ACCOUNT.signedIn() ? '<p class="note"><a href="#account">Sign in</a> to vote.</p>' : !me ? '<p class="note">Your account needs a team before it can vote.</p>' : "")
      : "";
    requestAnimationFrame(place);
    return `<div class="votingpage"><div class="avpage">${banner()}<nav class="avtabs" aria-label="Awards">${tabs}</nav>` +
      `<section class="avpanel"><header class="avhead"><img src="art/laurel.svg" alt=""><h2${tab.length > 16 ? ' class="long"' : ""}>${esc(tab.replace(/^All Pro\b/, "All-Pro"))}</h2><p class="avabout">${esc(about)}</p>${pill(tab)}</header>` +
      `${adminPanel()}${message}${tab in ALL_PRO ? allProCards(ALL_PRO[tab]) : `<div class="avgrid">${cards}</div>`}${helper}${ballots(tab)}</section></div></div>`;
  }

  // On narrow screens the tabs and cards scroll sideways: a redraw keeps the chosen ones in view.
  function place() {
    const tabs = document.querySelector(".avtabs");
    const pressed = tabs?.querySelector('[aria-pressed="true"]');
    if (pressed) tabs.scrollLeft = pressed.offsetLeft - (tabs.clientWidth - pressed.offsetWidth) / 2;
    const grid = document.querySelector(".avgrid:not(.allpro)");
    const card = grid?.children[slide];
    if (card) grid.scrollLeft = card.offsetLeft - (grid.clientWidth - card.offsetWidth) / 2;
  }

  function attach(helpers) {
    ctx = helpers;
    document.addEventListener("click", (event) => {
      const t = event.target;
      const tabButton = t.closest("button[data-av-tab]");
      if (tabButton) {
        tab = tabButton.dataset.avTab;
        slide = 0;
        ask = null;
        sure = ""; // a question asked about one award is not answered on another
        confirming = false;
        said = null;
        ctx.redraw();
        document.querySelector(`button[data-av-tab="${CSS.escape(tab)}"]`)?.focus({ preventScroll: true });
        return;
      }
      const posButton = t.closest("button[data-av-pos]");
      if (posButton) {
        spot = posButton.dataset.avPos;
        slide = 0;
        ask = null;
        confirming = false;
        said = null;
        ctx.redraw();
        document.querySelector(`button[data-av-pos="${spot}"]`)?.focus({ preventScroll: true });
        return;
      }
      const act = t.closest("button[data-av]");
      if (!act || !t.closest(".votingpage")) return;
      const what = act.dataset.av;
      if (what === "pick") mark(act.dataset.key);
      else if (what === "submit") { confirming = true; said = null; ctx.redraw(); }
      else if (what === "back") { confirming = false; ctx.redraw(); }
      else if (what === "send") submitBallot();
      else if (what === "ask") { ask = { award: act.dataset.award, key: act.dataset.key }; said = null; ctx.redraw(); }
      else if (what === "no") { ask = null; ctx.redraw(); }
      else if (what === "adminask") {
        const key = act.closest("tr")?.querySelector("select")?.value;
        if (key) { adminAsk = { award: act.dataset.award, voter: act.dataset.voter, key }; said = null; ctx.redraw(); }
      }
      else if (what === "adminno") { adminAsk = null; ctx.redraw(); }
      else if (what === "adminyes" && adminAsk) {
        const { award, voter, key } = adminAsk;
        send("award_vote_for", { p_season: ctx.season, p_award: award, p_nominee: key, p_voter: voter }, `Vote entered for ${voterName(voter)}.`);
      }
      else if (what === "yes" && ask) send("award_vote", { p_season: ctx.season, p_award: ask.award, p_nominee: ask.key }, "Your vote is in.");
      else if (what === "confirm") { sure = act.dataset.to; said = null; ctx.redraw(); }
      else if (what === "never") { sure = ""; ctx.redraw(); }
      else if (what === "set") {
        const to = act.dataset.to;
        const unit = unitOf(tab);
        // Opening voting for the first time keeps the nominees showing now.
        send("award_set_one", { p_season: ctx.season, p_award: unit, p_status: to, p_nominees: to === "open" && status() === "off" ? live(unit) : null },
          to === "open" ? `${unit} voting is open.` : to === "done" ? `${unit} voting is over. The totals are shown.` : `${unit} voting is off.`);
      }
    });
    // Remembers the card swiped to, so a redraw stays on it.
    document.addEventListener("scroll", (event) => {
      const grid = event.target;
      if (!grid.classList?.contains("avgrid") || grid.classList.contains("allpro") || grid.scrollWidth <= grid.clientWidth + 2) return;
      const middle = grid.scrollLeft + grid.clientWidth / 2;
      const away = [...grid.children].map((c) => Math.abs(c.offsetLeft + c.offsetWidth / 2 - middle));
      slide = away.indexOf(Math.min(...away));
    }, true);
    window.addEventListener("hashchange", () => { ask = null; adminAsk = null; confirming = false; sure = ""; said = null; if (location.hash.startsWith("#voting")) load(); });
    if (!ctx.online) return;
    setInterval(() => { if (document.visibilityState === "visible") load(); }, REFRESH);
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && Date.now() - checked > 30 * 1000) load(); });
  }

  // The winners of the awards whose voting is over, for the Awards page: every nominee level on the most votes.
  function winners(season) {
    if (!ctx || season !== ctx.season || !remote) return [];
    return AWARDS.map(([award]) => award).filter((award) => !(award in ALL_PRO) && status(award) === "done").flatMap((award) => {
      const list = nomineesOf(award);
      const most = Math.max(0, ...list.map((n) => votesFor([award], n.key)));
      return most ? list.filter((n) => votesFor([award], n.key) === most).map((nominee) => ({ award, nominee })) : [];
    });
  }

  /* Who an added league's requirements would pick right now, for the Branding page: [names], and null until the numbers are in.
     locked: voting has opened, so the nominees no longer change. */
  function preview(award, plan, made = "") {
    if (!ctx || (!everyPlayer().length && (made ? made === "player" : /MVP|All Pro|Winner/.test(award)))) return null;
    if (made) { // an award the admin made up: made is "player" or "team"
      if (made === "team") return ratedTeams(plan, { wins: 1 }).slice(0, NOMINEES).map(({ t }) => t.name);
      const rows = everyPlayer().filter((p) => p.total > 0).filter(allowed(plan, false));
      return ratedPlayers(rows, { ...plan, weights: plan.weights || { points: 1 } }).slice(0, NOMINEES).map((p) => p.name);
    }
    trial = { award, plan };
    try { return award === "All Pro" ? SPOTS.flatMap(([pos]) => allPro(pos, 1).map((n) => `${pos} ${n.name}`)) : MAKERS[award]().map((n) => n.name); } finally { trial = null; }
  }
  const locked = (award) => status(award) !== "off";

  window.AWARD_VOTING = { attach, render, load, allProTeams, winners, preview, locked };
})();
