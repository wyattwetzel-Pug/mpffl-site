/* ESPN (fantasy.espn.com). Only leagues whose commissioner has made them viewable to the public can be read. */
import { LeagueError, getJson, cached, MINUTE, FOREVER, round2, nflState, picture } from "./shared.js";

const API = "https://lm-api-reads.fantasy.espn.com/apis/v3/games/ffl/seasons";
// ESPN's numbers for lineup slots, in the order its team page lists them.
const SLOTS = [[0, "QB"], [1, "TQB"], [2, "RB"], [3, "RB/WR"], [4, "WR"], [5, "WR/TE"], [6, "TE"], [23, "FLEX"], [7, "SFLEX"], [8, "DT"], [9, "DE"],
  [11, "DL"], [24, "EDGE"], [10, "LB"], [12, "CB"], [13, "S"], [14, "DB"], [15, "IDP"], [16, "D/ST"], [17, "K"], [18, "P"], [19, "HC"], [20, "Bench"], [21, "IR"]];
const ORDER = new Map(SLOTS.map(([n, name], i) => [n, { name, i }]));
const POSITIONS = { 1: "QB", 2: "RB", 3: "WR", 4: "TE", 5: "K", 7: "P", 9: "DT", 10: "DE", 11: "LB", 12: "CB", 13: "S", 14: "HC", 16: "D/ST" };
const INJURIES = { QUESTIONABLE: "Questionable", DOUBTFUL: "Doubtful", OUT: "Out", INJURY_RESERVE: "IR", SUSPENSION: "Suspended" };
const PRIVATE = "This ESPN league is private. Its commissioner can open it up on ESPN: League Settings, then Basic Settings, then Make League Viewable to Public.";
const NO_LEAGUE = "ESPN has no football league with that number this season. Check it and try again.";

async function read(id, season, query) {
  try {
    return await getJson(`${API}/${season}/segments/0/leagues/${id}?${query}`, { missing: NO_LEAGUE });
  } catch (error) {
    if (error.status === 401 || error.status === 403) throw new LeagueError(PRIVATE);
    throw error;
  }
}
const season = async () => Number((await nflState()).season);

async function find(typed) {
  const text = typed.trim();
  const id = text.match(/leagueId=(\d+)/i)?.[1] || text.match(/^\d+$/)?.[0];
  if (!id) throw new LeagueError("Type the league number, or paste the league's link from ESPN.");
  const year = await season();
  const found = await read(id, year, "view=mSettings&view=mTeam");
  return [{ site: "espn", id, name: found.settings.name, logo: "", season: year, teams: found.teams.length }];
}

const details = (id, year) => cached(`espn-${id}-${year}`, MINUTE, () => read(id, year, ["mTeam", "mSettings", "mStatus", "mMatchupScore", "mScoreboard"].map((v) => `view=${v}`).join("&")));

async function load(id, { season: asked } = {}) {
  const year = asked || await season();
  const raw = await details(id, year);
  const { scheduleSettings: plan, rosterSettings } = raw.settings;
  const regularWeeks = plan.matchupPeriodCount;
  const divisions = plan.divisions?.length > 1 ? plan.divisions : [];
  const people = new Map((raw.members || []).map((m) => [m.id, m]));
  const last = Math.max(0, ...(raw.schedule || []).map((g) => g.matchupPeriodId), ...Object.keys(plan.matchupPeriods || {}).map(Number));
  const now = raw.status.currentMatchupPeriod || 1;
  const over = (g) => (g.winner || "UNDECIDED") !== "UNDECIDED";
  const final = (raw.schedule || []).filter((g) => g.away && g.matchupPeriodId === last);
  const finished = (final.length > 0 && final.every(over)) || now > last;

  const teams = raw.teams.map((t) => {
    const r = t.record?.overall || {};
    const owner = people.get(t.primaryOwner || t.owners?.[0]);
    return {
      id: String(t.id), name: (t.name || `${t.location || ""} ${t.nickname || ""}`).trim() || `Team ${t.id}`, owner: !owner ? "" : /^ESPNFAN\d+$/i.test(owner.displayName || "") ? owner.firstName || "" : owner.displayName || "",
      logo: picture(t.logo), division: divisions.find((d) => d.id === t.divisionId)?.name || "", w: r.wins || 0, l: r.losses || 0, t: r.ties || 0,
      pf: round2(r.pointsFor || 0), pa: round2(r.pointsAgainst || 0), seed: t.playoffSeed || 0, person: t.primaryOwner || t.owners?.[0] || "",
      url: `https://fantasy.espn.com/football/team?leagueId=${id}&teamId=${t.id}`,
    };
  });

  const games = (raw.schedule || []).map((g) => {
    const week = g.matchupPeriodId;
    const done = over(g) || week < now;
    const score = (side) => (!side ? null : done ? side.totalPoints : side.totalPointsLive ?? side.totalPoints ?? 0);
    const started = done || (week === now && Boolean(score(g.home) || score(g.away)));
    const proj = (side) => (!done && side?.totalProjectedPointsLive ? round2(side.totalProjectedPointsLive) : null);
    return {
      week, home: g.home ? String(g.home.teamId) : null, away: g.away ? String(g.away.teamId) : null,
      hs: started && g.home ? round2(score(g.home)) : null, as: started && g.away ? round2(score(g.away)) : null,
      state: done ? "done" : started ? "live" : "next", projHome: proj(g.home), projAway: proj(g.away),
      kind: week <= regularWeeks ? "regular" : g.playoffTierType === "WINNERS_BRACKET" ? "playoff" : "consolation",
      winner: g.winner === "HOME" ? String(g.home.teamId) : g.winner === "AWAY" ? String(g.away.teamId) : null,
    };
  }).filter((g) => g.home).sort((a, b) => a.week - b.week);

  const counts = rosterSettings?.lineupSlotCounts || {};
  const playoffTeams = plan.playoffTeamCount || 0;
  return {
    site: "espn", id, name: raw.settings.name, logo: "", season: year, url: `https://fantasy.espn.com/football/league?leagueId=${id}`,
    week: Math.min(now, last || now), finished, regularWeeks, playoffTeams, divisions: divisions.map((d) => d.name),
    slots: SLOTS.filter(([n, name]) => counts[n] && !["Bench", "IR"].includes(name)).map(([n, name]) => [name, counts[n]]),
    notes: [], teams, games, previous: { id, season: year - 1 }, rounds: Array.from({ length: Math.max(0, last - regularWeeks) }, (_, i) => [regularWeeks + 1 + i]), bracket: bracket(games, regularWeeks, playoffTeams, last), periods: plan.matchupPeriods || {},
  };
}

