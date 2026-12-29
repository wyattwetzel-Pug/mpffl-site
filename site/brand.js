/* MPFFL's own Branding page, for the commissioner with Admin on: the league name and colors, team names, logos, coach photos
   and jerseys, and which pages show. It shares its pages with added leagues (leagues/settings.js); database/branding.sql
   keeps what is set. Until something is set there, the site looks just as it always has. */
import * as look from "./leagues/look.js";
import { settingsPages } from "./leagues/settings.js";
import { tint } from "./leagues/tint.js";
import { edits } from "./leagues/edits.js";
import { awards, clean, cleanPlayer, madeUp, rulesPage } from "./leagues/world.js";
import { read } from "./leagues/criteria.js";

const app = window.MPFFL_APP;
const account = window.ACCOUNT;
const H = window.HELMETS;
const L = window.LEAGUE;
const TABS = { style: "Look", teams: "Teams & Photos", pages: "Pages", awards: "Awards", champions: "Champions", rules: "Rules", settings: "Settings" };
const ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 4c-5 1.500-9.500 5.500-11.500 9.500l2.500 2.500C15 14 18.500 9 20 4Z"/><path d="M8 14.500c-2.500 0-3.500 1.800-3.500 3.500 0 1-.5 1.700-1.500 2 4 1 8-.5 7.500-4"/></svg>';
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const to = (...parts) => `#${parts.map(encodeURIComponent).join("/")}`;
const NAMES = { league_look: "mpffl_view", league_photos: "mpffl_pictures", save_look: "mpffl_save", save_photo: "mpffl_save_photo" };
look.use((name, { p_league, ...args }) => account.rpc(NAMES[name], args));

const usual = app.names(); // the names before any change
const league = { name: "MPFFL", siteName: "MPFFL", season: L.season, teams: L.teams.map((t) => ({ id: t.id, owner: t.owner, name: usual[t.id] || t.owner, siteName: usual[t.id] || t.owner })) };
const coaches = Object.fromEntries(L.teams.map((t) => [t.id, app.coachPhoto(t.id)])); // their photos before any change
// The site's own picture for a spot nothing has been added to.
const current = (id, part) => (part === "logo" ? H.logo(id) : part === "coach" ? coaches[id] : H.piece(id, { h: "helmet", k: "jersey", p: "pants" }[part[0]], ["home", "away", "alt"][part.slice(-1) - 1]));
let ready = false; // false until the database step has been run
let pane = { hash: "", html: "" };
let stale = false; // a change the other pages were not drawn with
let working = false;
let turn = 0;

const shown = () => location.hash.split("/")[0] === "#branding";
const rest = () => { const [, tab, ...more] = location.hash.slice(1).split("/"); return [tab || "style", ...more]; };
const notice = (text, bad) => `<p class="notice${bad ? " bad" : ""}" role="${bad ? "alert" : "status"}">${esc(text)}</p>`;
const logo = (t, cls = "") => `<span class="lglogo ${cls}"><img src="${esc(H.logo(t.id))}" alt=""></span>`;
const settings = settingsPages({ esc, notice, icon: () => "", logo, league, site: { name: "ESPN" }, row: {}, to, tabs: TABS, own: true, current,
  winners: (title) => app.awardWinners(title), usualRules: asText(window.RULES), moneyPage: (id) => moneyPage(id),
  more: [["The 8/9 Classic", "The winner of the games between the 8th and 9th pick teams.", [], "Nobody votes on this."]] });

