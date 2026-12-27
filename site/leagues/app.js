import { SITES, siteOf, LeagueError } from "./connectors/index.js";
import * as account from "./account.js";
import { AccountError, call } from "./account.js";
import * as look from "./look.js";
import { settingsPages, LISTS } from "./settings.js";
import { ordered, seeds, gamesBack, streak, projected, aligned } from "./standings.js";

const page = document.getElementById("page");
const side = document.getElementById("side");
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const pts = (n, digits = 2) => (n === null || n === undefined ? "—" : n.toFixed(digits));
const record = (t) => `${t.w}-${t.l}${t.t ? `-${t.t}` : ""}`;

let league = null; // the league on the page, as its connector read it
let row = null; // the same league in our database: { id, site, site_id, name, season, is_admin, team, waiting }
let home = { leagues: [], requests: [] }; // the signed-in person's leagues, and the ones they are waiting to get into
let shown = ""; // what the page last drew, so a refresh with nothing new leaves it alone
let turn = 0; // goes up with every page opened, so a slow answer for an old page is dropped
let said = null; // { text, bad }: a message for the top of the next page drawn
const NOTHING = { site: "sleeper", typed: "", busy: false, error: "", found: null };
let adding = { ...NOTHING };

/* ---------- addresses: #join, #add, #l/<league>/matchups/16 ---------- */

const landing = () => look.order().find((t) => look.isOn(t) && (t !== "playoffs" || !league || league.playoffTeams)) || "info";
const here = () => {
  const [first, id, name = "", ...rest] = location.hash.slice(1).split("/").map((part) => { try { return decodeURIComponent(part); } catch { return part; } });
  if (first === "l" && id && name === "people") return { id, name: "account", rest: ["members"] }; // the address in emails
  return first === "l" && id ? { id, name: Object.hasOwn(PAGES, name) ? name : landing(), rest } : { name: ["join", "add"].includes(first) ? first : "start", rest: [] };
};
const to = (...parts) => `#${["l", row.id, ...parts].map(encodeURIComponent).join("/")}`;
const mine = () => row?.team || "";

/* ---------- pieces ---------- */

const logo = (t, cls = "") => `<span class="logo ${cls}${t.own ? " own" : ""}" aria-hidden="true">${t.own ? "" : `<i>${esc([...(t.name || "?")][0].toUpperCase())}</i>`}${t.logo ? `<img src="${esc(t.logo)}" alt="" loading="lazy">` : ""}</span>`;
const team = (id) => league.teams.find((t) => t.id === id);
const named = (t) => `<a class="named" href="${esc(to("team", t.id))}">${logo(t)}<span>${esc(t.name)}</span></a>`;
const head = (title, line = "") => `<header class="head"><h1>${esc(title)}</h1>${line ? `<p>${esc(line)}</p>` : ""}</header>`;
const notice = (text, bad) => `<p class="notice${bad ? " bad" : ""}" role="${bad ? "alert" : "status"}">${esc(text)}</p>`;
const STATE = { done: "Final", live: "Live", next: "Upcoming" };

/* ---------- the left bar ---------- */

const ICONS = {
  news: "M4 5h13v14H6a2 2 0 0 1-2-2zM17 9h3v8a2 2 0 0 1-2 2M7 9h7M7 12.500h7M7 16h4", kits: "M9 4 4 6.500 2.500 11 6 12v8h12v-8l3.500-1L20 6.500 15 4a3 3 0 0 1-6 0Z", coaches: "M4 13a8 8 0 0 1 16 0M4 13v3h3v-5M20 13v3h-3v-5M17 16c0 3-2 4-5 4",
  awards: "M12 14.500a5.500 5.500 0 1 0 0-11 5.500 5.500 0 0 0 0 11ZM8.500 13.500 7 21l5-2.500 5 2.500-1.500-7.500", champions: "M7 4h10v5a5 5 0 0 1-10 0zM7 6H3.500c0 3 1.500 4.500 3.500 4.500M17 6h3.500c0 3-1.500 4.500-3.500 4.500M12 14v4M8 20.500h8", rules: "M6 3.500h12v17H6zM9 8h6M9 12h6M9 16h4",
  leagues: "M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z", standings: "M4 20V11h4v9M10 20V4h4v16M16 20V8h4v12M3 20h18",
  matchups: "M5 5h14v14H5zM12 5v14M8 10h1M15 10h1M8 14h1M15 14h1", playoffs: "M3 5h5v6H3M3 13h5v6H3M8 8h4v8H8M12 12h9",
  teams: "M8 11a3.500 3.500 0 1 0 0-7 3.500 3.500 0 0 0 0 7ZM2.500 20c0-3.500 2.500-5.500 5.500-5.500s5.500 2 5.500 5.500M16 11a3 3 0 1 0-1.500-5.600M16 14.500c3 0 5.500 2 5.500 5.500",
  join: "M10 4h9v16h-9M4 12h10M10.500 8.500 14 12l-3.500 3.500", add: "M12 3.500a8.500 8.500 0 1 0 0 17 8.500 8.500 0 0 0 0-17ZM12 8v8M8 12h8", people: "M8 11a3.500 3.500 0 1 0 0-7 3.500 3.500 0 0 0 0 7ZM2.500 20c0-3.500 2.500-5.500 5.500-5.500s5.500 2 5.500 5.500M18.500 8v6M15.500 11h6",
  team: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM4.500 20.500c0-4.200 3.400-6.500 7.500-6.500s7.500 2.300 7.500 6.500Z", info: "M12 3.500a8.500 8.500 0 1 0 0 17 8.500 8.500 0 0 0 0-17ZM12 11v5M12 8v.2",
};
const icon = (name) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[name]}"/></svg>`;

