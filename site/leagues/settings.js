/* The Account page, and the admin's settings on it. What an admin may do is checked by the database, not here. */
import * as look from "./look.js";
import { call, me } from "./account.js";

export const SUBTABS = { members: "Members", pages: "Pages", style: "Look", teams: "Teams & Photos", news: "News", awards: "Awards", champions: "Champions", rules: "Rules" };
// The three pages that are lists the admin fills in.
export const LISTS = {
  news: { one: "post", photo: "Photo", fields: [["title", "Title", "line", 100], ["body", "What's the news?", "area", 5000]] },
  awards: { one: "award", photo: "Photo", fields: [["title", "Award", "line", 80, "MVP"], ["who", "Winner", "team", 80, "A team or a name"], ["year", "Season", "year", 4], ["note", "Note (optional)", "line", 200]] },
  champions: { one: "champion", photo: "Photo", fields: [["who", "Champion", "team", 80, "A team or a name"], ["year", "Season", "year", 4], ["note", "Note (optional)", "line", 200, "Beat Team 2 in the final, 121-98"]] },
};

export function settingsPages({ esc, head, notice, logo, league, row, to, members }) {
  const flip = (act, on, label, data = "") => `<button type="button" class="switch" role="switch" aria-checked="${on}" aria-label="${esc(label)}" data-act="${act}" ${data}><i></i></button>`;
  // One place for a photo: what is there now, and buttons to change it.
  const spot = (name, title, kind) => {
    const now = look.photo(name);
    return `<div class="spot"><div class="frame k-${kind}">${now ? `<img src="${esc(now)}" alt="${esc(title)}">` : "<span>No photo</span>"}</div><b>${esc(title)}</b>` +
      `<label class="quiet up">${now ? "Change" : "Add photo"}<span class="sr"> ${esc(title)}</span><input type="file" accept="image/*" data-spot="${esc(name)}" data-kind="${kind}"></label>` +
      (look.has(name) ? `<button type="button" class="link" data-act="unphoto" data-spot="${esc(name)}">Remove<span class="sr"> ${esc(title)}</span></button>` : "") + "</div>";
  };
  const field = (id, label, value, extra = "") => `<label for="${id}">${label}</label><input id="${id}" value="${esc(value)}" autocomplete="off" ${extra}>`;
  const offNote = (tab) => (look.isOn(tab()) ? "" : `<p class="notice">The ${esc(look.label(tab()))} page is turned off, so only you can see this. <button type="button" class="button" data-act="page" data-tab="${tab()}">Turn it on</button></p>`);

  const pages = () => {
    const all = look.order();
    return `<section class="card set"><h2>Pages</h2><p class="note">Turn pages on or off, rename them, and choose their order in the menu. The top page that's on is the one people see first.</p><ul class="rows">` +
      all.map((t, i) => `<li>${flip("page", look.isOn(t), `${look.label(t)} page`, `data-tab="${t}"`)}<input value="${esc(look.label(t))}" maxlength="24" data-label="${t}" aria-label="Name of the ${esc(look.TABS[t][0])} page">` +
        `<span><button type="button" class="quiet" data-act="move" data-tab="${t}" data-by="-1" aria-label="Move ${esc(look.label(t))} up"${i ? "" : " disabled"}>↑</button><button type="button" class="quiet" data-act="move" data-tab="${t}" data-by="1" aria-label="Move ${esc(look.label(t))} down"${i < all.length - 1 ? "" : " disabled"}>↓</button></span></li>`).join("") +
      `</ul></section><section class="card set"><h2>What Shows</h2><ul class="rows">${Object.entries(look.SHOWS).map(([k, [a, b]]) => `<li>${flip("show", look.shows(k), a, `data-what="${k}"`)}<div class="who"><b>${esc(a)}</b><small>${esc(b)}</small></div></li>`).join("")}</ul></section>`;
  };

  const style = async () => {
    await look.fetchPhotos(["logo", "banner"]);
    const color = look.text("color") || "green";
    const saved = look.text("banner");
    const banner = !saved || (saved === "photo" && !look.has("banner")) ? "mountains" : saved;
    const pick = (value, label) => `<button type="button" class="quiet" data-act="banner" data-value="${value}" aria-pressed="${banner === value}">${label}</button>`;
    return `<section class="card set"><h2>League Name</h2><form data-form="name" class="line-form"><label class="sr" for="league-name">League name</label><input id="league-name" value="${esc(league.name)}" maxlength="60" autocomplete="off"><button class="button">Save</button></form>` +
      `<p class="note">Leave it empty to use the name from your league's site.</p></section><section class="card set"><h2>Colors</h2><div class="swatches">${Object.entries(look.COLORS).map(([k, name]) => `<button type="button" data-act="color" data-color="${k}" aria-pressed="${color === k}"><i class="sw-${k}"></i>${name}</button>`).join("")}</div></section>` +
      `<section class="card set"><h2>Logo and Top Picture</h2><div class="spots">${spot("logo", "League logo", "logo")}${spot("banner", "Top picture", "banner")}</div><div class="tools" role="group" aria-label="Top of every page">${pick("mountains", "Mountains")}${pick("photo", "My picture")}${pick("plain", "Nothing")}</div></section>`;
  };

  const teams = async (id) => {
    const t = league.teams.find((x) => x.id === id);
    if (!t) {
      const row = (x) => {
        const kits = look.KITS.filter(([k]) => look.has(`team-${x.id}-${k}`)).length;
        const done = [look.has(`team-${x.id}-logo`) ? "Logo ✓" : "No logo", look.has(`team-${x.id}-coach`) ? "Coach ✓" : "No coach photo", `${kits} of 3 jerseys`];
        return `<li><a class="card" href="${esc(to("account", "teams", x.id))}">${logo(x, "big")}<span><b>${esc(x.name)}</b><small>${done.join(" · ")}</small></span></a></li>`;
      };
      return `<p class="note mid">Press a team to add its logo, jerseys and coach.</p><ul class="pickteam">${[...league.teams].sort((a, b) => a.name.localeCompare(b.name)).map(row).join("")}</ul>`;
    }
    const at = (part) => `team-${t.id}-${part}`;
    await look.fetchPhotos([at("coach"), ...look.KITS.map(([k]) => at(k))]);
    return `<p class="back set"><a href="${esc(to("account", "teams"))}">← All teams</a></p><section class="card set"><h2>${esc(t.name)}</h2><form data-form="team" data-team="${esc(t.id)}">` +
      field("team-name", "Team name", t.name, 'maxlength="60"') + field("team-coach", "Coach", t.coach, `maxlength="60" placeholder="${esc(t.owner || "Coach's name")}"`) + `<button class="button">Save names</button></form></section>` +
      `<section class="card set"><h2>Logo and Coach</h2><div class="spots">${spot(at("logo"), "Logo", "logo")}${spot(at("coach"), "Coach photo", "coach")}</div></section>` +
      `<section class="card set"><h2>Jerseys</h2><div class="spots">${look.KITS.map(([k, name]) => spot(at(k), name, "kit")).join("")}</div></section>` +
      (["kits", "coaches"].some((x) => !look.isOn(x)) ? `<p class="note mid">Jerseys show on the Kits page and coaches on the Coaches page. Turn those on under <a class="gold" href="${esc(to("account", "pages"))}">Pages</a>.</p>` : "");
  };

  const lists = async (part, id) => {
    const { one, fields, photo } = LISTS[part];
    const all = look.list(part);
    const old = all.find((x) => x.id === id);
    await look.fetchPhotos(all.map((x) => `${part}-${x.id}`));
    const input = ([key, label, kind, max, hint = ""]) => {
      const now = old ? (key === "who" ? league.teams.find((t) => t.id === old.team)?.name || old.who : old[key]) ?? "" : kind === "year" ? league.season : "";
      const need = key === "note" ? "" : " required";
      if (kind === "area") return `<label for="f-${key}">${esc(label)}</label><textarea id="f-${key}" rows="7" maxlength="${max}"${need}>${esc(now)}</textarea>`;
      return field(`f-${key}`, esc(label), now, `maxlength="${max}" placeholder="${esc(hint)}"${need}${kind === "team" ? ' list="team-names"' : ""}${kind === "year" ? ' inputmode="numeric" pattern="[0-9]{4}"' : ""}`);
    };
    return offNote(() => part) + `<section class="card set"><h2>${old ? `Change this ${one}` : `Add ${one === "award" ? "an" : "a"} ${one}`}</h2><form data-form="item" data-part="${part}" data-id="${esc(old?.id || "")}">${fields.map(input).join("")}` +
      `<datalist id="team-names">${league.teams.map((t) => `<option value="${esc(t.name)}">`).join("")}</datalist>${old ? "" : `<label for="f-photo">${photo} (optional)</label><input id="f-photo" type="file" accept="image/*">`}` +
      `<div class="tools"><button class="button">${old ? "Save" : `Add ${one}`}</button>${old ? `<a class="quiet" href="${esc(to("account", part))}">Cancel</a>` : ""}</div></form>${old ? `<div class="spots">${spot(`${part}-${old.id}`, photo, "post")}</div>` : ""}</section>` +
      (all.length && !old ? `<section class="card set"><h2>${esc(look.label(part))}</h2><ul class="rows">${all.map((x) => `<li><div class="who"><b>${esc(x.title || league.teams.find((t) => t.id === x.team)?.name || x.who)}</b><small>${esc(part === "news" ? new Date(x.at).toLocaleDateString() : part === "awards" ? `${x.year} · ${league.teams.find((t) => t.id === x.team)?.name || x.who}` : x.year)}</small></div>` +
        `<span><a class="quiet" href="${esc(to("account", part, x.id))}">Change</a><button type="button" class="quiet" data-act="unlist" data-part="${part}" data-id="${esc(x.id)}">Delete</button></span></li>`).join("")}</ul></section>` : "");
  };

  const rules = () => offNote(() => "rules") + `<section class="card set"><h2>League Rules</h2><form data-form="rules"><label class="sr" for="rules">Rules</label><textarea id="rules" rows="16" maxlength="30000" placeholder="Type or paste your rules here.">${esc(look.text("rules"))}</textarea><button class="button">Save rules</button></form><p class="note">Start a line with # to make it a heading.</p></section>`;

  return async ([tab, id]) => {
    const admin = row.is_admin && Object.hasOwn(SUBTABS, tab || "");
    const mine = league.teams.find((t) => t.id === row.team);
    const top = head("Account", league.name) + `<section class="card set profile">${mine ? logo(mine, "big") : ""}<div class="who"><b>${esc(row.person || me().name || me().email)}</b><small>${esc([me().email, mine?.name, row.is_admin ? "Admin" : ""].filter(Boolean).join(" · "))}</small></div>` +
      (row.is_admin ? `<label class="adminflip">Admin ${flip("adminflip", admin, "Admin")}</label>` : "") + "</section>";
    if (!admin) return top + (tab ? notice("Only the league's admin can see that page.", true) : "") + (row.is_admin ? '<p class="note mid">Turn on Admin to run your league: members, pages, colors, logos, jerseys and more.</p>' : "");
    const bar = `<nav class="subtabs" aria-label="Admin">${Object.entries(SUBTABS).map(([k, name]) => `<a href="${esc(to("account", k))}"${k === tab ? ' aria-current="page"' : ""}>${esc(name)}${k === "members" && row.waiting ? ` <b class="count">${row.waiting}</b>` : ""}</a>`).join("")}</nav>`;
    const inside = { members, pages, style, rules, teams: () => teams(id), news: () => lists("news", id), awards: () => lists("awards", id), champions: () => lists("champions", id) };
    return top + bar + await inside[tab]();
  };
}
