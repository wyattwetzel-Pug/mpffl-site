/* Sleeper (sleeper.com). Its leagues can be read by anyone who has the league number, with no password. */
import { LeagueError, getJson, cached, MINUTE, FOREVER, round2, nflState, picture } from "./shared.js";

export const API = "https://api.sleeper.app/v1";
export const DATA = "https://api.sleeper.com";
const SLOTS = { DEF: "D/ST", SUPER_FLEX: "SFLEX", REC_FLEX: "WR/TE", WRRB_FLEX: "RB/WR", WRRB_WRT: "FLEX", IDP_FLEX: "IDP" };
export const RESERVED = ["BN", "IR", "TAXI"];
export const POSITIONS = ["QB", "RB", "WR", "TE", "K", "DEF"];
export const label = (slot) => SLOTS[slot] || slot;
const avatar = (id) => (id ? `https://sleepercdn.com/avatars/thumbs/${encodeURIComponent(id)}` : "");
const NO_LEAGUE = "Sleeper has no league with that number. Check it and try again.";

/* Reads what someone typed: a league link, a league number, or a Sleeper username. Returns the leagues to choose from. */
async function find(typed) {
  const text = typed.trim();
  const number = text.match(/leagues?\/(\d{6,})/)?.[1] || text.match(/^\d{15,}$/)?.[0];
  if (number) {
    const found = await getJson(`${API}/league/${number}`, { missing: NO_LEAGUE });
    return [summary(checked(found))];
  }
  const name = text.replace(/^@/, "");
  if (!/^\w+$/.test(name)) throw new LeagueError("Type a Sleeper username, a league number, or paste the league's link.");
  const user = await getJson(`${API}/user/${encodeURIComponent(name)}`, { missing: "Sleeper has nobody with that username." });
  if (!user) throw new LeagueError("Sleeper has nobody with that username.");
  const { season } = await nflState();
  const leagues = await getJson(`${API}/user/${user.user_id}/leagues/nfl/${season}`);
  if (!leagues?.length) throw new LeagueError(`${user.display_name || name} is not in a Sleeper football league for ${season}.`);
  return leagues.map(summary);
}

function checked(found) {
  if (!found) throw new LeagueError(NO_LEAGUE);
  if (found.sport !== "nfl") throw new LeagueError("That is not a football league.");
  return found;
}
const summary = (l) => ({ site: "sleeper", id: l.league_id, name: l.name, logo: avatar(l.avatar), season: Number(l.season), teams: l.total_rosters });

// The last week whose scores are final, and the week being played.
export function weeksOf(league, state) {
  const now = Number(state.season);
  const season = Number(league.season);
  const end = lastWeek(league.settings);
  if (league.status === "complete" || season < now || (season === now && ["post", "off"].includes(state.season_type))) return { done: end, week: end };
  if (season > now || state.season_type === "pre" || ["pre_draft", "drafting"].includes(league.status)) return { done: 0, week: 1 };
  return { done: Math.min(end, state.week - 1), week: Math.min(end, Math.max(1, state.week)) };
}

// How many weeks each playoff round lasts: 0 one each, 1 two for the final only, 2 two each.
function roundWeeks(settings) {
  const start = settings.playoff_week_start;
  if (!start || !settings.playoff_teams) return [];
  const count = Math.ceil(Math.log2(settings.playoff_teams));
  let week = start;
  return Array.from({ length: count }, (_, i) => {
    const long = settings.playoff_round_type === 2 || (settings.playoff_round_type === 1 && i === count - 1);
    const weeks = long ? [week, week + 1] : [week];
    week += weeks.length;
    return weeks;
  });
}
export const lastWeek = (settings) => roundWeeks(settings).flat().pop() || settings.last_scored_leg || 17;