// The Admin switch on the Account page. It only opens the admin's subtabs: the database decides who may use them.
const ADMIN = "league-site.admin";
const adminOn = () => { try { return localStorage.getItem(ADMIN) !== "off"; } catch { return true; } };

function drawSide() {
  const at = here();
  const item = (href, name, label, on, extra = "") => `<a href="${esc(href)}"${on ? ' aria-current="page"' : ""}>${icon(name)}<span>${label}</span>${extra}</a>`;
  const inside = at.id && league && row;
  const own = inside && mine();
  const title = inside ? league.name : "Pug Fantasy";
  side.innerHTML = `<a class="brand" href="${inside ? esc(to()) : "#"}"><img src="${inside && league.logo ? esc(league.logo) : "art/laurel.svg"}" alt=""><span>${esc(title)}</span></a><nav aria-label="Pages">` +
    (inside ? (own && team(own) ? item(to("team", own), "team", "My Team", at.name === "team" && at.rest[0] === own) : "") +
      look.order().filter((t) => look.isOn(t) && (t !== "playoffs" || league.playoffTeams)).map((t) => item(to(t), t, esc(look.label(t)),
        at.name === t || (t === "matchups" && at.name === "matchup") || (t === "teams" && at.name === "team" && at.rest[0] !== own))).join("") + item(to("info"), "info", "League Info", at.name === "info") +
      item(to("account", ...(row.is_admin && adminOn() ? ["members"] : [])), "people", "Account", at.name === "account", row.waiting ? `<b class="count" aria-label="${row.waiting} waiting">${row.waiting}</b>` : "") + "<hr>" : "") +
    item("#", "leagues", account.signedIn() ? "My Leagues" : "Start", at.name === "start") +
    item("#join", "join", "Join a League", at.name === "join") + item("#add", "add", "Add a League", at.name === "add") + "</nav>" +
    `<div class="foot">${account.signedIn() ? `<small>${esc(account.me().email)}</small><button type="button" data-act="out">Sign out</button>` : ""}` +
    `<button type="button" data-act="theme">${window.THEME.now() === "dark" ? "Light mode" : "Dark mode"}</button></div>`;
  document.getElementById("top-name").textContent = title;
  document.title = title;
}

/* ---------- the start page, signing in, joining and adding ---------- */

const choices = () => `<div class="choices"><a class="card" href="#join">${icon("join")}<b>Join a League</b><small>Your league's admin gave you a password.</small></a>` +
  `<a class="card" href="#add">${icon("add")}<b>Add a League</b><small>Bring your league from ${esc(SITES.map((x) => x.name).join(" or "))}. You'll be its admin.</small></a></div>` +
  '<p class="center member">In MPFFL? <a class="button" href="../?mpffl">Open MPFFL</a></p>';

function startPage() {
  const cards = home.leagues.map((l) => `<li class="card lg"><a href="#l/${esc(l.id)}">${logo(l, "big")}<span><b>${esc(l.name)}</b><small>${esc(siteOf(l.site)?.name || l.site)} · ${esc(l.season)}${l.is_admin ? " · You're the admin" : ""}</small></span></a>` +
    (l.waiting ? `<a class="button" href="#l/${esc(l.id)}/people">${l.waiting} waiting</a>` : "") + "</li>").join("");
  const waits = home.requests.map((r) => `<li class="card lg"><div>${logo(r, "big")}<span><b>${esc(r.name)}</b><small>${r.status === "waiting" ? "Waiting for the admin to give you a team." : "The admin said no to this request."}</small></span></div>` +
    (r.status === "waiting" ? `<button type="button" class="quiet" data-act="cancel" data-id="${esc(r.id)}">Cancel</button>` : "") + "</li>").join("");
  if (!cards && !waits) return head("Welcome", "Your fantasy football league, all in one place.") + choices();
  return head("My Leagues") + `<ul class="lgs">${cards}${waits}</ul><h2 class="line">Another league?</h2>${choices()}`;
}

const signInPage = (why) => head(why, "First, sign in so we know who you are.") + (account.ready ? '<section class="card enter"><h2>Sign in</h2>' +
  '<button type="button" class="button wide" data-act="google">Continue with Google</button><small>We only use your name and email. <a href="privacy.html">Privacy</a></small></section>' : notice("Signing in isn't set up on this site yet.", true));

const nameField = () => `<label for="person">Your name</label><input id="person" value="${esc(account.me().name.slice(0, 40))}" maxlength="40" autocomplete="name" required>`;
const joinPage = () => head("Join a League", "Type the password your league's admin gave you.") +
  `<section class="card enter"><form data-form="join"><label for="league-pass">League password</label><input id="league-pass" class="code" placeholder="ABCD-1234" maxlength="20" autocomplete="off" autocapitalize="characters" spellcheck="false" required>${nameField()}` +
  '<button class="button wide">Ask to join</button><small>The admin gets your name and email, then chooses your team.</small></form></section>';

