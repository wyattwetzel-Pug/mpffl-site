/* Opens an added league on MPFFL's own pages (league.html?l=<league>#bracket). It reads the league from its site, puts it in the
   shape MPFFL's pages read (world.js), then loads MPFFL's menu and scripts as index.html lists them, leaving out the ones that hold
   MPFFL's own teams, players, votes and news. A change to MPFFL's pages shows up here too. */
import { tint } from "./tint.js";
import { siteOf } from "./connectors/index.js";
import * as account from "./account.js";
import * as look from "./look.js";
import { build, clean, idOf, numberOf, roundNames } from "./world.js";
import { make as sleeperLive } from "./sleeper-live.js";
import { makeAccount } from "./club.js";
import { NAMES, money, sign } from "./money.js";

const id = new URLSearchParams(location.search).get("l") || "";
// MPFFL's own data, sign-ins and pictures of its players. None of it is loaded here.
const NOT_OURS = ["online-config.js", "data.js", "moves.js", "espn.js", "rules.js", "past.js", "owners.js", "hall.js", "transactions.js", "account.js", "brand.js"];

const elsewhere = (where) => { location.replace(where); return new Promise(() => {}); }; // stops here while the next page opens
function fail(message) {
  const box = document.getElementById("opening") || document.body.appendChild(document.createElement("p"));
  box.id = "opening";
  box.textContent = "";
  box.append(message, document.createElement("br"));
  const again = Object.assign(document.createElement("a"), { href: location.href, textContent: "Try again" });
  again.addEventListener("click", (event) => { event.preventDefault(); location.reload(); });
  box.append(again, " · ", Object.assign(document.createElement("a"), { href: "leagues/#", textContent: "My Leagues" }));
}

// A round badge with the team's first letter, for a team with no logo yet.
const COLORS = ["#2f6540", "#7c2a38", "#2c4f86", "#8a6a1f", "#573a8a", "#1f6a6e", "#9a4a16", "#4a4a50"];
function badge(name, n) {
  const letter = [...name].find((c) => /[\p{L}\p{N}]/u.test(c))?.toUpperCase() || "?";
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="400" height="400"><circle cx="50" cy="50" r="46" fill="${COLORS[n % COLORS.length]}" stroke="#d4ae5c" stroke-width="5"/>` +
    `<text x="50" y="67" font-family="Georgia, serif" font-size="50" font-weight="700" fill="#f3ede0" text-anchor="middle">${letter}</text></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg).replace(/[()']/g, (c) => `%${c.charCodeAt(0).toString(16)}`)}`;
}

// MPFFL colors its divisions by name; the same rules are written again under this league's division names.
function colorDivisions(divisions) {
  const NAMES = ["Crimson", "Ivory", "Nova", "Opal"];
  const again = (rules) => [...rules].map((rule) => {
    if (rule.cssRules && rule.conditionText !== undefined) { const inside = again(rule.cssRules); return inside && `@media ${rule.conditionText} {${inside}}`; }
    if (!rule.selectorText?.includes("[data-division=")) return "";
    return divisions.map((d, i) => {
      const from = `[data-division="${NAMES[i % 4]}"]`;
      return rule.selectorText.includes(from) ? rule.cssText.replaceAll(from, `[data-division="${CSS.escape(d)}"]`) : "";
    }).join("");
  }).join("");
  const style = document.createElement("style");
  style.textContent = [...document.styleSheets].map((sheet) => { try { return again(sheet.cssRules); } catch { return ""; } }).join("");
  document.head.append(style);
}

// MPFFL's pages say "MPFFL" and "ESPN" here and there. Here they say this league's name, and the site it plays on.
function rename(name, site) {
  const own = money().names; // the league's words for holdovers and the rest
  const words = Object.entries({ holdovers: "holdover", toppers: "topper" }).filter(([k]) => own[k] !== NAMES[k])
    .flatMap(([k, usual]) => [[new RegExp(`\\b${NAMES[k]}(?=s?\\b)`, "g"), own[k]], [new RegExp(`\\b${usual}(?=s?\\b)`, "g"), own[k]]]);
  const swaps = [[/MPFFL/g, name], [/BUK Token/g, own.tokens], ...words, ...(site === "ESPN" ? [] : [[/ESPN/g, site]])];
  const OWN = ".lgset, textarea, input, script, style, .newsbody, [data-own]"; // words people typed stay as they are
  const swap = (text) => swaps.reduce((t, [from, to]) => t.replace(from, () => to), text);
  const done = new WeakMap(); // what each piece of text was turned into, so a name with the old word in it isn't swapped twice
  const fix = (node) => {
    if (!/MPFFL|ESPN|BUK Token|holdover|topper/i.test(node.nodeValue) || done.get(node) === node.nodeValue || node.parentElement?.closest(OWN)) return;
    node.nodeValue = swap(node.nodeValue);
    done.set(node, node.nodeValue);
  };
  const sweep = (root) => {
    if (root.nodeType === Node.TEXT_NODE) return fix(root);
    if (root.nodeType !== Node.ELEMENT_NODE) return;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) fix(walker.currentNode);
    for (const el of root.querySelectorAll("[aria-label], [title], [placeholder], [alt]")) {
      for (const at of ["aria-label", "title", "placeholder", "alt"]) if (/MPFFL|ESPN/.test(el.getAttribute(at) || "")) el.setAttribute(at, swap(el.getAttribute(at)));
    }
  };
  sweep(document.body);
  const watcher = new MutationObserver((changes) => {
    for (const c of changes) if (c.type === "characterData") fix(c.target); else c.addedNodes.forEach(sweep);
    watcher.takeRecords(); // not our own changes
  });
  watcher.observe(document.body, { childList: true, characterData: true, subtree: true });
}

