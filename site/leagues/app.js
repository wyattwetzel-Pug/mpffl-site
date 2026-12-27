import { SITES, siteOf, LeagueError } from "./connectors/index.js";
import * as account from "./account.js";
import { AccountError, call } from "./account.js";
import * as look from "./look.js";

const page = document.getElementById("page");
const side = document.getElementById("side");
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

let home = { leagues: [], requests: [] }; // the signed-in person's leagues, and the ones they are waiting to get into
let shown = ""; // what the page last drew, so a refresh with nothing new leaves it alone
let turn = 0; // goes up with every page opened, so a slow answer for an old page is dropped
let said = null; // { text, bad }: a message for the top of the next page drawn
const NOTHING = { site: "sleeper", typed: "", busy: false, error: "", found: null };
let adding = { ...NOTHING };

/* ---------- addresses: #join, #add. #l/<league>/bracket opens that league, on the pages in league.html ---------- */

const here = () => {
  const [first, id, ...rest] = location.hash.slice(1).split("/").map((part) => { try { return decodeURIComponent(part); } catch { return part; } });
  return first === "l" && id ? { id, name: "league", rest } : { name: ["join", "add"].includes(first) ? first : "start", rest: [] };
};
// The addresses these pages had before leagues opened on MPFFL's pages, and the one in emails (people).
const OLD = { people: "account/members", playoffs: "bracket", standings: "home", matchups: "league", matchup: "league", teams: "home", team: "teams", champions: "awards", kits: "home", info: "account" };
const pageOf = ([name = "", ...rest]) => (name === "team" ? `teams/t${rest[0] || ""}` : Object.hasOwn(OLD, name) ? OLD[name] : [name, ...rest].join("/"));

/* ---------- pieces ---------- */

const logo = (t, cls = "") => `<span class="logo ${cls}${t.own ? " own" : ""}" aria-hidden="true">${t.own ? "" : `<i>${esc([...(t.name || "?")][0].toUpperCase())}</i>`}${t.logo ? `<img src="${esc(t.logo)}" alt="" loading="lazy">` : ""}</span>`;
const head = (title, line = "") => `<header class="head"><h1>${esc(title)}</h1>${line ? `<p>${esc(line)}</p>` : ""}</header>`;
const notice = (text, bad) => `<p class="notice${bad ? " bad" : ""}" role="${bad ? "alert" : "status"}">${esc(text)}</p>`;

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

function drawSide() {
  const at = here();
  const item = (href, name, label, on) => `<a href="${esc(href)}"${on ? ' aria-current="page"' : ""}>${icon(name)}<span>${label}</span></a>`;
  side.innerHTML = `<a class="brand" href="#"><img src="art/laurel.svg" alt=""><span>Pug Fantasy</span></a><nav aria-label="Pages">` +
    item("#", "leagues", account.signedIn() ? "My Leagues" : "Start", at.name === "start") +
    item("#join", "join", "Join a League", at.name === "join") + item("#add", "add", "Add a League", at.name === "add") + "</nav>" +
    `<div class="foot">${account.signedIn() ? `<small>${esc(account.me().email)}</small><button type="button" data-act="out">Sign out</button>` : ""}` +
    `<button type="button" data-act="theme">${window.THEME.now() === "dark" ? "Light mode" : "Dark mode"}</button></div>`;
  document.getElementById("top-name").textContent = "Pug Fantasy";
  document.title = "Pug Fantasy";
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

/* ---------- drawing ---------- */

// Draws the page if it changed. What someone has typed or picked stays when the same page is drawn again.
let drawn = "";
function put(html) {
  const top = said ? notice(said.text, said.bad) : "";
  if (top + html === shown) return;
  const same = drawn === location.hash;
  const typed = same ? [...page.querySelectorAll("input[id]")].map((x) => [x.id, x.value]) : [];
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
  drawSide();
  if (!account.signedIn()) {
    home = { leagues: [], requests: [] };
    if (at.name === "start") return put(head("Welcome", "Your fantasy football league, all in one place.") + choices());
    return put(signInPage(TITLES[at.name] || "Open Your League"));
  }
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
    if (home.leagues.some((l) => l.id === at.id)) return location.replace(`../league.html?l=${encodeURIComponent(at.id)}#${pageOf(at.rest)}`);
    put(head("You're Not in This League") + (home.requests.some((r) => r.status === "waiting") ? notice("If you've asked to join, the admin still has to let you in.") : "") + choices());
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
async function run(work, done) {
  if (working) return;
  working = true;
  document.body.classList.add("busy");
  try { const text = await work(); said = done || text ? { text: done || text } : null; } catch (error) { said = { text: explain(error), bad: true }; }
  working = false;
  document.body.classList.remove("busy");
  await draw({ fresh: true });
  page.scrollIntoView();
}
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
      location.href = `../league.html?l=${encodeURIComponent(id)}#account/members`;
      return "Your league is added. Opening it…";
    });
  },
  cancel: (b) => run(() => call("cancel_request", { p_request: b.dataset.id }).then(() => ""), "Your request is cancelled."),
  retry: () => draw(),
};
document.addEventListener("click", (event) => {
  const button = event.target.closest("button[data-act]");
  if (button && !working) ACTS[button.dataset.act](button);
  if (event.target.closest("#side a") || event.target.id === "scrim") menu(false);
});
document.getElementById("menu").addEventListener("click", () => menu(!document.body.classList.contains("menu")));
document.addEventListener("keydown", (event) => { if (event.key === "Escape") menu(false); });
const value = (id) => document.getElementById(id)?.value || "";
const FORMS = {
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
// Being let into a league shows up by itself while the page is open.
setInterval(() => { if (document.visibilityState === "visible" && account.signedIn() && !working && here().name === "start") draw({ fresh: true }); }, 65 * 1000);
await account.start();
if (account.landed) said = { text: account.landed, bad: true };
draw();