function addPage() {
  const site = siteOf(adding.site);
  const picks = SITES.map((s) => `<button type="button" data-act="site" data-site="${s.id}" aria-pressed="${s === site}">${esc(s.name)}</button>`).join("");
  const found = (adding.found || []).map((l, i) => {
    const have = home.leagues.find((x) => x.site === l.site && x.site_id === l.id);
    return `<li class="card lg"><div>${logo(l, "big")}<span><b>${esc(l.name)}</b><small>${esc(l.season)} · ${esc(l.teams)} teams</small></span></div>` +
      (have ? `<a class="button" href="#l/${esc(have.id)}">Open</a>` : `<button type="button" class="button" data-act="add" data-n="${i}" aria-label="Add ${esc(l.name)}">Add</button>`) + "</li>";
  }).join("");
  return head("Add a League", "Where does your league play? You'll be its admin here.") + `<div class="picks" role="group" aria-label="League site">${picks}</div>` +
    `<form class="card find" data-form="find">${nameField()}<label for="typed">${esc(site.ask)}</label><div><input id="typed" value="${esc(adding.typed)}" autocomplete="off" autocapitalize="off" spellcheck="false" required>` +
    `<button class="button"${adding.busy ? " disabled" : ""}>${adding.busy ? "Looking…" : "Find league"}</button></div><small>${esc(site.example)}</small></form>` +
    (adding.error ? notice(adding.error, true) : "") + (found ? `<ul class="lgs">${found}</ul>` : "");
}

/* ---------- a league's pages ---------- */

function standingsPage() {
  const own = mine();
  const inside = new Set(league.playoffTeams ? seeds(league).slice(0, league.playoffTeams).map((t) => t.id) : []);
  const table = (list, title) => `<section class="card"><h2>${esc(title)}</h2><div class="scroll"><table class="st"><thead><tr><th></th><th class="l">Team</th><th>W-L${league.teams.some((t) => t.t) ? "-T" : ""}</th><th>GB</th><th>Streak</th><th>Points</th><th>Against</th></tr></thead><tbody>` +
    list.map((t, i) => `<tr${t.id === own ? ' class="mine"' : ""}><td><b class="chip${inside.has(t.id) ? " in" : ""}">${i + 1}</b></td><td class="l">${named(t)}</td><td>${record(t)}</td><td>${gamesBack(list[0], t) || "—"}</td><td>${streak(league, t.id)}</td><td>${pts(t.pf)}</td><td>${pts(t.pa)}</td></tr>`).join("") + "</tbody></table></div></section>";
  const order = ordered(league.teams);
  const groups = league.divisions.length > 1 ? league.divisions.map((d) => [order.filter((t) => t.division === d), d]).filter(([l]) => l.length) : [];
  return head(look.label("standings"), `${league.season} season`) + (groups.length ? `<div class="divs">${groups.map(([l, d]) => table(l, d)).join("")}</div>` : "") + table(order, groups.length ? "Whole League" : league.name) +
    (inside.size ? `<p class="note"><b class="chip in"></b> In the playoffs${league.bracket.length ? "" : " if the season ended today"} (${inside.size} teams).</p>` : "");
}

const lastWeek = () => Math.max(league.week, ...league.games.map((g) => g.week));
function weekMenu(week) {
  const weeks = [...new Set(league.games.map((g) => g.week))].sort((a, b) => a - b);
  return `<select id="week" aria-label="Week">${weeks.map((w) => `<option value="${w}"${w === week ? " selected" : ""}>Week ${w}${w === league.week && !league.finished ? " (now)" : ""}</option>`).join("")}</select>`;
}
const pickWeek = (given) => (league.games.some((g) => g.week === Number(given)) ? Number(given) : Math.min(league.week, lastWeek()));

function gameCard(g, open = true) {
  const row = (id, score, other, proj) => {
    const t = team(id);
    if (!t) return '<div class="gs"><span class="named">To be decided</span></div>';
    const big = g.state === "next" ? (proj && look.shows("proj") ? `<b>${pts(proj, 1)}</b><small>projected</small>` : "<b>—</b>") : `<b>${pts(score)}</b>${proj && look.shows("proj") && g.state === "live" ? `<small>proj ${pts(proj, 1)}</small>` : ""}`;
    return `<div class="gs${g.state === "done" && score > other ? " won" : ""}${id === mine() ? " mine" : ""}">${named(t)}<em>${record(t)}</em><span class="score">${big}</span></div>`;
  };
  if (!g.away) return `<article class="card game bye"><p class="tag">Bye</p>${row(g.home, null, null, null)}</article>`;
  return `<article class="card game"><p class="tag ${g.state}">${STATE[g.state]}</p>${row(g.home, g.hs, g.as, g.projHome)}${row(g.away, g.as, g.hs, g.projAway)}` +
    (open ? `<a class="more" href="${esc(to("matchup", g.week, g.home))}">Full matchup<span class="sr"> ${esc(team(g.home)?.name)} against ${esc(team(g.away)?.name)}</span></a>` : "") + "</article>";
}

function matchupsPage(given) {
  if (!league.games.length) return head(look.label("matchups")) + notice("This league's schedule isn't out yet.");
  const week = pickWeek(given);
  const list = league.games.filter((g) => g.week === week);
  const part = (kind, title) => {
    const some = list.filter((g) => g.kind === kind).sort((a, b) => !a.away - !b.away);
    return some.length ? `${title ? `<h2 class="line">${title}</h2>` : ""}<div class="games">${some.map((g) => gameCard(g)).join("")}</div>` : "";
  };
  return head(look.label("matchups"), `Week ${week}`) + `<div class="tools">${weekMenu(week)}</div>` + part("regular") + part("playoff", "Playoffs") + part("consolation", "Consolation");
}