// The left bar with the pages the admin turned off, renamed or moved.
function arrange() {
  const nav = document.querySelector("#sidebar nav");
  const link = (page) => nav.querySelector(`[data-page="${page}"]`);
  for (const keys of Object.values(look.MENU)) {
    const links = keys.map((k) => link(look.PAGE[k])).filter(Boolean);
    const spots = links.map((a) => { const spot = document.createComment(""); a.replaceWith(spot); return [spot, spot]; });
    const inOrder = look.order().filter((k) => keys.includes(k)).map((k) => [k, links.find((a) => a.dataset.page === look.PAGE[k])]).filter(([, a]) => a);
    inOrder.forEach(([k, a], i) => {
      a.hidden = !look.isOn(k);
      a.dataset.usual ??= a.querySelector("span").textContent;
      a.querySelector("span").textContent = clean(look.get("labels")[k], 24) || a.dataset.usual;
      spots[i][0].replaceWith(a);
    });
  }
  for (const a of document.querySelectorAll(".appbar a[data-page]")) { // the bar along the bottom of a phone
    const key = Object.keys(look.PAGE).find((k) => look.PAGE[k] === a.dataset.page);
    if (key) a.hidden = !look.isOn(key);
  }
  for (const group of nav.querySelectorAll(".group")) group.hidden = ![...group.querySelectorAll(".subitems a")].some((a) => !a.hidden);
}

const script = (src) => new Promise((done, bad) => {
  const el = document.createElement("script");
  el.src = src;
  el.async = false; // they run in the order they are listed
  el.onload = done;
  el.onerror = () => bad(new Error(`Could not load ${src}`));
  document.body.append(el);
});

