/* The admin's settings for an added league: the people on the Account page, and the Branding page's subtabs. What an admin may do is checked by the database, not here. */
import * as look from "./look.js";
import { KINDS, example, read } from "./criteria.js";
import { attach as pickPlayer } from "./pick-player.js";
import { NAMES, NUMBERS, PARTS, POSITIONS, counts, extraFor, keyOf, money, placed, same } from "./money.js";
import { idOf } from "./world.js";

export const SUBTABS = { style: "Look", teams: "Teams & Photos", pages: "Pages", awards: "Awards", settings: "Contracts", rules: "Rules" };
// Champions are on the Awards tab. Those added when they had a tab of their own are still changed at its address.
export const place = ([tab, id, ...more]) => (tab === "champions" && !id ? ["awards", "winners"] : [tab, id, ...more].filter((x) => x !== undefined));
export const known = (tab) => Object.hasOwn(SUBTABS, tab) || tab === "champions";
// The long tabs are split into short ones of their own, in a second row. The first is the one a tab opens on.
const PARTED = {
  pages: { main: "Main Menu", future: "Future & Awards", league: "League", team: "Team Pages" },
  awards: { all: "All Awards", new: "New Award", winners: "Past Winners" },
  settings: { use: "What You Use", prices: "Rules & Prices", words: "Your Own Words", players: "Player Contracts" },
  team: { names: "Names & Photos", history: "History", uniform: "Uniform" },
};
// The two pages that are lists the admin fills in. (News is written on the News page.)
export const LISTS = {
  awards: { one: "award", photo: "Photo", fields: [] }, // (it has a form of its own: awardFields)
  champions: { one: "champion", photo: "Photo", fields: [["who", "Champion", "team", 80, "A team or a name"], ["year", "Season", "year", 4], ["note", "Note (optional)", "line", 200, "Beat Team 2 in the final, 121-98"]] },
};

// Every award the site gives out, and what decides it. Keep these in step with how awards-voting.js and app.js work them out.
const PLAYER_AWARDS = ["MVP", "Super Bowl MVP", "League Winner of the Year", "All Pro 1st Team", "All Pro 2nd Team"];
const shownTitle = (title) => title.replace(/^Runner Up$/, "Runner-up").replace(/^All Pro\b/, "All-Pro"); // as on the Awards page
const VOTE = "The site picks the top 3. Then your league votes in Awards Voting, and the most votes wins. A team can't vote for itself or its own players.";
const TRADED = "A traded player has to be with the new team for 75% of the regular season.";
export const AWARDS = [
  ["Champion", "The team that wins the championship game.", [], "Nobody votes on this. It fills in once the final is over."],
  ["Runner Up", "The team that loses the championship game.", [], "Nobody votes on this. It fills in once the final is over."],
  ["MVP", "The top scorers on the best teams.", ["Total points this season", "His team's record: a better record makes his points count for more", "His team has to be in a playoff spot", TRADED], VOTE],
  ["Coach of the Year", "The team that won and scored a lot against a hard schedule. These three count the same:", ["Win percentage", "Points scored", "Points scored against them: more means a harder schedule"], VOTE],
  ["Super Bowl MVP", "The champion's starter who scores the most points in the championship game.", [], "Nobody votes on this. It fills in once the final is over."],
  ["League Winner of the Year", "A player on a playoff team who did much better than where he was drafted.", ["37.5%: how far he beat his preseason rank", "27.5%: total points and his rank at his position", "17.5%: points a game above a typical starter at his position", "10%: how he plays in the playoff weeks", "7.5%: how many games he played",
    "The 3 MVP nominees, kickers, defenses and players on IR can't be picked", TRADED], VOTE, "The site only has preseason ranks for 2026, so it can't pick anyone for this award in this season."],
  ["Game of the Year", "A close, high scoring game that mattered.", ["How close the final score was", "How many points both teams scored together", "How much it mattered: playoff games, and games between two playoff teams, count the most", "At least one team has to be in a playoff spot"], VOTE],
  ["Comeback Team of the Year", "The team that improved the most from last season.", ["This season's win percentage compared with last season's", "If two teams improved the same, the better record this season goes first"], VOTE],
  ["All Pro", "The best QB, RB, WR, TE and K, on a 1st Team and a 2nd Team.", ["The choices at each position are the players with the most points", "Each team picks a 1st Team and a 2nd Team, and can't pick its own players", "A 1st Team pick counts 2 and a 2nd Team pick counts 1"], "The highest totals at each position make the 1st Team, and the next highest make the 2nd Team."],
];

// The colors behind the letters of teams with no logo, down the Player Contracts list.
const DISCS = ["284f82", "265c32", "504d50", "59377c", "812a2f", "7c2a2f", "964410", "255e35", "0c6569", "896616"];