function lineupTable(players, week) {
  const [faces, proj] = [look.shows("faces"), look.shows("proj")];
  const row = (p) => `<tr><td class="slot">${esc(p.slot)}</td><td class="l"><span class="player">${faces ? `<span class="face" aria-hidden="true">${p.photo ? `<img src="${esc(p.photo)}" alt="" loading="lazy">` : ""}</span>` : ""}<span><b>${esc(p.name)}</b><small>${esc([p.nfl, p.pos].filter(Boolean).join(" "))}${p.injury ? ` <i>${esc(p.injury)}</i>` : ""}</small></span></span></td>${proj ? `<td>${pts(p.proj, 1)}</td>` : ""}<td><b>${pts(p.points)}</b></td></tr>`;
  const sum = (field) => { const l = players.filter((p) => p.starter && p[field] !== null); return l.length ? l.reduce((n, p) => n + p[field], 0) : null; };
  const start = players.filter((p) => p.starter);
  const bench = players.filter((p) => !p.starter);
  const heading = `<thead><tr><th>Slot</th><th class="l">Player</th>${proj ? "<th>Proj</th>" : ""}<th>Pts</th></tr></thead>`;
  if (!players.length) return notice(`No players for week ${week}.`);
  return `<div class="scroll"><table class="lu">${heading}<tbody>${start.map(row).join("")}<tr class="sum"><td></td><td class="l">Starters</td>${proj ? `<td>${pts(sum("proj"), 1)}</td>` : ""}<td>${pts(sum("points"))}</td></tr></tbody>` +
    (bench.length ? `<tbody class="bench">${bench.map(row).join("")}</tbody>` : "") + "</table></div>";
}

async function matchupPage([w, id]) {
  const week = Number(w);
  const g = league.games.find((x) => x.week === week && (x.home === id || x.away === id));
  if (!g) return head("Matchup") + notice("There is no game here.", true);
  const all = await siteOf(league.site).lineups(league, week);
  const col = (tid) => (team(tid) ? `<section class="card"><h2>${named(team(tid))}</h2>${lineupTable(all[tid] || [], week)}</section>` : "");
  return `<p class="back"><a href="${esc(to("matchups", week))}">← Week ${week} matchups</a></p>` + head(`${team(g.home).name}${g.away ? ` vs ${team(g.away).name}` : ""}`, `Week ${week} · ${STATE[g.state]}`) +
    `<div class="one">${gameCard(g, false)}</div><div class="two">${col(g.home)}${g.away ? col(g.away) : ""}</div>`;
}

function playoffsPage() {
  if (!league.playoffTeams) return head(look.label("playoffs")) + notice("This league has no playoffs.");
  const real = league.bracket.length > 0;
  const rounds = real ? aligned(league.bracket) : projected(league);
  const number = new Map(seeds(league).map((t, i) => [t.id, i + 1]));
  const names = (i) => ["Championship", "Semifinals", "Quarterfinals"][rounds.length - 1 - i] || `Round ${i + 1}`;
  const box = (m, s) => {
    const t = s && team(s.team);
    if (!t) return '<div class="bs open">To be decided</div>';
    return `<div class="bs${m.winner === s.team && !m.bye ? " won" : ""}${t.id === mine() ? " mine" : ""}"><b class="chip in">${number.get(t.id)}</b>${named(t)}<span class="score">${m.bye ? "Bye" : s.score === null ? "" : pts(s.score)}</span></div>`;
  };
  const champ = real && team(rounds.at(-1).matches[0]?.winner);
  return head(look.label("playoffs"), `${league.season} season`) + (real ? "" : notice("The playoffs aren't set yet. This is how they would start if the season ended today.")) +
    (champ ? `<section class="card champ"><img src="art/trophy-gold.png" alt=""><div><small>${league.season} Champion</small><h2>${named(champ)}</h2></div></section>` : "") +
    `<div class="scroll"><div class="bracket">${rounds.map((r, i) => `<section><h2>${names(i)}<small>Week ${r.weeks.join(" and ")}</small></h2><div>${r.matches.map((m) => `<div class="card match">${m.sides.map((s) => box(m, s)).join("")}</div>`).join("")}</div></section>`).join("")}</div></div>`;
}

function teamsPage() {
  return head(look.label("teams"), `${league.teams.length} teams`) + `<ul class="tms">${ordered(league.teams).map((t) => `<li><a class="card${t.id === mine() ? " mine" : ""}" href="${esc(to("team", t.id))}">${logo(t, "huge")}<b>${esc(t.name)}</b><small>${look.shows("owners") ? esc(t.owner) : ""}</small><span>${record(t)}</span></a></li>`).join("")}</ul>`;
}

async function teamPage([id]) {
  const t = team(id);
  if (!t) return head("Team") + notice("This league has no such team.", true);
  const all = await siteOf(league.site).lineups(league, league.week);
  const place = ordered(league.teams).indexOf(t) + 1;
  const games = league.games.filter((g) => g.home === id || g.away === id).map((g) => {
    const home = g.home === id;
    const them = team(home ? g.away : g.home);
    const [us, other] = home ? [g.hs, g.as] : [g.as, g.hs];
    const result = !them || g.state !== "done" ? "" : us > other ? '<b class="w">W</b>' : us < other ? '<b class="x">L</b>' : "T";
    return `<tr><td>${g.week}</td><td class="l">${them ? named(them) : g.kind === "regular" ? "Bye" : "Playoff bye"}</td><td>${them && g.state !== "next" ? (look.isOn("matchups") ? `<a href="${esc(to("matchup", g.week, id))}">${pts(us)} – ${pts(other)}</a>` : `${pts(us)} – ${pts(other)}`) : STATE.next && them ? "Upcoming" : "—"}</td><td>${result}</td></tr>`;
  }).join("");
  return `<header class="head team">${logo(t, "huge")}<div><h1>${esc(t.name)}</h1><p>${esc([look.shows("owners") ? t.owner : "", t.division].filter(Boolean).join(" · "))}</p></div></header>` +
    `<ul class="facts">${[[record(t), "Record"], [`${place} of ${league.teams.length}`, "Standing"], [pts(t.pf), "Points"], [pts(t.pa), "Against"], [streak(league, id), "Streak"]].map(([a, b]) => `<li class="card"><b>${a}</b><small>${b}</small></li>`).join("")}</ul>` +
    `<div class="tools"><a class="quiet" href="${esc(t.url)}" target="_blank" rel="noopener">Open on ${esc(siteOf(league.site).name)}</a></div>` +
    `<div class="two"><section class="card"><h2>Week ${league.week} Roster</h2>${lineupTable(all[id] || [], league.week)}</section><section class="card"><h2>Schedule</h2><div class="scroll"><table class="sc"><thead><tr><th>Wk</th><th class="l">Opponent</th><th>Score</th><th></th></tr></thead><tbody>${games}</tbody></table></div></section></div>`;
}

