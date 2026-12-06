/* The Auction page: the pool of free players, the live auction (with its setup), and the results.
   The rules live in auction-engine.js. The local site runs the auction from one screen and saves it through the
   local server. Online every owner bids from their own device: the database runs the auction and checks every
   bid (database/auction.sql); until that is set up the page is for looking only. */
(function () {
  "use strict";

  const A = window.AUCTION_ENGINE;
  const TIMEOUT_MS = 5 * 60 * 1000;
  const HOW = { bid: "Auction", topper: "Topper", buyback: "Won back", stays: "Kept contract", holdover: "Holdover", buk: "BUK Token" };
  const TABS = [["pool", "Auction Pool"], ["live", "Live Auction"], ["results", "Results"]];
  const TAB_KEY = "mpffl.auctionTab";
  const POOL_STEP = 60; // how many more players "Show more" adds
  const POSITIONS = ["QB", "RB", "WR", "TE", "K"];
  const svg = (paths, extra = "") => `<svg viewBox="0 0 40 40" aria-hidden="true"${extra}>${paths}</svg>`;
  const GAVEL = svg('<path d="m17 5 12 12-4 4-12-12Z"/><path d="m11 11 12 12-4 4L7 15Z" opacity=".001"/><path d="m18.500 17.500 4 4L9 35l-4-4Z"/><path d="m15.500 6.500 3-3 14 14-3 3ZM6.500 15.500l3-3 14 14-3 3Z"/>');
  const COINS = svg('<ellipse cx="25" cy="10" rx="11" ry="4.500"/><path d="M14 14c2 4.500 20 4.500 22 0v4c-2 4.500-20 4.500-22 0Zm0 7c2 4.500 20 4.500 22 0v4c-2 4.500-20 4.500-22 0Z"/><path d="M4 22c2 4 7 4.500 9 4v4c-3 .500-8-.500-9-4Zm0 7c2 4.500 20 4.500 22 0v3c-2 5-20 5-22 0Z"/>');
  const PEOPLE = svg('<circle cx="16" cy="13" r="7"/><path d="M4 34c0-8 5-12 12-12s12 4 12 12"/><path d="M26 7a6 6 0 0 1 0 12M30 23c4 1.500 6 5 6 11"/>', ' class="lines"');
  const FOOTBALL = svg('<g transform="rotate(-38 20 20)"><path d="M3 20c4-8 10-11.500 17-11.500S33 12 37 20c-4 8-10 11.500-17 11.500S7 28 3 20Z"/>' +
    '<path class="laces" d="M13 20h14M16 17.500v5M20 17.500v5M24 17.500v5"/></g>');
  const PEOPLE2 = svg('<circle cx="15" cy="13" r="6"/><path d="M4 33c0-7 4.500-11 11-11s11 4 11 11Z"/><circle cx="27" cy="14" r="4.500" opacity=".75"/><path d="M26 23c6 0 10 3.500 10 10h-7" opacity=".75"/>');
  // A small drawing in front of each tab's name.
  const tabIcon = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
  const TAB_ICONS = {
    pool: tabIcon('<path d="m13.500 3.500 7 7-3 3-7-7Z"/><path d="m10.500 6.500-5 5 3 3 5-5ZM12 14l-8.500 8.500M14.500 20.500H21"/>'),
    live: tabIcon('<circle cx="12" cy="12" r="2" fill="currentColor"/><path d="M8.200 8.200a5.400 5.400 0 0 0 0 7.600M15.800 8.200a5.400 5.400 0 0 1 0 7.600M5.300 5.300a9.500 9.500 0 0 0 0 13.400M18.700 5.300a9.500 9.500 0 0 1 0 13.400"/>'),
    results: tabIcon('<path d="M4 20V11h4v9zM10 20V4h4v16zM16 20v-6h4v6z" fill="currentColor"/>'),
  };
  const FIND = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.500" cy="10.500" r="6.500"/><path d="m15.500 15.500 5 5"/></svg>';
  const PAPER = svg('<path d="M9 5h22v30H9ZM15 13h10M15 20h10M15 27h7"/>', ' class="lines"');
  const SAVE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v11M7 11l5 5 5-5M5 20h14"/></svg>';
  const CARD_ROWS = 3; // players on a team's card before it is opened

  let ctx; // { host, season, state(), capFor, esc, money, position, avatar }
  let a = null; // the auction
  let revision = 0;
  let loadProblem = "";
  let saveProblem = "";
  let saving = false;
  let dirty = false;
  let message = "";
  let amount = 1; // the bid being typed
  let openTeam = "";
  let confirming = false; // "Clear the auction" asks twice
  let rookie = { name: "", pos: "RB", pick: "" };
  let pool = null;
  // Which subtab is open is this browser's own business, so it is not saved with the auction.
  let tab = "pool";
  try { tab = TABS.some(([key]) => key === localStorage.getItem(TAB_KEY)) ? localStorage.getItem(TAB_KEY) : tab; } catch { /* storage is blocked */ }
  let position = "QB";
  let poolQuery = "";
  let poolShown = POOL_STEP;
  let setupOpen = false;
  let live = null; // the Auction subtab's view (auction-live.js)
  let resultsBy = "teams"; // or "all" players
  let resultsQuery = "";
  const openCards = new Set(); // teams whose full roster is showing on Results

  const world = () => ({ state: ctx.state(), season: ctx.season, capFor: ctx.capFor });
  const esc = (v) => ctx.esc(v);
  const money = (n) => ctx.money(n);
  const usd = (n) => ctx.amount(n); // for columns of figures
  const teams = () => Object.values(ctx.state().teams).sort((x, y) => x.name.localeCompare(y.name));
  const name = (id) => ctx.state().teams[id].name;
  const searchable = (text) => text.toLowerCase().replace(/[^a-z ]/g, "");
  const players = () => pool || (pool = (window.PLAYERS || []).map(([playerName, pos, nfl, sleeper, rookieSeason]) =>
    ({ name: playerName, pos, nfl, sleeper, rookie: rookieSeason })));
  const options = (list, chosen) => list.map(([value, label]) =>
    `<option value="${esc(value)}"${String(value) === String(chosen) ? " selected" : ""}>${esc(label)}</option>`).join("");
  const teamOptions = (chosen, blank) => options([...(blank ? [["", blank]] : []), ...teams().map((t) => [t.id, t.name])], chosen);
  const button = (act, label, extra = "") => `<button type="button" data-act="${act}" ${extra}>${label}</button>`;

  function face(player) {
    const initials = player.name.split(" ").slice(0, 2).map((word) => word[0]).join("");
    const photo = /^\d+$/.test(player.sleeper || "") ? `<img src="https://sleepercdn.com/content/nfl/players/thumb/${player.sleeper}.jpg" alt="" ` +
      'referrerpolicy="no-referrer" onerror="this.remove()">' : "";
    return `<span class="face" aria-hidden="true">${esc(initials)}${photo}</span>`;
  }

  /* ---------- saving ---------- */

  // A saved auction for another season, or none, starts a new one.
  function adopt(saved) {
    const blank = A.fresh(world());
    a = saved && saved.season === blank.season ? { ...blank, ...saved, settings: { ...blank.settings, ...saved.settings } } : blank;
    const ids = blank.order;
    a.order = [...a.order.filter((id) => ids.includes(id)), ...ids.filter((id) => !a.order.includes(id))];
    if (a.block) amount = A.floor(a.block);
  }

  /* ---------- saving online ---------- */

  // Online, each team's choices are saved as one row for a player, and the database runs the live auction.
  const online = () => Boolean(window.MPFFL_ONLINE);
  const REFRESH = 1500; // how often an open online auction asks what has happened
  let net = null; // what the database last said about the auction (see auction_view in database/auction.sql)
  let chosen = {}; // the holdovers teams have declared, until the auction starts and the database counts them
  let typed = null; // the commissioner's setup that is not saved yet: { order, settings }
  let busy = false;
  let polling = false;
  let lot = ""; // the player and high bid the typed amount belongs to
  let timing = false; // whether a timeout was on when the page was last drawn
  const served = () => online() && Boolean(net);
  const viewOnly = () => online() && !net;
  const timeoutOn = () => served() && Boolean(net.timeoutUntil) && net.timeoutUntil - net.skew > Date.now();
  // What can be pressed on the page online by anyone: things that only change what is shown, or save it as a file.
  const LOOKING = ["go", "pos", "more", "results-by", "results-open", "download", "retry", "panel", "livepos", "morepool", "bidder"];
  // Switches off every other control while there is only looking, after the page or a part of it is drawn.
  function lock() {
    if (!viewOnly()) return;
    for (const el of ctx.host.querySelectorAll("button[data-act], input[data-set], select[data-set]")) {
      if (LOOKING.includes(el.dataset.act)) continue;
      el.disabled = true;
      el.title = "View only for now";
    }
  }
  let shared = {}; // the choices as last read from or written to the database
  const CHOICE = ["name", "pos", "nfl", "sleeper", "choice", "buk", "rookie", "pick"];
  const details = (keeper) => Object.fromEntries(CHOICE.filter((f) => keeper[f] !== undefined).map((f) => [f, keeper[f]]));
  const copy = (value) => JSON.parse(JSON.stringify(value));

  /* A saved row says only which team keeps which player and how. The database lets a team write just its
     own rows, but cannot know who holds a player, so a row counts only if that team really does. The player,
     salary and price all come from the league data, never from the row. */
  function readChoices(rows) {
    const keepers = {};
    const used = {};
    for (const row of rows) { // oldest first, so a team over its BUK Tokens keeps the earliest
      const d = row.details || {};
      const key = row.player_key;
      if (!Object.hasOwn(ctx.state().teams, row.team_id)) continue;
      if (d.rookie) { // counts only if the draft shows that this team took him
        const taken = ctx.drafted(row.team_id).find((p) => p.key === key);
        if (!taken || d.choice !== "holdover") continue;
        const { name: playerName, pos, nfl, sleeper, pick } = taken;
        keepers[key] = {
          name: playerName, pos, nfl, sleeper, pick, rookie: true, team: row.team_id, choice: "holdover", price: A.rookiePrice(pos, pick),
        };
      } else if (d.buk) {
        const player = ctx.oneYearPlayers(row.team_id).find((p) => A.keyOf(p) === key);
        if (!player || (used[row.team_id] || 0) >= ctx.tokens(row.team_id)) continue;
        used[row.team_id] = (used[row.team_id] || 0) + 1;
        const { name: playerName, pos, nfl, sleeper, salary } = player;
        const choice = d.choice === "topper" ? "topper" : "holdover"; // a token is used one way or the other
        keepers[key] = {
          name: playerName, pos, nfl, sleeper, salary, team: row.team_id, choice, buk: true,
          price: choice === "holdover" ? A.bukPrice(pos, salary) : 0,
        };
      } else {
        const found = A.findContract(world(), key, A.expiring);
        if (!found || found.team !== row.team_id || !["holdover", "topper"].includes(d.choice)) continue;
        const p = found.player;
        keepers[key] = {
          name: p.name, pos: p.pos, nfl: p.nfl || "", sleeper: p.sleeper || "", team: row.team_id, choice: d.choice,
          price: d.choice === "holdover" ? A.holdoverPrice(p.pos, p.salary) : 0,
        };
      }
    }
    return keepers;
  }

  /* The page's copy of the auction, made from what the database says and the choices teams have declared. */
  function compose() {
    const previous = a;
    a = A.fresh(world());
    if (served() && net.setup) {
      const here = (ms) => ms - net.skew; // the server's time on this device's clock
      Object.assign(a, {
        order: net.order, settings: { ...net.settings }, turn: net.turn, opened: net.opened,
        sales: net.sales, long: Object.fromEntries(net.long.map((key) => [key, true])),
        timeouts: Object.fromEntries(Object.entries(net.timeouts).map(([id, ms]) => [id, here(ms)])),
      });
      if (net.block) {
        const { player, ...block } = net.block;
        a.block = {
          ...block, ...player, until: net.deadline && !net.paused ? here(net.deadline) : 0,
          frozen: net.deadline && net.paused ? net.deadline - net.paused : 0,
        };
      }
    }
    // Once the auction has started, the holdovers are the ones the database counted then.
    const held = served() && net.open
      ? Object.fromEntries(net.held.map(({ key, ...keeper }) => [key, keeper])) : chosen;
    a.keepers = saving && previous ? previous.keepers : copy(held);
    if (!saving) shared = copy(held);
    // A new player or a new high bid sets the amount back to the next bid.
    const now = a.block ? `${a.block.key} ${a.block.bid}` : "";
    if (now !== lot) {
      // Online, a new player puts bidding back on your own team, so a team tapped earlier cannot be bid for by mistake.
      if (served() && a.block && !lot.startsWith(`${a.block.key} `)) live.own();
      lot = now;
      if (a.block) amount = A.floor(a.block);
    }
  }

  const fetchView = async (version) => {
    try {
      return await window.ACCOUNT.rpc("auction_view", { p_season: ctx.season, p_version: version });
    } catch {
      return null; // the database step has not been run, or there is no connection
    }
  };

  // Takes in what the database says. True if the auction has changed.
  function takeView(view) {
    if (!view || (net && view.now < net.at)) return false; // an older answer than the one on screen is ignored
    const skew = view.now - Date.now();
    if (view.same) {
      if (net && view.version === net.version) Object.assign(net, { at: view.now, skew });
      return false;
    }
    const changed = !net || view.setup || net.setup || view.starts !== net.starts;
    net = { ...view, at: view.now, skew };
    return changed;
  }

  async function loadOnline() {
    if (saving) return;
    let rows = null;
    let problem = "";
    // Without saved choices the page still shows the league, and loadProblem keeps choices switched off.
    if (!window.ACCOUNT.member()) {
      problem = window.ACCOUNT.signedIn() ? "Your account has not been given a team yet." : "Sign in to make your choices.";
    } else {
      try {
        rows = await window.ACCOUNT.choices(ctx.season);
      } catch (error) {
        problem = `Saved choices could not be read. ${error.message}`;
      }
    }
    const view = await fetchView(-1);
    if (saving) return;
    takeView(view);
    chosen = rows ? readChoices(rows) : {};
    loadProblem = problem;
    compose();
    draw();
    ctx.changed();
  }

  // Asks what has happened since the version on screen.
  async function poll() {
    if (polling || busy || saving) return;
    polling = true;
    const view = await fetchView(net.setup ? net.version : -1);
    polling = false;
    if (takeView(view)) {
      compose();
      draw();
    }
  }

  // Sends a change to the database, then shows what is really saved.
  async function act(call, details = {}) {
    if (busy) return false;
    busy = true;
    message = "";
    let done = true;
    try {
      await window.ACCOUNT.rpc(call, { p_season: ctx.season, ...details });
    } catch (error) {
      message = error.message;
      done = false;
    }
    takeView(await fetchView(-1));
    busy = false;
    compose();
    draw();
    return done;
  }

  async function saveOnline() {
    if (saving) return;
    saving = true;
    try {
      // Write whatever differs from the database, until nothing does.
      for (;;) {
        const key = [...new Set([...Object.keys(shared), ...Object.keys(a.keepers)])]
          .find((k) => JSON.stringify(shared[k]) !== JSON.stringify(a.keepers[k]));
        if (!key) break;
        const now = a.keepers[key] && copy(a.keepers[key]);
        if (now) {
          await window.ACCOUNT.putChoice({ season: ctx.season, player_key: key, team_id: now.team, details: details(now) });
          shared[key] = now;
        } else {
          await window.ACCOUNT.dropChoice(ctx.season, shared[key].team, key);
          delete shared[key];
        }
      }
      saveProblem = "";
      saving = false;
    } catch (error) {
      saving = false;
      await loadOnline(); // show what is really saved
      saveProblem = `Not saved. ${error.message} Make your choice again.`;
    }
    draw();
    ctx.changed();
  }

  async function load() {
    if (online()) return loadOnline();
    try {
      const response = await fetch("/api/auction", { cache: "no-store" });
      if (!response.ok) throw new Error();
      const body = await response.json();
      // An answer that is older than what is on screen (a change was made while waiting) is ignored.
      if (a && (saving || body.revision < revision)) return draw();
      revision = body.revision;
      adopt(body.auction);
      loadProblem = "";
    } catch {
      a = null;
      loadProblem = 'The auction needs the local server. Close this page and double-click "Start MPFFL".';
    }
    draw();
    ctx.changed();
  }

  async function save() {
    if (online()) return saveOnline();
    dirty = true;
    if (saving) return;
    saving = true;
    while (dirty) {
      dirty = false;
      try {
        const response = await fetch("/api/auction", {
          method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ revision, auction: a }),
        });
        const body = await response.json();
        if (response.status === 409) {
          revision = body.revision;
          adopt(body.auction);
          dirty = false;
          saveProblem = "";
          message = "The auction changed in another window, so the latest version is shown. Make your last change again.";
          draw();
          ctx.changed();
        } else if (!response.ok) throw new Error(body.error);
        else {
          revision = body.revision;
          if (saveProblem) { saveProblem = ""; draw(); ctx.changed(); }
        }
      } catch {
        dirty = false;
        saveProblem = "Not saved. Check that Start MPFFL is still running, then press Save again.";
        draw();
        ctx.changed();
        break;
      }
    }
    saving = false;
  }

  // Run a change; if the rules allow it, save and redraw.
  function change(action) {
    const error = action() || "";
    message = error;
    if (!error) save();
    draw();
  }

  /* ---------- setup ---------- */

  function budgetTable() {
    const rows = teams().map((t) => {
      const s = A.summary(world(), a, t.id);
      return `<tr><td><div class="playercell">${ctx.avatar(t)}<a href="#teams/${t.id}/finances">${esc(t.name)}</a></div></td>` +
        `<td class="num extra">${usd(s.cap)}</td><td class="num extra">${usd(s.contracts)}</td><td class="num extra">${usd(s.dead)}</td>` +
        `<td class="num extra">${usd(s.held)}</td><td class="num ${s.left < 0 ? "short" : "spare"}">${s.left < 0 ? `${usd(-s.left)}<small>over</small>` : usd(s.left)}</td>` +
        `<td class="num">${s.players}</td></tr>`;
    }).join("");
    return '<div class="scroll"><table><thead><tr><th>Team</th><th class="num extra">Cap</th><th class="num extra">Contracts</th>' +
      '<th class="num extra">Cut charges</th><th class="num extra">Holdovers</th><th class="num">Auction money</th><th class="num">Players</th></tr></thead>' +
      `<tbody>${rows}</tbody></table></div>`;
  }

  function expiringTable() {
    const w = world();
    const rows = teams().flatMap((t) => A.expiring(w, t.id).map((p) => ({ t, p })))
      .map(({ t, p }) => {
        const key = A.keyOf(p);
        const keeper = a.keepers[key];
        const price = A.holdoverPrice(p.pos, p.salary);
        const holder = keeper?.team || t.id;
        const off = locked(key) || !mine(keeper?.team || t.id) ? " disabled" : "";
        return `<tr><td class="player">${esc(p.name)} <small>${esc(p.pos)}</small></td><td class="extra">${esc(t.name)}</td><td class="num extra">${usd(p.salary)}</td>` +
          `<td><select class="yearpick" id="keep-${key}" data-set="keep" data-key="${esc(key)}" data-from="${t.id}" aria-label="Declaration for ${esc(p.name)}"${off}>` +
          options([["", "Goes to auction"], ["holdover", `Hold over ${money(price)}`]], keeper?.choice === "holdover" ? "holdover" : "") + "</select></td>" +
          `<td><select class="yearpick" id="by-${key}" data-set="keepTeam" data-key="${esc(key)}" data-from="${t.id}" ` +
          `aria-label="Team with the ${keeper?.choice === "holdover" ? "holdover" : "topper"} for ${esc(p.name)}"${off}>${teamOptions(holder)}</select></td></tr>`;
      });
    if (!rows.length) return `<p class="sub">No contracts end after ${ctx.season - 1}.</p>`;
    return '<div class="scroll"><table><thead><tr><th>Player</th><th class="extra">Was on</th><th class="num extra">Salary</th><th>Choice</th><th>Topper or holdover team</th></tr></thead>' +
      `<tbody>${rows.join("")}</tbody></table></div>`;
  }

  function rookieForm() {
    const list = players().map((p) => `<option value="${esc(p.name)}">${esc(p.pos)} ${esc(p.nfl)}</option>`).join("");
    const added = Object.entries(a.keepers).filter(([, k]) => k.rookie && k.choice === "holdover").map(([key, k]) =>
      `<li><span><b>${esc(k.name)}</b> ${esc(k.pos)} · pick ${k.pick} · ${esc(name(k.team))} · ` +
      `held over for ${money(k.price)}</span>` +
      (locked(key) || !mine(k.team) ? "" : button("rookie-remove", "Remove", `data-key="${esc(key)}"`)) + "</li>").join("");
    return `<div class="form auction-form"><label class="field">Rookie<input type="text" id="rookie-name" data-rookie="name" list="player-names" value="${esc(rookie.name)}" autocomplete="off"></label>` +
      `<datalist id="player-names">${list}</datalist>` +
      `<label class="field">Position<select id="rookie-pos" data-rookie="pos">${options(POSITIONS.map((p) => [p, p]), rookie.pos)}</select></label>` +
      `<label class="field">Draft pick (1–${A.ROOKIE_PICKS})<input type="number" id="rookie-pick" data-rookie="pick" min="1" max="${A.ROOKIE_PICKS}" value="${esc(rookie.pick)}"></label>` +
      `<label class="field">Team<select id="rookie-team" disabled>${options([[ctx.signedIn(), name(ctx.signedIn())]])}</select></label>` +
      `${button("rookie-add", "Hold over rookie")}</div>${added ? `<ul class="picked">${added}</ul>` : ""}`;
  }

  function addRookie() {
    const typed = rookie.name.trim();
    const pick = Number(rookie.pick);
    if (!typed) return "Type the rookie's name.";
    if (!Number.isInteger(pick) || pick < 1 || pick > A.ROOKIE_PICKS) return `The draft pick is a number from 1 to ${A.ROOKIE_PICKS}.`;
    const matches = players().filter((p) => searchable(p.name) === searchable(typed));
    const found = matches.find((p) => p.pos === rookie.pos) || matches[0] || { name: typed, pos: rookie.pos, nfl: "", sleeper: "" };
    const key = A.keyOf(found);
    const held = A.findContract(world(), key);
    if (held) return `${found.name} is already under contract with ${name(held.team)}.`;
    if (a.keepers[key] || a.sales.some((s) => s.key === key)) return `${found.name} is already listed.`;
    a.keepers[key] = {
      ...found, rookie: true, pick, team: ctx.signedIn(), choice: "holdover", price: A.rookiePrice(found.pos, pick),
    };
    rookie = { ...rookie, name: "", pick: "" };
    return "";
  }

  function openedList() {
    const w = world();
    const all = a.opened.map((key) => A.findContract(w, key)).filter(Boolean)
      .map((c) => `<li><span><b>${esc(c.player.name)}</b> ${esc(c.player.pos)} · ${esc(name(c.team))} · ${money(c.player.salary)}</span></li>`).join("");
    const checks = openTeam ? A.contracted(w, openTeam).sort((x, y) => y.salary - x.salary).map((p) => {
      const key = A.keyOf(p);
      const locked = a.sales.some((s) => s.key === key) || a.block?.key === key ? " disabled" : "";
      return `<label class="check"><input type="checkbox" id="open-${key}" data-set="open" data-key="${esc(key)}"${a.opened.includes(key) ? " checked" : ""}${locked}>` +
        ` <span>${esc(p.name)}</span><small>${esc(p.pos)} · ${money(p.salary)} through ${p.through}</small></label>`;
    }).join("") || '<p class="sub">No contracts.</p>' : "";
    return `<label class="field">Team<select id="open-team" data-set="openTeam">${teamOptions(openTeam, "Choose a team")}</select></label>` +
      `<div class="picker-list">${checks}</div>${all ? `<h3>Opened to bidding</h3><ul class="picked">${all}</ul>` : ""}`;
  }

  // Everything to settle before bidding, folded away at the bottom of the Auction subtab.
  function setupPanel() {
    const s = a.settings;
    const started = a.sales.length > 0;
    const order = a.order.map((id) => `<li>${esc(name(id))}</li>`).join("");
    return `<details class="setup"${setupOpen ? " open" : ""}><summary>Auction setup</summary>` +
      '<section class="card"><h2>Settings</h2><div class="form auction-form">' +
      `<label class="field">Active roster spots<input type="number" id="spots" data-set="spots" min="1" max="40" value="${s.spots}"></label>` +
      `<label class="field">Empty spots<select id="fill" data-set="fill">${options([["false", "Can stay empty"], ["true", "Keep $1 for each one"]], String(s.fill))}</select></label>` +
      `<label class="field">Owner winning back an opened player pays<select id="buyback" data-set="buyBackExtra">${options([[0, "The winning bid"], [1, "The winning bid + $1"]], s.buyBackExtra)}</select></label>` +
      `<label class="field">Bid clock (seconds)<input type="number" id="clock" data-set="clock" min="5" max="600" value="${s.clock}"></label>` +
      '</div><p class="note">The bid clock restarts with every bid. It only shows the time: nothing sells until you press Sold.</p></section>' +
      `<section class="card"><h2>Auction money for ${ctx.season}</h2>${budgetTable()}<p class="note">Cap, minus contracts that run into ${ctx.season}, cut charges and holdovers. ` +
      "Teams over the cap must get under (Moves page) before they can bid.</p></section>" +
      `<section class="card"><h2>Coming off contract</h2><p class="note">Declare holdovers before the auction. Everyone else goes to auction with a topper: ` +
      `the team shown can take him for $1 more than the winning bid. Change that team only if the topper or holdover was traded. ` +
      `Only a team can choose its own: you are choosing as <b>${esc(name(ctx.signedIn()))}</b> (change it with “Your team” on My Team).</p>${expiringTable()}</section>` +
      `<div class="grid"><section class="card"><h2>Rookie holdovers</h2><p class="note">Rookies get no topper. One who is not held over is auctioned with everyone else.</p>${rookieForm()}</section>` +
      `<section class="card"><h2>Open a contracted player</h2><p class="note">A bid of at least $1 over the salary lets the owner win him back or let him go.</p>${openedList()}</section></div>` +
      `<section class="card"><h2>Nomination order</h2><ol class="order">${order}</ol>${button("shuffle", "Randomize order", started ? "disabled" : "")}</section>` +
      '<div class="auction-actions">' +
      (confirming ? `<span>Erase every result and declaration? A backup is kept.</span>${button("clear-yes", "Yes, erase it")}${button("clear-no", "Keep it")}`
        : button("clear", "Clear the auction")) + "</div></details>";
  }

  const locked = (key) => a.sales.some((s) => s.key === key) || a.block?.key === key || (served() && Boolean(net.open));
  const mine = (teamId) => ctx.canManage(teamId);
  const notYours = (teamId) => `Only ${name(teamId)} can choose that.`;

  // For a player coming off contract with "from": a holdover, a topper held by another team, or (blank)
  // the auction with the topper staying with "from".
  function setKeeper(key, from, choice, team) {
    if (locked(key)) return "That player is already part of the live auction.";
    // A declaration belongs to the team using it, or else to the team the player is coming off.
    const owner = a.keepers[key]?.team || from;
    if (!mine(owner)) return notYours(owner);
    if (!choice) { delete a.keepers[key]; return ""; }
    const player = A.expiring(world(), from).find((p) => A.keyOf(p) === key);
    if (!player) return "That contract is not ending.";
    a.keepers[key] = {
      name: player.name, pos: player.pos, nfl: player.nfl || "", sleeper: player.sleeper || "", team,
      choice, price: choice === "holdover" ? A.holdoverPrice(player.pos, player.salary) : 0,
    };
    return "";
  }

  // The player list, plus anyone with a contract or declaration whom it lacks. Best known first.
  function everyone() {
    const w = world();
    const known = new Map(players().map((p) => [A.keyOf(p), p]));
    for (const id of Object.keys(w.state.teams)) {
      for (const p of w.state.teams[id].players) if (!known.has(A.keyOf(p))) known.set(A.keyOf(p), p);
    }
    for (const [key, k] of Object.entries(a.keepers)) if (!known.has(key)) known.set(key, k);
    return [...known.values()];
  }

  /* ---------- the online setup ---------- */

  // The league's money and contracts, which the database needs to check every bid.
  function leagueData() {
    const w = world();
    const data = { base: {}, contracts: {}, expiring: {}, oneYear: {} };
    const about = (p) => ({ name: p.name, pos: p.pos, nfl: p.nfl || "", sleeper: p.sleeper || "" });
    for (const id of Object.keys(w.state.teams).sort()) {
      const empty = A.summary(w, A.fresh(w), id); // cap, cut charges and contracts, before any holdover
      data.base[id] = { money: empty.left, players: empty.players, tokens: ctx.tokens(id) };
      for (const p of A.contracted(w, id)) data.contracts[A.keyOf(p)] = { team: id, salary: p.salary };
      for (const p of A.expiring(w, id)) data.expiring[A.keyOf(p)] = { team: id, price: A.holdoverPrice(p.pos, p.salary), ...about(p) };
      for (const p of ctx.oneYearPlayers(id)) {
        data.oneYear[A.keyOf(p)] = { team: id, price: A.bukPrice(p.pos, p.salary), salary: p.salary, ...about(p) };
      }
    }
    return data;
  }

  // A short fingerprint of that data, to notice when a trade or cut means it should be saved again.
  const stampOf = (data) => [...JSON.stringify(data)].reduce((hash, c) => (Math.imul(hash, 31) + c.charCodeAt(0)) | 0, 7);

  const setup = () => typed || { order: [...a.order], settings: { ...a.settings } };
  function editSetup(change) {
    const next = setup();
    typed = next;
    const error = change(next);
    message = error || "";
    draw();
  }

  async function saveSetup() {
    const { order, settings } = setup();
    const data = leagueData();
    if (await act("auction_save", { p_order: order, p_settings: { ...settings, stamp: stampOf(data) }, p_data: data })) {
      typed = null;
      draw();
    }
  }

  // The commissioner sets the auction up here, and each owner opens contracted players to bidding.
  function onlineSetup() {
    const admin = ctx.isAdmin();
    const own = ctx.signedIn();
    if (!admin && !own) return "";
    let commissioner = "";
    if (admin) {
      const { order, settings: s } = setup();
      const stale = net.setup && !typed && net.settings.stamp !== stampOf(leagueData());
      const state = !net.setup ? "Not saved yet. The auction cannot open until you save it."
        : typed ? "You have changes that are not saved."
          : stale ? "Rosters, trades, cuts or BUK players have changed since you saved. Save it again."
            : "Saved. The auction opens by itself at the start time.";
      commissioner = '<section class="card"><h2>Settings</h2><div class="form auction-form">' +
        `<label class="field">Active roster spots<input type="number" id="spots" data-set="spots" min="1" max="40" value="${s.spots}"></label>` +
        `<label class="field">Empty spots<select id="fill" data-set="fill">${options([["false", "Can stay empty"], ["true", "Keep $1 for each one"]], String(s.fill))}</select></label>` +
        `<label class="field">Owner winning back an opened player pays<select id="buyback" data-set="buyBackExtra">${options([[0, "The winning bid"], [1, "The winning bid + $1"]], s.buyBackExtra)}</select></label>` +
        `<label class="field">Bid clock (seconds)<input type="number" id="clock" data-set="clock" min="5" max="600" value="${s.clock}"></label>` +
        '</div><p class="note">The bid clock restarts with every bid. When it runs out the highest bidder wins; a team with a topper then has 30 seconds to answer.</p></section>' +
        `<section class="card"><h2>Nomination order</h2><ol class="order">${order.map((id) => `<li>${esc(name(id))}</li>`).join("")}</ol>` +
        `${button("shuffle", "Randomize order")}</section>` +
        `<section class="card"><h2>Auction money for ${ctx.season}</h2>${budgetTable()}</section>` +
        `<section class="card"><p class="note">${state}</p><div class="auction-actions">${button("save-setup", "Save auction setup", `class="primary"${busy ? " disabled" : ""}`)}` +
        (!net.open ? "" : confirming ? `<span>Erase every sale? The auction starts again from the saved start time, so change that first.</span>${button("clear-yes", "Yes, erase it")}${button("clear-no", "Keep it")}`
          : button("clear", "Clear the auction")) + "</div></section>";
    }
    const team = admin ? openTeam || own : own;
    const checks = team ? A.contracted(world(), team).sort((x, y) => y.salary - x.salary).map((p) => {
      const key = A.keyOf(p);
      const off = !net.setup || a.sales.some((s) => s.key === key) || a.block?.key === key ? " disabled" : "";
      return `<label class="check"><input type="checkbox" id="open-${key}" data-set="open" data-key="${esc(key)}"${a.opened.includes(key) ? " checked" : ""}${off}>` +
        ` <span>${esc(p.name)}</span><small>${esc(p.pos)} · ${money(p.salary)} through ${p.through}</small></label>`;
    }).join("") || '<p class="sub">No contracts.</p>' : "";
    const opened = '<section class="card"><h2>Open a contracted player</h2><p class="note">Tick a player to let others bid at least $1 over the salary. ' +
      `The owner then wins the player back or lets the player go.${net.setup ? "" : " This opens once the commissioner has saved the setup."}</p>` +
      (admin ? `<label class="field">Team<select id="open-team" data-set="openTeam">${teamOptions(team, "Choose a team")}</select></label>` : "") +
      `<div class="picker-list">${checks}</div></section>`;
    return `<details class="setup"${setupOpen ? " open" : ""}><summary>${admin ? "Auction setup" : "Open your contracted players"}</summary>` +
      `${commissioner}${opened}</details>`;
  }

  // Said above the online auction: when it opens, and what is holding it up.
  function onlineNotices() {
    const own = ctx.signedIn();
    const note = (text) => `<p class="notice">${text}</p>`;
    let text = "";
    if (!net.setup) text = `The auction has not been set up yet.${ctx.isAdmin() ? " Save it under Auction setup at the bottom of the Live Auction tab." : ""}`;
    else if (!net.open) text = net.starts ? "Bidding opens by itself at the start time." : "Bidding opens once a start time is set.";
    else if (net.paused) text = "The auction is paused.";
    else if (timeoutOn()) {
      const end = ctx.canManage(net.timeoutTeam) ? ` ${button("timeout-end", "End timeout")}` : "";
      text = `${esc(name(net.timeoutTeam))} timeout: <b data-ends="${net.timeoutUntil - net.skew}"></b>${end}`;
    } else if (!own) text = "Sign in to bid.";
    if (!net.open && own) text += " Holdovers and BUK Tokens can be changed on your team’s Finances tab until the auction starts.";
    return ctx.starts() + (text ? note(text) : "") +
      (loadProblem && window.ACCOUNT.member() ? `<p class="notice bad" role="alert">${esc(loadProblem)}</p>` : "");
  }

  /* ---------- auction pool ---------- */

  // Everyone who can still be put up for bids: no contract, not held over and not yet won.
  function available() {
    const w = world();
    return everyone().map((p) => ({ p, found: A.status(w, a, A.keyOf(p)) })).filter(({ found }) => found.open);
  }

  function poolList() {
    const q = searchable(poolQuery.trim());
    // Ranked by this season's fantasy points. Players without any come after, unsigned ones last.
    const rankings = ctx.rankings();
    const score = ({ p }) => rankings[p.sleeper]?.[0] || 0;
    const unsigned = ({ p }) => !p.nfl || p.nfl === "FA";
    const ordered = available().filter(({ p }) => p.pos === position)
      .sort((x, y) => score(y) - score(x) || unsigned(x) - unsigned(y))
      .map((item, i) => ({ ...item, rank: score(item) ? i + 1 : 0 }));
    // Searching keeps each player's rank.
    const list = ordered.filter(({ p }) => searchable(p.name).includes(q));
    const items = list.slice(0, poolShown).map(({ p, found, rank }) => {
      const [total, average] = rankings[p.sleeper] || [];
      const scored = total ? `<span class="pts"><b>${total.toFixed(1)}</b> Pts<i>|</i><b>${average.toFixed(1)}</b> Avg</span>` : "";
      return `<li><button type="button" class="playerlink" data-player="${esc(p.name)}" data-sleeper="${esc(p.sleeper || "")}">` +
        `<b class="rank">${rank || "–"}</b>${face(p)}` +
        `<span><span class="pname">${esc(p.name)}</span><small>${esc(p.nfl || "FA")} • ${esc(p.pos)}</small>${scored}` +
        `${found.text ? `<em>${esc(found.text)}</em>` : ""}</span></button></li>`;
    }).join("");
    if (!items) return `<p class="sub">No free ${position} matches.</p>`;
    const more = list.length > poolShown ? button("more", `Show more (${list.length - poolShown} left)`) : "";
    return `<ul class="poolgrid">${items}</ul>${more}`;
  }

  function poolView() {
    const free = available();
    const tabs = POSITIONS.map((pos) => button("pos", `<b>${pos}</b><small>${free.filter(({ p }) => p.pos === pos).length} Players</small>`,
      `data-pos="${pos}" aria-pressed="${pos === position}"`)).join("");
    return `<div class="poolview"><div class="toggle positions">${tabs}</div><section class="card"><div class="poolcardhead">` +
      `<span class="poolball">${FOOTBALL}</span><div><h2>Free ${position}s</h2>` +
      `<p class="note">Players with no ${ctx.season} contract who have not been held over or won. Ranked by ${ctx.season - 1} fantasy points so far, left to right and then down.</p></div>` +
      `<label class="poolfind">${FIND}<input type="search" id="pool-search" value="${esc(poolQuery)}" placeholder="Search players..." aria-label="Search players" autocomplete="off"></label></div>` +
      `<div id="pool">${poolList()}</div></section></div>`;
  }

  const fact = (icon, value, label) => `<li>${icon}<div><b>${value}</b><span>${label}</span></div></li>`;

  // The heading over the Auction Pool; the subtabs sit where the Auction subtab has them.
  function heading(tabs) {
    const facts = `<ul class="leaguefacts">${fact(PEOPLE2, teams().length, "Teams")}` +
      `${fact(COINS, money(ctx.state().cap), "Budget")}${fact(PEOPLE, "PPR", "Scoring")}</ul>`;
    return `<div class="livehead poolhead"><div><p class="eyebrow">League</p><h1>Auction</h1>` +
      `<p class="sub">${ctx.season} Season<span>${teams().length} Teams</span><span>${money(ctx.state().cap)} Budget</span><span>PPR</span></p></div>${facts}${tabs}</div>`;
  }

  // A drafted rookie is held over at the price for the pick, or goes to the auction (a blank choice).
  function setRookie(teamId, player, choice) {
    const key = A.keyOf(player);
    if (locked(key)) return "That player is already part of the live auction.";
    if (!mine(teamId)) return notYours(teamId);
    if (!choice) { delete a.keepers[key]; return ""; }
    const { name: playerName, pos, nfl, sleeper, pick } = player;
    a.keepers[key] = { name: playerName, pos, nfl, sleeper, pick, rookie: true, team: teamId, choice: "holdover", price: A.rookiePrice(pos, pick) };
    return "";
  }

  // A BUK Token on a player on a 1-year deal: use is "holdover", "topper", or "" to take the token back.
  function setBuk(teamId, player, use, tokens) {
    const key = A.keyOf(player);
    if (locked(key)) return "That player is already part of the live auction.";
    if (!mine(teamId)) return notYours(teamId);
    if (!use) { if (a.keepers[key]?.buk) delete a.keepers[key]; return ""; }
    const w = world();
    if (A.findContract(w, key) || A.findContract(w, key, A.expiring)) return `${player.name} is under contract.`;
    const used = Object.entries(a.keepers).filter(([other, k]) => k.buk && k.team === teamId && other !== key).length;
    if (used >= tokens) return `${name(teamId)} has no BUK Token left.`;
    const { name: playerName, pos, nfl, sleeper, salary } = player;
    a.keepers[key] = {
      name: playerName, pos, nfl, sleeper, salary, team: teamId, choice: use, buk: true,
      price: use === "holdover" ? A.bukPrice(pos, salary) : 0,
    };
    return "";
  }

  /* ---------- live auction ---------- */

  function lookup(key) {
    const w = world();
    return players().find((p) => A.keyOf(p) === key) || A.findContract(w, key)?.player ||
      A.findContract(w, key, A.expiring)?.player || a.keepers[key];
  }

  // Time left in a timeout, shown wherever the team is listed.
  function clock(ends) {
    const seconds = Math.max(0, Math.ceil((ends - Date.now()) / 1000));
    return seconds ? `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")} left` : "Used";
  }

  /* ---------- results ---------- */

  function rosterRows(teamId) {
    const stays = a.sales.filter((s) => s.how === "stays" && s.team === teamId);
    const held = A.holdovers(world(), a, teamId).map((k) => ({ ...k, how: k.buk ? "buk" : "holdover" }));
    return [...held, ...A.wins(a, teamId), ...stays];
  }

  // A player who keeps his old contract keeps its last year; others are one year unless given three.
  function through(row) {
    if (row.how === "stays") return A.findContract(world(), row.key)?.player.through || ctx.season;
    return a.long[row.key] ? ctx.season + 2 : ctx.season;
  }

  // A team's results, dearest first, and the players it already had under contract.
  function resultRows(teamId) {
    return rosterRows(teamId).sort((x, y) => y.price - x.price || x.name.localeCompare(y.name));
  }
  function contractRows(teamId) {
    const inResults = new Set(rosterRows(teamId).map((r) => r.key));
    return A.kept(world(), a, teamId).map((p) => ({ ...p, key: A.keyOf(p), price: p.salary, how: "contract" }))
      .filter((r) => !inResults.has(r.key)).sort((x, y) => y.price - x.price || x.name.localeCompare(y.name));
  }

  const resultPlayer = (r, extra = "") => `<button type="button" class="rplayer" data-player="${esc(r.name)}" data-sleeper="${esc(r.sleeper || "")}">` +
    `${face(r)}<span><b>${esc(r.name)}</b>${extra}</span></button>`;
  const teamDot = (t) => `<i class="rdot" style="--tone: var(--${esc(t.division)})" aria-hidden="true"></i>`;

  // A kept contract shows its last year; a player won or held over can be ticked for three years.
  function contractCell(r) {
    if (r.how === "contract") return `Through ${r.through}`;
    if (r.how === "stays") return `Through ${through(r)}`;
    // Online a team ticks its own players.
    const off = served() && !(net.open && ctx.canManage(r.team)) ? " disabled" : "";
    return `<label class="three"><input type="checkbox" id="long-${r.key}" data-set="long" data-key="${esc(r.key)}"${a.long[r.key] ? " checked" : ""}${off}> 3-year</label>`;
  }

  function teamCard(t, q) {
    const s = A.summary(world(), a, t.id);
    const won = resultRows(t.id);
    const had = contractRows(t.id);
    // A search for a player shows just the matches; a search for the team leaves its card as it was.
    const byPlayer = q && !searchable(t.name).includes(q);
    const found = byPlayer ? [...won, ...had].filter((r) => searchable(r.name).includes(q)) : null;
    if (found && !found.length) return "";
    const open = !found && openCards.has(t.id);
    const row = (r) => `<tr><td>${resultPlayer(r, open || found ? `<small>${r.how === "contract" ? "Under contract" : HOW[r.how]}</small>` : "")}</td>` +
      `<td class="rpos">${ctx.position(r.pos)}</td><td class="rprice">${money(r.price)}</td>${open ? `<td class="rdeal">${contractCell(r)}</td>` : ""}</tr>`;
    const group = (label) => `<tr class="rgroup"><th colspan="4">${label}</th></tr>`;
    const shownRows = found || (open ? won : won.slice(0, CARD_ROWS));
    let body = shownRows.map(row).join("") || `<tr class="rnone"><td colspan="${open ? 4 : 3}">No auction players yet.</td></tr>`;
    if (open && had.length) body += group(`Already under contract (${had.length})`) + had.map(row).join("");
    const more = !found && !open && won.length > CARD_ROWS ? `<p class="rmore">+ ${won.length - CARD_ROWS} more player${won.length - CARD_ROWS === 1 ? "" : "s"}</p>` : "";
    const full = !found && (won.length || had.length)
      ? button("results-open", open ? "Show Less <span aria-hidden=\"true\">↑</span>" : "View Full Roster <span aria-hidden=\"true\">→</span>",
        `class="rfull" id="full-${t.id}" data-team="${t.id}" aria-expanded="${open}"`) : "";
    return `<section class="rcard${open ? " open" : ""}"><header><h2>${teamDot(t)}<a href="#teams/${t.id}">${esc(t.name)}</a></h2>` +
      `<p class="rmoney${s.left <= 0 ? " out" : ""}"><b>${money(s.spent + s.held)} Spent</b><span>${s.left < 0 ? `${money(-s.left)} Over` : `${money(s.left)} Left`}</span></p></header>` +
      `<table><thead><tr><th>Player</th><th class="rpos">Pos</th><th class="rprice">Price</th>${open ? '<th class="rdeal">Contract</th>' : ""}</tr></thead><tbody>${body}</tbody></table>` +
      `${more}<div class="rfoot"><span>${s.players} / ${a.settings.spots} Roster Spots</span>${full}</div></section>`;
  }

  function resultsList() {
    const q = searchable(resultsQuery.trim());
    if (resultsBy === "teams") {
      const cards = teams().map((t) => teamCard(t, q)).join("");
      return cards ? `<div class="rgrid">${cards}</div>` : '<p class="rempty">No player or team matches.</p>';
    }
    const all = teams().flatMap((t) => rosterRows(t.id).map((r) => ({ t, r })));
    if (!all.length) return '<p class="rempty">No players have been won yet. They appear here as the auction runs.</p>';
    const rows = all.filter(({ t, r }) => searchable(r.name).includes(q) || searchable(t.name).includes(q))
      .sort((x, y) => y.r.price - x.r.price || x.r.name.localeCompare(y.r.name))
      .map(({ t, r }) => `<tr><td>${resultPlayer(r, `<small class="rsmall">${esc(t.name)} · ${esc(r.pos)}</small>`)}</td><td class="rpos">${ctx.position(r.pos)}</td>` +
        `<td class="rclub"><span class="rteam">${teamDot(t)}<a href="#teams/${t.id}">${esc(t.name)}</a></span></td><td class="rhow">${HOW[r.how]}</td>` +
        `<td class="rprice">${money(r.price)}</td><td class="rdeal">${contractCell(r)}</td></tr>`).join("");
    if (!rows) return '<p class="rempty">No player or team matches.</p>';
    return '<section class="rcard rall"><table><thead><tr><th>Player</th><th class="rpos">Pos</th><th class="rclub">Team</th><th class="rhow">How</th>' +
      `<th class="rprice">Price</th><th class="rdeal">Contract</th></tr></thead><tbody>${rows}</tbody></table></section>`;
  }

  function resultsView(tabs, notices) {
    const count = teams().reduce((n, t) => n + rosterRows(t.id).length, 0);
    const by = [["teams", "Teams"], ["all", "All Players"]].map(([key, label]) =>
      button("results-by", label, `id="by-${key}" data-by="${key}" aria-pressed="${resultsBy === key}"`)).join("");
    return '<div class="aresults"><div class="rhead"><div class="rtitle"><p class="eyebrow">League</p><h1>Auction Draft Results</h1>' +
      `<p class="sub">Complete results from the ${ctx.season} auction draft.</p></div>` +
      `<ul class="leaguefacts rfacts">${fact(GAVEL, teams().length, "Teams")}${fact(COINS, money(ctx.state().cap), "Budget")}` +
      `${fact(PEOPLE, count, "Players")}${fact(PAPER, ctx.season, "Season")}</ul>${tabs}</div>` +
      `<div class="rbar">${button("download", `${SAVE}Download Results (Spreadsheet)`, 'class="rdownload"')}</div>${notices}` +
      `<div class="rview"><span>View By:</span><div class="rtoggle">${by}</div><label class="rsearch">${FIND}` +
      `<input type="search" id="results-search" value="${esc(resultsQuery)}" placeholder="Search players or teams..." aria-label="Search players or teams" autocomplete="off"></label></div>` +
      `<div id="results-list">${resultsList()}</div>` +
      `<p class="rnote">Between the auction and the roster cut-down, open a team’s full roster and tick the players who get a 3-year contract (through ${ctx.season + 2}). ` +
      "The rest are one-year players. Money left over becomes each team’s free agent budget (FAB). " +
      "These results are saved here and do not change team contracts yet.</p></div>";
  }

  function download() {
    const cell = (v) => `"${String(v).replace(/"/g, '""')}"`;
    const rows = [["Team", "Player", "Position", "Price", "How", "Contract through"], ...teams().flatMap((t) =>
      rosterRows(t.id).map((r) => [t.name, r.name, r.pos, r.price, HOW[r.how], through(r)]))];
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([rows.map((r) => r.map(cell).join(",")).join("\n")], { type: "text/csv" }));
    link.download = `MPFFL ${ctx.season} auction.csv`;
    link.click();
    URL.revokeObjectURL(link.href);
  }

  /* ---------- page ---------- */

  function draw() {
    if (ctx.host.hidden) return;
    const focused = ctx.host.contains(document.activeElement) ? document.activeElement.id : "";
    const ready = a && (online() || !loadProblem);
    const showLive = Boolean(ready) && tab === "live";
    document.body.classList.toggle("auctionwide", Boolean(ready));
    let body = loadProblem && !online() ? `<section class="card"><p>${esc(loadProblem)}</p></section>` : '<p class="sub">Loading the auction…</p>';
    let tabs = "";
    let notices = "";
    if (ready) {
      tabs = `<div class="toggle subtabs">${TABS.map(([key, label]) => button("go", `${TAB_ICONS[key]}<span>${label}</span>`, `data-to="${key}" aria-pressed="${tab === key}"`)).join("")}</div>`;
      const looking = !viewOnly() ? "" : `${ctx.starts()}<p class="notice">View only for now. Bidding opens here when the live auction is ready. ` +
        "Make holdover and BUK Token choices on your team’s Finances tab.</p>" +
        (loadProblem && window.ACCOUNT.member() ? `<p class="notice bad" role="alert">${esc(loadProblem)}</p>` : "");
      notices = looking + (served() ? onlineNotices() : "") + (saveProblem ? `<p class="notice bad" role="alert">${esc(saveProblem)} ${button("retry", "Save again")}</p>` : "") +
        (message ? `<p class="notice bad" role="status">${esc(message)}</p>` : "");
      if (!showLive) body = tab === "results" ? resultsView(tabs, notices) : notices + poolView();
    }
    // The Auction subtab has its own heading; its setup stays folded at the bottom.
    const top = !ready ? `<h1>Auction</h1><p class="sub">${ctx.season} season${online() ? "" : ", run from this screen"}.</p>`
      : tab === "results" ? "" : heading(tabs); // Results brings its own heading
    // The setup is only drawn with the live auction, once there is an auction to draw it from.
    const settings = () => (viewOnly() ? "" : served() ? onlineSetup() : setupPanel());
    ctx.host.innerHTML = showLive ? live.view(tabs, notices, ctx.state().cap) + settings() : top + body;
    lock();
    timing = timeoutOn();
    for (const el of ctx.host.querySelectorAll("[data-ends]")) el.textContent = clock(Number(el.dataset.ends));
    const back = focused ? document.getElementById(focused) : null;
    back?.focus({ preventScroll: true });
    if (back?.type === "search") back.setSelectionRange(back.value.length, back.value.length);
  }

  // After a nomination or a bid: suggest the next bid and restart the bid clock.
  const nextAmount = (error) => {
    if (!error && a.block) {
      amount = A.floor(a.block);
      a.block.until = Date.now() + a.settings.clock * 1000;
    }
    return error;
  };

  const ACTIONS = {
    go: (d) => {
      tab = d.to;
      confirming = false;
      try { localStorage.setItem(TAB_KEY, tab); } catch { /* the subtab lasts until reload */ }
      draw();
    },
    pos: (d) => { position = d.pos; poolShown = POOL_STEP; draw(); },
    more: () => { poolShown += POOL_STEP; draw(); },
    "results-by": (d) => { resultsBy = d.by; draw(); },
    "results-open": (d) => { if (!openCards.delete(d.team)) openCards.add(d.team); draw(); },
    retry: () => { save(); },
    shuffle: () => change(() => {
      for (let i = a.order.length - 1; i > 0; i--) {
        const j = crypto.getRandomValues(new Uint32Array(1))[0] % (i + 1);
        [a.order[i], a.order[j]] = [a.order[j], a.order[i]];
      }
      a.turn = 0;
    }),
    clear: () => { confirming = true; draw(); },
    "clear-no": () => { confirming = false; draw(); },
    "clear-yes": () => change(() => { a = A.fresh(world()); confirming = false; live.found(); }),
    "rookie-add": () => change(addRookie),
    "rookie-remove": (d) => change(() => {
      const { team: owner } = a.keepers[d.key];
      if (!mine(owner)) return notYours(owner);
      delete a.keepers[d.key];
      return "";
    }),
    nominate: (d) => change(() => {
      const error = A.nominate(world(), a, lookup(d.key));
      if (!error) { live.found(); window.scrollTo({ top: 0, behavior: "smooth" }); }
      return nextAmount(error);
    }),
    add: (d) => change(() => {
      const error = A.nominate(world(), a, { name: live.searched().trim(), pos: d.pos, nfl: "", sleeper: "" });
      if (!error) live.found();
      return nextAmount(error);
    }),
    skip: () => change(() => { a.turn += 1; }),
    step: (d) => { amount = (a.block.bid || A.floor(a.block) - 1) + Number(d.n); message = ""; draw(); },
    bid: () => change(() => nextAmount(A.bid(world(), a, live.bidding(), amount))),
    sold: () => change(() => A.hammer(a)),
    take: () => change(() => A.decide(world(), a, true)),
    leave: () => change(() => A.decide(world(), a, false)),
    cancel: () => change(() => { a.block = null; }),
    undo: () => change(() => A.undo(a)),
    "timeout-back": (d) => change(() => { delete a.timeouts[d.team]; }),
    download,
  };

  const SETTERS = {
    spots: (el) => { const n = Number(el.value); if (!Number.isInteger(n) || n < 1) return "Roster spots must be a whole number."; a.settings.spots = n; return ""; },
    fill: (el) => { a.settings.fill = el.value === "true"; },
    buyBackExtra: (el) => { a.settings.buyBackExtra = Number(el.value); },
    keep: (el) => {
      const { key, from } = el.dataset;
      return setKeeper(key, from, el.value, a.keepers[key]?.team || from);
    },
    // Hands a topper or holdover to another team, for one that was traded.
    keepTeam: (el) => {
      const { key, from } = el.dataset;
      const keeper = a.keepers[key];
      if (keeper?.choice === "holdover") {
        if (!mine(keeper.team)) return notYours(keeper.team);
        keeper.team = el.value;
        return "";
      }
      // A topper left with the player's previous team needs no entry.
      return setKeeper(key, from, el.value === from ? "" : "topper", el.value);
    },
    open: (el) => { a.opened = a.opened.filter((k) => k !== el.dataset.key); if (el.checked) a.opened.push(el.dataset.key); },
    long: (el) => { if (el.checked) a.long[el.dataset.key] = true; else delete a.long[el.dataset.key]; },
    timeout: (el) => { if (el.value) a.timeouts[el.value] = Date.now() + TIMEOUT_MS; },
    clock: (el) => {
      const n = Number(el.value);
      if (!Number.isInteger(n) || n < 5 || n > 600) return "The bid clock is 5 to 600 seconds.";
      a.settings.clock = n;
      return "";
    },
  };

  // What the buttons do online, where the database makes every change.
  const ONLINE_ACTIONS = {
    nominate: (d) => {
      const { name: playerName, pos, nfl, sleeper } = lookup(d.key);
      nominateOnline({ key: d.key, name: playerName, pos, nfl: nfl || "", sleeper: sleeper || "" });
    },
    add: (d) => {
      const player = { name: live.searched().trim(), pos: d.pos, nfl: "", sleeper: "" };
      if (player.name) nominateOnline({ key: A.keyOf(player), ...player });
    },
    bid: () => act("auction_bid", { p_key: a.block.key, p_team: live.bidding(), p_amount: amount }),
    take: () => act("auction_decide", { p_key: a.block.key, p_take: true }),
    leave: () => act("auction_decide", { p_key: a.block.key, p_take: false }),
    timeout: () => act("auction_timeout", { p_team: live.bidding() }), // your own team, unless Admin chose another
    topper: () => {
      const { key, team } = live.topping();
      if (team) act("auction_topper", { p_key: key, p_team: team });
    },
    "timeout-end": () => act("auction_timeout_end"),
    pause: () => act("auction_pause", { p_paused: true }),
    resume: () => act("auction_pause", { p_paused: false }),
    cancel: () => act("auction_cancel"),
    skip: () => act("auction_skip"),
    undo: () => act("auction_undo"),
    shuffle: () => editSetup((next) => {
      for (let i = next.order.length - 1; i > 0; i--) {
        const j = crypto.getRandomValues(new Uint32Array(1))[0] % (i + 1);
        [next.order[i], next.order[j]] = [next.order[j], next.order[i]];
      }
    }),
    "save-setup": () => saveSetup(),
    clear: () => { confirming = true; draw(); },
    "clear-no": () => { confirming = false; draw(); },
    "clear-yes": () => { confirming = false; act("auction_clear"); },
  };
  const ADMIN_ONLY = ["pause", "resume", "cancel", "skip", "undo", "topper", "shuffle", "save-setup", "clear", "clear-no", "clear-yes"];

  async function nominateOnline(player) {
    if (await act("auction_nominate", { p_player: player })) {
      live.found();
      draw();
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  }

  function changeOnline(el) {
    const what = el.dataset.set;
    if (what === "open") act("auction_open_player", { p_key: el.dataset.key, p_open: el.checked });
    else if (what === "long") act("auction_set_long", { p_key: el.dataset.key, p_long: el.checked });
    else if (ctx.isAdmin() && ["spots", "fill", "buyBackExtra", "clock"].includes(what)) {
      editSetup((next) => {
        const number = Number(el.value);
        if (what === "fill") next.settings.fill = el.value === "true";
        else if (what === "spots" && !(Number.isInteger(number) && number >= 1 && number <= 40)) return "Roster spots are 1 to 40.";
        else if (what === "clock" && !(Number.isInteger(number) && number >= 5 && number <= 600)) return "The bid clock is 5 to 600 seconds.";
        else next.settings[what] = number;
        return "";
      });
    }
  }

  function attach(context) {
    ctx = context;
    live = window.AUCTION_LIVE.create({
      A, esc, money, usd, button, name, teams, world, everyone, available, draw,
      ctx: () => ctx, auction: () => a, amount: () => amount, viewOnly,
      // Online: what this person may do right now.
      online: () => (served() ? {
        admin: ctx.isAdmin(), team: ctx.signedIn(), open: Boolean(net.setup && net.open), paused: Boolean(net.paused),
        timeout: timeoutOn(), busy,
      } : null),
    });
    // A message belongs to the page it appeared on.
    window.addEventListener("hashchange", () => { message = ""; }, true);
    ctx.host.addEventListener("click", (event) => {
      const el = event.target.closest("button[data-act]");
      if (!el || !a) return;
      const what = el.dataset.act;
      const shows = LOOKING.includes(what) || what === "step"; // changes only what this device shows
      if (viewOnly() && !LOOKING.includes(what)) return;
      if (served() && !shows && (!ONLINE_ACTIONS[what] || (ADMIN_ONLY.includes(what) && !ctx.isAdmin()))) return;
      message = "";
      ((served() && ONLINE_ACTIONS[what]) || ACTIONS[what] || live.actions[what])(el.dataset);
    });
    ctx.host.addEventListener("change", (event) => {
      const el = event.target;
      if (!a) return;
      if (live.input(el)) { lock(); return; }
      if (viewOnly()) return;
      if (served()) {
        if (el.dataset.set === "openTeam") { openTeam = el.value; draw(); }
        else if (el.dataset.set) { message = ""; changeOnline(el); }
        return;
      }
      if (el.dataset.rookie) {
        rookie[el.dataset.rookie] = el.value;
        // A listed player's position fills itself in.
        const found = el.dataset.rookie === "name" && players().find((p) => searchable(p.name) === searchable(el.value));
        if (found) { rookie.pos = found.pos; document.getElementById("rookie-pos").value = found.pos; }
      } else if (el.dataset.set === "openTeam") { openTeam = el.value; draw(); }
      else if (el.dataset.set) { message = ""; change(() => SETTERS[el.dataset.set](el)); }
    });
    ctx.host.addEventListener("input", (event) => {
      const el = event.target;
      if (el.dataset.rookie) rookie[el.dataset.rookie] = el.value;
      else if (el.id === "pool-search") {
        poolQuery = el.value;
        poolShown = POOL_STEP;
        document.getElementById("pool").innerHTML = poolList();
      } else if (el.id === "results-search") {
        resultsQuery = el.value;
        document.getElementById("results-list").innerHTML = resultsList();
      } else if (el.id === "amount") {
        amount = Number(el.value);
        live.typed();
      } else if (el.id === "search") live.input(el);
      lock(); // a search redraws part of the page
    });
    // "toggle" does not bubble, so it is caught on the way down.
    ctx.host.addEventListener("toggle", (event) => { if (event.target.matches("details.setup")) setupOpen = event.target.open; }, true);
    setInterval(() => {
      for (const el of ctx.host.querySelectorAll("[data-ends]")) el.textContent = clock(Number(el.dataset.ends));
      live.tick(ctx.host);
      if (served() && timing !== timeoutOn()) draw();
    }, 500);
    const watching = () => served() && !ctx.host.hidden && document.visibilityState === "visible";
    setInterval(() => { if (watching()) poll(); }, REFRESH);
    document.addEventListener("visibilitychange", () => { if (watching()) poll(); });
  }

  // Reload the saved auction each time the page opens, unless a change is still being saved.
  function open() {
    if (saving || saveProblem) draw();
    else { draw(); load(); }
  }

  // What the team pages need: read the declarations, and let a team make its own.
  const team = {
    ready: () => Boolean(a) && !loadProblem,
    problem: () => saveProblem || message,
    unsaved: () => Boolean(saveProblem),
    // Online, a failed save has already been replaced by what is really saved.
    retry: () => { if (online()) { saveProblem = ""; load(); } else save(); },
    keeper: (key) => (a ? A.keeperOf(world(), a, key) : undefined),
    holdovers: (teamId) => (a ? A.holdovers(world(), a, teamId) : []),
    // Every player this team has a BUK Token on, as a holdover or a topper.
    bukUses: (teamId) => (a ? Object.keys(a.keepers).map((key) => ({ ...A.keeperOf(world(), a, key), key }))
      .filter((k) => k.buk && k.team === teamId) : []),
    // The contracts the auction has given a team: players won, and players held over who were given 3 years.
    signings: (teamId) => (a ? [...A.wins(a, teamId), ...A.holdovers(world(), a, teamId).filter((k) => a.long[k.key])]
      .map(({ key, name: playerName, pos, nfl, sleeper, price }) => ({
        key, name: playerName, pos, nfl, sleeper, salary: price, through: ctx.season + (a.long[key] ? 2 : 0),
      })) : []),
    // Players whose old contract the auction has replaced with a new one.
    replaced: () => new Set(a ? a.sales.filter((s) => s.how !== "stays").map((s) => s.key) : []),
    locked: (key) => Boolean(a) && locked(key),
    declareRookie(teamId, player, choice) {
      if (!a || loadProblem) return;
      change(() => setRookie(teamId, player, choice));
      ctx.changed();
    },
    // A rookie taken back out of the draft can no longer be held over.
    dropRookie(key) {
      if (!a || loadProblem || !a.keepers[key]?.rookie || locked(key)) return;
      change(() => { delete a.keepers[key]; });
    },
    declareBuk(teamId, player, use, tokens) {
      if (!a || loadProblem) return;
      change(() => setBuk(teamId, player, use, tokens));
      ctx.changed();
    },
    declare(teamId, key, choice) {
      if (!a || loadProblem) return;
      change(() => setKeeper(key, teamId, choice, teamId));
      ctx.changed();
    },
  };

  window.AUCTION = { attach, open, load, art: { fact, GAVEL, COINS, PEOPLE, PAPER, FIND, SAVE, TAB_ICONS }, ...team };
})();
