/* Turns a league read from its own site (see connectors/shared.js) into the data MPFFL's pages are drawn from, so an added
   league gets the very same pages. Only this file knows both shapes. Nothing of MPFFL's own is read here.

   Every word that came from somewhere else (team names, managers, what the admin typed) goes through clean(). */
import * as look from "./look.js";
import { read } from "./criteria.js";
import { money } from "./money.js";

export const clean = (v, most = 80) => String(v ?? "").replace(/</g, "‹").replace(/>/g, "›").replace(/"/g, "”").replace(/'/g, "’").replace(/[\u0000-\u001f]/g, " ").trim().slice(0, most);
// A player's name keeps its apostrophe, which the player list is matched by.
export const cleanPlayer = (v) => String(v ?? "").replace(/[<>"&]/g, "").slice(0, 60);
export const idOf = (n) => `t${String(n).replace(/\W/g, "")}`; // never a plain number, which would be put in number order
export const numberOf = (id) => String(id).slice(1);

const nextPower = (n) => { let p = 1; while (p < n) p *= 2; return p; };
const ROUNDS = ["Round 1", "Round 2", "Title"];

// The names of the playoff rounds, the last one always the title. Rounds before the final three count as Round 1.
export const roundNames = (count) => Array.from({ length: count }, (_, i) => ROUNDS[Math.max(0, 3 - count + i)]);

/* One season's games for each team, as { teamId: [{ week, opponent, pf, pa, round }] }. "rename" turns the league's own team
   numbers into this site's ids, and leaves out teams that are not in the league any more. */
function seasonGames(league, rename) {
  const games = {};
  const names = roundNames(league.rounds.length);
  const roundOf = (week) => league.rounds.findIndex((weeks) => weeks.includes(week));
  const add = (id, game) => { if (id) (games[id] ||= []).push(game); };
  const long = new Map(); // a playoff round of two weeks is one game: its points are added up
  for (const g of league.games) {
    if (!g.home || !g.away) continue;
    const [a, b] = [rename(g.home), rename(g.away)];
    if (!a || !b) continue;
    const at = g.kind === "regular" ? -1 : roundOf(g.week);
    const round = g.kind === "regular" ? "" : g.kind === "playoff" ? names[at] || "Consolation" : "Consolation";
    const done = g.state === "done";
    const weeks = at >= 0 ? league.rounds[at] : [g.week];
    const key = weeks.length > 1 ? `${at}|${[a, b].sort().join("|")}` : "";
    const before = key && long.get(key);
    if (before) {
      const last = g.week === weeks[weeks.length - 1];
      for (const [game, us, them] of [[before[a], g.hs, g.as], [before[b], g.as, g.hs]]) {
        game.sum = [game.sum[0] + (us || 0), game.sum[1] + (them || 0)];
        if (last && done) [game.pf, game.pa] = game.sum.map((n) => Math.round(n * 100) / 100);
      }
      continue;
    }
    const make = (opponent, pf, pa) => ({ week: at >= 0 ? league.regularWeeks + 1 + at : g.week, opponent, pf: done ? pf : null, pa: done ? pa : null, ...(round ? { round } : {}) });
    const [mine, theirs] = [make(b, g.hs, g.as), make(a, g.as, g.hs)];
    if (key) {
      Object.assign(mine, { pf: null, pa: null, sum: [g.hs || 0, g.as || 0] });
      Object.assign(theirs, { pf: null, pa: null, sum: [g.as || 0, g.hs || 0] });
      long.set(key, { [a]: mine, [b]: theirs });
    }
    add(a, mine);
    add(b, theirs);
  }
  return games;
}
export const schedules = (league) => {
  const games = seasonGames(league, idOf);
  return Object.fromEntries(league.teams.map((t) => [idOf(t.id), games[idOf(t.id)] || []]));
};

/* Last season's teams under this season's ids: the same person first, then the same place in the league, and last a team that
   changed hands. */
export function matchTeams(now, before) {
  const found = new Map();
  const free = new Set(now.teams.map((t) => t.id));
  const pair = (old, id) => { if (id && free.has(id) && !found.has(old.id)) { found.set(old.id, idOf(id)); free.delete(id); } };
  for (const old of before.teams) if (old.person) pair(old, now.teams.find((t) => t.person === old.person)?.id);
  for (const old of before.teams) pair(old, old.id);
  for (const old of before.teams) pair(old, [...free][0]);
  return found;
}

// What a finished season comes to for each team, in the shape of MPFFL's Legacy sheet.
function pastLines(before, games, ids) {
  const over = Boolean(before?.finished);
  const lines = {};
  const best = Math.max(...ids.map((id) => sum(games[id], "pf")), 0);
  const inside = over ? before.teams.filter((t) => t.seed).sort((a, b) => a.seed - b.seed) : [];
  for (const id of ids) {
    const list = games[id] || [];
    const real = list.filter((g) => g.round && g.round !== "Consolation" && g.pf !== null);
    const regular = list.filter((g) => !g.round && g.pf !== null);
    const [wins, losses] = [regular.filter((g) => g.pf > g.pa).length, regular.filter((g) => g.pf < g.pa).length];
    const final = real.find((g) => g.round === "Title");
    lines[id] = {
      wins, losses, winPct: regular.length ? wins / regular.length : 0, pf: sum(list, "pf"), pa: sum(list, "pa"), highScorer: over && best && sum(list, "pf") === best ? 1 : 0,
      playoffs: real.length ? 1 : 0, playoffRecord: real.length ? `${real.filter((g) => g.pf > g.pa).length}-${real.filter((g) => g.pf < g.pa).length}` : "",
      oneSeed: inside.length && before.renamed?.get(inside[0].id) === id ? 1 : 0, titleGames: final ? 1 : 0, titles: final && final.pf > final.pa ? 1 : 0, bpoty: 0, coty: 0, awards: 0, gotw: "",
    };
  }
  return lines;
}
const sum = (list, key) => Math.round((list || []).filter((g) => !g.round && g.pf !== null).reduce((n, g) => n + g[key], 0) * 100) / 100;

// The awards and champions the admin added, set out the way MPFFL's awards are.
const COLUMNS = {
  "Runner Up": ["Year", "Team"],
  Champion: ["Year", "Team", "Record"], MVP: ["Year", "Player", "Points Scored", "Team"], "Coach of the Year": ["Year", "Coach", "Record"],
  "Super Bowl MVP": ["Year", "Player", "Fantasy Points", "Owner"], "League Winner of the Year": ["Year", "Player", "Preseason", "End of season", "Owner"],
  "Game of the Year": ["Year", "Winner", "Game", "Loser"], "Comeback Team of the Year": ["Year", "Team", "This Season", "Last Season"],
};
// The awards made up under New Award, with what each takes to win: { name: requirements }.
export const madeUp = () => Object.fromEntries(Object.entries(look.get("criteria")).filter(([, v]) => v && typeof v === "object").map(([title, v]) => [clean(title), clean(String(v.text || "").trim().replace(/[ ,.]*\s*\n\s*/g, " · "), 1500)]));
export function awards(owners, key = idOf) {
  const all = Object.entries(COLUMNS).map(([title, columns]) => ({ title, columns, rows: [] }));
  const plain = (title) => ({ title, columns: ["Year", "Player", "Team", "Note"], rows: [] }); // an award the admin made up
  for (const title of Object.keys(madeUp())) if (!all.some((a) => a.title.toLowerCase() === title.toLowerCase())) all.push(plain(title));
  const add = (title, item) => {
    const same = all.find((a) => a.title.toLowerCase() === title.toLowerCase());
    const award = same || plain(title);
    if (!same) all.push(award);
    const who = item.team ? owners[key(item.team)] || clean(item.who) : clean(item.who);
    const player = item.player ? cleanPlayer(item.player) : ""; // a player's award: who is then the team that had them
    // An award the admin made up, or one added before there was a player box, may have only a name.
    if (player || !Object.hasOwn(COLUMNS, award.title)) {
      const row = { Player: player || (item.team ? "" : who), [award.columns.find((c) => c === "Team" || c === "Owner") || "Team"]: player || item.team ? who : "" };
      award.rows.push(award.columns.map((c) => (c === "Year" ? String(Number(item.year) || "") : c === "Note" ? clean(item.note) : row[c] || "")));
      return;
    }
    const spot = { Year: String(Number(item.year) || ""), Record: clean(item.note), Game: clean(item.note), Note: clean(item.note) };
    award.rows.push(award.columns.map((c) => spot[c] ?? (["Team", "Player", "Coach", "Winner"].includes(c) && c === award.columns[1] ? who : "")));
  };
  for (const x of look.list("champions")) add("Champion", x);
  for (const x of look.list("awards")) add(clean(x.title), x);
  return all.filter((a) => look.gives(a.title));
}

/* The league as MPFFL's pages know it (window.LEAGUE), and what they need to know about it being somebody else's (window.GUEST). */
export function build({ league, before, row, site }) {
  const ids = league.teams.map((t) => idOf(t.id));
  const names = {};
  const owners = {};
  const used = new Set();
  for (const t of league.teams) {
    const id = idOf(t.id);
    names[id] = clean(t.name, 40) || `Team ${numberOf(id)}`;
    // Awards are matched to a team by its manager, so no two may have the same one.
    let owner = clean(t.coach || (look.shows("owners") ? t.owner : ""), 40) || names[id];
    while (used.has(owner)) owner += " II";
    used.add(owner);
    owners[id] = owner;
  }
  const divided = league.divisions.length > 1;
  const divisions = divided ? league.divisions.map((d) => clean(d, 30)) : ["League"];
  const year = league.season;
  const now = schedules(league);
  if (before) before.renamed = matchTeams(league, before);
  const old = before ? seasonGames(before, (n) => before.renamed.get(n)) : {};
  const played = before?.season || year - 1;
  const lines = pastLines(before, old, ids);
  const photo = (id) => look.photo(`team-${numberOf(id)}-coach`);
  const spots = Math.min(league.playoffTeams || Math.min(4, ids.length), ids.length);
  const count = Math.max(1, league.rounds.length || Math.ceil(Math.log2(Math.max(2, spots))));

  const LEAGUE = {
    updated: new Date().toISOString().slice(0, 10), season: year, cap: money().cap, regularWeeks: league.regularWeeks, divisions,
    teams: league.teams.map((t) => {
      const id = idOf(t.id);
      return { id, name: names[id], division: divided ? clean(t.division, 30) || divisions[0] : divisions[0], players: [], photo: photo(id), photoFull: photo(id), seasons: { [year]: now[id], [year - 1]: played === year - 1 ? old[id] || [] : [] } };
    }),
    picks: Object.fromEntries([1, 2, 3].map((n) => [year + n, [1, 2].flatMap((round) => ids.map((id) => ({ round, from: id, holder: id })))])),
    awards: awards(owners), photos: Object.fromEntries(look.list("awards").filter((x) => x.player && /^\d{1,9}$/.test(x.pid)).map((x) => [cleanPlayer(x.player), x.pid])),
    legacy: { through: year - 1, teams: lines },
    divisional: { through: year - 1, blocks: divisions.map((d) => league.teams.filter((t) => !divided || (clean(t.division, 30) || divisions[0]) === d).map((t) => idOf(t.id))), teams: lines },
  };
  const TONES = ["var(--Crimson)", "var(--Ivory)", "var(--Nova)", "var(--Opal)"];
  const words = (text) => clean(text, 30000 * 2).length; // (only to know if there are any)
  const GUEST = {
    id: row.id, name: clean(league.name, 60), site: site.name, team: row.team ? idOf(row.team) : "", names, owners, divided,
    divisionTitle: (d) => (divided ? (/division$/i.test(d) ? d : `${d} Division`) : "League Standings"),
    coached: ids.filter(photo), tones: Object.fromEntries(divisions.map((d, i) => [d, TONES[i % 4]])),
    playoffTeams: spots, byes: nextPower(spots) - spots, roundWeeks: Array.from({ length: count }, (_, i) => i), pointsBreakTies: site.id === "sleeper",
    // The NFL weeks one of the league's weeks covers: more than one only in a long playoff round.
    nflWeeks: (week) => league.periods?.[week] || league.rounds[week - league.regularWeeks - 1] || [week],
    footer: `Standings, schedules and lineups come from ${site.name}.`,
    rules: () => (words(look.text("rules")) ? rulesPage(look.text("rules")) : rulesPage("", row.is_admin)),
    // The league's own requirements for an award, as a plan for picking nominees, and as typed.
    criteria: (award) => { const words = look.get("criteria")[award]; return typeof words === "string" && words ? read(award, words, { preseason: Boolean(window.PRESEASON) }).plan : null; },
    madeUp, money: money(), gives: look.gives, tabOn: look.tabOn, // what the admin turned off
    criteriaWords: (award) => clean(String(look.get("criteria")[award] || "").trim().replace(/[ ,.]*\s*\n\s*/g, " · "), 1500),
    espn: site.id === "espn" ? { id: Number(league.id), season: year, rounds: roundNames(count), teams: Object.fromEntries(league.teams.map((t) => [Number(t.id), idOf(t.id)])) } : null,
  };
  return { LEAGUE, GUEST };
}

const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
// The admin's rules: a blank line starts a new paragraph, "# " a heading and "- " a list.
export function rulesPage(text, admin) {
  const parts = text.split(/\n\s*\n|\n(?=#)|(?<=^#[^\n]*)\n/m).filter((p) => p.trim()).map((p) => {
    const lines = p.trim().split("\n");
    if (/^#/.test(p)) return `<h2>${esc(p.replace(/^#+\s*/, ""))}</h2>`;
    if (lines.every((l) => /^[-•]\s/.test(l))) return `<ul>${lines.map((l) => `<li>${esc(l.slice(2))}</li>`).join("")}</ul>`;
    return `<p>${lines.map(esc).join("<br>")}</p>`;
  });
  return `<h1>Rules</h1><section class="card">${parts.join("") || `<p>No rules yet.</p>${admin ? '<p><a href="#branding/rules">Add your league’s rules</a></p>' : ""}`}</section>`;
}