export const matchups = (id, week, final) => cached(`sleeper-${id}-${week}-${final}`, final ? FOREVER : MINUTE, () => getJson(`${API}/league/${id}/matchups/${week}`));
export const details = (id) => cached(`sleeper-${id}`, MINUTE, async () => {
  const [league, rosters, users, state] = await Promise.all([
    getJson(`${API}/league/${id}`, { missing: NO_LEAGUE }), getJson(`${API}/league/${id}/rosters`), getJson(`${API}/league/${id}/users`), nflState()]);
  return { league: checked(league), rosters: rosters || [], users: users || [], state };
});

async function load(id) {
  const { league, rosters, users, state } = await details(id);
  const s = league.settings;
  const { done, week } = weeksOf(league, state);
  const rounds = roundWeeks(s);
  const regularWeeks = rounds.length ? s.playoff_week_start - 1 : lastWeek(s);
  // Always from week 1: a league's "start week" can be later than its first game. A week with no games is empty.
  const weeks = Array.from({ length: lastWeek(s) }, (_, i) => i + 1);
  const [played, drawn] = await Promise.all([
    Promise.all(weeks.map((w) => matchups(id, w, w <= done))),
    rounds.length ? getJson(`${API}/league/${id}/winners_bracket`).catch(() => []) : [],
  ]);

  const people = new Map(users.map((u) => [u.user_id, u]));
  const divisions = Array.from({ length: s.divisions || 0 }, (_, i) => league.metadata?.[`division_${i + 1}`] || `Division ${i + 1}`);
  const teams = rosters.map((r) => {
    const owner = people.get(r.owner_id);
    const n = r.settings || {};
    return {
      id: String(r.roster_id), name: owner?.metadata?.team_name?.trim() || owner?.display_name || `Team ${r.roster_id}`,
      owner: owner?.display_name || "No owner", logo: picture(owner?.metadata?.avatar) || avatar(owner?.avatar),
      division: divisions[(n.division || 0) - 1] || "", w: n.wins || 0, l: n.losses || 0, t: n.ties || 0,
      pf: round2((n.fpts || 0) + (n.fpts_decimal || 0) / 100), pa: round2((n.fpts_against || 0) + (n.fpts_against_decimal || 0) / 100),
      seed: 0, person: r.owner_id || "", url: `https://sleeper.com/roster/${id}/${r.roster_id}`,
    };
  });

  const scored = new Map();
  weeks.forEach((w, i) => { for (const m of played[i] || []) scored.set(`${w}|${m.roster_id}`, m.custom_points ?? m.points ?? 0); });
  const known = fillDraw(drawn || [], rounds, scored, done);
  const title = titleGames(known);
  const pairs = new Set(title.filter((m) => m.t1 && m.t2).flatMap((m) => (rounds[m.r - 1] || []).map((w) => `${w}|${[m.t1, m.t2].sort((a, b) => a - b).join("-")}`)));
  const games = [];
  weeks.forEach((w, i) => {
    const sides = new Map();
    for (const m of played[i] || []) {
      const points = m.custom_points ?? m.points ?? 0;
      if (m.matchup_id) sides.set(m.matchup_id, [...(sides.get(m.matchup_id) || []), { id: m.roster_id, points }]);
    }
    const started = w <= done || (w === week && (played[i] || []).some((m) => m.points > 0));
    // A playoff game Sleeper has not put on the week's schedule yet, once both of its teams are known.
    const paired = new Set([...sides.values()].filter((s) => s.length > 1).flat().map((s) => s.id));
    const missing = known.filter((m) => m.t1 && m.t2 && rounds[m.r - 1]?.includes(w) && !paired.has(m.t1) && !paired.has(m.t2))
      .map((m) => [m.t1, m.t2].map((t) => ({ id: t, points: scored.get(`${w}|${t}`) ?? 0 })));
    for (const [a, b] of [...sides.values(), ...missing]) {
      if (!b) continue;
      const pair = `${w}|${[a.id, b.id].sort((x, y) => x - y).join("-")}`;
      games.push({ week: w, home: String(a.id), away: String(b.id), hs: started ? round2(a.points) : null, as: started ? round2(b.points) : null,
        state: w <= done ? "done" : started ? "live" : "next", kind: w <= regularWeeks ? "regular" : pairs.has(pair) ? "playoff" : "consolation" });
    }
  });

  return {
    site: "sleeper", id, name: league.name, logo: avatar(league.avatar), season: Number(league.season), url: `https://sleeper.com/leagues/${id}`,
    week, finished: done >= lastWeek(s), regularWeeks, playoffTeams: rounds.length ? s.playoff_teams : 0, divisions,
    slots: count((league.roster_positions || []).filter((p) => !RESERVED.includes(p)).map(label)),
    notes: s.league_average_match ? ["Every team also plays the league's middle score each week, so records count two results a week."] : [],
    teams, games, previous: Number(league.previous_league_id) ? { id: league.previous_league_id } : null, rounds, bracket: bracket(title, rounds, scored, done),
  };
}

