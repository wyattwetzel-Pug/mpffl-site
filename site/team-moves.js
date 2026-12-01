/* Transactions that teams enter online: cuts, drops, claims and trades (database/moves.sql). The ones that count are
   applied to the league data like the moves recorded on this site. This file also draws the forms on the
   Transactions page and the Drop, Cut and Claim buttons on player profiles. Nothing here runs on the local
   "Start MPFFL" site. */
(function () {
  "use strict";

  const E = window.ENGINE;
  const REFRESH = 60 * 1000;
  const DAY = 24 * 3600 * 1000;
  const FAB_SEASON = 2027; // free agent bidding starts with the move to CBS
  // The dates the league's rules depend on, by season. Add each new season's dates here.
  const DATES = {
    2026: {
      deadline: Date.parse("2026-11-10T16:00:00-05:00"), // the NFL trade deadline
      over: Date.parse("2027-01-05T00:00:00-08:00"), // the fantasy season has ended
      buyoutEnd: Date.parse("2027-03-01T00:00:00-08:00"), // after the last day of February
    },
  };
  const NUMBERS = (season) => [["nextCap", `${season + 1} cap money ($)`], ["fab", "Free agent money ($)"], ["toppers", "Toppers"],
    ["holdovers", "Holdovers"], ["practice", "Practice squad spots"], ["conditional", "Conditional cuts"],
    ["unconditional", "Unconditional cuts"], ["buk", "BUK Tokens"]];

  /* { season, league, esc, money, teams(), team(id), state(), moves(), problems(), signedIn(), canManage(id), isAdmin(),
       oneYear(id), signed(id), allPlayers(), missedPlayoffs(id), auctionStart(), changed(), redraw(), redrawProfile() } */
  let ctx;
  let net = null; // what the database last said: { at, skew, moves }
  let seen = "";
  let busy = false;
  let said = null; // the result of the last action: { text, bad }
  let form = ""; // the form open on the Transactions page: "trade", "claim" or "drop"
  let chosen = ""; // the team the commissioner is acting for
  let trade = null; // the offer being written: { partner, sides }
  let wanted = ""; // the name typed on the claim form
  let ask = null; // a cut, drop or claim waiting to be confirmed
  let undoing = 0; // the move the commissioner is being asked about

  const online = () => Boolean(window.ACCOUNT?.on);
  const ready = () => Boolean(ctx && net);
  const esc = (v) => ctx.esc(v);
  const serverNow = () => Date.now() + (net?.skew || 0);
  const name = (id) => ctx.team(id)?.name || id;
  const mine = () => ctx.signedIn();
  // Whom a move is being entered for: your own team, or the one the commissioner chose.
  const acting = () => (ctx.isAdmin() && chosen) || mine();
  const plain = (text) => window.AUCTION_ENGINE.plain(String(text));
  const same = (a, b) => (a.sleeper && b.sleeper ? a.sleeper === b.sleeper : plain(a.name) === plain(b.name));

  /* ---------- the rules about dates ---------- */

  // "open" before the trade deadline, "closed" after it, and "offseason" from the season's end until the auction.
  function periodAt(at) {
    const dates = DATES[ctx.season];
    if (!dates) return "open";
    if (at >= dates.over) {
      const auction = ctx.auctionStart();
      return auction && at >= auction ? "open" : "offseason";
    }
    return at >= dates.deadline ? "closed" : "open";
  }

  const day = (at) => new Date(at).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
  const localDate = (at) => new Date(at).toLocaleDateString("en-CA"); // YYYY-MM-DD
  function wait(ms) {
    const hours = Math.max(0, Math.ceil(ms / 3600000));
    return hours >= 24 ? `${Math.floor(hours / 24)} day${hours >= 48 ? "s" : ""} ${hours % 24} hr` : `${hours} hr`;
  }

  /* ---------- from the database to the league data ---------- */

  const words = (list) => (Array.isArray(list) ? list.filter((v) => typeof v === "string") : []);
  const sideOf = (side) => ({
    team: String(side?.team || ""), players: words(side?.players), pickups: words(side?.pickups),
    picks: (Array.isArray(side?.picks) ? side.picks : []).map((p) => ({ year: String(p.year), round: Number(p.round), from: String(p.from) })),
    ...Object.fromEntries(NUMBERS(ctx.season).map(([key]) => [key, Number(side?.[key]) || 0])),
  });

  // A database row in the form the league data's rules read.
  function toMove(row) {
    const trading = row.kind === "trade";
    // A trade is judged by the day it was accepted; anything else by the day it was entered.
    const at = trading ? row.accepted || serverNow() : row.created;
    let period = periodAt(at);
    if (row.override && period === "closed") period = "open";
    const move = {
      id: `online-${row.id}`, online: row.id, type: row.kind, at: row.counts || at, date: localDate(row.counts || at), period, season: row.season, note: "",
    };
    if (trading) return { ...move, sides: (row.data?.sides || []).map(sideOf) };
    const { player, how, pos, nfl, sleeper, bid } = row.data || {};
    return {
      ...move, team: row.team, player: String(player || ""), how, pos: pos || "", nfl: nfl || "", sleeper: sleeper || "", bid: Number(bid) || 0,
    };
  }

  // Conditional and unconditional cuts a team has left, after the moves given.
  function cutsLeft(team, how, moves) {
    const base = how === "conditional" ? 1 : ctx.missedPlayoffs(team) ? 1 : 0;
    return moves.reduce((left, move) => {
      if (move.season !== ctx.season) return left;
      if (move.type === "cut") return left - (move.team === team && move.how === how ? 1 : 0);
      if (move.type !== "trade") return left;
      const at = move.sides.findIndex((side) => side.team === team);
      return at < 0 ? left : left + (move.sides[1 - at][how] || 0) - (move.sides[at][how] || 0);
    }, base);
  }

  const doneRows = () => (net ? net.moves.filter((m) => m.status === "done" && m.season === ctx.season)
    .sort((a, b) => a.counts - b.counts || a.id - b.id) : []);

  /* The entered moves that count, oldest first, to be applied after the moves already published. A cut a team had
     no right to use is left out here; anything else that does not fit is found when the moves are applied. */
  let rejected = {};
  function counted(published = []) {
    rejected = {};
    if (!ready()) return [];
    const kept = [];
    for (const row of doneRows()) {
      let move;
      try { move = toMove(row); } catch { rejected[row.id] = "This record could not be read."; continue; }
      const dates = DATES[ctx.season];
      if (move.type === "cut" && move.how === "buyout" && dates && row.created >= dates.buyoutEnd) {
        rejected[row.id] = "The last day for a buyout had passed.";
      } else if (move.type === "cut" && ["conditional", "unconditional"].includes(move.how) &&
          cutsLeft(move.team, move.how, [...published, ...kept]) < 1) {
        rejected[row.id] = `${name(move.team)} had no ${move.how} cut left.`;
      } else kept.push(move);
    }
    return kept;
  }

  // The latest drop or claim a team entered for each player.
  function latest(team) {
    const found = new Map();
    for (const row of doneRows()) if (row.team === team && row.kind !== "trade") found.set(plain(row.data?.player || ""), row);
    return found;
  }

  // A team's 1-year players, without those it has dropped; a claim's winning bid is the player's salary.
  function oneYear(team, players) {
    if (!ready()) return players;
    const moves = latest(team);
    return players.flatMap((p) => {
      const row = moves.get(plain(p.name));
      if (!row) return [p];
      if (row.kind !== "claim") return [];
      return [Number(row.data.bid) ? { ...p, salary: Number(row.data.bid) } : p];
    });
  }

  // The team that has a player now, with the contract or the 1-year place on its roster.
  function ownerOf(player) {
    // A contract just signed at the auction comes first.
    for (const team of ctx.teams()) {
      const signed = ctx.signed(team.id).find((p) => same(p, player));
      if (signed) return { team: team.id, player: signed, signed: true };
    }
    for (const team of ctx.teams()) {
      const contract = team.players.find((p) => p.through >= ctx.season && same(p, player));
      if (contract) return { team: team.id, contract, player: contract };
    }
    for (const team of ctx.teams()) {
      const found = ctx.oneYear(team.id).find((p) => same(p, player));
      if (found) return { team: team.id, player: found };
    }
    return null;
  }

  const waiting = (team, playerName) => net.moves.some((m) => m.kind === "trade" && ["accepted", "vote"].includes(m.status) &&
    m.data.sides.some((s) => s.team === team && words(s.players).includes(playerName)));

  /* ---------- talking to the database ---------- */

  async function load() {
    if (!online() || !ctx) return;
    let view;
    try {
      view = await window.ACCOUNT.rpc("move_view", { p_season: ctx.season });
    } catch {
      return; // the database step has not been run, or there is no connection
    }
    if (net && view.now < net.at) return;
    net = { at: view.now, skew: view.now - Date.now(), moves: view.moves };
    const now = JSON.stringify([view.moves, mine(), ctx.isAdmin(), ctx.auctionStart()]);
    if (now === seen) return;
    seen = now;
    ctx.changed();
  }

  async function call(fn, details, done) {
    if (busy) return false;
    busy = true;
    said = null;
    let ok = true;
    try {
      await window.ACCOUNT.rpc(fn, details);
      said = { text: done };
    } catch (error) {
      said = { text: error.message, bad: true };
      ok = false;
    }
    await load();
    busy = false;
    return ok;
  }

  const ESPN = "Make the same move in the ESPN app too.";
  const redrawBoth = () => {
    const focused = document.activeElement?.id;
    ctx.redraw();
    ctx.redrawProfile();
    if (focused) document.getElementById(focused)?.focus({ preventScroll: true });
  };

  /* ---------- cut, drop and claim ---------- */

  function start(kind, team, player, where) {
    const { name: playerName, pos = "", nfl = "", sleeper = "" } = player;
    ask = { kind, team, where, player: playerName, pos, nfl, sleeper, how: "regular", drop: "", bid: "" };
    said = null;
    redrawBoth();
  }

  const proposed = () => ({
    type: ask.kind, team: ask.team, player: ask.player, how: ask.how, season: ctx.season, period: periodAt(serverNow()),
  });

  // The kinds of cut that can be used on a contract today, each with why not.
  function cutKinds(team, contract) {
    const period = periodAt(serverNow());
    const later = contract.through > ctx.season;
    const dates = DATES[ctx.season];
    return Object.entries(E.CUT_TYPES).map(([how, label]) => {
      let why = "";
      if (how !== "regular" && !later) why = "no later seasons to remove";
      else if (how === "buyout" && dates && serverNow() >= dates.buyoutEnd) why = "the last day has passed";
      else if (how === "conditional" || how === "unconditional") {
        if (period !== "offseason") why = "only from the end of the season to the auction";
        else if (cutsLeft(team, how, ctx.moves()) < 1) why = "none left";
      }
      return { how, label, why };
    });
  }

  // What the move would do, or what stands in its way.
  function effect() {
    if (ask.kind === "claim") {
      const owner = ownerOf({ name: ask.player, sleeper: ask.sleeper });
      return owner ? { errors: [`${ask.player} is on ${name(owner.team)}.`] } : { errors: [] };
    }
    if (waiting(ask.team, ask.player)) return { errors: [`${ask.player} is in a trade that is still waiting.`] };
    const move = proposed();
    const state = ctx.state();
    const { errors, warnings } = E.check(state, move);
    if (errors.length) return { errors };
    const listed = state.teams[ask.team].players.some((p) => p.name === ask.player);
    if (!listed) return { errors, warnings };
    const after = E.clone(state);
    E.apply(after, move);
    const charges = Object.entries(after.teams[ask.team].dead.at(-1).charges).filter(([, n]) => n)
      .map(([year, n]) => `${ctx.money(n)} in ${year}`).join(", ");
    return { errors, warnings, charges: charges || "nothing" };
  }

  function confirmBox() {
    const { kind, team, player } = ask;
    const result = effect();
    const problems = (result.errors || []).map((t) => `<p class="notice bad">${esc(t)}</p>`).join("");
    const warnings = (result.warnings || []).map((t) => `<p class="note">${esc(t)}</p>`).join("");
    let body = "";
    if (kind === "cut") {
      const contract = ctx.state().teams[team].players.find((p) => p.name === player);
      const kinds = contract ? cutKinds(team, contract) : [];
      body = `<label class="field">Type of cut<select id="move-how" data-field="how">${kinds.map(({ how, label, why }) =>
        `<option value="${how}"${how === ask.how ? " selected" : ""}${why ? " disabled" : ""}>${label}${why ? ` (${why})` : ""}</option>`).join("")}</select></label>`;
    } else if (kind === "drop") {
      body = `<p>${esc(player)} goes back to free agency, and ${esc(name(team))} gives up any topper, holdover or BUK Token use for the player.</p>`;
    } else {
      const teams = !ctx.isAdmin() ? "" : `<label class="field">Team<select id="move-team" data-field="team">${teamOptions(team)}</select></label>`;
      const drops = [["", "Nobody"], ...ctx.oneYear(team).map((p) => [p.name, `${p.pos} ${p.name}`])];
      const bid = ctx.season >= FAB_SEASON ? `<label class="field">Bid ($)<input type="number" id="move-bid" data-field="bid" min="0" step="1" value="${esc(ask.bid)}"></label>` : "";
      body = `${teams}<label class="field">Player to drop<select id="move-drop" data-field="drop">${options(drops, ask.drop)}</select></label>${bid}` +
        '<p class="note">This records the claim for the league. ESPN decides who gets the player.</p>';
    }
    const charges = result.charges ? `<p>Cap charge: <b>${esc(result.charges)}</b></p>` : "";
    const title = `${kind === "cut" ? "Cut" : kind === "drop" ? "Drop" : "Claim"} ${esc(player)}${kind === "claim" ? ` for ${esc(name(team))}` : ` from ${esc(name(team))}`}?`;
    const off = problems || busy ? " disabled" : "";
    return `<div class="moveask"><h3>${title}</h3>${body}${charges}${problems}${warnings}<p class="note">${ESPN}</p>` +
      `<div class="moverow"><button type="button" class="primary" data-tm="confirm"${off}>Confirm</button>` +
      '<button type="button" data-tm="cancel">Cancel</button></div></div>';
  }

  async function confirm() {
    const { kind, team, player, pos, nfl, sleeper, how, drop } = ask;
    const send = (type, data) => call("move_submit",
      { p_season: ctx.season, p_team: team, p_kind: type, p_data: data, p_override: ctx.isAdmin() }, `Saved. ${ESPN}`);
    const data = kind === "cut" ? { player, how }
      : kind === "drop" ? { player, pos, nfl, sleeper } : { player, pos, nfl, sleeper, bid: Math.max(0, Math.floor(Number(ask.bid) || 0)) };
    const dropped = kind === "claim" && drop ? ctx.oneYear(team).find((p) => p.name === drop) : null;
    if (await send(kind, data)) {
      if (dropped) {
        await send("drop", { player: dropped.name, pos: dropped.pos, nfl: dropped.nfl || "", sleeper: dropped.sleeper || "" });
      }
      ask = null;
      wanted = "";
    }
    redrawBoth();
  }

  /* ---------- the buttons on a player's profile ---------- */

  function profile(playerName, sleeper) {
    if (!ready() || (!mine() && !ctx.isAdmin())) return "";
    const player = { name: playerName, sleeper };
    const message = said ? `<p class="notice${said.bad ? " bad" : ""}" role="status">${esc(said.text)}</p>` : "";
    if (ask?.where === "profile" && same({ name: ask.player, sleeper: ask.sleeper }, player)) return `<div class="teammoves">${message}${confirmBox()}</div>`;
    const owner = ownerOf(player);
    let button = "";
    if (owner?.signed) button = `<span>${esc(name(owner.team))} · signed at the ${ctx.season + 1} auction</span>`;
    else if (owner && ctx.canManage(owner.team)) {
      const cut = owner.contract && owner.contract.through > ctx.season;
      button = waiting(owner.team, owner.player.name) ? '<p class="note">In a trade that is still waiting.</p>'
        : `<button type="button" class="primary" data-tm="${cut ? "cut" : "drop"}" data-who="${esc(playerName)}" data-sleeper="${esc(sleeper || "")}">${cut ? "Cut" : "Drop"}</button>` +
          `<span>${esc(name(owner.team))} · ${cut ? `under contract through ${owner.contract.through}` : "1-year player"}</span>`;
    } else if (!owner && mine()) {
      button = `<button type="button" class="primary" data-tm="claim" data-who="${esc(playerName)}" data-sleeper="${esc(sleeper || "")}">Claim</button><span>Free agent</span>`;
    }
    return button || message ? `<div class="teammoves">${message}<div class="moverow">${button}</div></div>` : "";
  }

  /* ---------- the Transactions page ---------- */

  const options = (list, picked) => list.map(([value, label]) =>
    `<option value="${esc(value)}"${value === picked ? " selected" : ""}>${esc(label)}</option>`).join("");
  const teamOptions = (picked, without = "", blank = "") => options([...(blank ? [["", blank]] : []),
    ...ctx.teams().filter((t) => t.id !== without).map((t) => [t.id, t.name]).sort((a, b) => a[1].localeCompare(b[1]))], picked);

  const emptySide = (team) => ({ team, players: [], pickups: [], picks: [], ...Object.fromEntries(NUMBERS(ctx.season).map(([key]) => [key, 0])) });
  function offer() {
    const team = acting();
    if (!trade || trade.sides[0].team !== team) trade = { partner: "", sides: [emptySide(team), emptySide("")] };
    return trade;
  }
  const offerMove = () => ({
    type: "trade", season: ctx.season, period: ctx.isAdmin() && periodAt(serverNow()) === "closed" ? "open" : periodAt(serverNow()), sides: offer().sides,
  });

  function sideForm(i) {
    const side = offer().sides[i];
    const team = ctx.state().teams[side.team];
    const title = i ? `${team ? esc(team.name) : "The other team"} sends` : `${esc(name(side.team))} sends`;
    if (!team) return `<fieldset><legend>${title}</legend><p class="sub">Choose the other team.</p></fieldset>`;
    const box = (attrs, on, label, note) => `<label class="check"><input type="checkbox" ${attrs}${on ? " checked" : ""}> <span>${label}</span><small>${note}</small></label>`;
    const listed = team.players.filter((p) => p.through >= ctx.season).sort((a, b) => b.salary - a.salary);
    const pickups = ctx.oneYear(team.id).filter((p) => !listed.some((c) => same(c, p)));
    const players = listed.map((p) => box(`data-side="${i}" data-player-name="${esc(p.name)}" id="send-${i}-${esc(plain(p.name))}"`,
      side.players.includes(p.name), `${esc(p.pos)} ${esc(p.name)}`, `${ctx.money(p.salary)} through ${p.through}`)).join("") +
      pickups.map((p) => box(`data-side="${i}" data-pickup="${esc(p.name)}" id="send-${i}-${esc(plain(p.name))}"`,
        side.pickups.includes(p.name), `${esc(p.pos)} ${esc(p.name)}`, "1-year")).join("");
    const picks = Object.entries(ctx.state().picks).flatMap(([year, list]) => list.filter((p) => p.holder === team.id)
      .sort((a, b) => a.round - b.round).map((p) => box(`data-side="${i}" data-pick="${year}|${p.round}|${esc(p.from)}" id="pick-${i}-${year}-${p.round}-${esc(p.from)}"`,
        side.picks.some((q) => q.year === year && q.round === p.round && q.from === p.from), `${year} ${p.round === 1 ? "1st" : "2nd"}`,
        p.from === team.id ? "own" : `from ${esc(name(p.from))}`))).join("");
    const numbers = NUMBERS(ctx.season).map(([key, label]) => `<label class="field">${esc(label)}<input type="number" min="0" step="1" inputmode="numeric" ` +
      `id="num-${i}-${key}" data-side="${i}" data-number="${key}" value="${side[key]}"></label>`).join("");
    return `<fieldset><legend>${title}</legend><h3>Players</h3><div class="picker">${players || "<p>No players.</p>"}</div>` +
      `<h3>Rookie picks</h3><div class="picker">${picks || "<p>No picks.</p>"}</div><details${NUMBERS(ctx.season).some(([key]) => side[key]) ? " open" : ""}>` +
      `<summary>Money and extras</summary><div class="numbers">${numbers}</div></details></fieldset>`;
  }

  function offerResult() {
    if (!offer().partner) return { ok: false, html: "" };
    const { errors, warnings } = E.check(ctx.state(), offerMove());
    return {
      ok: !errors.length,
      html: errors.map((t) => `<p class="notice bad">${esc(t)}</p>`).join("") + warnings.map((t) => `<p class="note">${esc(t)}</p>`).join(""),
    };
  }

  function tradeForm() {
    const { partner } = offer();
    const result = offerResult();
    return `<label class="field">Trade with<select id="trade-partner" data-field="partner">${teamOptions(partner, acting(), "Choose a team")}</select></label>` +
      `<div class="grid">${sideForm(0)}${sideForm(1)}</div><div id="offer-check">${result.html}</div>` +
      `<p class="note">The other team has to accept. Then the rest of the league has 3 days to object.</p>` +
      `<button type="button" class="primary" id="send-offer" data-tm="send"${result.ok && !busy ? "" : " disabled"}>Send offer</button>`;
  }

  async function sendOffer() {
    if (!offerResult().ok) return;
    const { partner, sides } = offer();
    if (await call("trade_propose", { p_season: ctx.season, p_team: acting(), p_partner: partner, p_data: { sides }, p_override: ctx.isAdmin() },
      `Offer sent. ${name(partner)} has to accept it.`)) {
      trade = null;
      form = "";
    }
    redrawBoth();
  }

  function dropForm() {
    const team = ctx.state().teams[acting()];
    const listed = team.players.filter((p) => p.through >= ctx.season);
    const all = [...listed, ...ctx.oneYear(team.id).filter((p) => !listed.some((c) => same(c, p)))]
      .sort((a, b) => a.name.localeCompare(b.name));
    const choices = [["", "Choose a player"], ...all.map((p) => [p.name, `${p.pos} ${p.name} — ${p.through > ctx.season ? `contract through ${p.through}` : "1-year"}`])];
    const picked = ask?.where === "page" && ask.team === team.id ? ask.player : "";
    return `<label class="field">Player<select id="drop-player" data-field="leaving">${options(choices, picked)}</select></label>` +
      (picked ? confirmBox() : "");
  }

  function claimForm() {
    const free = ctx.allPlayers();
    const asked = ask?.where === "page" && ask.kind === "claim" ? ask : null;
    return `<label class="field">Player<input type="text" id="claim-name" data-field="wanted" list="claim-names" value="${esc(wanted)}" placeholder="Start typing a name" autocomplete="off"></label>` +
      `<datalist id="claim-names">${free.map((p) => `<option value="${esc(p.name)}">${esc(p.pos)} ${esc(p.nfl)}</option>`).join("")}</datalist>` +
      (asked ? confirmBox() : '<button type="button" class="primary" data-tm="find">Next</button>');
  }

  function findClaim() {
    const typed = wanted.trim();
    const found = ctx.allPlayers().find((p) => plain(p.name) === plain(typed));
    if (!found) {
      said = { text: typed ? `${typed} is not in the player list.` : "Type the player's name.", bad: true };
      redrawBoth();
    } else start("claim", acting(), found, "page");
  }

  function makeCard() {
    if (!mine() && !ctx.isAdmin()) {
      return window.ACCOUNT.signedIn() ? "" : '<section class="card teammoves"><p><a href="#account">Sign in</a> to make a move for your team.</p></section>';
    }
    const team = acting();
    const dates = DATES[ctx.season];
    const closed = periodAt(serverNow()) === "closed" && !ctx.isAdmin();
    const tabs = [["trade", "Propose a trade", closed], ["claim", "Claim a player"], ["drop", "Drop or cut"]].map(([key, label, off]) =>
      `<button type="button" data-tm-form="${key}" aria-pressed="${form === key}"${off || !team ? " disabled" : ""}>${label}</button>`).join("");
    const whom = !ctx.isAdmin() ? "" : `<label class="field">Team (Admin)<select id="move-for" data-field="for">${teamOptions(team, "", team ? "" : "Choose a team")}</select></label>`;
    const body = !team || (form === "trade" && closed) ? "" : form === "trade" ? tradeForm() : form === "claim" ? claimForm() : form === "drop" ? dropForm() : "";
    const note = closed ? `<p class="note">The trade deadline passed on ${day(dates.deadline)}. Trading reopens when the season ends, on ${day(dates.over)}.</p>` : "";
    const message = said ? `<p class="notice${said.bad ? " bad" : ""}" role="status">${esc(said.text)}</p>` : "";
    return `<section class="card teammoves"><h2>Make a move</h2>${whom}<div class="toggle">${tabs}</div>${note}${message}${body}` +
      `<p class="note">Moves entered here count for contracts and cap money. ${ESPN}</p></section>`;
  }

  const button = (act, id, label, primary = false, off = false) =>
    `<button type="button"${primary ? ' class="primary"' : ""} data-tm="${act}" data-id="${id}"${off || busy ? " disabled" : ""}>${label}</button>`;

  // A trade that is offered, or accepted and waiting.
  function pendingTrade(row) {
    const move = toMove(row);
    const lines = E.describe(ctx.league, move).map((t) => `<div>${esc(t)}</div>`).join("");
    const names = row.objections.map(name).join(", ");
    let status = "";
    let buttons = "";
    if (row.status === "proposed") {
      status = `Offered by ${name(row.team)}. Waiting for ${name(row.partner)} to answer.`;
      const check = E.check(ctx.state(), move);
      if (ctx.canManage(row.partner)) {
        if (check.errors.length) status += ` It cannot be accepted: ${check.errors.join(" ")}`;
        buttons += button("accept", row.id, "Accept", true, check.errors.length > 0) + button("decline", row.id, "Decline");
      }
      if (ctx.canManage(row.team)) buttons += button("withdraw", row.id, "Cancel offer");
    } else {
      status = row.status === "vote" ? `3 or more teams objected (${names}). The league votes: a majority with at least 10 votes cancels the trade.`
        : `Accepted. It counts in ${wait(row.accepted + 3 * DAY - serverNow())} unless 3 teams object. Objections: ${row.objections.length}${names ? ` (${names})` : ""}.`;
      const own = mine();
      if (row.status === "accepted" && own && own !== row.team && own !== row.partner) {
        buttons += row.objections.includes(own) ? button("unobject", row.id, "Take back my objection") : button("object", row.id, "Object");
      }
      if (ctx.isAdmin()) {
        buttons += button("approve", row.id, row.status === "vote" ? "Vote passed it" : "Approve now") +
          button("veto", row.id, row.status === "vote" ? "Vote cancelled it" : "Cancel trade");
      }
    }
    return `<li>${lines}<p class="note">${esc(status)}</p>${buttons ? `<div class="moverow">${buttons}</div>` : ""}</li>`;
  }

  // Entered moves that do not fit the rules, shown to the teams concerned.
  function uncounted() {
    const problems = ctx.problems();
    return doneRows().filter((row) => rejected[row.id] || problems[`online-${row.id}`])
      .filter((row) => ctx.canManage(row.team) || ctx.canManage(row.partner))
      .map((row) => {
        let lines = "";
        try { lines = E.describe(ctx.league, toMove(row)).map((t) => `<div>${esc(t)}</div>`).join(""); } catch { lines = "<div>A move</div>"; }
        const why = rejected[row.id] || problems[`online-${row.id}`].join(" ");
        return `<li>${lines}<p class="notice bad">Not counted: ${esc(why)}</p>${ctx.isAdmin() ? `<div class="moverow">${undo(row.id)}</div>` : ""}</li>`;
      });
  }

  // The commissioner's Undo, which asks once more.
  function undo(id) {
    if (!ready() || !ctx.isAdmin()) return "";
    return undoing === id ? `<span>Undo this move?</span>${button("undo-yes", id, "Yes, undo it", true)}${button("undo-no", id, "Keep it")}`
      : button("undo", id, "Undo");
  }

  function panel() {
    if (!ready()) return "";
    const pending = net.moves.filter((m) => m.kind === "trade" && ["proposed", "accepted", "vote"].includes(m.status)).reverse().map(pendingTrade);
    const bad = uncounted();
    return makeCard() +
      (pending.length ? `<section class="card teammoves"><h2>Trades waiting</h2><ul class="movelist">${pending.join("")}</ul></section>` : "") +
      (bad.length ? `<section class="card teammoves"><h2>Needs a look</h2><ul class="movelist">${bad.join("")}</ul></section>` : "");
  }

  /* ---------- pressing things ---------- */

  const ANSWERS = {
    accept: ["trade_answer", { p_accept: true }, "Accepted. It counts in 3 days unless 3 teams object."],
    decline: ["trade_answer", { p_accept: false }, "Declined."],
    withdraw: ["trade_cancel", {}, "Offer cancelled."],
    object: ["trade_object", { p_object: true }, "Your objection is recorded."],
    unobject: ["trade_object", { p_object: false }, "Your objection is taken back."],
    approve: ["trade_decide", { p_approve: true }, "The trade counts now."],
    veto: ["trade_decide", { p_approve: false }, "The trade is cancelled."],
    "undo-yes": ["move_undo", {}, "The move is undone."],
  };

  function press(el) {
    const act = el.dataset.tm;
    if (act === "cancel") { ask = null; said = null; redrawBoth(); } else if (act === "confirm") confirm();
    else if (act === "send") sendOffer();
    else if (act === "find") findClaim();
    else if (act === "undo" || act === "undo-no") { undoing = act === "undo" ? Number(el.dataset.id) : 0; redrawBoth(); }
    else if (ANSWERS[act]) {
      const [fn, details, done] = ANSWERS[act];
      undoing = 0;
      call(fn, { p_id: Number(el.dataset.id), ...details }, done).then(redrawBoth);
    } else if (el.dataset.who) {
      const owner = ownerOf({ name: el.dataset.who, sleeper: el.dataset.sleeper });
      const player = owner?.player || ctx.allPlayers().find((p) => plain(p.name) === plain(el.dataset.who)) || { name: el.dataset.who };
      start(act, owner ? owner.team : acting(), player, "profile");
    }
  }

  function change(el) {
    const { field, side } = el.dataset;
    if (side !== undefined) {
      const entry = offer().sides[Number(side)];
      const { playerName, pickup, pick, number } = el.dataset;
      const toggle = (list, value) => [...list.filter((v) => v !== value), ...(el.checked ? [value] : [])];
      if (playerName !== undefined) entry.players = toggle(entry.players, playerName);
      else if (pickup !== undefined) entry.pickups = toggle(entry.pickups, pickup);
      else if (pick !== undefined) {
        const [year, round, from] = pick.split("|");
        entry.picks = entry.picks.filter((p) => !(p.year === year && p.round === Number(round) && p.from === from));
        if (el.checked) entry.picks.push({ year, round: Number(round), from });
      } else if (number) entry[number] = el.value === "" ? 0 : Number(el.value);
      // The check is redrawn on its own, so the boxes being filled in stay put.
      const result = offerResult();
      const box = document.getElementById("offer-check");
      if (box) { box.innerHTML = result.html; document.getElementById("send-offer").disabled = !result.ok || busy; }
      return;
    }
    if (field === "wanted") { wanted = el.value; if (ask?.where === "page") { ask = null; redrawBoth(); } return; }
    if (field === "bid") { if (ask) ask.bid = el.value; return; }
    said = null;
    if (field === "for") { chosen = el.value; trade = null; ask = null; }
    else if (field === "partner") { offer().partner = el.value; offer().sides[1] = emptySide(el.value); }
    else if (field === "leaving") {
      const team = acting();
      const player = [...ctx.state().teams[team].players, ...ctx.oneYear(team)].find((p) => p.name === el.value);
      if (!player) ask = null;
      else { start(player.through > ctx.season ? "cut" : "drop", team, player, "page"); return; }
    } else if (ask && field === "how") ask.how = el.value;
    else if (ask && field === "drop") ask.drop = el.value;
    else if (ask && field === "team") { ask.team = el.value; ask.drop = ""; }
    redrawBoth();
  }

  function attach(context) {
    ctx = context;
    if (!online()) return;
    document.addEventListener("click", (event) => {
      const tab = event.target.closest("button[data-tm-form]");
      if (tab) {
        form = form === tab.dataset.tmForm ? "" : tab.dataset.tmForm;
        ask = null;
        said = null;
        redrawBoth();
        return;
      }
      const el = event.target.closest("button[data-tm]");
      if (el && ready()) press(el);
    });
    document.addEventListener("change", (event) => {
      const el = event.target;
      if (ready() && el.closest(".teammoves") && (el.dataset.field || el.dataset.side !== undefined)) change(el);
    });
    document.addEventListener("input", (event) => {
      const el = event.target;
      if (!ready() || !el.closest(".teammoves")) return;
      if (el.dataset.number || el.dataset.field === "bid") change(el);
      else if (el.dataset.field === "wanted") wanted = el.value;
    });
    // A message belongs to the page it appeared on.
    window.addEventListener("hashchange", () => { said = null; ask = null; undoing = 0; });
    setInterval(() => { if (document.visibilityState === "visible") load(); }, REFRESH);
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") load(); });
  }

  window.TEAM_MOVES = { attach, load, counted, oneYear, panel, profile, undo };
})();
