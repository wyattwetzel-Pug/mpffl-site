/* How a league looks here: what its admin has set, and the photos they have added. A new league starts plain, with no photos. */
import { call as ask } from "./account.js";

export let call = ask;
// MPFFL keeps its own look in its own part of the database (brand.js).
export const use = (other) => { call = other; };

// Pages that can be turned on and off. A new league starts with all of them on, and its admin turns off what they don't want.
// MENU: where each is in the left bar. PAGE: its address on MPFFL's pages, which every league uses (league.html).
export const TABS = {
  standings: "Standings", playoffs: "Playoffs", gotw: "GOTW", news: "News", stats: "Legacy", coaches: "Coaches", auction: "Auction", draft: "Draft", awards: "Awards", voting: "Awards Voting",
  matchups: "Matchups", free: "Players", transactions: "Transactions", divisions: "Division Stats", analytics: "Analytics", rules: "Rules",
};
export const MENU = {
  "Menu": ["standings", "playoffs", "gotw", "news", "stats", "coaches"], "Future": ["auction", "draft"], "Awards": ["awards", "voting"],
  "League": ["matchups", "free", "transactions", "divisions", "analytics", "rules"],
};
export const PAGE = { ...Object.fromEntries(Object.keys(TABS).map((t) => [t, t])), standings: "home", playoffs: "bracket", matchups: "league" };
export const SHOWS = {
  sitelogos: ["Team logos from the league's own site", "Used for teams you haven't added a logo for.", false],
  faces: ["Player photos", "The small pictures beside players.", true],
  owners: ["Manager names", "Used as the coach's name until you type one.", true],
};
// The tabs of a team's page that can be turned off. (Contracts and Finances go with contracts and salaries: money.js.)
export const TEAMTABS = { accolades: "Trophy Case", stats: "Team Analytics", history: "History", goats: "Hall of Fame", hofstats: "HOF Stats", kits: "Kits" };
export const COLORS = { green: "Green", navy: "Navy", maroon: "Maroon", purple: "Purple", teal: "Teal", orange: "Orange", black: "Black" };
export const KITS = [["kit1", "Home"], ["kit2", "Away"], ["kit3", "Alternate"]]; // jerseys
export const HELMETS = [["helmet1", "Home"], ["helmet2", "Away"], ["helmet3", "Alternate"]];
export const PANTS = [["pants1", "Home"], ["pants2", "Away"], ["pants3", "Alternate"]];
export const UNIFORM = [...HELMETS, ...KITS, ...PANTS].map(([k]) => k);

let set = {}; // the admin's settings, exactly as saved
let times = {}; // spot -> when its photo was saved
let whose = "";
const kept = new Map(); // "league/spot/time" -> an address the page can show

const object = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : {});
export const get = (part) => object(set[part]);
export const list = (part) => (Array.isArray(set[part]) ? set[part].filter((x) => x && typeof x === "object" && typeof x.id === "string") : []);
export const text = (part) => (typeof set[part] === "string" ? set[part] : "");
// Turning off the Awards page turns awards off: that takes both awards pages, the Trophy Case and every award with it. So can one award.
// A champion is always shown. The All Pro teams go together.
// (MPFFL's awards stay where they are when its page is off, as they always have.)
export const awardsOn = () => whose === "mpffl" || get("pages").awards !== false;
export const unitOf = (title) => (/^All Pro\b/i.test(title) ? "All Pro" : title);
export const picked = (title) => object(get("shows").gives)[unitOf(title)] !== false;
export const gives = (title) => title === "Champion" || (awardsOn() && picked(title));
export const isOn = (tab) => get("pages")[tab] !== false && (tab !== "voting" || awardsOn());
export const tabOn = (tab) => object(get("shows").tabs)[tab] !== false && (awardsOn() || tab !== "accolades");
export const label = (tab) => get("labels")[tab] || TABS[tab];
export const shows = (what) => get("shows")[what] ?? SHOWS[what][2];
export const order = () => {
  const saved = Array.isArray(set.order) ? set.order.filter((t) => Object.hasOwn(TABS, t)) : [];
  return [...new Set([...saved, ...Object.keys(TABS)])];
};

export async function load(id) {
  let got;
  try { got = await call("league_look", { p_league: id }); } catch (error) {
    if (error.status !== 404 || id === "mpffl") throw error; // 404: the database does not have this yet
    got = {};
  }
  set = object(got.settings); times = object(got.photos); whose = id;
}
export function clear() { set = {}; times = {}; whose = ""; }