/* The playoff games as Sleeper has them, with the teams it has not filled in yet. Sleeper can take a day or more after a round
   is over to say who won (longest in best ball leagues), so until then the winner is whoever scored more. A tie is left to Sleeper. */
export function fillDraw(drawn, rounds, scored, done) {
  const byNumber = new Map(drawn.map((m) => [m.m, { ...m }]));
  const list = [...byNumber.values()].sort((a, b) => a.r - b.r);
  const ended = (m) => { // [winner, loser], or nothing while that is not known
    if (m?.w && m.l) return [m.w, m.l];
    const weeks = rounds[m?.r - 1];
    if (!m?.t1 || !m.t2 || !weeks || weeks[weeks.length - 1] > done) return [];
    const [a, b] = [m.t1, m.t2].map((t) => round2(weeks.reduce((sum, w) => sum + (scored.get(`${w}|${t}`) || 0), 0)));
    return a === b ? [] : a > b ? [m.t1, m.t2] : [m.t2, m.t1];
  };
  for (const m of list) {
    for (const side of ["t1", "t2"]) {
      const from = m[`${side}_from`];
      if (!m[side] && from) m[side] = (from.w ? ended(byNumber.get(from.w))[0] : ended(byNumber.get(from.l))[1]) ?? null;
    }
  }
  return list;
}

/* The games that lead to the title. "p" is the place a game decides (1 is the title); the others say where their teams come from.
   A game for teams that already lost is left out, and so is any game its teams go on to. */
export function titleGames(drawn) {
  const byNumber = new Map(drawn.map((m) => [m.m, m]));
  const inside = (m) => (m.p === undefined || m.p === null || m.p === 1) && [m.t1_from, m.t2_from].every((from) =>
    !from || (!from.l && (!byNumber.has(from.w) || inside(byNumber.get(from.w)))));
  return drawn.filter(inside);
}

const count = (labels) => [...labels.reduce((map, l) => map.set(l, (map.get(l) || 0) + 1), new Map())];

function bracket(title, rounds, scored, done) {
  if (!title.some((m) => m.t1 || m.t2)) return [];
  const total = (team, weeks) => {
    const found = weeks.filter((w) => scored.has(`${w}|${team}`) && scored.get(`${w}|${team}`) > 0);
    return found.length ? round2(found.reduce((sum, w) => sum + scored.get(`${w}|${team}`), 0)) : null;
  };
  const seen = new Set();
  return rounds.map((weeks, i) => {
    const matches = title.filter((m) => m.r === i + 1).map((m) => {
      const side = (team) => (team ? { team: String(team), score: m.t1 && m.t2 ? total(team, weeks) : null } : null);
      return { sides: [side(m.t1), side(m.t2)], winner: m.w && done >= weeks[weeks.length - 1] ? String(m.w) : null, bye: false };
    });
    matches.flatMap((m) => m.sides).forEach((x) => x && seen.add(`${i}|${x.team}`));
    // A team that waits for the second round sat out the first.
    if (i === 0) {
      const waiting = title.filter((m) => m.r === 2).flatMap((m) => [m.t1_from ? null : m.t1, m.t2_from ? null : m.t2]).filter(Boolean);
      matches.push(...waiting.filter((t) => !seen.has(`0|${t}`)).map((t) => ({ sides: [{ team: String(t), score: null }], winner: String(t), bye: true })));
    }
    return { weeks, matches };
  });
}

