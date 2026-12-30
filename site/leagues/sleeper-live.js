/* The live numbers MPFFL's pages read from ESPN (site/espn-live.js), worked out from Sleeper for a Sleeper league: the same
   questions, with answers in the same shape. */
import { getJson, cached, MINUTE, FOREVER, round2 } from "./connectors/shared.js";
import { API, DATA, POSITIONS, RESERVED, details, matchups, projections, label, weeksOf } from "./connectors/sleeper.js";
import { cleanPlayer, idOf, schedules } from "./world.js";

const INJURY = { Questionable: "Q", Doubtful: "D", Out: "O", IR: "IR", PUP: "PUP", Sus: "SSPD", NA: "NA" };
const LISTED = ["QB", "RB", "WR", "TE", "K"];
const query = POSITIONS.map((p) => `position[]=${p}`).join("&");
const NFL = { WSH: "WAS", JAC: "JAX", LA: "LAR" };

// Which positions each starting spot takes. A spot not listed takes only its own position.
const FITS = { FLEX: ["RB", "WR", "TE"], SFLEX: ["QB", "RB", "WR", "TE"], "WR/TE": ["WR", "TE"], "RB/WR": ["RB", "WR"], IDP: ["DL", "LB", "DB"] };

/* Fills the empty spots of a best ball lineup with the players worth the most. "set" has a player number or nothing for each spot,
   and whoever is already in one keeps it. Best players go first; one who finds no spot free may move an earlier one to another spot. */
export function fillBest(slots, set, players) {
  const chosen = slots.map((_, i) => set[i] || null);
  const open = slots.map((_, i) => i).filter((i) => !chosen[i]);
  const byId = new Map(players.map((p) => [p.id, p]));
  const place = (p, tried) => open.some((i) => {
    if (tried.has(i) || !(FITS[slots[i]] || [slots[i]]).includes(p.pos)) return false;
    tried.add(i);
    if (chosen[i] && !place(byId.get(chosen[i]), tried)) return false;
    chosen[i] = p.id;
    return true;
  });
  for (const p of players.filter((x) => !set.includes(x.id)).sort((a, b) => b.worth - a.worth)) place(p, new Set());
  return chosen;
}