function bracket(games, regularWeeks, playoffTeams, last) {
  const found = games.filter((g) => g.kind === "playoff");
  if (!found.length) return [];
  const count = Math.max(last - regularWeeks, Math.ceil(Math.log2(Math.max(2, playoffTeams))));
  return Array.from({ length: count }, (_, i) => {
    const week = regularWeeks + 1 + i;
    const matches = found.filter((g) => g.week === week).map((g) => (g.away
      ? { sides: [{ team: g.home, score: g.hs }, { team: g.away, score: g.as }], winner: g.winner, bye: false }
      : { sides: [{ team: g.home, score: null }], winner: g.home, bye: true }));
    for (let n = matches.length; n < 2 ** (count - 1 - i); n++) matches.push({ sides: [null, null], winner: null, bye: false });
    return { weeks: [week], matches };
  });
}

/* ---------- lineups ---------- */

const codes = (year) => cached(`espn-nfl-${year}`, FOREVER, async () => Object.fromEntries(
  (await getJson(`${API}/${year}?view=proTeamSchedules_wl`)).settings.proTeams.map((t) => [t.id, t.abbrev.toUpperCase()])));

async function lineups(league, week) {
  const { season: year, id } = league;
  // A playoff round can last two weeks; its lineup is the one of the last week in it.
  const period = (league.periods[week] || [week]).slice(-1)[0];
  const old = week < league.week || league.finished;
  const [raw, nfl] = await Promise.all([
    cached(`espn-${id}-lineups-${period}-${old}`, old ? FOREVER : MINUTE, () => read(id, year, `view=mRoster&scoringPeriodId=${period}`)), codes(year)]);
  const started = old || league.games.some((g) => g.week === week && g.state !== "next");
  return Object.fromEntries(raw.teams.map((team) => [String(team.id), (team.roster?.entries || []).map((entry) => {
    const p = entry.playerPoolEntry.player;
    const points = (source) => {
      const found = (p.stats || []).find((s) => s.seasonId === year && s.scoringPeriodId === period && s.statSourceId === source && s.statSplitTypeId === 1);
      return found && Number.isFinite(found.appliedTotal) ? round2(found.appliedTotal) : null;
    };
    const slot = ORDER.get(entry.lineupSlotId) || { name: "Bench", i: 20 };
    const code = nfl[p.proTeamId] || "FA";
    const defense = p.defaultPositionId === 16;
    return {
      id: String(p.id), name: p.fullName, pos: POSITIONS[p.defaultPositionId] || "", nfl: code, slot: slot.name, at: slot.i, starter: !["Bench", "IR"].includes(slot.name),
      points: started ? points(0) : null, proj: points(1), injury: old ? "" : INJURIES[p.injuryStatus] || "",
      photo: defense ? `https://a.espncdn.com/i/teamlogos/nfl/500/${code.toLowerCase()}.png` : `https://a.espncdn.com/combiner/i?img=/i/headshots/nfl/players/full/${p.id}.png&w=96&h=70`,
    };
  }).sort((a, b) => a.at - b.at)]));
}

export default { id: "espn", name: "ESPN", find, load, lineups,
  ask: "ESPN league number or link", example: "The number after leagueId= in your league's web address. The league has to be public." };