/* ---------- photos ---------- */

const key = (spot, at = times[spot], id = whose) => `${id}/${spot}/${at}`;
export const has = (spot) => Boolean(times[spot]);
export const photo = (spot) => (times[spot] ? kept.get(key(spot)) || "" : "");
function toAddress(data) {
  const [, type, body] = data.match(/^data:(image\/[a-z]+);base64,(.+)$/);
  return URL.createObjectURL(new Blob([Uint8Array.from(atob(body), (c) => c.charCodeAt(0))], { type }));
}
async function bring(id, wanted) { // wanted: [[spot, time]]
  const missing = wanted.filter(([spot, at]) => at && !kept.has(key(spot, at, id)));
  const groups = [];
  for (let i = 0; i < missing.length; i += 10) groups.push(missing.slice(i, i + 10));
  await Promise.all(groups.map(async (group) => {
    const got = await call("league_photos", { p_league: id, p_spots: group.map(([spot]) => spot) });
    for (const [spot, at] of group) if (got[spot]) kept.set(key(spot, at, id), toAddress(got[spot]));
  }));
}
// Fetches the photos a page needs, once each.
export const fetchPhotos = (spots) => bring(whose, spots.map((s) => [s, times[s]]));
// The leagues on the start page show their own logos.
export async function leagueLogos(leagues) {
  await Promise.all(leagues.map((l) => bring(l.id, [["logo", l.logo_at]]).catch(() => {})));
  for (const l of leagues) { l.logo = kept.get(key("logo", l.logo_at, l.id)) || ""; l.own = Boolean(l.logo); }
}

export class PhotoError extends Error {}
const WIDEST = { logo: 256, coach: 520, kit: 640, post: 1000 };
const ROOM = { logo: 90000, coach: 160000, kit: 200000, post: 220000 }; // letters, once written out as text
// Makes a photo small enough to keep. See-through backgrounds stay see-through.
export async function shrink(file, kind) {
  if (file.size > 40e6) throw new PhotoError("That file is too big. Use a photo under 40 MB.");
  let picture;
  try { picture = await createImageBitmap(file); } catch { throw new PhotoError("That file can't be opened as a photo. Use a JPG or PNG."); }
  const canvas = document.createElement("canvas");
  const pen = canvas.getContext("2d", { willReadFrequently: true });
  for (let widest = WIDEST[kind]; widest > 60; widest *= 0.8) {
    const scale = Math.min(1, widest / Math.max(picture.width, picture.height));
    canvas.width = Math.max(1, Math.round(picture.width * scale));
    canvas.height = Math.max(1, Math.round(picture.height * scale));
    pen.imageSmoothingQuality = "high";
    pen.drawImage(picture, 0, 0, canvas.width, canvas.height);
    const dots = pen.getImageData(0, 0, canvas.width, canvas.height).data;
    let clear = false;
    for (let i = 3; i < dots.length && !clear; i += 4) clear = dots[i] < 250;
    let data = canvas.toDataURL("image/webp", 0.86);
    if (!data.startsWith("data:image/webp")) data = clear ? canvas.toDataURL("image/png") : canvas.toDataURL("image/jpeg", 0.86); // Safari
    if (data.length <= ROOM[kind]) return data;
  }
  throw new PhotoError("That photo can't be made small enough. Try another one.");
}

/* ---------- putting it on the page ---------- */

export function paint() {
  const root = document.documentElement;
  const color = text("color");
  if (Object.hasOwn(COLORS, color) && color !== "green") root.dataset.look = color; else delete root.dataset.look;
  root.toggleAttribute("data-nofaces", !shows("faces"));
}
// Puts the admin's names and logos on the league read from Sleeper or ESPN.
export async function dress(league) {
  await fetchPhotos(["logo", ...league.teams.map((t) => `team-${t.id}-logo`)]);
  league.siteName ??= league.name;
  league.name = text("name") || league.siteName;
  league.logo = photo("logo");
  for (const t of league.teams) {
    t.siteName ??= t.name; t.siteLogo ??= t.logo;
    const mine = object(get("teams")[t.id]);
    t.name = mine.name || t.siteName;
    t.coach = mine.coach || "";
    t.own = Boolean(photo(`team-${t.id}-logo`));
    t.logo = photo(`team-${t.id}-logo`) || (shows("sitelogos") ? t.siteLogo : "");
  }
}