function infoPage() {
  const rows = [["League site", esc(siteOf(league.site).name)], ["Season", league.season], ["Teams", league.teams.length], ["Divisions", esc(league.divisions.join(", ")) || "None"],
    ["Regular season", `${league.regularWeeks} weeks`], ["Playoffs", league.playoffTeams ? `${league.playoffTeams} teams` : "None"], ["Lineup", esc(league.slots.map(([l, n]) => `${n} ${l}`).join(", ")) || "—"]];
  return head("League Info", league.name) + `<section class="card info"><dl>${rows.map(([a, b]) => `<div><dt>${a}</dt><dd>${b}</dd></div>`).join("")}</dl>${league.notes.map((n) => `<p class="note">${esc(n)}</p>`).join("")}</section>` +
    `<p class="center"><a class="button" href="${esc(league.url)}" target="_blank" rel="noopener">Open on ${esc(siteOf(league.site).name)}</a> <button type="button" class="quiet" data-act="${row.is_admin ? "drop" : "leave"}">${row.is_admin ? "Delete this league" : "Leave this league"}</button></p>`;
}

// The admin's page: the league password, the people asking to join, and everyone's team.
async function peoplePage() {
  const { password, requests, members } = await call("league_people", { p_league: row.id });
  const list = ordered(league.teams).sort((a, b) => a.name.localeCompare(b.name));
  const holders = (id) => members.filter((m) => m.team === id).map((m) => m.name).join(", ");
  const pick = (who, id, now) => `<select id="team-${esc(id)}" aria-label="Team for ${esc(who)}"${now === undefined ? "" : ` data-member="${esc(id)}"`}><option value="" disabled${now ? "" : " selected"}>Choose a team</option>` +
    list.map((t) => `<option value="${esc(t.id)}"${t.id === now ? " selected" : ""}>${esc(t.name)}${t.owner ? ` (${esc(t.owner)})` : ""}${holders(t.id) && t.id !== now ? ` – taken by ${esc(holders(t.id))}` : ""}</option>`).join("") + "</select>";
  const person = (p, extra = "") => `<div class="who"><b>${esc(p.name)}${extra}</b><small>${esc(p.email)}</small></div>`;
  return `<section class="card password"><h2>League Password</h2><p class="code" id="league-code">${esc(password)}</p><p>Give this to the people in your league. They open this site, press <b>Join a League</b> and type it in.</p>` +
    '<div class="tools"><button type="button" class="button" data-act="copy">Copy password</button><button type="button" class="quiet" data-act="newpass">Make a new one</button></div></section>' +
    `<section class="card people"><h2>Waiting to Join</h2>${requests.length ? `<ul>${requests.map((r) => `<li>${person(r)}${pick(r.name, r.id)}<span><button type="button" class="button" data-act="accept" data-id="${esc(r.id)}">Let in</button><button type="button" class="quiet" data-act="decline" data-id="${esc(r.id)}" data-name="${esc(r.name)}">Decline</button></span></li>`).join("")}</ul>` : '<p class="note">Nobody is waiting.</p>'}</section>` +
    `<section class="card people"><h2>In the League</h2><ul>${members.map((m) => `<li>${person(m, m.me ? " (you)" : m.is_admin ? " (admin)" : "")}${pick(m.name, m.id, m.team)}<span>${m.is_admin ? "" : `<button type="button" class="quiet" data-act="kick" data-id="${esc(m.id)}" data-name="${esc(m.name)}">Remove</button>`}</span></li>`).join("")}</ul></section>`;
}

/* ---------- the pages the admin fills in ---------- */

