/* The notebook: players flagged from a player's profile (Draft pool prospects and Auction pool players), listed on
   one page. Signed in online, the flags belong to the account and follow it to every device (database/notebook.sql);
   otherwise they stay in this browser. */
(function () {
  "use strict";

  const SOON = 60 * 1000;

  /* { esc, position(pos), find(name), team(id), season, online, user(), signedIn(), redraw(), profile() } */
  let ctx;
  let items = []; // [{ key, kind: "rookie" | "auction", name, pos, nfl, school, sleeper, at }], newest first
  let owner = "";
  let missing = false; // the database step has not been run
  let message = ""; // what went wrong with the last flag
  let checked = 0;

  const esc = (v) => ctx.esc(v);
  const plain = (name) => String(name).toLowerCase().replace(/[^a-z ]/g, "").split(" ")
    .filter((word) => !["jr", "sr", "ii", "iii", "iv", "v"].includes(word)).join("");
  const keyOf = (p) => (p.college ? `c|${p.name}` : /^\d+$/.test(p.sleeper || "") ? `s${p.sleeper}` : `${plain(p.name)}|${p.pos || ""}`);
  const synced = () => Boolean(ctx.online && ctx.signedIn() && ctx.user() && !missing);
  const whose = () => (ctx.online && ctx.signedIn() && ctx.user() ? ctx.user() : "device");
  const storeKey = () => `mpffl.notebook.${owner}`;

  function read() {
    try {
      const found = JSON.parse(localStorage.getItem(storeKey()));
      return Array.isArray(found) ? found.filter((i) => i && typeof i.key === "string" && typeof i.name === "string") : [];
    } catch { return []; }
  }
  function keep() {
    try { localStorage.setItem(storeKey(), JSON.stringify(items)); } catch { /* the flags last until reload */ }
  }

  const has = (spec) => items.some((i) => i.key === keyOf(spec));
  const count = () => items.length;

  // Which flags belong to whoever is looking now: the account's own, or this browser's.
  function switchOwner() {
    const next = whose();
    if (next !== owner) {
      owner = next;
      items = read();
      message = "";
    }
    return load();
  }

  async function load() {
    if (!synced()) return;
    checked = Date.now();
    try {
      const list = await window.ACCOUNT.rpc("notebook_view", {});
      const next = list.map((row) => ({ ...row.details, key: row.key, at: row.at }));
      if (JSON.stringify(next) === JSON.stringify(items)) return;
      items = next;
      keep();
      ctx.redraw();
    } catch (error) {
      if (/could not find the function|does not exist/i.test(error.message)) missing = true;
    }
  }

  /* ---------- flagging ---------- */

  async function toggle(spec) {
    const key = keyOf(spec);
    const before = items;
    const was = has(spec);
    message = "";
    if (was) items = items.filter((i) => i.key !== key);
    else items = [{ key, kind: spec.college ? "rookie" : "auction", name: spec.name, pos: spec.pos || "", nfl: spec.nfl || "",
      school: spec.school || "", sleeper: spec.sleeper || "", at: Date.now() }, ...items];
    keep();
    ctx.profile();
    ctx.redraw();
    if (!synced()) return;
    try {
      if (was) await window.ACCOUNT.rpc("notebook_remove", { p_key: key });
      else {
        const { key: unused, at, ...details } = items[0]; // what the database keeps
        await window.ACCOUNT.rpc("notebook_save", { p_key: key, p_details: details });
      }
    } catch (error) {
      // The change did not reach the account, so it is taken back.
      items = before;
      keep();
      message = `Not saved. ${error.message}`;
      ctx.profile();
      ctx.redraw();
    }
  }

  // The Flag button for the top of a player's profile. "spec" is { name, sleeper, pos, nfl } or, for a prospect, { name, college, pos, school }.
  function flagRow(spec) {
    if (!ctx) return "";
    const on = has(spec);
    return `<div class="pp-flag"><button type="button" class="flagbutton" data-flag="${esc(JSON.stringify(spec))}" aria-pressed="${on}">` +
      `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 21V4M6 5h11l-2.500 4L17 13H6"/></svg>${on ? "Flagged" : "Flag"}</button>` +
      `<span>${message ? esc(message) : on ? "In your notebook" : "Add to your notebook"}</span></div>`;
  }

  /* ---------- the notebook page ---------- */

  function face(item) {
    const initials = item.name.split(" ").slice(0, 2).map((w) => w[0]).join("");
    const source = item.kind === "rookie" ? window.PROSPECT_ART?.photos[item.name]
      : /^\d+$/.test(item.sleeper || "") ? `https://sleepercdn.com/content/nfl/players/thumb/${item.sleeper}.jpg` : "";
    const photo = source ? `<img src="${esc(source)}" alt="" referrerpolicy="no-referrer" onerror="this.remove()">` : "";
    return `<span class="face" aria-hidden="true">${esc(initials)}${photo}</span>`;
  }

  function status(item) {
    if (item.kind === "rookie") {
      const list = window.PROSPECTS?.players || [];
      const at = list.findIndex((row) => row[0] === item.name);
      return [item.school, at < 0 ? "" : `Prospect No. ${at + 1}`].filter(Boolean).join(" · ");
    }
    const { owner: club, contract } = ctx.find(item.name);
    return [item.nfl, club ? `${club.name}, through ${contract.through}` : "Not under contract"].filter(Boolean).join(" · ");
  }

  function row(item) {
    const open = item.kind === "rookie" ? `data-college="${esc(item.name)}"` : `data-player="${esc(item.name)}" data-sleeper="${esc(item.sleeper || "")}"`;
    return `<li>${face(item)}<span class="nbwho"><button type="button" class="playerlink" ${open}>${esc(item.name)}</button>` +
      `<small>${ctx.position(item.pos)} ${esc(status(item))}</small></span>` +
      `<button type="button" class="nbremove" data-unflag="${esc(item.key)}" aria-label="Remove ${esc(item.name)} from the notebook">Remove</button></li>`;
  }

  function section(title, note, list) {
    if (!list.length) return "";
    return `<section class="nbsection"><h2>${title} <span>${list.length}</span></h2><p class="note">${note}</p><ul>${list.map(row).join("")}</ul></section>`;
  }

  function render() {
    const rookies = items.filter((i) => i.kind === "rookie");
    const pool = items.filter((i) => i.kind !== "rookie");
    const where = synced() ? "These are saved to your account, so they are here on every device you sign in on."
      : ctx.online ? "These are saved on this device only. Sign in to keep them with your account." : "These are saved in this browser only.";
    const body = !items.length
      ? '<p class="nbempty">Nothing is flagged yet. Open a player from the <a href="#draft">Draft</a> or the <a href="#auction">Auction</a> pool and press <b>Flag</b> on their profile.</p>'
      : section("Rookie Prospects", "From the Draft pool.", rookies) + (rookies.length && pool.length ? '<hr class="nbdivider">' : "") +
        section("Auction Pool", "Players for the auction.", pool);
    return `<h1>Notebook</h1><p class="sub"><a href="#my">← Back to My Team</a></p>` +
      `<section class="card notebook">${message ? `<p class="notice bad" role="status">${esc(message)}</p>` : ""}${body}<p class="note">${where}</p></section>`;
  }

  function attach(helpers) {
    ctx = helpers;
    owner = whose();
    items = read();
    document.addEventListener("click", (event) => {
      const flag = event.target.closest("button[data-flag]");
      if (flag) {
        let spec = null;
        try { spec = JSON.parse(flag.dataset.flag); } catch { spec = null; }
        if (spec?.name) toggle(spec);
        return;
      }
      const remove = event.target.closest("button[data-unflag]");
      if (!remove) return;
      const item = items.find((i) => i.key === remove.dataset.unflag);
      if (item) toggle({ name: item.name, sleeper: item.sleeper, pos: item.pos, nfl: item.nfl, school: item.school, college: item.kind === "rookie" });
    });
    window.addEventListener("hashchange", () => { message = ""; });
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible" && Date.now() - checked > SOON) load();
    });
  }

  window.NOTEBOOK = { attach, render, flagRow, count, switchOwner, load };
})();
