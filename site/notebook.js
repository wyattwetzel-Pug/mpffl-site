/* The notebook: players flagged from a player's profile, on a page laid out like the pools. Three tabs, Auction Pool,
   Prospect Pool and Trades, each with the player's note and the reader's own ranking; the three dots hold Rank and the
   sorting. Signed in online, it all belongs to the account and follows it to every device (database/notebook.sql);
   otherwise it stays in this browser. */
(function () {
  "use strict";

  const SOON = 60 * 1000;
  const POSITIONS = ["QB", "RB", "WR", "TE", "K"];
  const NOTE_LIMIT = 400;

  /* { esc, position(pos), find(name), online, user(), signedIn(), redraw(), profile() } */
  let ctx;
  let items = []; // [{ key, kind: "rookie" | "auction" | "trade", name, pos, nfl, school, sleeper, rank, note, at }]
  let owner = "";
  let missing = false; // the database step has not been run
  let message = ""; // what went wrong with the last change
  let checked = 0;
  let tab = ""; // "auction", "prospect" or "trade"
  let query = "";
  const SORT_KEY = "mpffl.notebook.sort";
  // "rank": the reader's ranking, or "position". Sort by position stays on, even after leaving the page, until it is pressed again.
  let sort = (() => { try { return localStorage.getItem(SORT_KEY) === "position" ? "position" : "rank"; } catch { return "rank"; } })();
  let ranking = false; // the ranking controls are showing
  let menu = false; // the three dots are open
  let editing = ""; // the key of the player whose note is being written

  const esc = (v) => ctx.esc(v);
  const plain = (name) => String(name).toLowerCase().replace(/[^a-z ]/g, "").split(" ")
    .filter((word) => !["jr", "sr", "ii", "iii", "iv", "v"].includes(word)).join("");
  const keyOf = (p) => (p.college ? `c|${p.name}` : /^\d+$/.test(p.sleeper || "") ? `s${p.sleeper}` : `${plain(p.name)}|${p.pos || ""}`);
  const synced = () => Boolean(ctx.online && ctx.signedIn() && ctx.user() && !missing);
  const whose = () => (ctx.online && ctx.signedIn() && ctx.user() ? ctx.user() : "device");
  const storeKey = () => `mpffl.notebook.${owner}`;
  const kindOf = (item) => (item.kind === "rookie" ? "prospect" : item.kind === "trade" ? "trade" : "auction");
  // A player on the Trades list is kept under their own key, so the same player can also be flagged for the auction.
  const tradeKey = (spec) => `t|${keyOf(spec)}`.slice(0, 80);

  // Each group is numbered 1, 2, 3 … by rank, and players with no rank yet follow in the order they were flagged.
  function normalize(list) {
    const out = [];
    for (const group of ["auction", "prospect", "trade"]) {
      const mine = list.filter((i) => kindOf(i) === group)
        .sort((a, b) => (Number.isFinite(a.rank) ? a.rank : Infinity) - (Number.isFinite(b.rank) ? b.rank : Infinity) || (a.at || 0) - (b.at || 0));
      out.push(...mine.map((item, n) => ({ ...item, rank: n + 1 })));
    }
    return out;
  }
  const inGroup = (group) => items.filter((i) => kindOf(i) === group).sort((a, b) => a.rank - b.rank);

  function read() {
    try {
      const found = JSON.parse(localStorage.getItem(storeKey()));
      return Array.isArray(found) ? normalize(found.filter((i) => i && typeof i.key === "string" && typeof i.name === "string")) : [];
    } catch { return []; }
  }
  function keep() {
    try { localStorage.setItem(storeKey(), JSON.stringify(items)); } catch { /* the notebook lasts until reload */ }
  }

  const has = (spec) => items.some((i) => i.key === keyOf(spec));
  const hasTrade = (spec) => items.some((i) => i.key === tradeKey(spec));
  const count = () => items.length;
  const typing = () => Boolean(document.querySelector("#page :is(input, textarea):focus"));

  // Which notebook belongs to whoever is looking now: the account's own, or this browser's.
  function switchOwner() {
    const next = whose();
    if (next !== owner) {
      owner = next;
      items = read();
      message = "";
      editing = "";
    }
    return load();
  }

  // What the database keeps for a player: everything but the key and when it was flagged.
  const detailsOf = ({ key, at, ...details }) => details;

  async function load() {
    if (!synced()) return;
    checked = Date.now();
    try {
      const list = await window.ACCOUNT.rpc("notebook_view", {});
      const next = normalize(list.map((row) => ({ ...row.details, key: row.key, at: row.at })));
      if (JSON.stringify(next) === JSON.stringify(items)) return;
      items = next;
      keep();
      if (!typing()) ctx.redraw();
    } catch (error) {
      if (/could not find the function|does not exist/i.test(error.message)) missing = true;
    }
  }

  /* ---------- changing the notebook ---------- */

  // Applies a change at once, then tells the account; if that fails, the change is taken back.
  async function change(apply, remote) {
    const before = items;
    message = "";
    items = apply(items);
    keep();
    ctx.profile();
    ctx.redraw();
    if (!synced()) return;
    try {
      await remote();
    } catch (error) {
      items = before;
      keep();
      message = `Not saved. ${error.message}`;
      ctx.profile();
      ctx.redraw();
    }
  }

  const saveOne = (item) => window.ACCOUNT.rpc("notebook_save", { p_key: item.key, p_details: detailsOf(item) });
  const saveOrder = (group) => window.ACCOUNT.rpc("notebook_rank", { p_keys: inGroup(group).map((i) => i.key) });

  function toggle(spec) {
    const key = keyOf(spec);
    if (has(spec)) {
      return change((list) => normalize(list.filter((i) => i.key !== key)), () => window.ACCOUNT.rpc("notebook_remove", { p_key: key }));
    }
    const kind = spec.college ? "rookie" : "auction";
    const added = { key, kind, name: spec.name, pos: spec.pos || "", nfl: spec.nfl || "", school: spec.school || "", sleeper: spec.sleeper || "",
      rank: 1e6, note: "", at: Date.now() };
    return change((list) => normalize([...list, added]), () => saveOne(items.find((i) => i.key === key)));
  }

  // Adds a player to the Trades list (the players the reader wants to trade for), or takes them off.
  function toggleTrade(spec) {
    const key = tradeKey(spec);
    if (hasTrade(spec)) return removeKey(key);
    const added = { key, kind: "trade", name: spec.name, pos: spec.pos || "", nfl: spec.nfl || "", school: "", sleeper: spec.sleeper || "",
      rank: 1e6, note: "", at: Date.now() };
    return change((list) => normalize([...list, added]), () => saveOne(items.find((i) => i.key === key)));
  }

  const removeKey = (key) => change((list) => normalize(list.filter((i) => i.key !== key)), () => window.ACCOUNT.rpc("notebook_remove", { p_key: key }));

  // Moves a player to a place (1 is the top) within their group, and everyone between shifts by one.
  function place(key, to) {
    const item = items.find((i) => i.key === key);
    if (!item) return Promise.resolve();
    const group = kindOf(item);
    const order = inGroup(group).filter((i) => i.key !== key);
    order.splice(Math.min(Math.max(to, 1), order.length + 1) - 1, 0, item);
    return change((list) => list.map((i) => (kindOf(i) === group ? { ...i, rank: order.findIndex((o) => o.key === i.key) + 1 } : i)), () => saveOrder(group));
  }

  function setNote(key, text) {
    const note = text.trim().slice(0, NOTE_LIMIT);
    return change((list) => list.map((i) => (i.key === key ? { ...i, note } : i)), () => saveOne(items.find((i) => i.key === key)));
  }

  // The Flag button for the top of a player's profile. "spec" is { name, sleeper, pos, nfl } or, for a prospect, { name, college, pos, school }.
  function flagRow(spec) {
    if (!ctx) return "";
    const on = has(spec);
    const trade = spec.college ? "" : (() => {
      const t = hasTrade(spec);
      return `<button type="button" class="flagbutton tradebutton" data-trade="${esc(JSON.stringify(spec))}" aria-pressed="${t}">` +
        `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8h15M15 4l4 4-4 4M20 16H5M9 12l-4 4 4 4"/></svg>${t ? "On Trades" : "Trade"}</button>`;
    })();
    const text = message ? message : on && !spec.college && hasTrade(spec) ? "In your notebook and on your Trades list"
      : on ? "In your notebook" : !spec.college && hasTrade(spec) ? "On your Trades list" : "Add to your notebook";
    return `<div class="pp-flag"><button type="button" class="flagbutton" data-flag="${esc(JSON.stringify(spec))}" aria-pressed="${on}">` +
      `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 21V4M6 5h11l-2.500 4L17 13H6"/></svg>${on ? "Flagged" : "Flag"}</button>` +
      `${trade}<span>${esc(text)}</span></div>`;
  }

  /* ---------- the notebook page ---------- */

  const svg = (paths, extra = "") => `<svg viewBox="0 0 40 40" aria-hidden="true"${extra}>${paths}</svg>`;
  const FOOTBALL = svg('<g transform="rotate(-38 20 20)"><path d="M3 20c4-8 10-11.500 17-11.500S33 12 37 20c-4 8-10 11.500-17 11.500S7 28 3 20Z"/>' +
    '<path class="laces" d="M13 20h14M16 17.500v5M20 17.500v5M24 17.500v5"/></g>');
  const FIND = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.500" cy="10.500" r="6.500"/><path d="m15.500 15.500 5 5"/></svg>';
  const DOTS = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="5" r="2.200"/><circle cx="12" cy="12" r="2.200"/><circle cx="12" cy="19" r="2.200"/></svg>';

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

  function noteBox(item) {
    if (editing === item.key) {
      return `<div class="nbnote editing"><textarea id="nb-note" data-nb-notefor="${esc(item.key)}" maxlength="${NOTE_LIMIT}" rows="3" ` +
        `placeholder="Write a note about ${esc(item.name)}…" aria-label="Note about ${esc(item.name)}">${esc(item.note || "")}</textarea>` +
        `<div class="nbbuttons"><button type="button" class="primary" data-nb-notesave="${esc(item.key)}">Save note</button>` +
        `<button type="button" data-nb-notecancel>Cancel</button></div></div>`;
    }
    return item.note
      ? `<p class="nbnote">${esc(item.note)} <button type="button" class="nbedit" data-nb-note="${esc(item.key)}">Edit</button></p>`
      : `<p class="nbnote"><button type="button" class="nbedit" data-nb-note="${esc(item.key)}">+ Add a note</button></p>`;
  }

  function card(item, size) {
    const open = item.kind === "rookie" ? `data-college="${esc(item.name)}"` : `data-player="${esc(item.name)}" data-sleeper="${esc(item.sleeper || "")}"`;
    const control = ranking
      ? `<span class="nbmove"><button type="button" data-nb-move="up" data-key="${esc(item.key)}" aria-label="Move ${esc(item.name)} up"${item.rank === 1 ? " disabled" : ""}>▲</button>` +
        `<select data-nb-place="${esc(item.key)}" aria-label="Rank for ${esc(item.name)}">${Array.from({ length: size }, (_, n) =>
          `<option value="${n + 1}"${n + 1 === item.rank ? " selected" : ""}>${n + 1}</option>`).join("")}</select>` +
        `<button type="button" data-nb-move="down" data-key="${esc(item.key)}" aria-label="Move ${esc(item.name)} down"${item.rank === size ? " disabled" : ""}>▼</button></span>`
      : `<b class="rank">${item.rank}</b>`;
    return `<li class="nbcard">${control}<button type="button" class="nbface" ${open} aria-label="${esc(item.name)}">${face(item)}</button>` +
      `<div class="nbbody"><button type="button" class="nbname" ${open}><span class="pname">${esc(item.name)}</span></button>` +
      `<small>${ctx.position(item.pos)} ${esc(status(item))}</small>${noteBox(item)}</div>` +
      `<button type="button" class="nbremove" data-unflag="${esc(item.key)}" aria-label="Remove ${esc(item.name)} from the ${item.kind === "trade" ? "Trades list" : "notebook"}" title="Remove">×</button></li>`;
  }

  function list() {
    const group = inGroup(tab);
    const q = plain(query.trim());
    const shown = group.filter((i) => plain(i.name).includes(q));
    if (!group.length && tab === "trade") {
      return '<p class="sub">Nobody is on your Trades list yet. Open a player in the <a href="#auction">Auction Pool</a> ' +
        "(or any player's profile) and press <b>Trade</b> to add the players you want to trade for.</p>";
    }
    if (!group.length) {
      return `<p class="sub">Nothing is flagged here yet. Open a ${tab === "prospect" ? 'player in the <a href="#draft/prospects">Prospects</a>' : 'player in the <a href="#auction">Auction Pool</a>'} ` +
        "and press <b>Flag</b> on their profile.</p>";
    }
    if (!shown.length) return "<p class=\"sub\">No flagged player matches.</p>";
    if (sort === "position" && !ranking) {
      const order = [...POSITIONS, ...new Set(shown.map((i) => i.pos).filter((p) => !POSITIONS.includes(p)))];
      const parts = order.map((pos) => {
        const those = shown.filter((i) => i.pos === pos);
        return those.length ? `<li class="nbhead"><h3>${esc(pos)} <small>${those.length}</small></h3></li>${those.map((i) => card(i, group.length)).join("")}` : "";
      });
      const none = shown.filter((i) => !i.pos);
      return `<ul class="poolgrid nbgrid">${parts.join("")}${none.map((i) => card(i, group.length)).join("")}</ul>`;
    }
    return `<ul class="poolgrid nbgrid">${shown.map((i) => card(i, group.length)).join("")}</ul>`;
  }

  function menuBox() {
    const item = (act, label, on) => `<button type="button" role="menuitem" data-nb-action="${act}">${on ? '<i aria-hidden="true">✓</i>' : "<i></i>"}${label}</button>`;
    return `<div class="nbmenuwrap"><button type="button" class="nbmore" data-nb-menu aria-haspopup="menu" aria-expanded="${menu}" aria-label="Notebook options">${DOTS}</button>` +
      (menu ? `<div class="nbmenu" role="menu">${item("rank", ranking ? "Done ranking" : "Rank", ranking)}` +
        `${item("position", "Sort by position", sort === "position")}</div>` : "") + "</div>";
  }

  function render() {
    const auction = inGroup("auction");
    const prospects = inGroup("prospect");
    const trades = inGroup("trade");
    if (!tab || !["auction", "prospect", "trade"].includes(tab)) tab = auction.length || !prospects.length ? "auction" : "prospect";
    const where = synced() ? "Your notebook is saved to your account, so it is the same on every device you sign in on."
      : ctx.online ? "Your notebook is saved on this device only. Sign in to keep it with your account." : "Your notebook is saved in this browser only.";
    const titles = { auction: ["Auction Pool", "Players you flagged for the auction."], prospect: ["Prospect Pool", "Rookie prospects you flagged for the draft."],
      trade: ["Trades", "Players you want to trade for."] };
    const tabs = [["auction", "Auction Pool", auction.length], ["prospect", "Prospect Pool", prospects.length], ["trade", "Trades", trades.length]].map(([key, label, n]) =>
      `<button type="button" data-nb-tab="${key}" aria-pressed="${key === tab}">${label} <small>${n}</small></button>`).join("");
    const hint = ranking ? '<p class="nbrankhint" role="status">Ranking: use the arrows, or pick a number, to put players in your order. <button type="button" class="nbedit" data-nb-action="rank">Done</button></p>' : "";
    return `<div class="freeagents notebookpage"><div class="livehead poolhead"><div><p class="eyebrow">My Team</p><h1>Notebook</h1>` +
      `<p class="sub"><a href="#my">← Back to My Team</a></p></div></div>` +
      `<div class="poolview"><div class="toggle positions">${tabs}</div><section class="card"><div class="poolcardhead withmenu">` +
      `<span class="poolball">${FOOTBALL}</span><div><h2>${titles[tab][0]}</h2><p class="note">${titles[tab][1]} Add a note under a name, and rank them your way.</p></div>` +
      `<label class="poolfind">${FIND}<input type="search" id="nb-search" value="${esc(query)}" placeholder="Search players..." aria-label="Search flagged players" autocomplete="off"></label>` +
      `${menuBox()}</div>${message ? `<p class="notice bad" role="status">${esc(message)}</p>` : ""}${hint}<div id="nb-list">${list()}</div>` +
      `<p class="note nbwhere">${where}</p></section></div></div>`;
  }

  /* ---------- pressing things ---------- */

  function attach(helpers) {
    ctx = helpers;
    owner = whose();
    items = read();
    const refocus = (selector) => document.querySelector(selector)?.focus({ preventScroll: true });
    document.addEventListener("click", (event) => {
      const t = event.target;
      const trade = t.closest("button[data-trade]");
      if (trade) {
        let spec = null;
        try { spec = JSON.parse(trade.dataset.trade); } catch { spec = null; }
        if (spec?.name) toggleTrade(spec);
        return;
      }
      const flag = t.closest("button[data-flag]");
      if (flag) {
        let spec = null;
        try { spec = JSON.parse(flag.dataset.flag); } catch { spec = null; }
        if (spec?.name) toggle(spec);
        return;
      }
      const onPage = Boolean(t.closest(".notebookpage"));
      if (menu && !t.closest(".nbmenu, [data-nb-menu]")) { menu = false; if (onPage) ctx.redraw(); }
      if (!onPage) return;
      const remove = t.closest("button[data-unflag]");
      if (remove) {
        const item = items.find((i) => i.key === remove.dataset.unflag);
        if (item && item.kind === "trade") removeKey(item.key);
        else if (item) toggle({ name: item.name, sleeper: item.sleeper, pos: item.pos, nfl: item.nfl, school: item.school, college: item.kind === "rookie" });
        return;
      }
      const tabButton = t.closest("button[data-nb-tab]");
      if (tabButton) {
        tab = tabButton.dataset.nbTab;
        query = "";
        editing = "";
        ctx.redraw();
        refocus(`button[data-nb-tab="${tab}"]`);
        return;
      }
      if (t.closest("button[data-nb-menu]")) { menu = !menu; ctx.redraw(); refocus("button[data-nb-menu]"); return; }
      const action = t.closest("button[data-nb-action]");
      if (action) {
        menu = false;
        if (action.dataset.nbAction === "rank") { ranking = !ranking; editing = ""; }
        else {
          sort = sort === "position" ? "rank" : "position"; // pressed again, it goes off
          ranking = false;
          try { localStorage.setItem(SORT_KEY, sort); } catch { /* it lasts until reload */ }
        }
        ctx.redraw();
        refocus("button[data-nb-menu]");
        return;
      }
      const move = t.closest("button[data-nb-move]");
      if (move) {
        const item = items.find((i) => i.key === move.dataset.key);
        if (item) place(item.key, item.rank + (move.dataset.nbMove === "up" ? -1 : 1)).then(() => refocus(`button[data-nb-move="${move.dataset.nbMove}"][data-key="${CSS.escape(move.dataset.key)}"]`));
        return;
      }
      const note = t.closest("button[data-nb-note]");
      if (note) { editing = note.dataset.nbNote; ctx.redraw(); refocus("#nb-note"); return; }
      const save = t.closest("button[data-nb-notesave]");
      if (save) {
        const box = document.getElementById("nb-note");
        editing = "";
        setNote(save.dataset.nbNotesave, box ? box.value : "");
        return;
      }
      if (t.closest("button[data-nb-notecancel]")) { editing = ""; ctx.redraw(); }
    });
    document.addEventListener("change", (event) => {
      const pick = event.target.closest?.("select[data-nb-place]");
      if (pick) place(pick.dataset.nbPlace, Number(pick.value)).then(() => refocus(`select[data-nb-place="${CSS.escape(pick.dataset.nbPlace)}"]`));
    });
    document.addEventListener("input", (event) => {
      if (event.target.id !== "nb-search") return;
      query = event.target.value;
      document.getElementById("nb-list").innerHTML = list();
    });
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && menu) { menu = false; ctx.redraw(); refocus("button[data-nb-menu]"); }
    });
    window.addEventListener("hashchange", () => { message = ""; menu = false; editing = ""; ranking = false; query = ""; });
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible" && Date.now() - checked > SOON) load();
    });
  }

  window.NOTEBOOK = { attach, render, flagRow, count, switchOwner, load };
})();
