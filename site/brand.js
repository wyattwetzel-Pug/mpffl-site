/* MPFFL's own Branding page, for the commissioner with Admin on: the league name and colors, team names, logos, coach photos
   and jerseys, and which pages show. It shares its pages with added leagues (leagues/settings.js); database/branding.sql
   keeps what is set. Until something is set there, the site looks just as it always has. */
import * as look from "./leagues/look.js";
import { settingsPages } from "./leagues/settings.js";
import { tint } from "./leagues/tint.js";

const app = window.MPFFL_APP;
const account = window.ACCOUNT;
const H = window.HELMETS;
const L = window.LEAGUE;
const TABS = { style: "Look", teams: "Teams & Photos", pages: "Pages" };
const ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 4c-5 1.500-9.500 5.500-11.500 9.500l2.500 2.500C15 14 18.500 9 20 4Z"/><path d="M8 14.500c-2.500 0-3.500 1.800-3.500 3.500 0 1-.5 1.700-1.500 2 4 1 8-.5 7.500-4"/></svg>';
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const to = (...parts) => `#${parts.map(encodeURIComponent).join("/")}`;
const NAMES = { league_look: "mpffl_view", league_photos: "mpffl_pictures" };
look.use((name, { p_league, ...args }) => account.rpc(NAMES[name], args));

const usual = app.names(); // the names before any change
const league = { name: "MPFFL", siteName: "MPFFL", teams: L.teams.map((t) => ({ id: t.id, owner: t.owner, name: usual[t.id] || t.owner })) };
let ready = false; // false until the database step has been run
let pane = { hash: "", html: "" };
let stale = false; // a change the other pages were not drawn with
let working = false;
let turn = 0;

const shown = () => location.hash.split("/")[0] === "#branding";
const rest = () => { const [, tab, ...more] = location.hash.slice(1).split("/"); return [tab || "style", ...more]; };
const notice = (text, bad) => `<p class="notice${bad ? " bad" : ""}" role="${bad ? "alert" : "status"}">${esc(text)}</p>`;
const logo = (t, cls = "") => `<span class="lglogo ${cls}"><img src="${esc(H.logo(t.id))}" alt=""></span>`;
const settings = settingsPages({ esc, notice, icon: () => "", logo, league, site: { name: "ESPN" }, row: {}, to, tabs: TABS, own: true });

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
  await look.fetchPhotos(["logo", ...ids.flatMap((id) => [`team-${id}-logo`, `team-${id}-coach`, ...look.KITS.map(([k]) => `team-${id}-${k}`)])]);
  league.name = look.text("name") || "MPFFL";
  for (const t of league.teams) {
    const mine = look.get("teams")[t.id] || {};
    const at = (part) => look.photo(`team-${t.id}-${part}`);
    t.name = mine.name || usual[t.id] || t.owner;
    t.coach = mine.coach || "";
    app.team(t.id, { name: mine.name, coach: mine.coach, photo: at("coach") });
    H.own(t.id, { logo: at("logo"), home: at("kit1"), away: at("kit2"), alt: at("kit3") });
  }
  if (look.photo("logo")) for (const img of document.querySelectorAll(".brand img")) { img.src = look.photo("logo"); img.style.objectFit = "contain"; }
  rename(league.name);
  paint();
  app.redraw();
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
  const typed = pane.hash === hash && !forget ? [...box.querySelectorAll("input[id]:not([type=file])")].map((x) => [x.id, x.value]) : [];
  pane = { hash, html };
  box.innerHTML = html;
  box.dataset.drawn = "yes";
  for (const [id, value] of typed) { const field = document.getElementById(id); if (field && value) field.value = value; }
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
async function change(work, done = "Saved.") {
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
const save = (part, done) => change(() => account.rpc("mpffl_save", { p_change: part }), done);
const savePhoto = (spot, data) => account.rpc("mpffl_save_photo", { p_spot: spot, p_data: data });
const value = (id) => document.getElementById(id)?.value.trim() || "";

const ACTS = {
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
  unphoto: (b) => { if (confirm("Remove this photo?")) change(() => savePhoto(b.dataset.spot, null), "Photo removed."); },
};
const FORMS = {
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
document.addEventListener("change", (event) => {
  if (!shown() || !event.target.closest(".lgset")) return;
  const { spot, kind, label } = event.target.dataset;
  const file = spot && event.target.files[0];
  if (file) change(async () => savePhoto(spot, await look.shrink(file, kind)), "Photo saved.");
  if (label) save({ labels: { ...look.get("labels"), [label]: event.target.value.trim() } });
});
// Leaving the page after a change opens the others fresh, so everything on them follows.
window.addEventListener("hashchange", () => { if (stale && !shown()) location.reload(); else menu(); });

async function load() {
  await look.load("mpffl");
  ready = true;
}

const offKey = (current) => Object.keys(look.PAGE).find((k) => look.PAGE[k] === current);
window.BRAND = {
  menu, page,
  isOff: (current) => Boolean(offKey(current)) && !look.isOn(offKey(current)),
  offPage: (current) => `<h1>${esc(look.label(offKey(current)))}</h1><section class="card"><p>The commissioner has turned this page off.</p></section>`,
};
app.redraw();
load().then(apply).catch((error) => { if (error.status !== 404) console.warn("Branding:", error.message); });