/* ---------- lineups ---------- */

export const projections = (season, week) => cached(`sleeper-proj-${season}-${week}`, 15 * MINUTE, async () => {
  const list = await getJson(`${DATA}/projections/nfl/${season}/${week}?season_type=regular&${POSITIONS.map((p) => `position[]=${p}`).join("&")}`);
  return new Map(list.map((row) => [String(row.player_id), row]));
});
export const person = (id) => cached(`sleeper-player-${id}`, FOREVER, () => getJson(`${DATA}/players/nfl/${encodeURIComponent(id)}`));

async function lineups(league, week) {
  const { league: raw, rosters, state } = await details(league.id);
  const { done } = weeksOf(raw, state);
  const [sides, list] = await Promise.all([matchups(league.id, week, week <= done), projections(league.season, week).catch(() => new Map())]);
  const now = week === league.week && !league.finished;
  const roster = new Map(rosters.map((r) => [r.roster_id, r]));
  const slots = (raw.roster_positions || []).filter((p) => !RESERVED.includes(p));
  const all = new Map((sides || []).map((m) => [m.roster_id, m]));
  // A league that has not begun, or a week with no games, still has rosters.
  for (const r of rosters) if (!all.has(r.roster_id)) all.set(r.roster_id, { roster_id: r.roster_id, players: r.players, starters: r.starters });

  // The projections name nearly everyone; the few they leave out are looked up one at a time.
  const wanted = [...new Set([...all.values()].flatMap((m) => m.players || []))];
  const missing = wanted.filter((id) => !list.has(id) && !/^[A-Z]+$/.test(id));
  const found = new Map();
  for (let i = 0; i < missing.length; i += 12) {
    await Promise.all(missing.slice(i, i + 12).map(async (id) => { try { found.set(id, await person(id)); } catch { /* shown by number */ } }));
  }

  const points = (row) => (row?.stats && raw.scoring_settings
    ? round2(Object.entries(row.stats).reduce((sum, [key, n]) => sum + n * (raw.scoring_settings[key] || 0), 0)) : null);
  const show = (id, slot, starter, m) => {
    if (!id || id === "0") return { id: "", name: "Empty", pos: "", nfl: "", slot, starter, points: null, proj: null, injury: "", photo: "" };
    const row = list.get(id);
    const p = row?.player || found.get(id);
    const defense = /^[A-Z]+$/.test(id);
    const scores = m.players_points?.[id];
    return {
      id, name: defense ? `${id} D/ST` : p ? `${p.first_name} ${p.last_name}` : `Player ${id}`, pos: label(p?.position || (defense ? "DEF" : "")),
      nfl: defense ? id : row?.team || p?.team || "FA", slot, starter, points: week <= done || scores ? scores ?? null : null, proj: points(row),
      injury: now ? p?.injury_status || "" : "", photo: defense ? `https://sleepercdn.com/images/team_logos/nfl/${id.toLowerCase()}.png` : `https://sleepercdn.com/content/nfl/players/thumb/${id}.jpg`,
    };
  };
  return Object.fromEntries([...all].map(([team, m]) => {
    const starters = m.starters || [];
    const held = roster.get(team) || {};
    const spot = (id) => (now && held.reserve?.includes(id) ? "IR" : now && held.taxi?.includes(id) ? "Taxi" : "Bench");
    const bench = (m.players || []).filter((id) => !starters.includes(id));
    return [String(team), [...starters.map((id, i) => show(id, label(slots[i] || "FLEX"), true, m)),
      ...bench.map((id) => show(id, spot(id), false, m)).sort((a, b) => ["Bench", "Taxi", "IR"].indexOf(a.slot) - ["Bench", "Taxi", "IR"].indexOf(b.slot))]];
  }));
}

export default { id: "sleeper", name: "Sleeper", find, load, lineups,
  ask: "Sleeper username, league number or link", example: "Your username is the easiest: it lists all your leagues." };