// The rulebook as it is, typed out the way the Rules box takes it, so it can be edited rather than started over.
function asText(html) {
  const out = [];
  for (const el of new DOMParser().parseFromString(html, "text/html").querySelectorAll("h2, h3, p, li, tr")) {
    const text = (el.tagName === "TR" ? [...el.cells].map((c) => c.textContent.trim()).join(" | ") : el.textContent).replace(/\s+/g, " ").trim();
    if (!text) continue;
    if (/^H/.test(el.tagName)) out.push("", `# ${text}`, "");
    else out.push(el.tagName === "P" ? `\n${text}\n` : `- ${text}`);
  }
  return out.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

/* ---------- salaries and contracts ---------- */

const POSITIONS = ["QB", "RB", "WR", "TE", "K"];
// MPFFL's numbers, as the site has always had them.
const USUAL = { cap: L.cap, raise: 25, tokenRaise: 20, minimums: { QB: 60, RB: 50, WR: 40, TE: 30, K: 15 } };
const sheet0 = new Map(L.teams.flatMap((t) => t.players.map((p) => [p, { salary: p.salary, through: p.through }]))); // as the league sheet has them
const keyOf = (p) => `${p.name.toLowerCase().replace(/[^a-z0-9]+/g, "")}|${p.pos}`;
const contracts = () => look.get("shows").contracts || {};
const numbers = () => {
  const saved = look.get("shows").money || {};
  const whole = (v, usual) => (Number.isInteger(v) && v >= 0 && v <= 1000000 ? v : usual);
  return { cap: whole(saved.cap, USUAL.cap) || USUAL.cap, raise: whole(saved.raise, USUAL.raise), tokenRaise: whole(saved.tokenRaise, USUAL.tokenRaise),
    minimums: Object.fromEntries(POSITIONS.map((p) => [p, whole(saved.minimums?.[p], USUAL.minimums[p])])) };
};
// Puts the saved numbers and contracts on the league before the pages count anything. True if that changed something.
let was = "";
function applyMoney() {
  const set = numbers();
  const mine = contracts();
  const now = JSON.stringify([set, mine]);
  if (now === (was || JSON.stringify([USUAL, {}]))) return false;
  was = now;
  L.cap = set.cap;
  window.LEAGUE_MONEY = set;
  for (const [p, sheet] of sheet0) {
    const own = mine[keyOf(p)];
    p.salary = Number.isInteger(own?.salary) ? own.salary : sheet.salary;
    p.through = Number.isInteger(own?.through) ? own.through : sheet.through;
  }
  return true;
}

function moneyPage(id) {
  const t = L.teams.find((x) => x.id === id);
  const box = (key, label, value) => `<div><label for="${key}">${label}</label><input id="${key}" type="number" inputmode="numeric" step="1" min="0" max="1000000" value="${value}" required></div>`;
  if (!t) {
    const set = numbers();
    return `<section class="card set"><h2>Salaries</h2><form data-form="money"><div class="numbers wide3">${box("m-cap", "Salary cap for each team ($)", set.cap)}${box("m-raise", "Holdover: added to the old salary ($)", set.raise)}${box("m-tokenRaise", "BUK Token: added to the old salary ($)", set.tokenRaise)}</div>` +
      `<p class="lead">Lowest price to keep a player ($)</p><div class="numbers five">${POSITIONS.map((p) => box(`least-${p}`, p, set.minimums[p])).join("")}</div><button class="button">Save</button></form></section>` +
      `<section class="card set"><h2>Player Contracts</h2><p class="note">Press a team to change its salaries and contracts.</p><ul class="pickteam">${[...league.teams].sort((a, b) => a.name.localeCompare(b.name))
        .map((x) => `<li><a class="card" href="${esc(to("branding", "settings", x.id))}">${logo(x, "big")}<span><b>${esc(x.name)}</b><small>${app.roster(x.id).filter((p) => p.through >= L.season).length} contracts</small></span></a></li>`).join("")}</ul></section>`;
  }
  const rows = app.roster(id).filter((p) => p.through >= L.season).sort((a, b) => POSITIONS.indexOf(a.pos) - POSITIONS.indexOf(b.pos) || b.salary - a.salary).map((p) => {
    const years = [...new Set([...Array.from({ length: 4 }, (_, i) => L.season + i), p.through])].sort();
    return `<li data-player="${esc(keyOf(p))}"><div class="who"><b>${esc(p.name)}</b><small>${esc(p.pos)}</small></div>` +
      `<label class="dollars"><span aria-hidden="true">$</span><input id="c-${esc(keyOf(p))}" type="number" inputmode="numeric" step="1" min="0" max="100000" value="${p.salary}" required aria-label="Salary for ${esc(p.name)}"></label>` +
      `<select id="y-${esc(keyOf(p))}" aria-label="Last season of ${esc(p.name)}'s contract">${years.map((y) => `<option value="${y}"${y === p.through ? " selected" : ""}>Through ${y}</option>`).join("")}</select></li>`;
  }).join("");
  return `<p class="back set"><a href="${esc(to("branding", "settings"))}">← Settings</a></p><section class="card set"><h2>${esc(league.teams.find((x) => x.id === id).name)}</h2>` +
    `<p class="note">These start out as the contracts on the site now. Changes here count everywhere on the site.</p><form data-form="contracts" data-team="${esc(id)}"><ul class="rows signlist">${rows}</ul><button class="button">Save contracts</button></form></section>`;
}

/* ---------- the league's awards and champions ---------- */

// The sheet's awards, with the ones the commissioner added.
const sheetAwards = JSON.stringify(L.awards);
let addedAwards = false;
function applyAwards() {
  const owners = Object.fromEntries(L.teams.map((t) => [t.id, t.owner]));
  const added = awards(owners, (id) => id).filter((a) => a.rows.length || Object.hasOwn(madeUp(), a.title));
  if (!added.length && !addedAwards) return;
  addedAwards = added.length > 0;
  const all = JSON.parse(sheetAwards);
  for (const a of added) {
    let have = all.find((x) => x.title.toLowerCase() === a.title.toLowerCase());
    if (!have) all.push((have = { title: a.title, columns: a.columns, rows: [] }));
    have.rows.push(...a.rows.map((row) => have.columns.map((c) => row[a.columns.indexOf(c)] ?? "")));
  }
  L.awards.splice(0, L.awards.length, ...all);
  for (const x of look.list("awards")) if (x.player && /^\d{1,9}$/.test(x.pid)) L.photos[cleanPlayer(x.player)] = x.pid;
}

/* ---------- putting what is set on the site ---------- */

function arrange() {
  const nav = document.querySelector("#sidebar nav");
  for (const keys of Object.values(look.MENU)) {
    const links = keys.map((k) => nav.querySelector(`[data-page="${look.PAGE[k]}"]`)).filter(Boolean);
    const spots = links.map((a) => { const spot = document.createComment(""); a.replaceWith(spot); return spot; });
    const inOrder = look.order().filter((k) => keys.includes(k)).map((k) => [k, links.find((a) => a.dataset.page === look.PAGE[k])]).filter(([, a]) => a);
    inOrder.forEach(([k, a], i) => {
      a.hidden = !look.isOn(k);
      a.dataset.usual ??= a.querySelector("span").textContent;
      a.querySelector("span").textContent = String(look.get("labels")[k] || a.dataset.usual).slice(0, 24);
      spots[i].replaceWith(a);
    });
  }
  for (const group of nav.querySelectorAll(".group")) group.hidden = ![...group.querySelectorAll(".subitems a")].some((a) => !a.hidden);
  for (const a of document.querySelectorAll(".appbar a[data-page]")) {
    const key = Object.keys(look.PAGE).find((k) => look.PAGE[k] === a.dataset.page);
    if (key) a.hidden = !look.isOn(key);
  }
}

// The league's new name wherever the pages say MPFFL.
let called = "MPFFL";
function rename(name) {
  const fix = (node) => {
    if (node.nodeValue.includes("MPFFL") && !node.parentElement?.closest(".lgset, textarea, input, script, style, .newsbody")) node.nodeValue = node.nodeValue.replaceAll("MPFFL", () => called);
  };
  const sweep = (root) => {
    if (root.nodeType === Node.TEXT_NODE) return fix(root);
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) fix(walker.currentNode);
  };
  called = name;
  if (name === "MPFFL" || name.includes("MPFFL")) return;
  sweep(document.body);
  new MutationObserver((changes) => { for (const c of changes) if (c.type === "characterData") fix(c.target); else c.addedNodes.forEach(sweep); })
    .observe(document.body, { childList: true, characterData: true, subtree: true });
}