export function settingsPages({ esc, notice, icon, logo, league, site, to, members, votes, winners, tabs = SUBTABS, own = false, more = [], usualRules = "", moneyPage, current = () => "" }) {
  const known8 = [...AWARDS, ...more]; // MPFFL has awards of its own besides
  const flip = (act, on, label, data = "") => `<button type="button" class="switch" role="switch" aria-checked="${on}" aria-label="${esc(label)}" data-lg="${act}" ${data}><i></i></button>`;
  // One place for a photo: what is there now, and buttons to change it.
  // "usual" is the picture the site shows until one is added.
  const spot = (name, title, kind, usual = "") => {
    const now = look.photo(name) || usual;
    return `<div class="spot"><div class="frame k-${kind}">${now ? `<img src="${esc(now)}" alt="${esc(title)}">` : `<span>No photo</span>`}</div><b>${esc(title)}</b>` +
      `<label class="quiet up">${now ? "Change photo" : "Add photo"}<span class="sr"> ${esc(title)}</span><input type="file" accept="image/*" data-spot="${esc(name)}" data-kind="${kind}"></label>` +
      (look.has(name) ? `<button type="button" class="link" data-lg="unphoto" data-spot="${esc(name)}">Remove<span class="sr"> ${esc(title)}</span></button>` : "") + "</div>";
  };
  const field = (id, label, value, extra = "") => `<label for="${id}">${label}</label><input id="${id}" value="${esc(value)}" autocomplete="off" ${extra}>`;
  const offNote = (tab) => (look.isOn(tab()) ? "" : `<p class="notice">The ${esc(look.label(tab()))} page is turned off, so only you can see this. <button type="button" class="button" data-lg="page" data-tab="${tab()}">Turn it on</button></p>`);

  const teamTabs = () => `<section class="card set"><h2>Team Page Tabs</h2><p class="note">The tabs on every team's page. Contracts and Finances are turned on and off under <a href="${esc(to("branding", "settings"))}">Contracts</a>.</p><ul class="rows">` +
    Object.entries(look.TEAMTABS).map(([t, name]) => `<li>${flip("teamtab", look.tabOn(t), `${name} tab`, `data-tab="${t}"`)}<div class="who"><b>${esc(name)}</b>${t === "accolades" && !look.awardsOn() ? "<small>Off because awards are off.</small>" : ""}</div></li>`).join("") + "</ul></section>";

  // The second row of tabs. "base" is the address they share.
  const parts = (base, all, now) => `<nav class="subtabs minor" aria-label="Sections">${Object.entries(all).map(([k, name]) => `<a href="${esc(to("branding", ...base, k))}"${k === now ? ' aria-current="page"' : ""}>${esc(name)}</a>`).join("")}</nav>`;
  const partOf = (all, wanted) => (Object.hasOwn(all, wanted || "") ? wanted : Object.keys(all)[0]);

  const ABOUT = { Future: "These show the players and prospects. Bidding and drafting aren't ready for added leagues yet.", Awards: "Turning off Awards takes every award off the site. Champions still show." };
  const pages = (wanted) => {
    const { team, ...menus } = PARTED.pages;
    const all = own ? menus : PARTED.pages; // MPFFL has no switches for its team pages
    const now = partOf(all, wanted);
    const bar = parts(["pages"], all, now);
    if (now === "team") return bar + teamTabs();
    const groups = { main: ["Menu"], future: ["Future", "Awards"], league: ["League"] }[now];
    const item = (t, i, all) => `<li>${flip("page", look.isOn(t), `${look.label(t)} page`, `data-tab="${t}"`)}<input value="${esc(look.label(t))}" maxlength="24" data-label="${t}" aria-label="Name of the ${esc(look.TABS[t])} page">` +
      `<span>${[[-1, "up", "↑", i], [1, "down", "↓", i < all.length - 1]].map(([by, way, arrow, can]) => `<button type="button" class="quiet" data-lg="move" data-tab="${t}" data-by="${by}" aria-label="Move ${esc(look.label(t))} ${way}"${can ? "" : " disabled"}>${arrow}</button>`).join("")}</span></li>`;
    return `${bar}<section class="card set"><h2>${esc(all[now])}</h2><p class="note">Turn off what your league doesn't use, and it disappears from the site for everyone. Nothing is deleted. You can also rename pages and change their order.</p>` +
      Object.entries(look.MENU).filter(([name]) => groups.includes(name)).map(([name, keys]) => `${groups.length < 2 ? "" : `<h3>${name}</h3>`}${!own && ABOUT[name] ? `<p class="note">${ABOUT[name]}</p>` : ""}<ul class="rows">${look.order().filter((t) => keys.includes(t)).map(item).join("")}</ul>`).join("") +
      `</section>`;
  };

  const style = async () => {
    await look.fetchPhotos(["logo"]);
    const color = look.text("color") || "green";
    return `<section class="card set"><h2>League Name</h2><form data-form="name" class="line-form"><label class="sr" for="league-name">League name</label><input id="league-name" value="${esc(league.name)}" maxlength="60" autocomplete="off"><button class="button">Save</button></form>` +
      `<p class="note">${own ? "Leave it empty to go back to MPFFL." : "Leave it empty to use the name from your league's site."}</p></section><section class="card set"><h2>Colors</h2><div class="swatches">${Object.entries(look.COLORS).map(([k, name]) => `<button type="button" data-lg="color" data-color="${k}" aria-pressed="${color === k}"><i class="sw-${k}"></i>${name}</button>`).join("")}</div></section>` +
      `<section class="card set"><h2>League Logo</h2><div class="spots">${spot("logo", "League logo", "logo", "art/laurel.svg")}</div></section>` +
      (own ? "" : `<section class="card set"><h2>Names and Pictures</h2><ul class="rows">${Object.entries(look.SHOWS).map(([k, [a, b]]) => `<li>${flip("show", look.shows(k), a, `data-what="${k}"`)}<div class="who"><b>${esc(a)}</b><small>${esc(b)}</small></div></li>`).join("")}</ul></section>`);
  };

  const teams = async (id, wanted) => {
    const t = league.teams.find((x) => x.id === id);
    if (id === "new-season" && window.HISTORY) return newSeason();
    if (!t) {
      const row = (x) => {
        const kits = look.KITS.filter(([k]) => look.has(`team-${x.id}-${k}`)).length;
        const done = [look.has(`team-${x.id}-logo`) ? "Logo ✓" : "No logo", look.has(`team-${x.id}-coach`) ? "Coach ✓" : "No coach photo", `${kits} of 3 jerseys`];
        const says = own && !["logo", "coach", ...look.UNIFORM].some((k) => look.has(`team-${x.id}-${k}`)) ? "Using your current pictures" : done.join(" · ");
        return `<li><a class="card" href="${esc(to("branding", "teams", x.id))}">${logo(x, "big")}<span><b>${esc(x.name)}</b><small>${says}</small></span></a></li>`;
      };
      return `${seasons()}<p class="note mid">Press a team to ${own ? "change its name, coach, logo or uniform" : "add its logo, uniform and coach"}.</p><ul class="pickteam">${[...league.teams].sort((a, b) => a.name.localeCompare(b.name)).map(row).join("")}</ul>`;
    }
    const at = (part) => `team-${t.id}-${part}`;
    await look.fetchPhotos([at("coach"), ...look.UNIFORM.map(at)]);
    const now = partOf(PARTED.team, wanted);
    const top = `<p class="back set"><a href="${esc(to("branding", "teams"))}">← All teams</a></p>${parts(["teams", t.id], PARTED.team, now)}`;
    if (now === "history") return top + history(own ? t.id : idOf(t.id), t.name);
    if (now === "uniform") return top + [["Helmets", look.HELMETS], ["Jerseys", look.KITS], ["Pants", look.PANTS]].map(([title, all]) => `<section class="card set"><h2>${esc(t.name)} ${title}</h2><div class="spots">${all.map(([k, name]) => spot(at(k), name, "kit", current(t.id, k))).join("")}</div></section>`).join("") +
      `<p class="note mid">${own ? "Helmets show on matchups and beside team names. All of these are" : "These are"} on the Kits tab of the team's page. Jerseys are behind matchups too. Pictures with a see-through background look best.</p>`;
    return `${top}<section class="card set"><h2>${esc(t.name)}</h2><form data-form="team" data-team="${esc(t.id)}">` +
      field("team-name", "Team name", t.name, 'maxlength="60"') + field("team-coach", "Coach", t.coach, `maxlength="60" placeholder="${esc(t.owner || "Coach's name")}"`) + `<button class="button">Save names</button></form></section>` +
      `<section class="card set"><h2>Logo and Coach</h2><div class="spots">${spot(at("logo"), "Logo", "logo", current(t.id, "logo"))}${spot(at("coach"), "Coach photo", "coach", current(t.id, "coach"))}</div></section>` +
      `<p class="note mid">Logos show beside team names${own ? "" : " all over the site"}, and coaches are on the Coaches page. Pictures with a see-through background look best.</p>`;
  };

  // The seasons in every team's history, and the way to the page that adds one.
  const seasons = () => {
    if (!window.HISTORY) return "";
    const { played, added } = window.HISTORY.years();
    return `<section class="card set"><h2>Seasons</h2><p class="note">In every team's history now: ${[...played, ...added].sort((a, b) => b - a).join(", ")}.</p>` +
      `<div class="tools"><a class="button" href="${esc(to("branding", "teams", "new-season"))}">Add Past Season</a>${added.map((y) => `<button type="button" class="quiet" data-lg="dropseason" data-year="${y}">Remove ${y}</button>`).join("")}</div></section>`;
  };
  // The Add Past Season page: the year, and every team's city, name, abbreviation and owner that year.
  const BOXES = [["city", "City", 40], ["name", "Team name", 60], ["abbr", "Abbreviation", 6], ["owner", "Owner", 60]];
  const newSeason = () => {
    const { played, added } = window.HISTORY.years();
    const have = [...played, ...added];
    const years = Array.from({ length: 50 }, (_, i) => league.season - 1 - i).filter((y) => !have.includes(y));
    const row = (t) => {
      const id = own ? t.id : idOf(t.id);
      const now = window.HISTORY.preview(id, years[0]);
      return `<div class="seasonteam" data-team="${esc(id)}"><h3>${logo(t)}<span>${esc(t.name)}</span></h3><div class="numbers four">${BOXES.map(([key, label, max]) =>
        `<div>${field(`n-${key}-${esc(id)}`, `${label}<span class="sr"> for ${esc(t.name)}</span>`, now[key], `maxlength="${max}" data-part="${key}"`)}</div>`).join("")}</div></div>`;
    };
    return `<p class="back set"><a href="${esc(to("branding", "teams"))}">← All teams</a></p><section class="card set"><h2>Add Past Season</h2><form data-form="newseason"><label for="new-year">Season</label><select id="new-year">${years.map((y) => `<option>${y}</option>`).join("")}</select>` +
      `<p class="note after">Each team starts out like the season after it. Change what was different. If two people shared a team, put a comma between their names.</p>${[...league.teams].sort((a, b) => a.name.localeCompare(b.name)).map(row).join("")}` +
      `<div class="tools"><button class="button">Save season</button><a class="quiet" href="${esc(to("branding", "teams"))}">Cancel</a></div></form></section>`;
  };
  // What has been typed there so far, put back whenever the page is drawn again.
  const draft = new Map();
  const seasonTyped = (box) => {
    if (!box.closest('[data-form="newseason"]')) return;
    draft.set(box.id, box.value);
    if (box.id === "new-year") seasonForm();
  };
  function seasonForm() {
    const form = document.querySelector('[data-form="newseason"]');
    if (!form) return;
    const year = form.querySelector("#new-year");
    if ([...year.options].some((o) => o.value === draft.get("new-year"))) year.value = draft.get("new-year");
    for (const team of form.querySelectorAll("[data-team]")) {
      const now = window.HISTORY.preview(team.dataset.team, Number(year.value));
      for (const box of team.querySelectorAll("[data-part]")) box.value = draft.get(box.id) ?? now[box.dataset.part];
    }
  }

  // What the team's History tab says about each season (history.js).
  const history = (id, name) => {
    const rows = window.HISTORY?.rows(id) || [];
    if (!rows.length) return "";
    // This season's name and coach are typed under Names & Photos, so they aren't asked for again unless they were changed here before.
    const typed = look.get("shows").history?.[id]?.[league.season] || {};
    const twice = (r, key) => r.now && typed[key] === undefined && (key === "name" || (key === "owner" && !own));
    const box = (r, key, label, max) => (twice(r, key) ? "" : `<div>${field(`h-${key}-${r.year}`, `${label}<span class="sr"> in ${r.year}</span>`, r[key], `maxlength="${max}" data-year="${r.year}" data-part="${key}"`)}</div>`);
    return `<section class="card set"><h2>${esc(name)} History</h2><p class="note">This is what the History tab on the team's page says for each season. This season's team name is under Names & Photos. If two people share the team, put a comma between their names.</p><form data-form="history" data-team="${esc(id)}">` +
      rows.map((r) => `<h3>${r.year}${r.now ? " (this season)" : r.next ? " (next season)" : ""}</h3><div class="numbers four">${box(r, "city", "City", 40)}${box(r, "name", "Team name", 60)}${box(r, "abbr", "Abbreviation", 6)}${box(r, "owner", "Owner", 60)}</div>`).join("") +
      `<button class="button">Save history</button></form><p class="note after">Empty a team name or owner and save to go back to the original.</p></section>`;
  };

  const open = new Set(); // the awards whose ? is open, which stay open when the page is drawn again
  // The box for the league's own requirements. What the site makes of them is drawn into .reqcheck as they are typed (check below).
  const ownBox = (title, i) => {
    const now = textOf(title);
    const made = !Object.hasOwn(KINDS, title);
    return `<form data-form="criteria" data-award="${esc(title)}"><label for="own-${i}">${made ? "Requirements" : "Your own requirements"}</label><textarea id="own-${i}" rows="5" maxlength="1500" data-own="${esc(title)}"${made ? ` data-made="${forPlayer(title) ? "player" : "team"}"` : ""} aria-describedby="check-${i}" placeholder="${made ? "" : esc(`For example:\n${example(title)}`)}">${esc(now)}</textarea>` +
      `<div class="reqcheck" id="check-${i}" aria-live="polite"></div><div class="tools"><button class="button">Save</button>${now ? `<button type="button" class="quiet" data-lg="usual" data-award="${esc(title)}">${made ? "Remove this award" : "Go back to the site's way"}</button>` : ""}</div></form>`;
  };
  // Every award with who has it this season, and a ? that opens what decides it.
  const allAwards = () => {
    const mpffl = own; // ("own" is a different thing further down)
    const known = new Set(known8.map(([title]) => title.toLowerCase()));
    const made = ownTitles()
      .map((title) => [title, textOf(title) ? "An award you made up. What it takes to win is in the box below." : "An award you made up.", [], "You choose the winner yourself, under Past Winners."]);
    const row = ([title, about, points, how, extra], i) => {
      const own = Object.hasOwn(KINDS, title) && textOf(title);
      const shown = title === "All Pro" ? "All-Pro Teams" : shownTitle(title);
      const typed = [...look.list("awards"), ...look.list("champions").map((x) => ({ ...x, title: "Champion" }))]
        .filter((x) => (x.title.toLowerCase() === title.toLowerCase() || (title === "All Pro" && /^All Pro /.test(x.title))) && Number(x.year) === league.season).map((x) => esc(x.player || teamName(x))).join(", ");
      // An added league can turn each award off. The champion and runner-up are results, so they stay.
      const can = !mpffl && !["Champion", "Runner Up"].includes(title);
      const given = mpffl || look.picked(title);
      return `<li class="award"><div class="who"><b>${esc(shown)}</b> <button type="button" class="why" data-lg="why" data-award="${esc(title)}" aria-expanded="${open.has(title)}" aria-controls="why-${i}" aria-label="How ${esc(shown)} is picked">?</button>` +
        `<small>${given ? `${league.season} · ${typed || winners(title) || "Not yet awarded"}` : "Off. Your league doesn't give this one."}</small></div>${can ? flip("gives", given, `${shown} award`, `data-award="${esc(title)}"`) : ""}` +
        `<div class="whybox" id="why-${i}"${open.has(title) ? "" : " hidden"}>${own ? "<p><b>Your league's own requirements are picking this one.</b> They're in the box below.</p>" : `<p>${esc(about)}</p>`}${points.length && !own ? `<ul>${points.map((p) => `<li>${esc(p)}</li>`).join("")}</ul>` : ""}<p><b>Who decides:</b> ${esc(typed && known.has(title.toLowerCase()) ? "You added this season's winner yourself, so yours is the one that shows." : how)}</p>${extra && !own && league.season !== 2026 ? `<p>${esc(extra)}</p>` : ""}${Object.hasOwn(KINDS, title) || !known.has(title.toLowerCase()) ? ownBox(title, i) : ""}</div></li>`;
    };
    return `<section class="card set"><h2>All Awards</h2><p class="note">Press the ? to see what goes into each award, or to set your own requirements.${mpffl ? "" : " Turn off the ones your league doesn't give."}</p><ul class="rows">${[...known8, ...made].map(row).join("")}</ul></section>`;
  };

  // The awards a winner can be added for: the site's own, then the ones the admin made up. A player's award asks for the player and his team.
  const madeUp = (title) => { const x = look.get("criteria")[title]; return x && typeof x === "object" ? x : null; };
  const textOf = (title) => madeUp(title)?.text || (typeof look.get("criteria")[title] === "string" ? look.get("criteria")[title] : "");
  const ownTitles = () => [...new Map([...Object.keys(look.get("criteria")).filter(madeUp).map((title) => ({ title })), ...look.list("awards")].reverse().filter((x) => !known8.some(([t]) => x.title.toLowerCase() === t.toLowerCase()) && !/^All Pro /.test(x.title)).map((x) => [x.title.toLowerCase(), x.title])).values()].reverse();
  const forPlayer = (title) => PLAYER_AWARDS.includes(title) || madeUp(title)?.kind === "player" || look.list("awards").some((x) => x.title === title && x.player);
  const teamName = (x) => league.teams.find((t) => t.id === x.team)?.name || x.who;
  function awardFields(old) {
    const titles = [...known8.flatMap(([t]) => (t === "All Pro" ? ["All Pro 1st Team", "All Pro 2nd Team"] : [t])), ...ownTitles()];
    const pick = (t) => `<option value="${esc(t)}" data-who="${forPlayer(t) ? "player" : "team"}"${old?.title.toLowerCase() === t.toLowerCase() ? " selected" : ""}>${esc(shownTitle(t))}</option>`;
    const year = old ? Number(old.year) : league.season - 1;
    const years = [...new Set([...Array.from({ length: 16 }, (_, i) => league.season - i), year])];
    const typedName = old && !old.player && !old.team && forPlayer(old.title); // added before there was a player box
    return `<label for="f-title">Award</label><select id="f-title" required><option value="">Choose an award</option>${titles.map(pick).join("")}</select>` +
      `<div data-when="player" hidden><label for="f-player">Player who won</label><div class="pick"><input id="f-player" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="player-list" value="${esc(typedName ? old.who : old?.player || "")}" data-pid="${esc(old?.pid || "")}" maxlength="60" placeholder="Start typing a name" autocomplete="off" spellcheck="false"><ul class="popup" id="player-list" role="listbox" aria-label="Players" hidden></ul></div></div>` +
      `<div data-when="winner" hidden>${field("f-who", '<span id="who-label">Team that won</span>', old && !typedName ? teamName(old) : "", 'maxlength="80" placeholder="Pick a team or type one" list="team-names"')}</div>` +
      `<label for="f-year">Season</label><select id="f-year">${years.map((y) => `<option${y === year ? " selected" : ""}>${y}</option>`).join("")}</select>` +
      `<div data-when="champion" hidden>${field("f-note", "Record or note (optional)", old?.note || "", 'maxlength="200" placeholder="11-3"')}</div>`;
  }
  // Shows the boxes the chosen award needs.
  function awardForm() {
    seasonForm();
    const award = document.getElementById("f-title");
    if (award?.tagName !== "SELECT") return;
    const who = award.value && award.selectedOptions[0].dataset.who;
    const show = (name, on) => { const part = award.form.querySelector(`[data-when="${name}"]`); part.hidden = !on; part.querySelectorAll("input").forEach((x) => { x.required = on; }); };
    show("player", who === "player"); show("winner", Boolean(who));
    award.form.querySelector('[data-when="champion"]').hidden = award.value !== "Champion";
    document.getElementById("who-label").textContent = who === "player" ? "Team that had the player" : "Team that won";
    pickPlayer(document.getElementById("f-player"));
  }

  const newAward = () => `<section class="card set"><h2>New Award</h2><p class="note">Make up an award for your league. Once it's added, you can give it winners under Past Winners.</p><form data-form="newaward">` +
    `${field("n-name", "Name of Award", "", 'maxlength="60" required')}<label for="n-kind">Who wins it</label><select id="n-kind"><option value="team">A team</option><option value="player">A player</option></select>` +
    `<label for="n-text">Requirements</label><textarea id="n-text" rows="5" maxlength="1500" data-own="" data-made="new" aria-describedby="check-n" placeholder="${esc("What it takes to win, one thing on each line. For example:\nLongest win streak\nAt least 7 wins")}"></textarea>` +
    `<div class="reqcheck" id="check-n" aria-live="polite"></div><div class="tools"><button class="button">Add new award</button></div></form></section>`;

  const lists = async (part, id) => {
    const { one, fields, photo } = LISTS[part];
    const all = look.list(part);
    const old = all.find((x) => x.id === id);
    const added = [...look.list("champions").map((x) => ["champions", x]), ...look.list("awards").map((x) => ["awards", x])];
    await look.fetchPhotos(all.map((x) => `${part}-${x.id}`));
    const input = ([key, label, kind, max, hint = ""]) => {
      const now = old ? (key === "who" ? league.teams.find((t) => t.id === old.team)?.name || old.who : old[key]) ?? "" : kind === "year" ? league.season : "";
      const need = key === "note" ? "" : " required";
      if (kind === "area") return `<label for="f-${key}">${esc(label)}</label><textarea id="f-${key}" rows="7" maxlength="${max}"${need}>${esc(now)}</textarea>`;
      return field(`f-${key}`, esc(label), now, `maxlength="${max}" placeholder="${esc(hint)}"${need}${kind === "team" ? ' list="team-names"' : ""}${kind === "year" ? ' inputmode="numeric" pattern="[0-9]{4}"' : ""}`);
    };
    const now = old ? "winners" : partOf(PARTED.awards, id);
    const bar = parts(["awards"], PARTED.awards, now) + offNote(() => "awards");
    if (now !== "winners") return bar + (now === "new" ? newAward() : allAwards());
    return bar + `<section class="card set"><h2>${old ? `Change this ${one}` : part === "awards" ? "Add Past Champions and Awards" : `Add a ${one}`}</h2><form data-form="item" data-part="${part}" data-id="${esc(old?.id || "")}">${part === "awards" ? awardFields(old) : fields.map(input).join("")}` +
      `<datalist id="team-names">${league.teams.map((t) => `<option value="${esc(t.name)}">`).join("")}</datalist>${old ? "" : `<label for="f-photo">${photo} (optional)</label><input id="f-photo" type="file" accept="image/*">`}` +
      `<div class="tools"><button class="button">${old ? "Save" : `Add ${one}`}</button>${old ? `<a class="quiet" href="${esc(to("branding", "awards", "winners"))}">Cancel</a>` : ""}</div></form>${old ? `<div class="spots">${spot(`${part}-${old.id}`, photo, "post")}</div>` : ""}</section>` +
      (added.length && !old ? `<section class="card set"><h2>Champions and Awards You Added</h2><ul class="rows">${added.map(([from, x]) => `<li><div class="who"><b>${esc(x.title ? shownTitle(x.title) : "Champion")}</b><small>${esc([x.year, x.player, teamName(x)].filter(Boolean).join(" · "))}</small></div>` +
        `<span><a class="quiet" href="${esc(to("branding", from, x.id))}">Change</a><button type="button" class="quiet" data-lg="unlist" data-part="${from}" data-id="${esc(x.id)}">Delete</button></span></li>`).join("")}</ul></section>` : "");
  };

  const rules = () => offNote(() => "rules") + `<section class="card set"><h2>League Rules</h2><form data-form="rules"><label class="sr" for="rules">Rules</label><textarea id="rules" rows="16" maxlength="30000" placeholder="Type or paste your rules here.">${esc(look.text("rules") || usualRules)}</textarea><button class="button">Save rules</button></form><p class="note">Start a line with # to make it a heading.${own ? " This is your rulebook as it is now. Empty the box and save to get the original page back." : ""}</p></section>`;

  /* Contracts and salaries: whether the league uses them, its numbers, and every player's contract (money.js). */
  const cash = (n) => `$${n.toLocaleString("en-US")}`;
  const teamMoney = (all, set, t) => all.filter((c) => c.team === idOf(t.id)).reduce((n, c) => n + counts(c, league.season, league.season, set), 0);
  const contractPage = (t) => {
    const season = league.season;
    const set = money();
    const live = window.ESPN?.teams || {};
    const all = placed(season, live);
    const mine = all.filter((c) => c.team === idOf(t.id));
    const roster = (live[idOf(t.id)]?.players || []).filter((p) => p.name);
    const at = (p) => (POSITIONS.includes(p.pos) ? POSITIONS.indexOf(p.pos) : 99);
    const list = [...roster, ...mine.filter((c) => !c.cut && !roster.some((p) => same(p, c)))].sort((a, b) => at(a) - at(b));
    const row = (p) => {
      const c = mine.find((x) => same(x, p));
      const key = keyOf(p);
      const last = Array.from({ length: set.years }, (_, i) => season + i);
      if (c && !last.includes(c.through)) last.push(c.through);
      return `<li data-player="${esc(JSON.stringify({ name: p.name, pos: p.pos, nfl: p.nfl || "", sleeper: p.sleeper || "" }))}"><span class="pface" aria-hidden="true">${esc(p.name.split(" ").slice(0, 2).map((w) => w[0]).join(""))}` +
        `${/^\d+$/.test(p.sleeper || "") ? `<img src="https://sleepercdn.com/content/nfl/players/thumb/${p.sleeper}.jpg" alt="" referrerpolicy="no-referrer" onerror="this.remove()">` : ""}</span>` +
        `<div class="who"><b>${esc(p.name)}</b><small>${esc([p.pos, p.nfl, p.slot === "IR" && "IR"].filter(Boolean).join(" · "))}</small></div>` +
        `<label class="dollars"><span aria-hidden="true">$</span><input id="c-${esc(key)}" value="${c ? c.salary : ""}" inputmode="numeric" pattern="[0-9]{1,7}" maxlength="7" autocomplete="off" aria-label="Salary for ${esc(p.name)}" title="Whole dollars"></label>` +
        (set.terms ? `<select id="y-${esc(key)}" data-part="through" aria-label="Last season of ${esc(p.name)}'s contract"><option value="">No contract</option>${last.map((y) => `<option value="${y}"${c?.through === y ? " selected" : ""}>Through ${y}</option>`).join("")}</select>` : "") +
        (set.tags.length ? `<select id="t-${esc(key)}" data-part="tag" aria-label="Tag for ${esc(p.name)}"><option value="">No tag</option>${set.tags.map((x) => `<option${c?.tag === x ? " selected" : ""}>${esc(x)}</option>`).join("")}</select>` : "") + "</li>";
    };
    const cut = mine.filter((c) => c.cut);
    const total = teamMoney(all, set, t);
    const cap = set.cap + extraFor(set, t.id, season);
    const used = `${cash(total)}${set.limit ? ` of ${cash(cap)}` : ""} used this season${set.limit && total > cap ? `, <b class="overcap">${cash(total - cap)} over the cap</b>` : ""}.`;
    const extra = !set.limit ? "" : `<section class="card set"><h2>Extra Cap Money</h2><p class="note">For cap money this team traded for. Use a minus to take some away.</p><form data-form="extra" data-team="${esc(t.id)}"><div class="numbers">${[season, season + 1].map((y) =>
      `<div>${field(`x-${y}`, `${y} ($)`, extraFor(set, t.id, y), 'type="number" step="1" min="-1000000" max="1000000" required')}</div>`).join("")}</div><button class="button">Save</button></form></section>`;
    return `${parts(["settings"], PARTED.settings, "players")}<p class="back"><a href="${esc(to("branding", "settings", "players"))}">← Player Contracts</a></p><section class="card set"><h2>${esc(t.name)}</h2><p class="note">${used} Type a salary${set.terms ? " and pick the last season of the contract" : ""}. Leave a player empty if there is no contract.</p>` +
      (list.length ? `<form data-form="contracts" data-team="${esc(t.id)}"><ul class="rows signlist">${list.map(row).join("")}</ul><button class="button">Save contracts</button></form>` : "<p>No players on this team yet. They show up here once the team has a roster.</p>") + "</section>" +
      (cut.length ? `<section class="card set"><h2>Cut Players</h2><p class="note">${set.cuts ? "They still count until the contract ends. Remove one to clear it." : "These don't count, because Cut players still count is off."}</p><ul class="rows">${cut.map((c) =>
        `<li><div class="who"><b>${esc(c.name)}</b><small>${esc(c.pos)} · ${cash(c.salary)}${set.terms ? ` through ${c.through}` : ""}${set.cuts ? ` · ${cash(counts(c, season, season, set))} counts this season` : ""}</small></div><button type="button" class="quiet" data-lg="uncontract" data-player="${esc(keyOf(c))}" data-name="${esc(c.name)}">Remove</button></li>`).join("")}</ul></section>` : "") + extra;
  };
  // MPFFL's own money page (brand.js) has two of these.
  const ownMoney = (id) => {
    const all = { salaries: "Salaries", players: PARTED.settings.players };
    return parts(["settings"], all, id && id !== "salaries" ? "players" : "salaries") + moneyPage(id === "salaries" ? undefined : id);
  };
  const options = (id) => {
    const t = league.teams.find((x) => x.id === id);
    const set = money();
    if (t && set.on) return contractPage(t);
    const own = (key, text) => (NAMES[key] && set.names[key] !== NAMES[key] ? text.replace(new RegExp(NAMES[key], "i"), () => set.names[key]) : text); // the league's own word for it
    const line = (key, name, about) => `<li>${flip("money", set[key], own(key, name), `data-what="${key}"`)}<div class="who"><b>${esc(own(key, name))}</b><small>${esc(about)}</small></div></li>`;
    const main = `<section class="card set"><h2>Contracts and Salaries</h2><p class="note">${esc(site.name)} runs your scoring and lineups. It doesn't keep contracts or salaries, so those are set here.</p><ul class="rows">` +
      line("on", "Use contracts and salaries", "Adds the Contracts and Finances tabs to every team, and salaries to Analytics and player pages.") +
      `${set.on ? Object.entries(PARTS).map(([k, [name, about]]) => line(k, name, about)).join("") : ""}</ul></section>`;
    if (!set.on) return main;
    const now = partOf(PARTED.settings, id);
    const bar = parts(["settings"], PARTED.settings, now);
    if (now === "use") return bar + main;
    const box = (key) => {
      const [name, , low, high, part, either] = NUMBERS[key];
      if (part && !set[part]) return "";
      const input = `id="m-${key}" value="${set[key]}" type="number" inputmode="numeric" step="1" min="${low}" max="${high}" required`;
      return `<div><label for="m-${key}">${esc(own(part, name))}</label>${either ? `<span class="either"><input ${input}><select id="m-${key}By" aria-label="Dollars or percent">${["$", "%"].map((u) => `<option${set[`${key}By`] === u ? " selected" : ""}>${u}</option>`).join("")}</select></span>` : `<input ${input}>`}</div>`;
    };
    const group = (title, wide, keys, more = "") => { const inside = keys.map(box).join(""); return inside || more ? `<h3 class="ruled">${title}</h3>${inside && `<div class="numbers wide${wide}">${inside}</div>`}${more}` : ""; }; // wide: how many boxes go side by side
    const least = set.holdovers || set.tokens ? `<p class="lead">Lowest price to keep a player ($)</p><div class="numbers five">${POSITIONS.map((p) => `<div>${field(`least-${p}`, p, set.minimums[p], 'type="number" inputmode="numeric" step="1" min="0" max="100000" required')}</div>`).join("")}</div>` : "";
    const all = placed(league.season, window.ESPN?.teams);
    const row = (x, i) => {
      const n = all.filter((c) => c.team === idOf(x.id) && !c.cut).length;
      const total = teamMoney(all, set, x);
      return `<li><a class="card" href="${esc(to("branding", "settings", x.id))}">${logo(x, "big").replace(/fill%3D%22%23[0-9a-f]{6}(?=%22%20stroke)/, `fill%3D%22%23${DISCS[i % DISCS.length]}`)}<span><b>${esc(x.name)}</b><small>${n || total ? `${n} contract${n === 1 ? "" : "s"} · ${cash(total)}${set.limit ? ` of ${cash(set.cap + extraFor(set, x.id, league.season))}` : ""}` : "No contracts yet"}</small></span>${icon("chevron", "go")}</a></li>`;
    };
    const words = Object.keys(NAMES).filter((k) => set[k]);
    if (now === "prices") return bar + `<section class="card set"><h2>Rules and Prices</h2><form data-form="money">${group("Salaries", 3, ["cap", "least", "most", "ir"])}${group("Contracts", 3, ["signed", "years", "long", "yearly"])}${group("Cut players", 2, ["cutNow", "cutLater"])}${group("Keeping players", 2, ["raise", "tokenRaise"], least)}${group("Free agents", 1, ["fabAmount"])}<button class="button">Save</button></form></section>`;
    if (now === "words") return bar + `<section class="card set words"><h2>${icon("brush")}Your Own Words</h2><form data-form="words">${words.length ? `<p class="note">Call these whatever your league calls them.</p><div class="numbers wide3">${words.map((k) => `<div>${field(`w-${k}`, NAMES[k], set.names[k] === NAMES[k] ? "" : set.names[k], `maxlength="24" placeholder="${NAMES[k]}"`)}</div>`).join("")}</div>` : ""}` +
      `<label for="tags">Contract tags</label><textarea id="tags" rows="4" maxlength="320" placeholder="${esc("One on each line. For example:\nFranchise Tag\nRookie Deal")}">${esc(set.tags.join("\n"))}</textarea><p class="note after">Tags show beside a player's name. Once you save some, you can pick one for each player under Player Contracts.</p><button class="button">Save</button></form></section>`;
    return bar + `<section class="card set"><h2>${icon("doc")}Player Contracts</h2><p class="note">Press a team to type in its salaries and contracts. If a player is traded, the contract goes along.</p><ul class="pickteam">${[...league.teams].sort((a, b) => a.name.localeCompare(b.name)).map(row).join("")}</ul></section>`;
  };

  // What the site makes of the requirements in a box: each line marked, what counts, and who that picks right now.
  const kindOf = (box) => (box.dataset.made === "new" ? document.getElementById("n-kind").value : box.dataset.made || "");
  const understood = (box) => read(box.dataset.made === "new" ? document.getElementById("n-name").value : box.dataset.own, box.value, { preseason: Boolean(window.PRESEASON), made: kindOf(box) });
  function check(box) {
    const out = document.getElementById(box.getAttribute("aria-describedby"));
    if (!box.value.trim()) { out.innerHTML = '<p class="note">Type or paste what should count, one thing on each line. The site checks each line here.</p>'; return; }
    const { lines, plan, good, why, summary, works } = understood(box);
    const made = kindOf(box);
    const MARKS = { use: "✓", ok: "–", cant: "!", off: "✗" };
    const names = good && works ? window.AWARD_VOTING?.preview(box.dataset.own, plan, made) : null;
    out.innerHTML = `<ul>${lines.map((l) => `<li class="${l.state}"><i>${MARKS[l.state]}</i><span><b>${esc(l.text)}</b><small>${esc(l.says)}</small></span></li>`).join("")}</ul>` +
      (summary.length && good ? `<p><b>What counts:</b> ${summary.map(([n, name]) => `${n} ${esc(name.toLowerCase())}`).join(", ")}</p>` : "") +
      (good ? (names ? `<p><b>${made ? "Fits best right now" : "Picks right now"}:</b> ${names.length ? names.map(esc).join(", ") : "Nobody fits these yet."}</p>` : "") +
        (made ? `<p>${works ? "You still choose the winner." : "The site has no numbers for this, so you choose the winner."}</p>` : window.AWARD_VOTING?.locked(box.dataset.own) ? "<p>Voting has already opened for this award, so its choices are locked. These will be used if you turn voting off and open it again.</p>" : "") : `<p class="stop" role="alert">${esc(why)}</p>`);
  }
  const seen = (title, on) => (on ? open.add(title) : open.delete(title));

  // Only the admin gets here (club.js), and the database checks every change.
  const draw = async ([tab, id, part]) => {
    if (tab === "members") return await members() + votes();
    const bar = `<nav class="subtabs" aria-label="Branding">${Object.entries(tabs).map(([k, name]) => `<a href="${esc(to("branding", k))}"${k === (tab === "champions" ? "awards" : tab) ? ' aria-current="page"' : ""}>${esc(name)}</a>`).join("")}</nav>`;
    const inside = { pages: () => pages(id), style, rules, teams: () => teams(id, part), awards: () => lists("awards", id), champions: () => lists("champions", id), settings: () => (moneyPage ? ownMoney(id) : `<div class="moneytab">${options(id)}</div>`) };
    return bar + await inside[tab]();
  };
  // What the awards are called, as kept and as shown, so a new one can't take a name that is used.
  const titles = () => [...known8.map(([t]) => t), ...ownTitles()].flatMap((t) => [t, shownTitle(t)]);
  return { draw, titles, check, understood, seen, awardForm, seasonTyped, seasonSaved: () => draft.clear() };
}