export function make({ site, id, names }) {
  let scoring = {};
  const points = (row) => (row?.stats ? round2(Object.entries(row.stats).reduce((sum, [key, n]) => sum + n * (scoring[key] || 0), 0)) : null);
  const stats = (year, week = "") => cached(`sleeper-stats-${year}-${week}`, week ? 2 * MINUTE : 15 * MINUTE, async () =>
    new Map((await getJson(`${DATA}/stats/nfl/${year}${week ? `/${week}` : ""}?season_type=regular&${query}`)).map((r) => [String(r.player_id), r])));
  const ahead = (year) => cached(`sleeper-ahead-${year}`, FOREVER, async () =>
    new Map((await getJson(`${DATA}/projections/nfl/${year}?season_type=regular&${query}`)).map((r) => [String(r.player_id), r])));

  // Who anyone is: this week's projections, then the season's stats, name nearly every player.
  const defense = (pid) => /^[A-Z]+$/.test(pid);
  const who = (pid, ...lists) => {
    const row = lists.map((l) => l?.get(pid)).find((r) => r?.player);
    const p = row?.player;
    if (defense(pid)) return { name: `${pid} D/ST`, pos: "D/ST", nfl: pid, sleeper: "", injury: "" };
    return { name: p ? cleanPlayer(`${p.first_name} ${p.last_name}`) : `Player ${pid}`, pos: label(p?.position || ""), nfl: row?.team || p?.team || "FA", sleeper: pid, injury: INJURY[p?.injury_status] || "" };
  };

  // This week's NFL games for each team: kickoff, opponent and the live score.
  const nflWeek = (year, week) => cached(`nfl-games-${year}-${week}`, MINUTE, async () => {
    const board = await getJson(`https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard?dates=${year}&seasontype=2&week=${week}`);
    const games = {};
    for (const event of board.events || []) {
      const status = event.status;
      const state = status.type.state;
      const left = state === "pre" ? 60 : state === "in" ? round2(Math.max(0, 4 - (status.period ?? 4)) * 15 + (status.clock || 0) / 60) : 0;
      const sides = event.competitions[0].competitors.map((c) => ({ code: NFL[c.team.abbreviation] || c.team.abbreviation, home: c.homeAway === "home", score: state === "pre" ? null : Number(c.score || 0) }));
      sides.forEach((me, i) => {
        const them = sides[1 - i];
        games[me.code] = { opp: (me.home ? "" : "@") + them.code, start: Date.parse(event.date), state, detail: status.type.shortDetail || "", us: me.score, them: them.score, left };
      });
    }
    return games;
  });

  async function build(wantFree, previous) {
    const [league, { league: raw, rosters, state }] = await Promise.all([site.load(id), details(id)]);
    scoring = raw.scoring_settings || {};
    const { done } = weeksOf(raw, state);
    const { week, season } = league;
    const none = () => new Map();
    const [all, proj, total, now, last, games] = await Promise.all([matchups(id, week, week <= done), projections(season, week).catch(none), stats(season).catch(none),
      stats(season, week).catch(none), week > 1 ? stats(season, week - 1).catch(none) : none(), nflWeek(season, week).catch(() => ({}))]);
    const slots = (raw.roster_positions || []).filter((p) => !RESERVED.includes(p));
    const count = [...slots.map(label), ...(raw.roster_positions || []).filter((p) => p === "BN").map(() => "Bench"), ...Array(raw.settings.reserve_slots || 0).fill("IR")]
      .reduce((map, l) => map.set(l, (map.get(l) || 0) + 1), new Map());
    const places = {}; // position -> everyone's season points, for the ranks
    for (const [, row] of total) (places[label(row.player?.position || "")] ||= []).push(points(row) || 0);

    const player = (pid, slot, scores) => {
      const p = who(pid, proj, total);
      const season = total.get(pid);
      const sum = points(season);
      return { id: pid, ...p, slot, proj: points(proj.get(pid)) ?? 0, points: scores?.[pid] ?? points(now.get(pid)), last: points(last.get(pid)), total: sum, average: sum !== null && season.stats.gp ? round2(sum / season.stats.gp) : null,
        rank: sum > 0 ? 1 + (places[p.pos] || []).filter((n) => n > sum).length : null, started: null, rostered: null, change: null, against: null, ...(games[p.nfl] ? { game: games[p.nfl] } : {}) };
    };
    const byRoster = new Map((all || []).map((m) => [m.roster_id, m]));
    const when = schedules(league);
    const bestBall = Boolean(raw.settings.best_ball);
    // What a player is expected to finish the week with: real points once their game is over, and part of each during it.
    const worth = (p) => (p.game?.state === "post" || week <= done ? p.points || 0 : p.game?.state === "in" ? (p.points || 0) + (p.proj || 0) * (p.game.left / 60) : p.proj || 0);
    const order = new Map(league.teams.map((t) => [t.id, t.seed]));
    const teams = {};
    for (const r of rosters) {
      const m = byRoster.get(r.roster_id) || { players: r.players, starters: r.starters };
      const live = week > done;
      let starters = m.starters || [];
      // Sleeper gives a best ball team no starters for the week until later. Until then: the lineup set on Sleeper, with the best projections in its empty spots.
      if (bestBall && live) {
        const held = m.players || r.players || [];
        const set = [starters, r.starters || []].find((list) => list.some((p) => p && p !== "0")) || [];
        const away = [...(r.reserve || []), ...(r.taxi || [])];
        starters = fillBest(slots.map(label), slots.map((_, i) => (held.includes(set[i]) ? set[i] : null)),
          held.filter((p) => !away.includes(p)).map((p) => { const x = player(p, "", m.players_points); return { id: p, pos: x.pos, worth: worth(x) }; }));
      }
      const rest = (m.players || []).filter((p) => !starters.includes(p));
      const spot = (p) => (live && r.reserve?.includes(p) ? "IR" : "Bench");
      const t = league.teams.find((x) => x.id === String(r.roster_id));
      teams[idOf(r.roster_id)] = {
        name: names[idOf(r.roster_id)], record: [t.w, t.l, t.t], seed: order.get(t.id) || 0, url: t.url, schedule: when[idOf(r.roster_id)],
        players: [...starters.map((p, i) => (p && p !== "0" ? player(p, label(slots[i] || "FLEX"), m.players_points) : null)).filter(Boolean),
          ...rest.map((p) => player(p, spot(p), m.players_points)).sort((a, b) => (a.slot === "IR") - (b.slot === "IR") || b.proj - a.proj)],
      };
    }

    const expected = (tid) => teams[idOf(tid)].players.filter((p) => !["Bench", "IR"].includes(p.slot))
      .reduce((n, p) => n + worth(p), 0);
    const list = league.games.filter((g) => g.week === week && g.home && g.away).map((g) => {
      const over = g.state === "done";
      const [a, b] = [expected(g.home), expected(g.away)];
      const chance = 1 / (1 + Math.exp(-(a - b) / 15)); // from how far apart the two are expected to finish
      const side = (tid, score, proj, win) => ({ team: idOf(tid), score: score ?? 0, proj, win: over ? null : win });
      return { sides: [side(g.home, g.hs, a, chance), side(g.away, g.as, b, 1 - chance)], decided: over };
    });

    let free = previous?.week === week ? previous.free : null;
    if (wantFree) {
      const taken = new Set(rosters.flatMap((r) => r.players || []));
      free = [...new Set([...proj.keys(), ...total.keys()])].filter((p) => !taken.has(p) && !defense(p)).map((pid) => player(pid, "", null))
        .filter((p) => LISTED.includes(p.pos) && (p.proj > 0 || p.total > 0) && p.nfl !== "FA").sort((a, b) => b.proj - a.proj || (b.total || 0) - (a.total || 0)).slice(0, 600).map((p) => ({ ...p, waivers: false }));
    }
    return { updated: new Date().toISOString().replace(/\.\d+Z$/, "Z"), season, week, bestBall, slots: [...count], teams, matchups: list, rankings: {}, free };
  }

  let kept = null;
  let reading = null;
  async function latest(previous, { free = false } = {}) {
    if (kept && Date.now() - kept.at < 2 * MINUTE - 5000 && (!free || kept.data.free)) return kept.data;
    reading ||= build(free, kept?.data || previous).then((data) => { kept = { at: Date.now(), data }; return data; })
      .catch((problem) => { console.warn("Could not read Sleeper:", problem.message); if (kept) return { ...kept.data, stale: true }; throw problem; })
      .finally(() => { reading = null; });
    return reading;
  }

  async function transactions() {
    const { league: raw, state } = await details(id);
    const { week } = weeksOf(raw, state);
    const total = await stats(Number(raw.season)).catch(() => new Map());
    const proj = await projections(Number(raw.season), week).catch(() => new Map());
    const lists = await Promise.all(Array.from({ length: week }, (_, i) => cached(`sleeper-${id}-moves-${i + 1}`, i + 1 < week ? 60 * MINUTE : 2 * MINUTE, () => getJson(`${API}/league/${id}/transactions/${i + 1}`))));
    const entries = lists.flatMap((l, i) => (l || []).filter((t) => t.status === "complete").map((t) => {
      const sides = (t.roster_ids || []).map((r) => {
        const got = Object.entries(t.adds || {}).filter(([, to]) => to === r).map(([p]) => who(p, proj, total));
        const dropped = t.type === "trade" ? [] : Object.entries(t.drops || {}).filter(([, from]) => from === r).map(([p]) => who(p, proj, total));
        for (const p of t.draft_picks || []) if (p.owner_id === r) got.push({ name: `${p.season} round ${p.round} pick`, pos: "", nfl: "" });
        return { team: idOf(r), got, dropped };
      });
      const kind = t.type === "trade" ? "trade" : t.type === "waiver" ? "waiver" : t.adds ? "free" : "drop";
      return { id: t.transaction_id, at: t.status_updated || t.created, week: i + 1, kind, sides };
    })).filter((e) => e.sides.some((s) => s.got.length || s.dropped.length)).sort((a, b) => b.at - a.at);
    return { updated: new Date().toISOString().replace(/\.\d+Z$/, "Z"), season: Number(raw.season), entries, missingTrades: 0 };
  }

  async function weekly(week) {
    const { league: raw } = await details(id);
    const found = {};
    const list = await stats(Number(raw.season), week);
    const taken = await matchups(id, week, false);
    for (const m of taken || []) for (const [pid, n] of Object.entries(m.players_points || {})) found[who(pid, list).name] = n;
    return found;
  }

  /* A week that is over, in the shape of latest(): both lineups of every game as they were. "nfl" is the NFL week they come from
     (the last one of a long playoff round). */
  const past = (week, nfl = week) => cached(`sleeper-past-${id}-${week}`, 10 * MINUTE, async () => {
    const [league, { league: raw }] = await Promise.all([site.load(id), details(id)]);
    scoring = raw.scoring_settings || {};
    const none = () => new Map();
    const [all, proj, total, now, games] = await Promise.all([matchups(id, nfl, true), projections(league.season, nfl).catch(none),
      stats(league.season).catch(none), stats(league.season, nfl).catch(none), nflWeek(league.season, nfl)]);
    const slots = (raw.roster_positions || []).filter((p) => !RESERVED.includes(p)).map(label);
    const teams = {};
    for (const m of all || []) {
      const player = (pid, slot) => {
        const p = who(pid, now, proj, total);
        return { id: pid, ...p, injury: "", slot, proj: points(proj.get(pid)), points: m.players_points?.[pid] ?? points(now.get(pid)), ...(games[p.nfl] ? { game: games[p.nfl] } : {}) };
      };
      const starters = m.starters || [];
      teams[idOf(m.roster_id)] = { players: [...starters.map((p, i) => (p && p !== "0" ? player(p, slots[i] || "FLEX") : null)).filter(Boolean),
        ...(m.players || []).filter((p) => !starters.includes(p)).map((p) => player(p, "Bench")).sort((a, b) => (b.points || 0) - (a.points || 0))] };
    }
    const list = league.games.filter((g) => g.week === nfl && g.state === "done" && g.home && g.away)
      .map((g) => ({ decided: true, sides: [[g.home, g.hs], [g.away, g.as]].map(([t, score]) => ({ team: idOf(t), score: score ?? 0 })) }));
    const count = slots.reduce((map, l) => map.set(l, (map.get(l) || 0) + 1), new Map());
    return { season: league.season, week: nfl, slots: [...count, ["Bench", 0]], teams, matchups: list };
  });

  async function player(name, pos, week) {
    const { league: raw, state } = await details(id);
    const year = Number(raw.season);
    const total = await stats(year);
    const found = [...total].find(([pid, r]) => label(r.player?.position || "") === pos && who(pid, total).name === name);
    if (!found) return null;
    const { done } = weeksOf(raw, state);
    const weeks = {};
    await Promise.all(Array.from({ length: Math.min(18, done + 1) }, (_, i) => i + 1).map(async (w) => {
      const r = (await stats(year, w).catch(() => null))?.get(found[0]);
      if (r?.stats?.gp) weeks[w] = points(r);
    }));
    const sum = points(found[1]);
    return { weeks, total: sum, rank: 1 + [...total.values()].filter((r) => label(r.player?.position || "") === pos && points(r) > sum).length, projected: week ? points((await projections(year, week).catch(() => null))?.get(found[0])) : null };
  }

  const LINE = { games: "gp", passAtt: "pass_att", passComp: "pass_cmp", passYards: "pass_yd", passTds: "pass_td", interceptions: "pass_int", carries: "rush_att", rushYards: "rush_yd", rushTds: "rush_td",
    recYards: "rec_yd", recTds: "rec_td", receptions: "rec", targets: "rec_tgt", fg50: "fgm_50p", fgMade: "fgm", fgAtt: "fga", xpMade: "xpm" };
  async function statlines(ids) {
    const { league: raw } = await details(id);
    const year = Number(raw.season);
    const [now, last, next] = await Promise.all([stats(year), stats(year - 1), ahead(year)].map((p) => p.catch(() => new Map())));
    const line = (r) => (r?.stats ? { points: points(r), ...Object.fromEntries(Object.entries(LINE).map(([k, key]) => [k, Math.round(r.stats[key] || 0)])) } : null);
    return Object.fromEntries(ids.map((pid) => [pid, { now: line(now.get(String(pid))), last: line(last.get(String(pid))), ahead: line(next.get(String(pid))) }]));
  }

  // Every player's points for each team, week by week, for the Hall of Fame figures. One season of one league.
  async function rosterWeeks(leagueId, year) {
    const { league: raw, state } = await details(leagueId);
    const { done } = weeksOf(raw, state);
    const total = await stats(year).catch(() => new Map());
    const weeks = await Promise.all(Array.from({ length: done }, (_, i) => matchups(leagueId, i + 1, true).catch(() => [])));
    return weeks.map((list) => Object.fromEntries((list || []).map((m) => [String(m.roster_id), (m.players || []).map((pid) => {
      const p = who(pid, total);
      return { name: p.name, pos: p.pos, points: m.players_points?.[pid] ?? 0, starter: (m.starters || []).includes(pid) };
    })])));
  }

  return { latest, transactions, weekly, past, player, statlines, rosterWeeks, stats, points, season: 0 };
}