// Words the admin typed: blank lines make paragraphs, and a line starting with # is a heading.
const words = (text) => String(text ?? "").split(/\n\s*\n|\n(?=#)|(?<=^#[^\n]*)\n/m).filter((p) => p.trim()).map((p) => (/^#/.test(p) ? `<h2>${esc(p.replace(/^#+\s*/, ""))}</h2>` : `<p>${esc(p.trim()).replace(/\n/g, "<br>")}</p>`)).join("");
const empty = (what, tab) => notice(`${what}${row.is_admin ? " Add some on your Account page." : ""}`) + (row.is_admin ? `<p class="center"><a class="button" href="${esc(to("account", tab))}">Open Account</a></p>` : "");
const byYear = (list) => [...list].sort((a, b) => Number(b.year) - Number(a.year));
const winner = (x) => { const t = x.team && team(x.team); return t ? named(t) : `<span class="named">${esc(x.who)}</span>`; };
const pictured = (part, x) => { const src = look.photo(`${part}-${x.id}`); return src ? `<img class="pic" src="${esc(src)}" alt="">` : ""; };

async function newsPage() {
  const list = look.list("news");
  await look.fetchPhotos(list.map((x) => `news-${x.id}`));
  return head(look.label("news")) + (list.map((x) => `<article class="card post">${pictured("news", x)}<div><h2>${esc(x.title)}</h2><small>${esc(new Date(x.at).toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric" }))}</small>${words(x.body)}</div></article>`).join("") || empty("No news yet.", "news"));
}
async function awardsPage() {
  const list = byYear(look.list("awards"));
  await look.fetchPhotos(list.map((x) => `awards-${x.id}`));
  const years = [...new Set(list.map((x) => x.year))];
  return head(look.label("awards")) + (years.map((y) => `<h2 class="line">${esc(y)}</h2><ul class="won-list">${list.filter((x) => x.year === y).map((x) => `<li class="card">${pictured("awards", x)}<h3>${esc(x.title)}</h3>${winner(x)}${x.note ? `<small>${esc(x.note)}</small>` : ""}</li>`).join("")}</ul>`).join("") || empty("No awards yet.", "awards"));
}
async function championsPage() {
  const list = byYear(look.list("champions"));
  await look.fetchPhotos(list.map((x) => `champions-${x.id}`));
  return head(look.label("champions")) + (list.length ? `<ul class="won-list">${list.map((x) => `<li class="card">${pictured("champions", x)}<h3>${esc(x.year)}</h3>${winner(x)}${x.note ? `<small>${esc(x.note)}</small>` : ""}</li>`).join("")}</ul>` : empty("No champions yet.", "champions"));
}
async function kitsPage() {
  const spots = (t) => look.KITS.map(([k, name]) => [`team-${t.id}-${k}`, name]).filter(([s]) => look.has(s));
  const list = ordered(league.teams).filter((t) => spots(t).length);
  await look.fetchPhotos(list.flatMap((t) => spots(t).map(([s]) => s)));
  return head(look.label("kits")) + (list.map((t) => `<section class="card kits"><h2>${named(t)}</h2><div>${spots(t).map(([s, name]) => `<figure><img src="${esc(look.photo(s))}" alt="${esc(`${t.name} ${name} jersey`)}"><figcaption>${name}</figcaption></figure>`).join("")}</div></section>`).join("") || empty("No jerseys yet.", "teams"));
}
async function coachesPage() {
  const at = (t) => `team-${t.id}-coach`;
  const list = ordered(league.teams).filter((t) => look.has(at(t)) || t.coach);
  await look.fetchPhotos(list.map(at));
  return head(look.label("coaches")) + (list.length ? `<ul class="won-list coaches">${list.map((t) => `<li class="card">${look.photo(at(t)) ? `<img class="pic" src="${esc(look.photo(at(t)))}" alt="">` : ""}<h3>${esc(t.coach || (look.shows("owners") && t.owner) || "Coach")}</h3>${named(t)}</li>`).join("")}</ul>` : empty("No coaches yet.", "teams"));
}
const rulesPage = () => head(look.label("rules")) + (look.text("rules").trim() ? `<section class="card words">${words(look.text("rules"))}</section>` : empty("No rules yet.", "rules"));
const accountPage = (rest) => settingsPages({ esc, head, notice, logo, league, row, to, members: peoplePage })(rest);

const PAGES = { account: accountPage, news: newsPage, awards: awardsPage, champions: championsPage, kits: kitsPage, coaches: coachesPage, rules: rulesPage, standings: standingsPage, matchups: ([w]) => matchupsPage(w), matchup: matchupPage, playoffs: playoffsPage, teams: teamsPage, team: teamPage, info: infoPage };

/* ---------- drawing ---------- */

// Draws the page if it changed. What someone has typed or picked stays when the same page is drawn again.
let drawn = "";
let forget = false; // after a save, the page shows what was saved and not what was typed
function put(html) {
  const top = said ? notice(said.text, said.bad) : "";
  if (top + html === shown) return;
  const same = drawn === location.hash;
  const typed = same ? !forget ? [...page.querySelectorAll("input[id]:not([type=file]), textarea[id], select[id]:not([data-member]):not(#week)")].map((x) => [x.id, x.value]) : [] : [];
  forget = false;
  const focus = same ? document.activeElement?.id : "";
  shown = top + html;
  drawn = location.hash;
  page.innerHTML = shown;
  for (const [id, value] of typed) { const field = document.getElementById(id); if (field && value) field.value = value; }
  const again = focus && document.getElementById(focus);
  if (again && page.contains(again)) again.focus({ preventScroll: true });
}
const TITLES = { join: "Join a League", add: "Add a League" };
const explain = (error) => {
  if (error instanceof LeagueError || error instanceof AccountError || error instanceof look.PhotoError) return error.message;
  console.error(error);
  return "Something went wrong. Try again in a minute.";
};

async function draw({ fresh = false } = {}) {
  const at = here();
  const now = ++turn;
  if (!at.id) { league = null; row = null; look.clear(); look.paint(); }
  if (!account.signedIn()) {
    league = null; row = null; home = { leagues: [], requests: [] }; look.clear(); look.paint();
    drawSide();
    if (at.name === "start") return put(head("Welcome", "Your fantasy football league, all in one place.") + choices());
    put(signInPage(TITLES[at.name] || "Open Your League"));
    return;
  }
  const other = at.id && (!row || row.id !== at.id);
  if (other) { league = null; row = null; look.clear(); look.paint(); }
  drawSide();
  if (!fresh && (at.id || at.name === "start")) put('<p class="loading" role="status">Loading…</p>');
  try {
    if (at.name !== "join") {
      const got = await call("my_home");
      if (now !== turn) return;
      home = got;
      if (at.name === "start") await look.leagueLogos(home.leagues);
      if (now !== turn) return;
    }
    if (!at.id) return put({ start: startPage, join: joinPage, add: addPage }[at.name]());
    const found = home.leagues.find((l) => l.id === at.id);
    if (!found) {
      league = null; row = null; drawSide();
      return put(head("You're Not in This League") + (home.requests.some((r) => r.status === "waiting") ? notice("If you've asked to join, the admin still has to let you in.") : "") + choices());
    }
    if (other || fresh || !league) {
      const [got] = await Promise.all([siteOf(found.site).load(found.site_id), look.load(found.id)]);
      if (now !== turn) return;
      await look.dress(got);
      if (now !== turn) return;
      league = got;
      look.paint();
    }
    row = found;
    drawSide();
    const { name, rest } = here(); // the first page depends on which are on
    const tab = name === "matchup" ? "matchups" : name;
    const html = Object.hasOwn(look.TABS, tab) && !look.isOn(tab) ? head(look.label(tab)) + notice("The league's admin has turned this page off.") : await PAGES[name](rest);
    if (now === turn) put(html);
  } catch (error) {
    if (now !== turn) return;
    if (!account.signedIn()) { said = { text: error.message, bad: true }; return draw(); }
    if (fresh && page.querySelector("h1")) return; // a failed refresh leaves the page as it was
    put(head("Couldn't Open This Page") + notice(explain(error), true) + '<p class="center"><button type="button" class="button" data-act="retry">Try again</button></p>');
  }
}

/* ---------- clicks ---------- */

function menu(open) {
  document.body.classList.toggle("menu", open);
  document.getElementById("menu").setAttribute("aria-expanded", open);
  document.getElementById("scrim").hidden = !open;
}
// Does one thing at a time, then draws the page again with how it went.
let working = false;
async function run(work, done, stay = false) {
  if (working) return;
  working = true;
  document.body.classList.add("busy");
  try { const text = await work(); said = done || text ? { text: done || text } : null; } catch (error) { said = { text: explain(error), bad: true }; }
  working = false;
  document.body.classList.remove("busy");
  if (stay) { toast(said); said = null; }
  await draw({ fresh: true });
  if (!stay) page.scrollIntoView();
}
// How a change on the settings pages went, without jumping to the top.
let fade = 0;
function toast(what) {
  const box = document.getElementById("toast");
  box.textContent = what?.text || "";
  box.className = what?.bad ? "bad" : "";
  clearTimeout(fade);
  fade = setTimeout(() => { box.textContent = ""; }, what?.bad ? 9000 : 3000);
}
const saveLook = (change, done = "Saved.") => run(async () => { await call("save_look", { p_league: row.id, p_change: change }); forget = true; }, done, true);
const savePhoto = (spot, data) => call("save_photo", { p_league: row.id, p_spot: spot, p_data: data });
const go = (hash) => { if (location.hash === `#${hash}`) draw(); else location.hash = hash; };

const ACTS = {
  theme: () => { window.THEME.flip(); drawSide(); },
  out: async () => { await account.signOut(); said = null; go(""); draw(); },
  google: () => account.google(location.hash.slice(1)),
  site: (b) => { adding = { ...NOTHING, site: b.dataset.site }; put(addPage()); document.getElementById("typed").value = ""; document.getElementById("typed").focus(); },
  add: (b) => {
    const l = adding.found[Number(b.dataset.n)];
    const person = document.getElementById("person").value;
    run(async () => {
      const id = await call("add_league", { p_site: l.site, p_site_id: l.id, p_name: l.name, p_season: l.season, p_person: person });
      adding = { ...NOTHING };
      history.pushState(null, "", `#l/${id}/people`);
      return "Your league is added. Pick your own team below, then share the password.";
    });
  },
  cancel: (b) => run(() => call("cancel_request", { p_request: b.dataset.id }).then(() => ""), "Your request is cancelled."),
  adminflip: () => {
    const on = !here().rest[0];
    try { localStorage.setItem(ADMIN, on ? "on" : "off"); } catch { /* lasts until the page changes */ }
    location.hash = on ? to("account", "members") : to("account");
  },
  page: (b) => saveLook({ pages: { ...look.get("pages"), [b.dataset.tab]: !look.isOn(b.dataset.tab) } }, `${look.label(b.dataset.tab)} is ${look.isOn(b.dataset.tab) ? "off" : "on"}.`),
  show: (b) => saveLook({ shows: { ...look.get("shows"), [b.dataset.what]: !look.shows(b.dataset.what) } }),
  move: (b) => {
    const all = look.order();
    const i = all.indexOf(b.dataset.tab);
    const j = i + Number(b.dataset.by);
    [all[i], all[j]] = [all[j], all[i]];
    saveLook({ order: all });
  },
  color: (b) => saveLook({ color: b.dataset.color }),
  banner: (b) => {
    if (b.dataset.value === "photo" && !look.has("banner")) return toast({ text: "Add a top picture first.", bad: true });
    saveLook({ banner: b.dataset.value });
  },
  unphoto: (b) => { if (confirm("Remove this photo?")) run(() => savePhoto(b.dataset.spot, null), "Photo removed.", true); },
  unlist: (b) => {
    const { part, id } = b.dataset;
    if (!confirm(`Delete this ${LISTS[part].one}? This can't be undone.`)) return;
    run(async () => {
      await call("save_look", { p_league: row.id, p_change: { [part]: look.list(part).filter((x) => x.id !== id) } });
      if (look.has(`${part}-${id}`)) await savePhoto(`${part}-${id}`, null);
    }, "Deleted.", true);
  },
  copy: async (b) => {
    try { await navigator.clipboard.writeText(document.getElementById("league-code").textContent); b.textContent = "Copied ✓"; } catch { b.textContent = "Select it and copy"; }
  },
  newpass: () => { if (confirm("Make a new league password? The old one will stop working. People already in the league stay in.")) run(() => call("new_password", { p_league: row.id }), "The league has a new password."); },
  accept: (b) => {
    const team = document.getElementById(`team-${b.dataset.id}`);
    if (!team.value) { team.focus(); said = { text: "Choose a team for them first.", bad: true }; return draw({ fresh: true }); }
    run(() => call("answer_request", { p_request: b.dataset.id, p_accept: true, p_team: team.value }), "They're in, with the team you chose.");
  },
  decline: (b) => { if (confirm(`Say no to ${b.dataset.name}?`)) run(() => call("answer_request", { p_request: b.dataset.id, p_accept: false, p_team: null }), "Request declined."); },
  kick: (b) => { if (confirm(`Remove ${b.dataset.name} from the league?`)) run(() => call("remove_member", { p_league: row.id, p_member: b.dataset.id }), `${b.dataset.name} is removed.`); },
  leave: () => { if (confirm(`Leave ${league.name}?`)) run(async () => { await call("leave_league", { p_league: row.id }); history.pushState(null, "", "#"); }, "You left the league."); },
  drop: () => { if (confirm(`Delete ${league.name} from this site? Everyone in it loses access, and this can't be undone. Nothing changes on ${siteOf(league.site).name}.`)) run(async () => { await call("delete_league", { p_league: row.id }); history.pushState(null, "", "#"); }, "The league is deleted."); },
  retry: () => { league = null; draw(); },
};
document.addEventListener("click", (event) => {
  const button = event.target.closest("button[data-act]");
  if (button && !working) ACTS[button.dataset.act](button);
  if (event.target.closest("#side a") || event.target.id === "scrim") menu(false);
});
document.getElementById("menu").addEventListener("click", () => menu(!document.body.classList.contains("menu")));
document.addEventListener("keydown", (event) => { if (event.key === "Escape") menu(false); });
page.addEventListener("change", (event) => {
  const { spot, kind, label } = event.target.dataset;
  const file = spot && event.target.files[0];
  if (file) {
    run(async () => {
      await savePhoto(spot, await look.shrink(file, kind));
      if (spot === "banner") await call("save_look", { p_league: row.id, p_change: { banner: "photo" } });
    }, "Photo saved.", true);
  }
  if (label) saveLook({ labels: { ...look.get("labels"), [label]: event.target.value.trim() } });
  if (event.target.id === "week") location.hash = to("matchups", event.target.value);
  if (event.target.dataset.member) run(() => call("assign_team", { p_league: row.id, p_member: event.target.dataset.member, p_team: event.target.value }), "Team saved.");
});

const value = (id) => document.getElementById(id)?.value || "";
const FORMS = {
  name: () => saveLook({ name: value("league-name").trim() || league.siteName }),
  rules: () => saveLook({ rules: value("rules") }),
  team: (form) => {
    const t = team(form.dataset.team);
    const name = value("team-name").trim();
    saveLook({ teams: { ...look.get("teams"), [t.id]: { name: name === t.siteName ? "" : name, coach: value("team-coach").trim() } } });
  },
  item: (form) => {
    const { part, id } = form.dataset;
    const typed = Object.fromEntries(LISTS[part].fields.map(([key]) => [key, value(`f-${key}`).trim()]));
    if ("who" in typed) typed.team = league.teams.find((t) => t.name.toLowerCase() === typed.who.toLowerCase())?.id || "";
    const file = document.getElementById("f-photo")?.files[0];
    const old = look.list(part);
    const next = id || Array.from(crypto.getRandomValues(new Uint8Array(8)), (n) => "abcdefghijkmnpqrstuvwxyz23456789"[n % 32]).join("");
    run(async () => {
      const data = file && await look.shrink(file, "post"); // a photo that can't be used stops here, before anything is saved
      await call("save_look", { p_league: row.id, p_change: { [part]: id ? old.map((x) => (x.id === id ? { ...x, ...typed } : x)) : [{ id: next, at: new Date().toISOString(), ...typed }, ...old] } });
      forget = true;
      if (id) history.pushState(null, "", to("account", part));
      if (data) await savePhoto(`${part}-${next}`, data);
    }, id ? "Saved." : "Added.", true);
  },
  async find() {
    const asked = adding = { ...adding, typed: value("typed"), busy: true, error: "", found: null };
    put(addPage());
    try { asked.found = await siteOf(asked.site).find(asked.typed); } catch (error) { asked.error = explain(error); }
    asked.busy = false;
    if (adding === asked && here().name === "add") put(addPage());
  },
  join: () => {
    const [pass, person] = [value("league-pass"), value("person")];
    return run(async () => {
      const got = await call("join_league", { p_password: pass, p_person: person });
      if (got.problem) throw new AccountError(got.problem);
      if (got.mpffl) { account.goToMpffl(); return "You're on MPFFL's list. Opening MPFFL…"; }
      history.pushState(null, "", "#");
      return `Your request to join ${got.league} was sent. The admin will choose your team, then the league shows up here.`;
    });
  },
};
page.addEventListener("submit", (event) => { event.preventDefault(); if (!working) FORMS[event.target.dataset.form]?.(event.target); });
// A picture that will not load gives way to the team's first letter.
document.addEventListener("error", (event) => { if (event.target.matches?.("img")) event.target.remove(); }, true);

window.addEventListener("hashchange", () => { said = null; draw(); window.scrollTo(0, 0); page.focus({ preventScroll: true }); });
// Scores, and people asking to join, keep up by themselves while the page is open.
setInterval(() => { if (document.visibilityState === "visible" && account.signedIn() && !working && !["join", "add"].includes(here().name) && (here().name !== "account" || here().rest[0] === "members")) draw({ fresh: true }); }, 65 * 1000);
await account.start();
if (account.landed) said = { text: account.landed, bad: true };
draw();
