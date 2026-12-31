/* Contracts and salaries in an added league. Sleeper and ESPN don't keep them, so the admin turns them on or off, sets the
   numbers and types in each player's contract on Branding > Contracts. Kept in the league's saved "shows": "money" is the choices
   and "contracts" is { player: { name, pos, nfl, sleeper, salary, through, team } }. */
import * as look from "./look.js";
import { clean, cleanPlayer, idOf, numberOf } from "./world.js";

// The parts that can be turned off on their own: [name, what it does].
export const PARTS = {
  limit: ["Salary cap", "Gives every team a limit on what it can spend."],
  terms: ["Contract years", "Players are signed for more than one season. Off means a salary just stays until you change it."],
  cuts: ["Cut players still count", "Someone dropped before the contract ends stays on the team's books."],
  holdovers: ["Holdovers", "Shows what it costs to keep a player whose contract is ending."],
  toppers: ["Toppers", "A team can take back its own player at the auction for $1 more than the winning bid."],
  tokens: ["Keeper Tokens", "Shows what it costs to keep a player on a 1-year deal."],
  picks: ["Rookie draft picks", "Shows the rookie picks each team holds."],
  fab: ["Free agent money", "Shows each team's budget for picking up players."],
};
export const POSITIONS = ["QB", "RB", "WR", "TE", "K"];
// The amounts: [name, what a league starts with, the least, the most, the part it belongs to, whether it can be $ or %]. 0 means no limit where it says so.
export const NUMBERS = {
  cap: ["Salary cap for each team ($)", 500, 1, 1000000, "limit"],
  least: ["Lowest salary allowed ($)", 0, 0, 1000000], most: ["Highest salary allowed ($, 0 = no limit)", 0, 0, 1000000],
  signed: ["Most contracts on a team (0 = no limit)", 0, 0, 99],
  years: ["Longest contract (seasons)", 3, 1, 10, "terms"], long: ["Most contracts past this season (0 = no limit)", 0, 0, 99, "terms"],
  yearly: ["Raise every season", 0, 0, 100000, "terms", true],
  ir: ["How much of a player on IR counts (%)", 100, 0, 100],
  cutNow: ["Cut player: how much counts this season (%)", 100, 0, 100, "cuts"], cutLater: ["Cut player: how much counts in later seasons (%)", 100, 0, 100, "cuts"],
  raise: ["Holdover: added to the old salary", 25, 0, 100000, "holdovers", true], tokenRaise: ["Keeper Token: added to the old salary", 20, 0, 100000, "tokens", true],
  fabAmount: ["Free agent money for each team ($)", 0, 0, 1000000, "fab"],
};
// The words a league can change for its own.
export const NAMES = { holdovers: "Holdover", toppers: "Topper", tokens: "Keeper Token", fab: "Free Agent Money" };
const LEAST = { QB: 60, RB: 50, WR: 40, TE: 30, K: 15 };
const whole = (v, usual, low, high) => { const n = v === "" || v === null || v === undefined ? NaN : Math.round(Number(v)); return n >= low && n <= high ? n : usual; };

const object = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : {});
export function money() {
  const saved = object(look.get("shows").money);
  const units = Object.entries(NUMBERS).filter(([, x]) => x[5]).map(([k]) => [`${k}By`, saved[`${k}By`] === "%" ? "%" : "$"]);
  return {
    on: saved.on !== false, ...Object.fromEntries(Object.keys(PARTS).map((k) => [k, saved[k] !== false])),
    ...Object.fromEntries(Object.entries(NUMBERS).map(([k, [, usual, low, high]]) => [k, whole(saved[k], usual, low, high)])), ...Object.fromEntries(units),
    minimums: Object.fromEntries(POSITIONS.map((p) => [p, whole(object(saved.minimums)[p], LEAST[p], 0, 100000)])),
    names: Object.fromEntries(Object.entries(NAMES).map(([k, usual]) => [k, clean(object(saved.names)[k], 24) || usual])),
    tags: (Array.isArray(saved.tags) ? saved.tags : []).map((t) => clean(t, 24)).filter(Boolean).slice(0, 12),
    extra: object(saved.extra), // { team: { season: dollars added to its cap } }
  };
}
export const plus = (salary, n, by) => (by === "%" ? Math.round(salary * (1 + n / 100)) : salary + n);
export const extraFor = (set, team, year) => whole(object(set.extra[team])[year], 0, -1000000, 1000000);