function paint() {
  look.paint();
  tint(document.documentElement.dataset.look);
  arrange();
}

async function apply() {
  const ids = league.teams.map((t) => t.id);
  await look.fetchPhotos(["logo", ...ids.flatMap((id) => [`team-${id}-logo`, `team-${id}-coach`, ...look.UNIFORM.map((k) => `team-${id}-${k}`)])]);
  league.name = look.text("name") || "MPFFL";
  for (const t of league.teams) {
    const mine = look.get("teams")[t.id] || {};
    const at = (part) => look.photo(`team-${t.id}-${part}`);
    t.name = mine.name || usual[t.id] || t.owner;
    t.coach = mine.coach || "";
    app.team(t.id, { name: mine.name, coach: mine.coach, photo: at("coach") });
    H.own(t.id, { logo: at("logo"), home: at("kit1"), away: at("kit2"), alt: at("kit3"),
      helmets: { home: at("helmet1"), away: at("helmet2"), alt: at("helmet3") }, pants: { home: at("pants1"), away: at("pants2"), alt: at("pants3") } });
  }
  if (look.photo("logo")) for (const img of document.querySelectorAll(".brand img")) { img.src = look.photo("logo"); img.style.objectFit = "contain"; }
  rename(league.name);
  paint();
  applyAwards();
  if (applyMoney()) app.rebuild(); else app.redraw();
}

/* ---------- the page ---------- */

