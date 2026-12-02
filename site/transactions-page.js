/* The Transactions page: every trade, signing and cut in the ESPN league this season, newest first,
   plus the contract trades and cuts recorded on this site. ESPN's list comes from the local server.
   ESPN calls a cut a "drop"; the page says cut. A waiver claim counts as a signing, and a pickup that
   also drops a player shows as two rows. */
(function () {
  "use strict";

  const STEP = 40; // how many rows show at first, and each "Show more" adds
  const AGAIN = 5 * 60 * 1000;
  const FAB_SEASON = 2027; // free agent bidding starts with the move to CBS; until then a pickup costs $0
  // [filter, tab and menu name, row name]
  const TYPES = [["all", "All Activity"], ["trade", "Trades", "Trade"], ["signing", "Signings", "Signing"], ["cut", "Cuts", "Cut"],
    ["contract", "Team Moves"]];
  const RANGES = [["season", "Whole Season"], ["7", "Last 7 Days"], ["30", "Last 30 Days"]];
  const VERBS = { trade: "receives", signing: "signed", cut: "cut" };

  const draw = (paths) => `<svg viewBox="0 0 24 24" aria-hidden="true">${paths}</svg>`;
  const ICONS = {
    trade: draw('<path d="M4 8h15M15 4l4 4-4 4M20 16H5M9 12l-4 4 4 4"/>'),
    signing: draw('<circle cx="9.500" cy="8" r="3.800"/><path d="M3 20c.500-4 3-6 6.500-6s6 2 6.500 6M17.500 13h5M20 10.500v5"/>'),
    cut: draw('<path d="M4 12h16"/>'),
    contract: draw('<path d="M6 3h9l4 4v14H6ZM15 3v4h4M9 12h7M9 16h7"/>'),
    summary: draw('<path d="M3.500 20V10h4v10ZM10 20V4h4v16ZM16.500 20v-7h4v7Z"/>'),
    recent: draw('<circle cx="12" cy="12" r="8.500"/><path d="M12 7v5l3.500 2"/>'),
    filters: draw('<path d="M4 5h16l-6.200 7.500V19l-3.600-1.800v-4.700Z"/>'),
    search: draw('<circle cx="10.500" cy="10.500" r="6.500"/><path d="m15.500 15.500 5 5"/>'),
  };

  let ctx; // { esc, money, teams(), team(id), moves(), player(name), cutCharges(move), extras(move, side), panel(), undo(id), redraw() }
  let data = window.TRANSACTIONS || null;
  let live = false;
  let loading = false;
  let asked = 0; // when the server was last asked
  let filter = "all";
  let team = "";
  let range = "season";
  let query = "";
  let shown = STEP;

  const searchable = (text) => text.toLowerCase().replace(/[^a-z ]/g, "");
  // The Home page shows the latest of these too.
  const showing = () => !document.getElementById("page").hidden && Boolean(document.querySelector(".transactions, .hub, .votingpage"));
  const day = (at) => new Date(at).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
  const shortDay = (at) => new Date(at).toLocaleDateString("en-US", { month: "short", day: "numeric" });
  const clock = (at) => new Date(at).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });

  function load() {
    if (loading || !location.protocol.startsWith("http") || Date.now() - asked < AGAIN) return;
    loading = true;
    asked = Date.now();
    // Online the browser reads ESPN itself; on this computer the local server does.
    (window.MPFFL_ONLINE ? window.ESPN_LIVE.transactions(window.ESPN) : fetch("/api/transactions").then((r) => (r.ok ? r.json() : Promise.reject())))
      .then((latest) => { data = latest; live = !latest.stale; })
      .catch(() => { live = false; })
      .finally(() => {
        loading = false;
        // Leave the page alone while someone is typing or choosing.
        const busy = ["tx-search", "tx-team", "tx-type", "tx-range"].includes(document.activeElement?.id) ||
          Boolean(document.activeElement?.matches(".teammoves input, .teammoves select"));
        if (showing() && !busy) ctx.redraw();
      });
  }

  /* ---------- the rows ---------- */

  // One row for each trade, and one for each player signed (from free agency or waivers) or cut.
  function espnRows() {
    const badge = data && data.season < FAB_SEASON ? `$0 · ${data.season} only` : "";
    return (data?.entries || []).flatMap((e) => {
      const base = { at: e.at, week: e.week, kind: e.kind };
      const row = (type, moves, extra = {}) => ({ ...base, type, label: TYPES.find((t) => t[0] === type)[2], moves, ...extra });
      const rows = [];
      if (e.kind === "trade") rows.push(row("trade", e.sides.map((s) => ({ team: s.team, players: s.got }))));
      else for (const s of e.sides) for (const p of s.got) rows.push(row("signing", [{ team: s.team, players: [p] }], { badge }));
      for (const s of e.sides) for (const p of s.dropped) rows.push(row("cut", [{ team: s.team, players: [p] }]));
      return rows;
    });
  }

  // Contract trades and cuts recorded on this site, which ESPN does not know about. They have a date but no time.
  function contractRows() {
    return ctx.moves().map((move) => {
      const [year, month, date] = String(move.date || "").split("-").map(Number);
      const base = {
        // A move entered online has a time of day; a recorded one has only its date.
        at: move.at || (year ? new Date(year, month - 1, date).getTime() : 0), untimed: !move.at, type: "contract", note: move.note,
        online: move.online,
      };
      // A player entered online comes with the details the player list had.
      const who = () => ({ ...ctx.player(move.player), ...(move.sleeper ? { sleeper: move.sleeper, pos: move.pos, nfl: move.nfl } : {}) });
      if (move.type === "drop" || move.type === "claim") {
        const claim = move.type === "claim";
        return { ...base, label: claim ? "Claim" : "Drop", icon: claim ? "signing" : "cut", badge: claim && move.bid ? `Bid ${ctx.money(move.bid)}` : "",
          moves: [{ team: move.team, verb: claim ? "claimed" : "dropped", players: [who()] }] };
      }
      if (move.type === "cut") {
        const charges = Object.entries(ctx.cutCharges(move)).filter(([, amount]) => amount)
          .map(([y, amount]) => `${ctx.money(amount)} in ${y}`).join(", ");
        return { ...base, label: "Contract cut", icon: "cut", badge: charges && `Cap charge: ${charges}`,
          moves: [{ team: move.team, verb: "cut", players: [ctx.player(move.player)] }] };
      }
      // Each side receives what the other side sends.
      return { ...base, label: "Contract trade", icon: "contract", moves: move.sides.map((side, i) => {
        const other = move.sides[1 - i];
        return { team: side.team, verb: "receives", players: [...other.players, ...(other.pickups || [])].map(ctx.player), extras: ctx.extras(move, other) };
      }) };
    });
  }

  // Newest first. Rows from one ESPN transaction keep their order: the pickup, then the cut.
  const allRows = () => [...espnRows(), ...contractRows()].sort((a, b) => b.at - a.at);

  // The rows for the chosen team and dates, before the type and search narrow them.
  function inScope(rows) {
    const since = range === "season" ? 0 : Date.now() - Number(range) * 24 * 3600 * 1000;
    return rows.filter((r) => r.at >= since && (!team || r.moves.some((m) => m.team === team)));
  }

  function matches(rows) {
    const q = searchable(query.trim());
    return rows.filter((r) => (filter === "all" || r.type === filter) && (!q || searchable([r.label,
      ...r.moves.flatMap((m) => [ctx.team(m.team).name, ...m.players.map((p) => p.name), ...(m.extras || [])])].join(" ")).includes(q)));
  }

  /* ---------- drawing ---------- */

  function playerChip(p) {
    const initials = p.name.split(" ").slice(0, 2).map((word) => word[0]).join("");
    const photo = /^\d+$/.test(p.sleeper || "") ? `<img src="https://sleepercdn.com/content/nfl/players/thumb/${p.sleeper}.jpg" alt="" ` +
      'referrerpolicy="no-referrer" onerror="this.remove()">' : "";
    const meta = [p.pos, p.nfl].filter(Boolean).join(" · ");
    return `<button type="button" class="txplayer" data-player="${ctx.esc(p.name)}" data-sleeper="${ctx.esc(p.sleeper || "")}">` +
      `<span class="face" aria-hidden="true">${ctx.esc(initials)}${photo}</span><span><b>${ctx.esc(p.name)}</b><small>${ctx.esc(meta)}</small></span></button>`;
  }

  const dot = (tone) => `<i class="txdot" style="--tone: var(${tone})" aria-hidden="true"></i>`;

  function side(row, move) {
    const club = ctx.team(move.team);
    const players = move.players.map(playerChip).join("");
    const extras = (move.extras || []).map((text) => `<span class="txextra">${ctx.esc(text)}</span>`).join("");
    return `<div class="txmove"><p>${dot(`--${ctx.esc(club.division)}`)}<a href="#teams/${ctx.esc(move.team)}">${ctx.esc(club.name)}</a> ${move.verb || VERBS[row.type]}</p>` +
      `<div class="txplayers">${players}${extras}${players || extras ? "" : '<span class="txextra none">No players</span>'}</div></div>`;
  }

  function line(row) {
    const sides = row.moves.map((m) => side(row, m));
    const swap = sides.length === 2;
    const when = row.online ? "Entered here" : row.untimed ? "Recorded" : clock(row.at);
    const undo = row.online ? ctx.undo(row.online) : "";
    return `<li class="txrow"><div class="txtype"><span class="txicon">${ICONS[row.icon || row.type]}</span>` +
      `<span><b>${row.label}</b><small${row.week ? ` title="Week ${row.week}"` : ""}>${when}</small></span></div>` +
      `<div class="txbody${swap ? " swap" : sides.length > 2 ? " many" : ""}">${swap ? `${sides[0]}<span class="txswap">${ICONS.trade}</span>${sides[1]}` : sides.join("")}</div>` +
      (row.badge ? `<span class="txbadge">${ctx.esc(row.badge)}</span>` : "") +
      (row.note ? `<p class="txnote">${ctx.esc(row.note)}</p>` : "") +
      (undo ? `<div class="teammoves moverow txundo">${undo}</div>` : "") + "</li>";
  }

  const empty = (text) => `<div class="txpanel"><p class="txempty">${text}</p></div>`;

  function list() {
    const found = matches(inScope(allRows()));
    if (!data && filter !== "contract" && !found.length) {
      return empty(loading ? "Reading this season’s transactions from ESPN…" : window.MPFFL_ONLINE ? "The list from ESPN has not loaded. Try again in a few minutes."
        : "The list comes from ESPN and needs Start MPFFL and an internet connection.");
    }
    if (!found.length) return empty("No transactions match.");
    const days = new Map(); // one group for each day, newest first
    for (const row of found.slice(0, shown)) {
      const title = row.at ? day(row.at) : "No date";
      if (!days.has(title)) days.set(title, []);
      days.get(title).push(row);
    }
    const groups = [...days].map(([title, rows]) => `<section class="txgroup"><h2>${title}</h2><ul>${rows.map(line).join("")}</ul></section>`).join("");
    const more = found.length > shown ? `<button type="button" class="txmore" data-act="tx-more">Show more (${found.length - shown} left)</button>` : "";
    return `<div class="txpanel">${groups}${more}</div>`;
  }

  const sideCard = (name, icon, title, body) => `<section class="txcard ${name}"><h2>${ICONS[icon]}${title}</h2>${body}</section>`;
  const options = (items, chosen) => items.map(([value, label]) =>
    `<option value="${value}"${value === chosen ? " selected" : ""}>${ctx.esc(label)}</option>`).join("");

  function aside() {
    const rows = allRows();
    const scoped = inScope(rows);
    const counts = TYPES.filter((t) => t[2]).map(([type, label]) =>
      `<div><dd>${data ? scoped.filter((r) => r.type === type).length : "—"}</dd><dt>${label}</dt></div>`).join("");
    const latest = rows.filter((r) => !team || r.moves.some((m) => m.team === team)).slice(0, 5).map((r) =>
      `<li><i class="txdot ${r.type}" aria-hidden="true"></i><span>${r.label}</span><time>${shortDay(r.at)}${r.untimed ? "" : `, ${clock(r.at)}`}</time></li>`).join("");
    const teams = [["", "All Teams"], ...ctx.teams().map((t) => [t.id, t.name]).sort((a, b) => a[1].localeCompare(b[1]))];
    const menu = (id, name, label, items, chosen) => `<label class="${name}"><span>${label}</span><select id="${id}">${options(items, chosen)}</select></label>`;
    return sideCard("txsummary", "summary", "Transaction Summary", `<dl>${counts}</dl>`) +
      sideCard("txrecent", "recent", "Recent Activity", latest ? `<ul>${latest}</ul>` : '<p class="txempty">Nothing yet.</p>') +
      sideCard("txfilters", "filters", "Filters", menu("tx-team", "byteam", "Team", teams, team) +
        menu("tx-type", "bytype", "Type", TYPES, filter) + menu("tx-range", "bydate", "Date range", RANGES, range));
  }

  function source() {
    if (!data) return "";
    const note = window.MPFFL_ONLINE ? `Updated from ESPN, ${shortDay(data.updated)} at ${clock(data.updated)}.`
      : live ? `Updated from ESPN at ${clock(data.updated)}.` : `Saved copy from ${shortDay(data.updated)}${loading ? "; checking ESPN…" : "; not live."}`;
    const missing = data.missingTrades ? ` ESPN did not list the players for ${data.missingTrades} trade${data.missingTrades === 1 ? "" : "s"}.` : "";
    return `${note}${missing} Team Moves come from this site’s records and from what teams enter here.`;
  }

  window.TRANSACTIONS_PAGE = {
    // Every row, newest first, for the Home page.
    latest() {
      load();
      return { loaded: Boolean(data), rows: allRows() };
    },
    attach(helpers) {
      ctx = helpers;
      const page = document.getElementById("page");
      const refill = () => { document.getElementById("tx-list").innerHTML = list(); };
      // Redraws the whole page, then returns to the control just used.
      const redraw = (selector) => {
        shown = STEP;
        ctx.redraw();
        page.querySelector(selector)?.focus({ preventScroll: true });
      };
      page.addEventListener("click", (event) => {
        if (event.target.closest('button[data-act="tx-more"]')) { shown += STEP; refill(); return; }
        const tab = event.target.closest("button[data-tx]");
        if (!tab) return;
        filter = tab.dataset.tx;
        redraw(`button[data-tx="${filter}"]`);
      });
      page.addEventListener("change", (event) => {
        const { id, value } = event.target;
        if (id === "tx-team") team = value;
        else if (id === "tx-type") filter = value;
        else if (id === "tx-range") range = value;
        else return;
        redraw(`#${id}`);
      });
      page.addEventListener("input", (event) => {
        if (event.target.id !== "tx-search") return;
        query = event.target.value;
        shown = STEP;
        refill();
      });
      setInterval(() => { if (document.visibilityState === "visible" && showing()) load(); }, 60000);
    },
    render() {
      load();
      const tabs = TYPES.map(([key, label]) => `<button type="button" data-tx="${key}" aria-pressed="${key === filter}">${label}</button>`).join("");
      return '<div class="transactions"><div class="livehead poolhead"><div><p class="eyebrow">League</p><h1>Transactions</h1>' +
        '<p class="sub">All league activity, including trades, signings, cuts, and contract moves.</p></div></div>' +
        ctx.panel() +
        `<div class="txlayout"><div class="txmain"><div class="txbar"><div class="txtabs">${tabs}</div>` +
        `<label class="txsearch">${ICONS.search}<input type="search" id="tx-search" value="${ctx.esc(query)}" placeholder="Search transactions..." aria-label="Search transactions" autocomplete="off"></label></div>` +
        `<div id="tx-list">${list()}</div><p class="txsource">${source()}</p></div>` +
        `<div class="txaside">${aside()}</div></div></div>`;
    },
  };
})();