const plain = (name) => name.toLowerCase().replace(/[^a-z ]/g, "").replace(/\s+(jr|sr|ii|iii|iv|v)$/, "").replace(/ /g, "");
export const keyOf = (p) => (p.sleeper ? `s${p.sleeper}` : `${plain(p.name)}|${p.pos}`);
export const same = (a, b) => (a.sleeper && b.sleeper ? a.sleeper === b.sleeper : a.pos === b.pos && plain(a.name) === plain(b.name));
// Every contract that still runs this season. "salary" is what it pays this season; a raise is added for each season since it was typed in.
export function contracts(season, set = money()) {
  return Object.values(object(look.get("shows").contracts)).filter((c) => c && typeof c === "object" && c.name && (!set.terms || Number(c.through) >= season)).map((c) => {
    const typed = { salary: whole(c.salary, 0, 0, 1000000), from: whole(c.from, season, 2000, season) };
    return {
      name: cleanPlayer(c.name), pos: clean(c.pos, 5), nfl: clean(c.nfl, 4), sleeper: /^\d{1,9}$/.test(c.sleeper) ? String(c.sleeper) : "", tag: set.tags.includes(clean(c.tag, 24)) ? clean(c.tag, 24) : "",
      salary: later(typed.salary, season - typed.from, set), through: set.terms ? whole(c.through, season, season, season + 30) : season, team: String(c.team ?? ""),
    };
  });
}
// A salary some seasons on.
function later(salary, seasons, set) {
  if (!set.terms) return salary;
  let n = salary;
  for (let i = 0; i < seasons; i++) n = plus(n, set.yearly, set.yearlyBy);
  return n;
}
// What a contract takes off its team's cap in a season.
export function counts(c, year, season, set) {
  if (year > c.through || (c.cut && !set.cuts)) return 0;
  const part = c.cut ? (year === season ? set.cutNow : set.cutLater) : c.ir && year === season ? set.ir : 100;
  return Math.round(later(c.salary, year - season, set) * part / 100);
}
/* Where each contract is now. A contract follows its player to whichever team has him on the league's own site. One nobody has any
   more was cut, and stays with the team that signed him. With no rosters to look at, everyone is where they were signed.
   teams: the live teams, { id: { players } }. */
export function placed(season, teams) {
  const full = Object.entries(teams || {}).filter(([, t]) => t.players?.length);
  return contracts(season).map((c) => {
    const holder = full.find(([, t]) => t.players.some((p) => same(p, c)));
    const now = holder?.[1].players.find((p) => same(p, c));
    return { ...c, nfl: now?.nfl || c.nfl, team: holder ? holder[0] : idOf(c.team), ir: now?.slot === "IR", cut: Boolean(full.length && !holder) };
  });
}
// Puts the contracts on the league's teams, before the pages are drawn from them.
export function sign(LEAGUE, live) {
  const set = money();
  if (!set.on) return;
  if (set.limit) for (const t of LEAGUE.teams) t.capChange = Object.fromEntries([0, 1].map((i) => [LEAGUE.season + i, extraFor(set, numberOf(t.id), LEAGUE.season + i)]));
  for (const { team, ...c } of placed(LEAGUE.season, live?.teams)) {
    const t = LEAGUE.teams.find((x) => x.id === team);
    if (!t) continue;
    const pay = Object.fromEntries(Array.from({ length: c.through - LEAGUE.season + 1 }, (_, i) => [LEAGUE.season + i, counts(c, LEAGUE.season + i, LEAGUE.season, set)]));
    if (!c.cut) { t.players.push({ ...c, pay }); continue; } // pay: what counts in each season
    if (!set.cuts) continue;
    const charges = pay;
    (t.dead ||= []).push({ player: c.name, pos: c.pos, how: "regular", season: LEAGUE.season, charges });
  }
}