// Its styles are the added leagues' ones, on only while the page is open.
const sheet = Object.assign(document.createElement("link"), { rel: "stylesheet", href: "leagues/guest.css" });
const colors = document.createElement("style");
colors.textContent = 'html[data-look="navy"]{--tab:#2c4f86}html[data-look="maroon"]{--tab:#7c2a38}html[data-look="purple"]{--tab:#573a8a}html[data-look="teal"]{--tab:#1f6a6e}html[data-look="orange"]{--tab:#9a4a16}html[data-look="black"]{--tab:#4a4a50}html[data-look] .sidebar{background-blend-mode:luminosity}.sidebar nav #branding-link{margin:6px 0 0}';
document.head.append(colors);

function menu() {
  const have = document.getElementById("branding-link");
  if (!account.isAdmin()) have?.remove();
  else if (!have) document.getElementById("account-link")?.insertAdjacentHTML("afterend", `<a id="branding-link" href="#branding" data-page="branding">${ICON}<span>Branding</span></a>`);
  if (shown()) { if (!sheet.isConnected) document.head.append(sheet); } else sheet.remove();
}

async function fill({ forget = false } = {}) {
  const hash = location.hash;
  const mine = ++turn;
  const [tab, ...more] = rest();
  if (!account.isAdmin() || !shown() || !Object.hasOwn(TABS, tab)) return;
  let html;
  try {
    if (!ready) await load();
    html = await settings.draw([tab, ...more]);
  } catch (error) {
    html = notice(error.status === 404 ? "Run database/branding.sql in Supabase first." : error.message, true);
  }
  const box = document.getElementById("lgset");
  if (mine !== turn || location.hash !== hash || !box) return;
  if (pane.hash === hash && pane.html === html && box.dataset.drawn && !forget) return;
  const typed = pane.hash === hash && !forget ? [...box.querySelectorAll("input[id]:not([type=file]), textarea[id], select[id]")].map((x) => [x.id, x.value]) : [];
  pane = { hash, html };
  box.innerHTML = html;
  box.dataset.drawn = "yes";
  for (const [id, value] of typed) { const field = document.getElementById(id); if (field && value) field.value = value; }
  box.querySelectorAll("textarea[data-own]").forEach(settings.check);
  settings.awardForm();
}

function page() {
  if (account.isAdmin()) queueMicrotask(() => fill());
  return `<div class="acct"><header class="accttop"><p class="acctkick"><img src="${esc(look.photo("logo") || "art/laurel.svg")}" alt="">${esc(league.name)}</p><h1>Branding</h1><p class="acctsub">Make this site look like your league.</p></header>` +
    (account.isAdmin() ? `<div class="lgset nohelm" id="lgset">${pane.hash === location.hash ? pane.html : '<p class="note mid" role="status">Loading…</p>'}</div>`
      : '<section class="card account"><p>Only the commissioner can change how the league looks.</p></section>') + "</div>";
}

/* ---------- the commissioner's changes ---------- */

let fade = 0;
function toast(text, bad) {
  let box = document.getElementById("toast");
  if (!box) { box = document.createElement("div"); box.id = "toast"; box.setAttribute("role", "status"); document.body.append(box); }
  box.textContent = text;
  box.className = bad ? "bad" : "";
  clearTimeout(fade);
  fade = setTimeout(() => box.remove(), bad ? 9000 : 3000);
}
async function run(work, done) {
  if (working) return;
  working = true;
  let ok = true;
  try {
    await work();
    await look.load("mpffl");
    await apply();
    paint();
    stale = true;
    toast(done);
  } catch (error) { ok = false; toast(error.message, true); }
  working = false;
  await fill({ forget: ok });
}
// A change to save, and anything else that goes with it (a photo).
const change = (part, done = "Saved.", also) => run(async () => {
  if (part) await account.rpc("mpffl_save", { p_change: part });
  if (also) await also();
}, done);
const save = change;
const savePhoto = (spot, data) => account.rpc("mpffl_save_photo", { p_spot: spot, p_data: data });
const value = (id) => document.getElementById(id)?.value.trim() || "";
const shared = edits({ id: "mpffl", league, settings, change, savePhoto: (spot, data) => savePhoto(spot, data), toast: (text, bad) => toast(text, bad), to });
const saveMoney = (part) => change({ shows: { ...look.get("shows"), ...part } });

