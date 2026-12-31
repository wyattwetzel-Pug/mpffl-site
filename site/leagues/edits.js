/* Saving the awards, champions and rules an admin types on the Branding page, for an added league (club.js) and for
   MPFFL (brand.js). "change" saves what it is given and draws the page again; "toast" says something went wrong. */
import * as look from "./look.js";
import { LISTS } from "./settings.js";
import { numberFor } from "./pick-player.js";

export function edits({ id, league, settings, change, savePhoto, toast, to }) {
  const value = (field) => document.getElementById(field)?.value || "";
  const save = (part) => look.call("save_look", { p_league: id, p_change: part });
  // For the History tab (history.js): what is saved for a team's seasons, and the name it was given.
  window.TEAM_HISTORY = (team) => ({ years: look.get("shows").history?.[team], name: look.get("teams")[team]?.name });
  window.ADDED_SEASONS = () => look.get("shows").seasons;
  const ACTS = {
    dropseason: (b) => {
      const { year } = b.dataset;
      if (!confirm(`Remove ${year} from every team? What you typed for ${year} is deleted too.`)) return;
      const history = Object.fromEntries(Object.entries(look.get("shows").history || {}).map(([team, { [year]: gone, ...left }]) => [team, left]));
      change({ shows: { ...look.get("shows"), history, seasons: window.HISTORY.years().added.filter((y) => y !== Number(year)) } }, `${year} is removed.`);
    },
    why: (b) => {
      const box = document.getElementById(b.getAttribute("aria-controls"));
      box.hidden = !box.hidden;
      b.setAttribute("aria-expanded", String(!box.hidden));
      settings.seen(b.dataset.award, !box.hidden);
      box.querySelectorAll("textarea[data-own]").forEach(settings.check);
    },
    usual: (b) => {
      const { [b.dataset.award]: gone, ...left } = look.get("criteria");
      const made = typeof gone === "object";
      if (confirm(made ? `Remove ${b.dataset.award}? Any winners you added for it stay until you delete them.` : "Go back to the site's way of picking this award? Your requirements will be removed.")) change({ criteria: left }, made ? "Removed." : "Back to the site's way.");
    },
    unlist: (b) => {
      const { part, id } = b.dataset;
      if (!confirm(`Delete this ${LISTS[part].one}? This can't be undone.`)) return;
      change({ [part]: look.list(part).filter((x) => x.id !== id) }, "Deleted.", async () => { if (look.has(`${part}-${id}`)) await savePhoto(`${part}-${id}`, null); });
    },
  };
  for (const kind of ["input", "change"]) document.addEventListener(kind, (event) => settings.seasonTyped(event.target));
  const FORMS = {
    newseason: (form) => {
      const year = Number(value("new-year"));
      const shows = look.get("shows");
      const all = { ...shows.history };
      for (const row of form.querySelectorAll("[data-team]")) {
        const typed = Object.fromEntries([...row.querySelectorAll("[data-part]")].map((box) => [box.dataset.part, box.value.trim()]));
        for (const part of ["name", "owner"]) if (!typed[part]) delete typed[part]; // left empty: the same as the season after it
        all[row.dataset.team] = { ...all[row.dataset.team], [year]: typed };
      }
      change({ shows: { ...shows, history: all, seasons: [...window.HISTORY.years().added, year] } }, `${year} is added to every team.`, () => {
        settings.seasonSaved();
        history.replaceState(null, "", to("branding", "teams"));
      });
    },
    history: (form) => {
      const { team } = form.dataset;
      const usual = Object.fromEntries(window.HISTORY.rows(team).map((r) => [r.year, r.usual]));
      const years = structuredClone(look.get("shows").history?.[team] || {});
      // Only what was changed is kept, so everything else still follows the site.
      for (const box of form.querySelectorAll("[data-year]")) {
        const { year, part } = box.dataset;
        const typed = box.value.trim();
        if (typed === box.defaultValue) continue;
        const mine = (years[year] ||= {});
        if (typed === usual[year][part] || (!typed && (part === "name" || part === "owner"))) delete mine[part]; else mine[part] = typed;
        if (!Object.keys(mine).length) delete years[year];
      }
      change({ shows: { ...look.get("shows"), history: { ...look.get("shows").history, [team]: years } } }, "History saved.");
    },
    rules: () => change({ rules: value("rules") }),
    criteria: (form) => {
      const box = form.querySelector("textarea");
      settings.check(box);
      const { good, why } = settings.understood(box);
      if (!good) { box.focus(); return toast(why, true); }
      change({ criteria: { ...look.get("criteria"), [form.dataset.award]: box.dataset.made ? { kind: box.dataset.made, text: box.value.trim() } : box.value.trim() } }, box.dataset.made ? "Saved." : "Saved. This award now goes by your requirements.");
    },
    newaward: (form) => {
      const name = value("n-name").trim();
      const box = document.getElementById("n-text");
      const there = [...document.getElementById("f-title").options].find((o) => o.value && [o.value, o.text].some((t) => t.toLowerCase() === name.toLowerCase()));
      if (there || /^all[- ]pro\b/i.test(name)) return toast(`${there?.text || "All-Pro"} is already an award.`, true);
      settings.check(box);
      const { good, why } = settings.understood(box);
      if (!good) { box.focus(); return toast(why, true); }
      change({ criteria: { ...look.get("criteria"), [name]: { kind: value("n-kind"), text: box.value.trim() } } }, `${name} is added. It's now in the Add Past Awards list.`);
    },
    item: (form) => {
      const { part, id: at } = form.dataset;
      const typed = Object.fromEntries((part === "awards" ? ["title", "who", "year"] : LISTS[part].fields.map(([key]) => key)).map((key) => [key, value(`f-${key}`).trim()]));
      let player = null;
      if (part === "awards") {
        const { who } = document.getElementById("f-title").selectedOptions[0].dataset;
        player = who === "player" ? document.getElementById("f-player") : null;
        typed.player = player ? player.value.trim() : "";
        typed.pid = player?.dataset.pid || "";
      }
      typed.team = league.teams.find((t) => t.name.toLowerCase() === typed.who.toLowerCase())?.id || "";
      if (typed.title === "Champion") typed.note = value("f-note").trim();
      const file = document.getElementById("f-photo")?.files[0];
      const old = look.list(part);
      const next = at || Array.from(crypto.getRandomValues(new Uint8Array(8)), (n) => "abcdefghijkmnpqrstuvwxyz23456789"[n % 32]).join("");
      change(null, at ? "Saved." : "Added.", async () => {
        if (player && !typed.pid) typed.pid = await numberFor(typed.player); // typed out rather than picked
        const data = file && await look.shrink(file, "post"); // a photo that can't be used stops here, before anything is saved
        await save({ [part]: at ? old.map((x) => (x.id === at ? { ...x, ...typed } : x)) : [{ id: next, at: new Date().toISOString(), ...typed }, ...old] });
        if (at) history.replaceState(null, "", to("branding", "awards"));
        if (data) await savePhoto(`${part}-${next}`, data);
      });
    },
  };
  return { ACTS, FORMS };
}
