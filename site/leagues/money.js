/* Contracts and salaries in an added league. Sleeper and ESPN don't keep them, so the admin turns them on or off, sets the
   numbers and types in each player's contract on Branding > Settings. Kept in the league's saved "shows": "money" is the choices
   and "contracts" is { player: { name, pos, nfl, sleeper, salary, through, team } }. */
import * as look from "./look.js";
import { clean, cleanPlayer, idOf } from "./world.js";

// The parts that can be turned off on their own: [name, what it does].
export const PARTS = {
  cuts: ["Cut players still count", "Someone dropped before the contract ends stays on the team's cap."],
  holdovers: ["Holdovers", "Shows what it costs to keep a player whose contract is ending."],
  toppers: ["Toppers", "A team can take back its own player at the auction for $1 more than the winning bid."],
  tokens: ["Keeper Tokens", "Shows what it costs to keep a player on a 1-year deal."],
  picks: ["Rookie draft picks", "Shows the rookie picks each team holds."],
  fab: ["Free agent money", "Shows each team's budget for picking up players."],
};
export const POSITIONS = ["QB", "RB", "WR", "TE", "K"];
// The dollar amounts: [name, what a league starts with, the least, the most].
export const NUMBERS = {
  cap: ["Salary cap for each team ($)", 500, 1, 1000000], years: ["Longest contract (seasons)", 3, 1, 10], raise: ["Holdover: added to the old salary ($)", 25, 0, 100000],
  tokenRaise: ["Keeper Token: added to the old salary ($)", 20, 0, 100000], fabAmount: ["Free agent money for each team ($)", 0, 0, 1000000],
};
const LEAST = { QB: 60, RB: 50, WR: 40, TE: 30, K: 15 };
const whole = (v, usual, low, high) => { const n = v === "" || v === null || v === undefined ? NaN : Math.round(Number(v)); return n >= low && n <= high ? n : usual; };

const object = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : {});
export function money() {
  const saved = object(look.get("shows").money);
  return {
    on: saved.on !== false, ...Object.fromEntries(Object.keys(PARTS).map((k) => [k, saved[k] !== false])),
    ...Object.fromEntries(Object.entries(NUMBERS).map(([k, [, usual, low, high]]) => [k, whole(saved[k], usual, low, high)])),
    minimums: Object.fromEntries(POSITIONS.map((p) => [p, whole(object(saved.minimums)[p], LEAST[p], 0, 100000)])),
  };
}

const plain = (name) => name.toLowerCase().replace(/[^a-z ]/g, "").replace(/\s+(jr|sr|ii|iii|iv|v)$/, "").replace(/ /g, "");
export const keyOf = (p) => (p.sleeper ? `s${p.sleeper}` : `${plain(p.name)}|${p.pos}`);
export const same = (a, b) => (a.sleeper && b.sleeper ? a.sleeper === b.sleeper : a.pos === b.pos && plain(a.name) === plain(b.name));
// Every contract that still runs this season.
export function contracts(season) {
  return Object.values(object(look.get("shows").contracts)).filter((c) => c && typeof c === "object" && c.name && Number(c.through) >= season).map((c) => ({
    name: cleanPlayer(c.name), pos: clean(c.pos, 5), nfl: clean(c.nfl, 4), sleeper: /^\d{1,9}$/.test(c.sleeper) ? String(c.sleeper) : "",
    salary: whole(c.salary, 0, 0, 1000000), through: whole(c.through, season, season, season + 30), team: String(c.team ?? ""),
  }));
}
/* Where each contract is now. A contract follows its player to whichever team has him on the league's own site. One nobody has any
   more was cut, and stays with the team that signed him. With no rosters to look at, everyone is where they were signed.
   teams: the live teams, { id: { players } }. */
export function placed(season, teams) {
  const full = Object.entries(teams || {}).filter(([, t]) => t.players?.length);
  return contracts(season).map((c) => {
    const holder = full.find(([, t]) => t.players.some((p) => same(p, c)));
    const now = holder?.[1].players.find((p) => same(p, c));
    return { ...c, nfl: now?.nfl || c.nfl, team: holder ? holder[0] : idOf(c.team), cut: Boolean(full.length && !holder) };
  });
}
// Puts the contracts on the league's teams, before the pages are drawn from them.
export function sign(LEAGUE, live) {
  const set = money();
  if (!set.on) return;
  for (const { team, cut, ...c } of placed(LEAGUE.season, live?.teams)) {
    const t = LEAGUE.teams.find((x) => x.id === team);
    if (!t) continue;
    if (!cut) { t.players.push(c); continue; }
    if (!set.cuts) continue;
    const charges = Object.fromEntries(Array.from({ length: c.through - LEAGUE.season + 1 }, (_, i) => [LEAGUE.season + i, c.salary]));
    (t.dead ||= []).push({ player: c.name, pos: c.pos, how: "regular", season: LEAGUE.season, charges });
  }
}