// The Hall of Fame figures: what every player scored for each team, week by week.
async function hall(live, league, before, world) {
  const book = { season: league.season, through: league.week, weeks: Math.min(league.week, league.regularWeeks), past: {}, now: {}, playoffs: {} };
  const place = (n) => idOf(n);
  const tally = (weeks, of, rename) => {
    const teams = {};
    const names = roundNames(of.rounds.length);
    weeks.forEach((list, i) => {
      const week = i + 1;
      for (const [roster, players] of Object.entries(list)) {
        const team = rename(roster);
        if (!team) continue;
        const round = of.rounds.findIndex((w) => w.includes(week));
        const real = round >= 0 && of.games.some((g) => g.week === week && g.kind === "playoff" && g.away && (g.home === roster || g.away === roster));
        if (week > of.regularWeeks && !real) continue;
        const rows = (teams[team] ||= new Map());
        if (real && of === league) book.playoffs[team] = (book.playoffs[team] || 0) + 1;
        for (const p of players) {
          if (!rows.has(p.name)) rows.set(p.name, { name: p.name, pos: p.pos, reg: 0, post: 0, title: 0, rounds: [], weeks: 0, games: 0, starts: 0, possible: 0, rank: null });
          const row = rows.get(p.name);
          if (week <= of.regularWeeks) {
            row.reg += p.points;
            row.weeks++;
            if (p.points) row.games++;
            if (p.starter) row.starts++;
          } else {
            row.post += p.points;
            row.rounds.push(p.points);
            if (names[round] === "Title" && p.starter) row.title = p.points;
          }
        }
      }
    });
    const done = Math.min(weeks.length, of.regularWeeks);
    return Object.fromEntries(Object.entries(teams).map(([t, rows]) => [t, [...rows.values()].map((r) => ({ ...r, reg: Math.round(r.reg * 100) / 100, post: Math.round(r.post * 100) / 100, possible: Math.max(0, done - (done > 8 ? 1 : 0)) }))]));
  };
  const [now, then] = await Promise.all([live.rosterWeeks(league.id, league.season), before ? live.rosterWeeks(before.id, before.season).catch(() => null) : null]);
  book.now = tally(now, league, place);
  if (then) book.past = { [before.season]: tally(then, before, (n) => before.renamed.get(n)) };
  const title = world.teams.map((t) => t.seasons[league.season].find((g) => g.round === "Title" && g.pf > g.pa) && t.id).find(Boolean);
  book.champion = title || null;
  return book;
}

