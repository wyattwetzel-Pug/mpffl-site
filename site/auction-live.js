/* The Auction subtab: team budgets, the player on the block, the pool, and your own roster.
   auction-page.js owns the saved auction and makes the changes; this file draws them. */
(function () {
  "use strict";

  const POSITIONS = ["QB", "RB", "WR", "TE", "K"];
  const STEP = 8; // how many players show at first, and each "Show more" adds
  const PANELS = [["pool", "Player Pool"], ["queue", "Nomination Queue"], ["board", "Draft Board"], ["bids", "My Bids"]];
  const icon = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
  const PANEL_ICONS = {
    pool: icon('<circle cx="12" cy="8" r="4" fill="currentColor"/><path d="M4 21c.500-5 3.500-7.500 8-7.500s7.500 2.500 8 7.500Z" fill="currentColor"/>'),
    queue: icon('<circle cx="12" cy="12" r="9"/><path d="M12 7v5.500l3.500 2"/>'),
    board: icon('<rect x="3.500" y="3.500" width="7" height="7" rx="1.500"/><rect x="13.500" y="3.500" width="7" height="7" rx="1.500"/><rect x="3.500" y="13.500" width="7" height="7" rx="1.500"/><rect x="13.500" y="13.500" width="7" height="7" rx="1.500"/>'),
    bids: icon('<path d="M3.500 12.500V4.500a1 1 0 0 1 1-1h8l8 8-8.500 8.500Z"/><circle cx="8" cy="8" r="1.300"/>'),
  };
  const GAVEL_ICON = icon('<path d="m13.500 3.500 7 7-3 3-7-7Z"/><path d="m10.500 6.500-5 5 3 3 5-5ZM12 14l-8.500 8.500M14.500 20.500H21"/>');
  const SHOWING = [["all", "All Players"], ["topper", "With a topper"], ["opened", "Opened contracts"], ["rookie", "Rookies"]];
  // Starting spots, if ESPN's lineup settings are not available, and who may fill each.
  const SLOTS = [["QB", 1], ["RB", 2], ["WR", 2], ["TE", 1], ["FLEX", 2], ["SFLEX", 1], ["K", 1]];
  const FITS = { QB: ["QB"], RB: ["RB"], WR: ["WR"], TE: ["TE"], FLEX: ["RB", "WR", "TE"], SFLEX: ["QB", "RB", "WR", "TE"], K: ["K"] };
  const SEARCH_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.500" cy="10.500" r="6.500"/><path d="m15.500 15.500 5 5"/></svg>';
  const PERSON_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="7" r="4.500"/><path d="M3.500 21c.500-5 4-7.500 8.500-7.500s8 2.500 8.500 7.500Z"/></svg>';
  const BARS_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 13h4.500v8H3zM9.800 8h4.500v13H9.800zM16.500 3H21v18h-4.500z"/></svg>';

  /* page: the Auction page's own state and helpers:
     { A, ctx(), auction(), world(), available(), amount(), viewOnly(), online(), money, usd, esc, name(id), teams(), button(act, label, extra), draw() }
     online() is null except on the online auction, where it says what this person may do: { admin, team, open, paused, timeout, busy }. */
  function create(page) {
    const { A, esc, money, usd, button } = page;
    let panel = "pool";
    let position = ""; // "" is every position
    let showing = "all";
    let query = "";
    let shown = STEP;
    let bidder = ""; // whom the Place Bid button bids for; blank follows "Your team"
    let topChoice = { key: "", team: "" }; // the team the commissioner has picked to give a player to with a topper
    let top = { key: "", team: "" }; // the one on screen

    const ctx = () => page.ctx();
    const a = () => page.auction();
    const me = () => ctx().signedIn() || a().order[0]; // a visitor online has no team of their own
    // Online, owners bid only for their own team; the commissioner can bid for the team tapped.
    const bidding = () => (page.online() && !page.online().admin ? me() : bidder || me());
    const watched = () => bidder || me(); // the team whose roster shows at the side
    // Online: why this person cannot nominate now, or blank.
    function cannotNominate() {
      const net = page.online();
      if (!net) return "";
      if (!net.open) return "The auction has not started.";
      if (net.paused) return "The auction is paused.";
      if (net.timeout) return "A timeout is on.";
      return net.admin || A.nominator(a()) === net.team ? "" : `It is ${page.name(A.nominator(a()))}’s turn to nominate.`;
    }
    // Why the Place Bid button cannot be pressed, or blank.
    function cannotBid() {
      const block = a().block;
      const net = page.online();
      if (net) {
        if (!net.open) return "Bidding is not open.";
        if (net.paused) return "The auction is paused.";
        if (!net.team && !net.admin) return "Sign in to bid.";
      }
      if (!block) return "Nominate a player first.";
      if (net && block.team === bidding()) return `${page.name(bidding())} has the high bid.`;
      return A.checkBid(page.world(), a(), bidding(), page.amount());
    }
    const team = (id) => ctx().state().teams[id];
    const searchable = (text) => text.toLowerCase().replace(/[^a-z ]/g, "");
    const dot = (id) => `<i class="dot" style="--tone: var(--${esc(team(id).division)})"></i>`;
    const balance = (n) => `<span class="${n < 0 ? "short" : ""}">${usd(n)}</span>`;
    const clockText = (ms) => {
      const seconds = Math.max(0, Math.ceil(ms / 1000));
      return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
    };

    function photo(player, large) {
      const initials = player.name.split(" ").slice(0, 2).map((word) => word[0]).join("");
      const source = /^\d+$/.test(player.sleeper || "")
        ? `https://sleepercdn.com/content/nfl/players/${large ? "" : "thumb/"}${player.sleeper}.jpg` : "";
      const image = source ? `<img src="${source}" alt="" referrerpolicy="no-referrer" onerror="this.remove()">` : "";
      return `<span class="${large ? "lotphoto" : "face"}" aria-hidden="true">${esc(initials)}${image}</span>`;
    }

    /* ---------- numbers about players ---------- */

    const lastSeason = () => ctx().season - 1;
    const points = (p) => ctx().rankings()[p.sleeper] || []; // [total, per game]

    // Each player's place at the position by last season's points, among all NFL players.
    function positionRanks() {
      const scored = (window.PLAYERS || []).map(([, pos, , sleeper]) => ({ pos, sleeper, total: points({ sleeper })[0] }))
        .filter((p) => p.total).sort((x, y) => y.total - x.total);
      const counts = {};
      return new Map(scored.map((p) => [p.sleeper, `${p.pos}${(counts[p.pos] = (counts[p.pos] || 0) + 1)}`]));
    }

    /* Free players, best first, each with an estimated price: what the same place at the position
       sold for in the last auction ($1 once that list runs out). */
    function pool() {
      const prices = {};
      for (const sale of window.PAST?.auctions[lastSeason()]?.players || []) (prices[sale.pos] ||= []).push(sale.bid);
      for (const list of Object.values(prices)) list.sort((x, y) => y - x);
      const score = ({ p }) => points(p)[0] || 0;
      const unsigned = ({ p }) => !p.nfl || p.nfl === "FA";
      const place = {};
      return page.available().sort((x, y) => score(y) - score(x) || unsigned(x) - unsigned(y)).map((item) => {
        const i = (place[item.p.pos] = (place[item.p.pos] ?? -1) + 1);
        return { ...item, estimate: prices[item.p.pos] ? prices[item.p.pos][i] || 1 : null };
      });
    }

    /* ---------- team budgets ---------- */

    function budgets() {
      const w = page.world();
      const rows = a().order.map((id) => {
        const s = A.summary(w, a(), id);
        return `<tr${id === bidding() ? ' class="bidding"' : ""}><td><button type="button" id="bidder-${id}" data-act="bidder" data-team="${id}" ` +
          `aria-pressed="${id === bidding()}">${dot(id)}${esc(team(id).name)}</button></td><td class="num">${balance(s.left)}</td></tr>`;
      }).join("");
      return `<section class="card budgets"><h2>Team Budgets</h2><table><thead><tr><th>Team</th><th class="num">Budget</th></tr></thead>` +
        `<tbody>${rows}</tbody></table><p class="note">${page.viewOnly() || (page.online() && !page.online().admin) ? "Tap a team to see its roster."
          : "Listed in nomination order. Tap a team to place its bids."}</p></section>`;
    }

    /* ---------- the player on the block ---------- */

    const teamChoices = (chosen, list = page.teams()) => list.map((t) =>
      `<option value="${t.id}"${t.id === chosen ? " selected" : ""}>${esc(t.name)}</option>`).join("");

    /* The commissioner gives a player to a team using a topper, whoever holds it, since toppers can be traded.
       "price" is the winning bid, "winner" the team that made it, and "usual" the team first offered. */
    function topControl(label, key, price, winner, usual, except = "") {
      const net = page.online();
      const choices = page.teams().filter((t) => t.id !== winner && t.id !== except);
      const wanted = topChoice.key === key ? topChoice.team : usual;
      const id = choices.some((t) => t.id === wanted) ? wanted : "";
      top = { key, team: id };
      // An owner winning back their own opened player pays the buy-back price instead of $1 more.
      const own = id && A.findContract(page.world(), key)?.team === id;
      const cost = price + (own ? a().settings.buyBackExtra : A.TOPPER_EXTRA);
      return `<span class="topfor"><label>${label} <select id="top-for" data-live="topfor" data-key="${esc(key)}">` +
        `<option value="">Choose a team</option>${teamChoices(id, choices)}</select></label>` +
        `${button("topper", id ? `Give to ${esc(page.name(id))} for ${money(cost)}` : "Give with topper", id && !net.busy ? "" : "disabled")}</span>`;
    }

    function bidControls() {
      const block = a().block;
      const why = cannotBid();
      const place = button("bid", "Place Bid", `class="place" id="place-bid"${why || page.online()?.busy ? ` disabled title="${esc(why)}"` : ""}`);
      const steps = [1, 5, 10].map((n) => button("step", `+ $${n}`, `class="step" id="step-${n}" data-n="${n}"${block ? "" : " disabled"}`)).join("");
      const net = page.online();
      // With Admin on, a menu chooses whom to bid (or call a timeout) for.
      const chooser = net?.admin && net.open
        ? `<label class="mybid">Bid for <select id="bid-for" data-live="bidfor">${teamChoices(bidding())}</select></label>` : "";
      const mine = chooser + (block && (!net || (net.open && (net.team || net.admin)))
        ? `<label class="mybid">${chooser ? "" : `${esc(team(bidding()).name)} bids `}$<input type="number" id="amount" min="${A.floor(block)}" value="${page.amount()}"></label>` +
          `<small id="bid-why">${esc(why)}</small>` : "");
      return `<div class="bidline">${mine}</div><div class="bidbuttons">${place}${steps}</div>`;
    }

    function decision() {
      const block = a().block;
      const { type, team: id, price } = block.pending;
      const error = A.checkTake(page.world(), a());
      const question = type === "topper" ? `${page.name(id)} has the topper. Take ${block.name} for ${money(price)}?`
        : `Does ${page.name(id)} win ${block.name} back for ${money(price)}?`;
      const net = page.online();
      if (net && !net.admin && net.team !== id) {
        return `<div class="decision"><h3>${esc(question)}</h3><p>Waiting for ${esc(page.name(id))} to answer. With no answer, ` +
          `${esc(page.name(block.team))} gets the player for ${money(block.bid)}.</p></div>`;
      }
      const other = net?.admin ? topControl("Another team has the topper:", block.key, block.bid, block.team, "", id) : "";
      return `<div class="decision"><h3>${esc(question)}</h3>${error ? `<p class="notice bad">${esc(error)}</p>` : ""}` +
        button("take", `Yes, ${esc(page.name(id))} pays ${money(price)}`, `class="primary"${error ? " disabled" : ""}`) +
        button("leave", `No, ${esc(page.name(block.team))} gets him for ${money(block.bid)}`) + other + "</div>";
    }

    // Closing the bidding, and undoing, sit in one line under the player.
    function lotActions() {
      if (page.viewOnly()) return "";
      const block = a().block;
      const parts = [];
      const net = page.online();
      if (net) return onlineActions(net, block);
      if (block && !block.pending) {
        const sold = block.bid ? `Sold to ${esc(page.name(block.team))} for ${money(block.bid)}`
          : block.opened ? `No bids: stays with ${esc(page.name(block.opened.team))}` : "Sold";
        parts.push(button("sold", sold, `class="primary"${block.bid || block.opened ? "" : " disabled"}`));
      }
      if (block) parts.push(button("cancel", "Take off the block"));
      else parts.push(button("skip", "Skip turn"));
      const last = a().sales[a().sales.length - 1];
      if (!block && last) {
        parts.push(button("undo", "Undo last"), `<span>Last: ${esc(last.name)} to ${esc(page.name(last.team))} for ${money(last.price)}</span>`);
      }
      for (const [id, ends] of Object.entries(a().timeouts)) {
        if (ends > Date.now()) parts.push(`<span class="tag">${esc(page.name(id))} timeout <b data-ends="${ends}"></b></span>`);
      }
      return `<div class="lotactions">${parts.join("")}</div>`;
    }

    // Online the clock sells by itself. An owner can call a timeout; the rest is the commissioner's.
    function onlineActions(net, block) {
      const parts = [];
      const off = net.busy ? " disabled" : "";
      const caller = net.admin ? bidding() : net.team;
      if (net.open && !block && !net.paused && !net.timeout && caller && !a().timeouts[caller]) {
        parts.push(button("timeout", net.admin && caller !== net.team ? `Timeout for ${esc(page.name(caller))}` : "Call timeout", off));
      }
      if (net.open && net.admin) {
        parts.push(net.paused ? button("resume", "Resume", `class="primary"${off}`) : button("pause", "Pause", off));
        if (block) parts.push(button("cancel", "Take off the block", off));
        else parts.push(button("skip", "Skip turn", off), ...(a().sales.length ? [button("undo", "Undo last", off)] : []));
      }
      const last = a().sales[a().sales.length - 1];
      if (!block && last) parts.push(`<span>Last: ${esc(last.name)} to ${esc(page.name(last.team))} for ${money(last.price)}</span>`);
      // A topper answered too late, or one that was traded, can still be given for the latest player bid on.
      if (net.open && net.admin && !block && last?.how === "bid") {
        parts.push(topControl("Topper on that player:", last.key, last.price, last.team, last.from));
      }
      return `<div class="lotactions">${parts.join("")}</div>`;
    }

    function lot() {
      const block = a().block;
      const [total, average] = block ? points(block) : [];
      const statline = `<p class="statline">${lastSeason()}: ${average ? average.toFixed(1) : "—"} PPG<i>|</i>${total ? total.toFixed(1) : "—"} Total<i>|</i>` +
        `${(block && positionRanks().get(block.sleeper)) || "—"}</p>`;
      const tags = block ? [block.opened && `Opened by ${page.name(block.opened.team)} at ${money(block.opened.salary)}`,
        block.topper && `${page.name(block.topper)} has the topper`].filter(Boolean).map((t) => `<span class="tag">${esc(t)}</span>`).join(" ") : "";
      const net = page.online();
      const closed = page.viewOnly() || (net && !net.open);
      const turn = closed ? "" : A.nominator(a());
      const heading = page.viewOnly() ? "Bidding is closed" : closed ? "Waiting to start"
        : net && turn === net.team ? "Your turn to nominate" : "Nominate a player";
      const under = page.viewOnly() ? "View only for now" : closed ? "Bidding is not open yet" : `${esc(page.name(turn))} is up`;
      const nominated = `<p class="nomline">${PERSON_ICON}Nominated by ${closed ? "—" : esc(page.name(A.nominator(a())))}</p>`;
      const who = block
        ? `${photo(block, true)}<div class="lotinfo"><div class="lotname"><div><h2${block.name.length > 13 ? ' class="long"' : ""}>${esc(block.name)}</h2>` +
          `<p><span>${esc(block.pos)}</span><span>${esc(block.nfl || "FA")}</span></p></div>${ctx().badge(block.nfl)}</div>${tags ? `<p class="lottags">${tags}</p>` : ""}${statline}${nominated}</div>`
        : `<span class="lotphoto empty" aria-hidden="true">${PERSON_ICON}</span><div class="lotinfo"><div class="lotname"><div><h2>${heading}</h2>` +
          `<p><span>${under}</span></p></div></div>${statline}${nominated}</div>`;
      const high = block?.bid ? esc(page.name(block.team)) : "—";
      const budgetOf = A.summary(page.world(), a(), bidding()).left;
      const top = `<div class="bidtop"><div class="current" role="status"><span>Current Bid</span><b>${block?.bid ? money(block.bid) : "—"}</b>` +
        `<small>${!block ? "" : block.bid ? "" : `Opens at ${money(A.floor(block))}`}</small></div>` +
        `<div class="high"><span>High Bidder</span><b class="pill nohelm">${high}</b></div>` +
        `<div class="budgetbox"><span>Budget</span><b>${money(budgetOf)}</b></div></div>`;
      // Online the clock also counts down a team's 30 seconds to answer.
      const timed = block && (net || !block.pending) && block.until;
      const left = timed ? block.until - Date.now() : 0;
      const stopped = block?.frozen ? `${clockText(block.frozen)}` : "0:00";
      const total_ms = (a().settings.clock || 30) * 1000;
      const share = timed ? Math.max(0, Math.min(1, left / total_ms)) : block?.frozen ? Math.min(1, block.frozen / total_ms) : 0;
      const status = block ? (block.pending ? "Deciding" : "On the block") : closed ? "Not open" : "Nominate";
      const clock = `<div class="lotclock"><span class="status">${status}</span><span class="clockring" style="--p: ${share.toFixed(3)}" data-total="${total_ms}">` +
        `<em class="${timed && left <= 0 ? "done" : ""}"${timed ? ` data-until="${block.until}"` : ""}>${timed ? clockText(left) : stopped}</em></span></div>`;
      return `<section class="card lot"><i class="light l"></i><i class="light r"></i>${clock}<div class="lotmain">${who}</div><div class="lotbid">${top}` +
        `${block?.pending ? decision() : bidControls()}</div>${lotActions()}</section>`;
    }

    /* ---------- the panels under it ---------- */

    function poolRows() {
      const ranks = positionRanks();
      const q = searchable(query.trim());
      const rookie = (p) => p.rookie === ctx().season;
      const test = {
        all: () => true,
        topper: ({ p }) => Boolean(A.topperOf(page.world(), a(), A.keyOf(p))),
        opened: ({ p }) => a().opened.includes(A.keyOf(p)),
        rookie: ({ p }) => rookie(p),
      }[showing];
      const onBlock = a().block?.key;
      const wanted = (item) => (!position || item.p.pos === position) && searchable(item.p.name).includes(q) && A.keyOf(item.p) !== onBlock;
      const matches = pool().filter((item) => wanted(item) && test(item));
      // A search also finds players who are not free, so it can say why.
      if (q.length >= 2 && showing === "all") {
        matches.push(...page.everyone().map((p) => ({ p, found: A.status(page.world(), a(), A.keyOf(p)), estimate: null }))
          .filter((item) => !item.found.open && wanted(item)));
      }
      const blocked = Boolean(a().block);
      const notNow = cannotNominate();
      const rows = matches.slice(0, shown).map(({ p, found, estimate }) => {
        const [, average] = points(p);
        const key = A.keyOf(p);
        return `<tr><td><span class="who2">${photo(p)}<span><button type="button" class="playerlink" data-player="${esc(p.name)}" data-sleeper="${esc(p.sleeper || "")}">${esc(p.name)}</button>` +
          `${found.text ? `<small>${esc(found.text)}</small>` : ""}<small class="phone">${esc(p.pos)} · ${esc(p.nfl || "FA")} · ${average ? average.toFixed(1) : "—"} PPG</small></span></span></td>` +
          `<td class="mid wide">${ctx().position(p.pos)}</td><td class="wide"><span class="club">${ctx().badge(p.nfl)}${esc(p.nfl || "FA")}</span></td>` +
          `<td class="mid wide">${average ? average.toFixed(1) : "—"}</td><td class="mid wide">${ranks.get(p.sleeper) || "—"}</td>` +
          `<td class="mid est">${estimate === null ? "—" : money(estimate)}</td>` +
          `<td class="end">${button("nominate", "Nominate", `class="primary" data-key="${esc(key)}" aria-label="Nominate ${esc(p.name)}"${!found.open ? ` disabled title="${esc(found.text)}"` : blocked ? ' disabled title="Finish the player on the block first."' : notNow ? ` disabled title="${esc(notNow)}"` : ""}`)}</td></tr>`;
      }).join("");
      const table = rows ? '<table class="pooltable"><thead><tr><th>Player</th><th class="mid wide">Pos</th><th class="wide">Team</th>' +
        `<th class="mid wide">${lastSeason()} PPG</th><th class="mid wide">Rank</th><th class="mid">Est. $</th><th></th></tr></thead><tbody>${rows}</tbody></table>`
        : '<p class="sub">No free players match.</p>';
      const more = matches.length > shown ? button("morepool", `Show more (${matches.length - shown} left)`) : "";
      const exact = matches.some(({ p }) => searchable(p.name) === q);
      const add = blocked || notNow || exact || q.length < 3 ? "" : `<div class="addnew"><span>Not listed? Nominate “${esc(query.trim())}” as:</span>` +
        POSITIONS.map((pos) => button("add", pos, `data-pos="${pos}"`)).join("") + "</div>";
      return `${table}${more}${add}<p class="note">Est. $ is what the same place at the position sold for in the ${lastSeason()} auction. ` +
        `Rank and points per game are from ${lastSeason()}.</p>`;
    }

    function poolPanel() {
      const select = `<select id="pool-showing" data-live="showing" aria-label="Which players">` +
        SHOWING.map(([value, text]) => `<option value="${value}"${value === showing ? " selected" : ""}>${text}</option>`).join("") + "</select>";
      const pills = POSITIONS.map((pos) => button("livepos", pos, `id="pos-${pos}" data-pos="${pos}" aria-pressed="${position === pos}"`)).join("");
      return `<div class="poolbar">${select}<div class="pills">${pills}</div><label class="livesearch">${SEARCH_ICON}` +
        `<input type="search" id="search" value="${esc(query)}" placeholder="Search players..." aria-label="Search players" autocomplete="off"></label></div>` +
        `<div id="results">${poolRows()}</div>`;
    }

    function onlineQueue() {
      const { order, turn, timeouts } = a();
      const rows = order.map((_, i) => {
        const id = order[(turn + i) % order.length];
        return `<li${i ? "" : ' class="now"'}><span>${turn + i + 1}</span>${dot(id)}<b>${esc(page.name(id))}</b>${i ? "" : "<small>Nominating now</small>"}</li>`;
      }).join("");
      const used = Object.keys(timeouts).map((id) => esc(page.name(id))).join(", ");
      return `<ol class="queue">${rows}</ol><h3>Timeouts</h3><p class="note">Each team gets one 5-minute timeout, between players. ` +
        `${used ? `Used by: ${used}.` : "None used yet."}</p>`;
    }

    function queuePanel() {
      if (page.viewOnly()) return '<p class="sub">The nomination order is set before the auction.</p>';
      if (page.online()) return onlineQueue();
      const { order, turn, timeouts } = a();
      const rows = order.map((_, i) => {
        const id = order[(turn + i) % order.length];
        return `<li${i ? "" : ' class="now"'}><span>${turn + i + 1}</span>${dot(id)}<b>${esc(page.name(id))}</b>${i ? "" : "<small>Nominating now</small>"}</li>`;
      }).join("");
      const free = page.teams().filter((t) => !timeouts[t.id]);
      const used = Object.entries(timeouts).map(([id, ends]) =>
        `<li><span><b>${esc(page.name(id))}</b> <small data-ends="${ends}"></small></span>${button("timeout-back", "Give back", `data-team="${id}"`)}</li>`).join("");
      return `<ol class="queue">${rows}</ol><div class="queuefoot">${button("shuffle", "Randomize order", a().sales.length ? "disabled" : "")}</div>` +
        `<h3>Timeouts</h3><p class="note">Each team gets one 5-minute timeout.</p><select id="timeout-team" data-set="timeout" aria-label="Start a timeout">` +
        `<option value="">Start a timeout…</option>${free.map((t) => `<option value="${t.id}">${esc(t.name)}</option>`).join("")}</select>` +
        `${used ? `<ul class="picked">${used}</ul>` : ""}`;
    }

    // Everyone a team has for the auctioned season: contracts, holdovers and auction wins.
    function roster(id) {
      const w = page.world();
      return [...A.kept(w, a(), id).map((p) => ({ name: p.name, pos: p.pos, price: p.salary })),
        ...[...A.holdovers(w, a(), id), ...A.wins(a(), id)].map((p) => ({ name: p.name, pos: p.pos, price: p.price }))]
        .sort((x, y) => y.price - x.price);
    }

    function boardPanel() {
      const w = page.world();
      return `<div class="board2">${a().order.map((id) => {
        const rows = roster(id).map((p) => `<li><small>${esc(p.pos)}</small><span>${esc(p.name)}</span><b>${usd(p.price)}</b></li>`).join("");
        return `<section><h3>${dot(id)}${esc(page.name(id))}<b>${balance(A.summary(w, a(), id).left)}</b></h3><ul>${rows || "<li><span>No players yet</span></li>"}</ul></section>`;
      }).join("")}</div>`;
    }

    function bidsPanel() {
      if (page.viewOnly()) return '<p class="sub">Bids show here once the live auction is open.</p>';
      if (page.online() && !page.online().team) return '<p class="sub">Sign in to see your bids.</p>';
      const id = me();
      const lots = [...(a().block ? [{ ...a().block, live: true }] : []), ...[...a().sales].reverse()];
      const rows = lots.flatMap((lotRow) => {
        const mine = (lotRow.bids || []).filter((b) => b.team === id);
        const won = !lotRow.live && lotRow.team === id && lotRow.how !== "stays";
        if (!mine.length && !won) return [];
        const result = lotRow.live ? (lotRow.team === id ? "Leading" : `Outbid by ${page.name(lotRow.team)}`)
          : won ? `Won for ${money(lotRow.price)}` : `${page.name(lotRow.team)} got him for ${money(lotRow.price)}`;
        return [`<tr><td><b>${esc(lotRow.name)}</b></td><td>${esc(lotRow.pos)}</td><td class="num">${mine.length ? usd(mine[mine.length - 1].amount) : "—"}</td><td>${esc(result)}</td></tr>`];
      }).join("");
      return rows ? `<table><thead><tr><th>Player</th><th>Pos</th><th class="num">Your top bid</th><th>Result</th></tr></thead><tbody>${rows}</tbody></table>`
        : `<p class="sub">${esc(page.name(id))} has not bid on anyone yet.</p>`;
    }

    /* ---------- your side ---------- */

    function squad() {
      // Online, this is whichever team was tapped under Team Budgets.
      const id = page.viewOnly() || page.online() ? watched() : me();
      const title = id === ctx().signedIn() ? "My Team" : "Team";
      const summary = A.summary(page.world(), a(), id);
      const slots = (ctx().slots() || SLOTS).filter(([slot]) => FITS[slot]);
      const spots = slots.flatMap(([slot, count]) => Array.from({ length: count }, () => ({ slot, player: null })));
      const bench = [];
      // The dearest players take the starting spots; single positions come before the flexible ones.
      for (const player of roster(id)) {
        const open = spots.filter((s) => !s.player && FITS[s.slot].includes(player.pos)).sort((x, y) => FITS[x.slot].length - FITS[y.slot].length)[0];
        if (open) open.player = player;
        else bench.push({ slot: "BN", player });
      }
      const rows = [...spots, ...bench].map(({ slot, player }) =>
        `<tr><td><span class="pos pos-${esc(slot)}">${slot === "SFLEX" ? "SFLX" : esc(slot)}</span></td>` +
        `<td>${player ? esc(player.name) : "—"}</td><td class="num">${player ? usd(player.price) : "—"}</td></tr>`).join("");
      const total = a().settings.spots;
      const empty = Math.max(0, total - summary.players);
      const average = empty ? Math.max(0, summary.left) / empty : null;
      return `<section class="card squad"><h2>${PERSON_ICON}${title} (${esc(page.name(id))})</h2>` +
        `<p class="remaining"><b class="${summary.left < 0 ? "short" : ""}">${money(summary.left)}</b> Remaining</p>` +
        `<p>${summary.players} / ${total} Roster Spots</p><div class="spotbar" role="img" aria-label="${summary.players} of ${total} roster spots filled">` +
        `<i style="width: ${Math.min(100, Math.round((summary.players / total) * 100))}%"></i></div>` +
        `<table><thead><tr><th>Pos</th><th>Player</th><th class="num">Cost</th></tr></thead><tbody>${rows}</tbody></table></section>` +
        `<section class="card rostersum"><h2>${BARS_ICON}Roster Summary</h2><dl><div><dt>Spent</dt><dd>${money(summary.cap - summary.left)}</dd></div>` +
        `<div><dt>Remaining</dt><dd class="${summary.left < 0 ? "short" : ""}">${money(summary.left)}</dd></div>` +
        `<div><dt>Avg/Spot</dt><dd>${average === null ? "—" : `$${average.toFixed(1)}`}</dd></div></dl></section>`;
    }

    /* ---------- page ---------- */

    // The last three bids, newest first, along the bottom of the pool.
    function recentBids() {
      const lots = [...(a().block ? [a().block] : []), ...[...a().sales].reverse()];
      const short = (n) => n.replace(/^(\S)\S*\s+/, "$1. ");
      const items = [];
      for (const lotRow of lots) {
        for (const b of [...(lotRow.bids || [])].reverse()) {
          if (items.length < 3) items.push(`<li><b>${usd(b.amount)}</b><span class="nohelm">${esc(page.name(b.team))}</span> <small>(${esc(short(lotRow.name))})</small></li>`);
        }
      }
      return `<div class="recentbids"><span class="rbtitle">${GAVEL_ICON}Recent Bids</span><ul>${items.join("") || "<li>No bids yet</li>"}</ul></div>`;
    }

    function view(subtabs, notices, cap) {
      const body = panel === "queue" ? queuePanel() : panel === "board" ? boardPanel() : panel === "bids" ? bidsPanel() : poolPanel();
      const tabs = PANELS.map(([key, text]) => button("panel", `${PANEL_ICONS[key]}<span>${text}</span>`, `id="panel-${key}" data-panel="${key}" aria-pressed="${panel === key}"`)).join("");
      return `<div class="live"><div class="livehead"><div><p class="eyebrow">Auction draft</p><h1>League Auction</h1>` +
        `<p class="facts"><span>${page.teams().length} Teams</span><span>${money(cap)} Budget</span><span>PPR</span></p></div>${subtabs}</div>${notices}` +
        `${lot()}<div class="livecolumns">${budgets()}<div class="livemain"><div class="livetabs">${tabs}</div>` +
        `<section class="card livepanel">${body}</section>${recentBids()}</div><div class="liveside">${squad()}</div></div></div>`;
    }

    const actions = {
      bidder: (d) => { bidder = d.team; page.draw(); },
      panel: (d) => { panel = d.panel; page.draw(); },
      livepos: (d) => { position = position === d.pos ? "" : d.pos; shown = STEP; page.draw(); },
      morepool: () => { shown += STEP; page.draw(); },
    };

    // Typing and menus that only change what is shown. Returns true when handled.
    function input(el) {
      if (el.id === "search") {
        query = el.value;
        shown = STEP;
        document.getElementById("results").innerHTML = poolRows();
        return true;
      }
      if (el.dataset.live === "bidfor") {
        bidder = el.value;
        page.draw();
        return true;
      }
      if (el.dataset.live === "topfor") {
        topChoice = { key: el.dataset.key, team: el.value };
        page.draw();
        return true;
      }
      if (el.dataset.live === "showing") {
        if (showing !== el.value) { showing = el.value; shown = STEP; page.draw(); }
        return true;
      }
      return false;
    }

    // Keeps the Place Bid button honest while an amount is typed.
    function typed() {
      const why = cannotBid();
      const place = document.getElementById("place-bid");
      place.disabled = Boolean(why);
      place.title = why;
      document.getElementById("bid-why").textContent = why;
    }

    function tick(host) {
      for (const el of host.querySelectorAll("[data-until]")) {
        const left = Number(el.dataset.until) - Date.now();
        el.textContent = clockText(left);
        el.classList.toggle("done", left <= 0);
        const ring = el.closest(".clockring");
        if (ring) ring.style.setProperty("--p", Math.max(0, Math.min(1, left / Number(ring.dataset.total || 30000))).toFixed(3));
      }
    }

    return { view, actions, input, typed, tick, bidding, searched: () => query, found: () => { query = ""; bidder = ""; }, own: () => { bidder = ""; }, topping: () => top };
  }

  window.AUCTION_LIVE = { create };
})();