const ACTS = {
  ...shared.ACTS,
  page: (b) => save({ pages: { ...look.get("pages"), [b.dataset.tab]: !look.isOn(b.dataset.tab) } }, `${look.label(b.dataset.tab)} is ${look.isOn(b.dataset.tab) ? "off" : "on"}.`),
  move: (b) => {
    const all = look.order();
    const near = all.filter((t) => Object.values(look.MENU).find((keys) => keys.includes(b.dataset.tab)).includes(t));
    const other = near[near.indexOf(b.dataset.tab) + Number(b.dataset.by)];
    if (!other) return;
    const [i, j] = [all.indexOf(b.dataset.tab), all.indexOf(other)];
    [all[i], all[j]] = [all[j], all[i]];
    save({ order: all });
  },
  color: (b) => save({ color: b.dataset.color }),
  unphoto: (b) => { if (confirm("Remove this photo?")) change(null, "Photo removed.", () => savePhoto(b.dataset.spot, null)); },
};
const FORMS = {
  ...shared.FORMS,
  money: (form) => {
    const typed = (id) => form.querySelector(`#${id}`).valueAsNumber;
    saveMoney({ money: { cap: typed("m-cap"), raise: typed("m-raise"), tokenRaise: typed("m-tokenRaise"), minimums: Object.fromEntries(POSITIONS.map((p) => [p, typed(`least-${p}`)])) } });
  },
  contracts: (form) => {
    const mine = { ...contracts() };
    for (const li of form.querySelectorAll("[data-player]")) {
      const key = li.dataset.player;
      const salary = li.querySelector("input").valueAsNumber;
      const through = Number(li.querySelector("select").value);
      const sheet = [...sheet0].find(([p]) => keyOf(p) === key)?.[1];
      // Only what differs from the league sheet is kept, so the sheet's later updates still come through.
      if (sheet && sheet.salary === salary && sheet.through === through) delete mine[key]; else mine[key] = { salary, through };
    }
    saveMoney({ contracts: mine });
  },
  name: () => save({ name: value("league-name") === "MPFFL" ? "" : value("league-name") }),
  team: (form) => {
    const id = form.dataset.team;
    const name = value("team-name");
    save({ teams: { ...look.get("teams"), [id]: { name: name === (usual[id] || "") ? "" : name, coach: value("team-coach") } } });
  },
};

document.addEventListener("click", (event) => {
  const button = shown() && event.target.closest(".lgset button[data-lg]");
  if (button) ACTS[button.dataset.lg]?.(button);
});
document.addEventListener("submit", (event) => {
  const form = event.target.closest(".lgset form[data-form]");
  if (!form || !shown()) return;
  event.preventDefault();
  FORMS[form.dataset.form]?.(form);
});
document.addEventListener("input", (event) => { if (shown() && event.target.matches(".lgset textarea[data-own]")) settings.check(event.target); });
document.addEventListener("change", (event) => {
  if (!shown() || !event.target.closest(".lgset")) return;
  const { spot, kind, label } = event.target.dataset;
  const file = spot && event.target.files[0];
  if (file) change(null, "Photo saved.", async () => savePhoto(spot, await look.shrink(file, kind)));
  if (event.target.id === "f-title") settings.awardForm();
  if (event.target.id === "n-kind") settings.check(document.getElementById("n-text"));
  if (label) save({ labels: { ...look.get("labels"), [label]: event.target.value.trim() } });
});
// Leaving the page after a change opens the others fresh, so everything on them follows.
window.addEventListener("hashchange", () => { if (stale && !shown()) location.reload(); else menu(); });

async function load() {
  await look.load("mpffl");
  ready = true;
}

const offKey = (current) => Object.keys(look.PAGE).find((k) => look.PAGE[k] === current);
const wordsOf = (title) => clean(String(look.get("criteria")[title] || "").trim().replace(/[ ,.]*\s*\n\s*/g, " · "), 1500);
window.BRAND = {
  menu, page, madeUp,
  // The rulebook, once it has been changed; until then the site's own page stands.
  rules: () => { const text = look.text("rules"); return text && text.trim() !== asText(window.RULES) ? rulesPage(text) : ""; },
  criteria: (award) => { const words = look.get("criteria")[award]; return typeof words === "string" && words ? read(award, words, { preseason: Boolean(window.PRESEASON) }).plan : null; },
  criteriaWords: wordsOf,
  isOff: (current) => Boolean(offKey(current)) && !look.isOn(offKey(current)),
  offPage: (current) => `<h1>${esc(look.label(offKey(current)))}</h1><section class="card"><p>The commissioner has turned this page off.</p></section>`,
};
app.redraw();
load().then(apply).catch((error) => { if (error.status !== 404) console.warn("Branding:", error.message); });