async function open() {
  await account.start();
  if (!id) return elsewhere("leagues/#");
  if (!account.signedIn()) return elsewhere(`leagues/#l/${encodeURIComponent(id)}/${location.hash.slice(1)}`);
  const home = await account.call("my_home");
  const row = home.leagues.find((l) => l.id === id);
  if (!row) return elsewhere("leagues/#");
  const site = siteOf(row.site);
  const [league, , shell] = await Promise.all([site.load(row.site_id), look.load(row.id),
    fetch("index.html").then((r) => (r.ok ? r.text() : Promise.reject(new Error("The menu did not load"))))]);
  const [before] = await Promise.all([league.previous ? site.load(league.previous.id, { season: league.previous.season }).catch(() => null) : null, look.dress(league), look.fetchPhotos(league.teams.map((t) => `team-${t.id}-coach`))]);

  const { LEAGUE, GUEST } = build({ league, before, row, site });
  const marks = Object.fromEntries(league.teams.map((t, i) => [idOf(t.id), badge(GUEST.names[idOf(t.id)], i)]));
  const byId = Object.fromEntries(league.teams.map((t) => [idOf(t.id), t]));
  const kitPhoto = (team, k) => look.photo(`team-${numberOf(team)}-${k}`);
  Object.assign(GUEST, {
    logo: (team) => byId[team]?.logo || marks[team] || "art/laurel.svg",
    uniform: (team, away) => { const jersey = (away && kitPhoto(team, "kit2")) || kitPhoto(team, "kit1"); return jersey ? { jersey } : null; },
    kitYears: [league.season],
    kit: (team) => ({ logo: GUEST.logo(team), looks: look.KITS.map(([k, name], i) => {
      const helmet = kitPhoto(team, look.HELMETS[i][0]) || null;
      return { look: ["home", "away", "alt"][i], name, helmet, jersey: kitPhoto(team, k) || null, pants: kitPhoto(team, look.PANTS[i][0]) || null, backs: { helmet: helmet && { src: helmet, flip: true }, jersey: null, pants: null } };
    }).filter((l) => l.helmet || l.jersey || l.pants) }),
    isOff: (page) => { if (page === "moves") return true; const key = Object.keys(look.PAGE).find((k) => look.PAGE[k] === page); return Boolean(key) && !look.isOn(key); },
    offPage: (page) => `<h1>${clean(look.label(Object.keys(look.PAGE).find((k) => look.PAGE[k] === page)) || "Moves")}</h1><section class="card"><p>The league’s admin has turned this page off.</p></section>`,
  });

  const live = row.site === "sleeper" ? sleeperLive({ site, id: row.site_id, names: GUEST.names, league }) : null;
  Object.assign(window, {
    MPFFL_ONLINE: true, LEAGUE, GUEST, MOVES: { revision: 0, moves: [] }, PAST: { auctions: {}, seasons: {} }, HALL: { season: league.season, through: 0, weeks: 0, past: {}, now: {}, playoffs: {} },
    CO_OWNERS: {}, RULES: "",
  });
  if (live) window.ESPN_LIVE = live;
  window.ACCOUNT = makeAccount({ league, row, home, site, GUEST, arrange, clean });

  // MPFFL's menu and page, exactly as index.html has them.
  const page = new DOMParser().parseFromString(shell, "text/html");
  const files = [...page.querySelectorAll("body script[src]")].map((s) => s.getAttribute("src")).filter((s) => !NOT_OURS.includes(s) && !(live && s === "espn-live.js"));
  page.querySelectorAll("script").forEach((s) => s.remove());
  document.getElementById("opening")?.remove();
  document.documentElement.dataset.guest = row.site;
  document.body.append(...[...page.body.childNodes].map((n) => document.adoptNode(n)));
  for (const brand of document.querySelectorAll(".brand")) {
    if (league.logo) brand.querySelector("img").src = league.logo;
    brand.querySelector("span").textContent = GUEST.name;
    brand.classList.toggle("longname", GUEST.name.length > 9);
  }
  const more = Object.assign(document.createElement("a"), { className: "myleagues", href: "leagues/#", textContent: "My Leagues" });
  document.querySelector(".legal").prepend(more, " · ");
  look.paint();
  tint(document.documentElement.dataset.look);
  arrange();
  colorDivisions(LEAGUE.divisions);

  // Each page's words use this league's names. The first live numbers are waited for, so pages open full.
  rename(GUEST.name, site.name);
  if (league.season !== 2026) window.PRESEASON = null;
  if (!live) await script("espn-live.js");
  const fetched = window.ESPN_LIVE.latest(null).then((d) => { window.ESPN = d; }).catch((e) => console.warn("No live numbers:", e.message));
  const moves = window.ESPN_LIVE.transactions(null).then((d) => { window.TRANSACTIONS = d; }).catch(() => {});
  await Promise.race([Promise.all([fetched, moves]), new Promise((r) => setTimeout(r, 12000))]);
  window.TRANSACTIONS ||= { updated: "", season: league.season, entries: [], missingTrades: 0 };
  sign(LEAGUE, window.ESPN);
  await Promise.all(files.filter((f) => f !== "espn-live.js").map(script));
  if (league.season !== 2026) window.PRESEASON = null;

  // Pictures and figures no page has to wait for.
  look.fetchPhotos(league.teams.flatMap((t) => look.UNIFORM.map((k) => `team-${t.id}-${k}`))).catch(() => {});
  if (live) hall(live, league, before, LEAGUE).then((h) => { window.HALL = h; }).catch((e) => console.warn("No Hall of Fame figures:", e.message));
}

open().catch((error) => {
  if (!account.signedIn()) return elsewhere(`leagues/#l/${encodeURIComponent(id)}/${location.hash.slice(1)}`);
  console.error(error);
  fail(["LeagueError", "AccountError"].includes(error.constructor.name) ? error.message : "Something went wrong opening this league.");
});
