/* The Draft Room (the clock, the order, the rookies to pick from and your own picks) and the Prospects list.
   The rules live in draft-engine.js. The local site saves the draft through the local server. Online it is kept in
   the database, which checks every pick (database/draft.sql); until that is set up the page is for looking only. */
(function () {
  "use strict";

  const D = window.DRAFT_ENGINE;
  const POSITIONS = ["QB", "RB", "WR", "TE", "K"];
  const NEEDS = ["QB", "RB", "WR", "TE"];
  const STEP = 10; // how many rookies show at first, and each "Show more" adds
  const SEARCH_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.500" cy="10.500" r="6.500"/><path d="m15.500 15.500 5 5"/></svg>';
  const PERSON_ICON = '<svg class="solid" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="7" r="4.500"/><path d="M3.500 21c.500-5 4-7.500 8.500-7.500s8 2.500 8.500 7.500Z"/></svg>';
  const LIST_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 5.500h2.500v2.500H3zM3 10.800h2.500v2.500H3zM3 16h2.500v2.500H3z"/><path d="M8.500 6.700h12.500M8.500 12H21M8.500 17.300H21" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
  const CLOCK_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12 7v5.500l3.500 2" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const BARS_ICON = '<svg class="solid" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 13h4.500v8H3zM9.800 8h4.500v13H9.800zM16.500 3H21v18h-4.500z"/></svg>';

  // { year, state(), signedIn(), isAdmin(), canManage(team), standingsWorstFirst(), esc, money, avatar, position, tabs(),
  //   starts(), price(pos, pick), changed(), picked(), dropped(key) }
  let ctx;
  let saved = null; // { drafts: { year: draft } }
  let revision = 0;
  let loadProblem = "";
  let saveProblem = "";
  let message = "";
  let saving = false;
  let dirty = false;
  let query = "";
  let filter = "ALL"; // which position the Draft Room's list shows
  let shown = STEP;
  let roundShown = 0; // 0 follows the pick being made
  let confirming = false;
  let host = null; // the part of the Draft page this file draws into
  let pool = null;
  let view = "room"; // or "prospects"
  let position = "QB"; // which position the Prospects list shows
  let prospectQuery = "";
  const REFRESH = 15 * 1000; // how often an open online draft room looks for new picks
  const online = () => Boolean(window.MPFFL_ONLINE);
  let net = null; // what the database last said: { at, skew, starts, order, holders, events }
  let turn = null; // where the online draft stands: { opened, clockFrom, open, done }
  let typedOrder = null; // the commissioner's changes to the order that are not saved yet
  let target = 0; // which open pick the Draft buttons are for, when there is a choice
  let asking = null; // a pick waiting to be confirmed: { number, player }
  let shownTeam = ""; // online, the team whose picks the commissioner is looking at; blank is their own
  let busy = false;
  let seen = ""; // what the page last showed, so that it is redrawn only when something changes
  let events = ""; // the picks last read
  const live = () => online() && Boolean(net);
  const viewOnly = () => online() && !net;

  const world = () => ({ state: ctx.state(), year: String(ctx.year) });
  const draft = () => saved.drafts[ctx.year];
  const esc = (v) => ctx.esc(v);
  const team = (id) => ctx.state().teams[id];
  const searchable = (text) => text.toLowerCase().replace(/[^a-z ]/g, "");
  const keyOf = (p) => window.AUCTION_ENGINE.keyOf(p);
  const button = (act, label, extra = "") => `<button type="button" data-draft="${act}" ${extra}>${label}</button>`;
  const options = (list, chosen) => list.map(([value, label]) =>
    `<option value="${esc(value)}"${String(value) === String(chosen) ? " selected" : ""}>${esc(label)}</option>`).join("");
  const label = (s) => `${s.round}.${String(s.inRound).padStart(2, "0")}`;
  // Where a prospect's overall rank falls in a draft of this size, written as round.pick (rank 8 of 16 teams is 1.08).
  const adp = (p) => {
    if (!p.overall) return "–";
    const size = D.size(world());
    return `${Math.ceil(p.overall / size)}.${String(((p.overall - 1) % size) + 1).padStart(2, "0")}`;
  };
  const same = (p) => `${window.AUCTION_ENGINE.plain(p.name)}|${p.pos}`;
  // College players expected in this draft's class, best first, with their overall rank.
  const prospects = () => (window.PROSPECTS?.year === ctx.year ? window.PROSPECTS.players : [])
    .map(([name, pos, school], i) => ({ name, pos, school, nfl: "", sleeper: "", overall: i + 1 }));
  // Rookies in the player list: those whose first NFL season is this draft's year.
  const listed = () => (window.PLAYERS || []).filter((row) => row[4] === ctx.year)
    .map(([name, pos, nfl, sleeper]) => ({ name, pos, nfl, sleeper }));
  // Everyone to draft from: prospects in ranked order (with the player list's details once there are some), then the rest.
  function rookies() {
    if (pool) return pool;
    const known = new Map(listed().map((p) => [same(p), p]));
    const ranked = prospects().map((p) => {
      const found = known.get(same(p));
      known.delete(same(p));
      return found ? { ...found, school: p.school, overall: p.overall } : p;
    });
    pool = [...ranked, ...known.values()];
    return pool;
  }
  // Matched by name too, in case the player list gained the player after the pick was made.
  const isTaken = (p) => Boolean(saved) && Object.values(draft().picks).some((pick) => pick.key === keyOf(p) || same(pick) === same(p));

  // An NFL player's photo, or a college prospect's; initials show when there is none.
  function face(player) {
    const initials = player.name.split(" ").slice(0, 2).map((word) => word[0]).join("");
    const source = /^\d+$/.test(player.sleeper || "") ? `https://sleepercdn.com/content/nfl/players/thumb/${player.sleeper}.jpg`
      : window.PROSPECT_ART?.photos[player.name];
    const photo = source ? `<img src="${esc(source)}" alt="" referrerpolicy="no-referrer" onerror="this.remove()">` : "";
    return `<span class="face" aria-hidden="true">${esc(initials)}${photo}</span>`;
  }

  // A player's photo and name, which open their profile: NFL stats once they have them, college stats until then.
  function opener(p, kind, inner) {
    const attributes = /^\d+$/.test(p.sleeper || "") ? `data-player="${esc(p.name)}" data-sleeper="${esc(p.sleeper)}"`
      : window.PROSPECT_ART?.photos[p.name] ? `data-college="${esc(p.name)}"` : "";
    return attributes ? `<button type="button" class="${kind} playerlink" ${attributes}>${inner}</button>` : `<div class="${kind}">${inner}</div>`;
  }

  /* ---------- saving ---------- */

  function adopt(data) {
    saved = data && data.drafts ? data : { drafts: {} };
    const blank = D.fresh(world());
    const old = saved.drafts[ctx.year];
    saved.drafts[ctx.year] = { ...blank, ...old };
  }

  /* ---------- the online draft ---------- */

  const serverNow = () => Date.now() + net.skew;
  const clockNow = () => D.timeline(D.total(world()), net.order ? net.starts : 0, net.events, serverNow());
  // Who makes each pick under an order, counting traded picks.
  const holdersFor = (order) => Array.from({ length: D.total(world()) }, (_, i) => D.slot(world(), { order }, i + 1).holder);
  const holdersStale = () => Boolean(net.order && holdersFor(net.order).some((id, i) => id !== net.holders[i]));

  // Lays what the database says out the way the rest of this page reads a draft.
  function fromServer() {
    const blank = D.fresh(world());
    turn = clockNow();
    if (turn.opened) typedOrder = null; // once it has started, only the saved order counts
    const picks = {};
    for (const e of net.events) if (e.kind === "pick") picks[e.number] = { ...e.player, team: e.team, at: e.at };
    saved = { drafts: { [ctx.year]: {
      ...blank, order: [...(typedOrder || net.order || blank.order)], picks,
      started: turn.opened ? net.starts : 0, clockFrom: turn.clockFrom,
    } } };
  }

  async function loadOnline() {
    let view = null;
    try {
      view = await window.ACCOUNT.rpc("draft_view", { p_season: ctx.year });
    } catch { /* the database step has not been run, or there is no connection: keep what is shown */ }
    if (view && (!net || view.now >= net.at)) { // an older answer than the one on screen is ignored
      net = {
        at: view.now, skew: view.now - Date.now(), starts: view.starts || 0,
        order: view.order, holders: view.holders, events: view.events,
      };
    }
    if (net) fromServer();
    else adopt(null);
    loadProblem = "";
    show();
  }

  // Redraws only if something is different, so that typing and open menus are left alone.
  function show() {
    const now = JSON.stringify([net && [net.starts, net.order, net.holders, net.events, turn.opened, turn.open, turn.pausedAt], ctx.signedIn(), ctx.isAdmin()]);
    const picks = JSON.stringify(net?.events || []);
    if (now !== seen) {
      seen = now;
      draw();
      ctx.changed();
    }
    if (picks !== events) {
      events = picks;
      ctx.picked(); // holdovers of drafted rookies can now be read
    }
  }

  // Sends a change to the database, then shows what is really saved.
  async function act(call, details = {}) {
    if (busy) return false;
    busy = true;
    message = "";
    draw();
    let done = true;
    try {
      await window.ACCOUNT.rpc(call, { p_season: ctx.year, ...details });
    } catch (error) {
      message = error.message;
      done = false;
    }
    busy = false;
    await loadOnline();
    draw();
    return done;
  }

  // The open picks this person may make, their own team's first.
  function myOpen(d) {
    const own = (n) => slotOf(d, n).holder === ctx.signedIn();
    return turn.open.filter((n) => ctx.isAdmin() || own(n)).sort((a, b) => own(b) - own(a) || a - b);
  }
  const chosenPick = (d) => {
    const mine = myOpen(d);
    return mine.includes(target) ? target : mine[0] || 0;
  };

  function ask(player) {
    const d = draft();
    const number = chosenPick(d);
    const held = window.AUCTION_ENGINE.findContract({ state: ctx.state(), season: ctx.year }, keyOf(player));
    message = !number ? "You have no open pick."
      : isTaken(player) ? `${player.name} has already been drafted.`
        : held ? `${player.name} is under contract with ${team(held.team).name}.` : "";
    asking = message || !player.name ? null : { number, player };
    draw();
  }

  async function confirmPick() {
    if (!asking) return;
    const { number, player } = asking;
    asking = null;
    const done = await act("draft_pick", {
      p_number: number,
      p_player: { key: keyOf(player), name: player.name, pos: player.pos, nfl: player.nfl || "", sleeper: player.sleeper || "" },
    });
    if (done) { [query, roundShown, target] = ["", 0, 0]; draw(); }
  }

  async function saveOrder(order) {
    if (await act("draft_set_order", { p_order: order, p_holders: holdersFor(order) })) {
      typedOrder = null;
      fromServer();
      draw();
    }
  }

  const edit = (order) => { typedOrder = order; message = ""; fromServer(); draw(); };

  const ONLINE_ACTIONS = {
    pick: (data) => ask(rookies().find((p) => keyOf(p) === data.key)),
    add: (data) => ask({ name: query.trim(), pos: data.pos, nfl: "", sleeper: "" }),
    "ask-yes": () => confirmPick(),
    "ask-no": () => { asking = null; draw(); },
    make: (data) => { target = Number(data.number); asking = null; message = ""; draw(); host.scrollIntoView(); },
    standings: () => edit(ctx.standingsWorstFirst()),
    blank: () => edit(D.fresh(world()).order),
    "save-order": () => { if (D.ready(world(), draft())) saveOrder([...draft().order]); },
    owners: () => saveOrder(net.order),
    skip: () => act("draft_skip"),
    undo: () => act("draft_undo"),
    pause: () => act("draft_pause", { p_paused: true }),
    resume: () => act("draft_pause", { p_paused: false }),
    "clear-yes": () => { confirming = false; act("draft_clear"); },
  };
  const ADMIN_ONLY = ["standings", "blank", "save-order", "owners", "skip", "undo", "pause", "resume", "clear", "clear-yes", "clear-no"];

  async function load() {
    if (online()) return loadOnline();
    try {
      const response = await fetch("/api/draft", { cache: "no-store" });
      if (!response.ok) throw new Error();
      const body = await response.json();
      if (saved && (saving || body.revision < revision)) return draw();
      revision = body.revision;
      adopt(body.draft);
      loadProblem = "";
    } catch {
      saved = null;
      loadProblem = 'The draft needs the local server. Close this page and double-click "Start MPFFL".';
    }
    draw();
    ctx.changed();
    return undefined;
  }

  async function save() {
    dirty = true;
    if (saving) return;
    saving = true;
    while (dirty) {
      dirty = false;
      try {
        const response = await fetch("/api/draft", {
          method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ revision, draft: saved }),
        });
        const body = await response.json();
        if (response.status === 409) {
          revision = body.revision;
          adopt(body.draft);
          dirty = false;
          saveProblem = "";
          message = "The draft changed in another window, so the latest version is shown. Make your last change again.";
          draw();
        } else if (!response.ok) throw new Error(body.error);
        else {
          revision = body.revision;
          if (saveProblem) { saveProblem = ""; draw(); }
        }
      } catch {
        dirty = false;
        saveProblem = "Not saved. Check that Start MPFFL is still running, then press Save again.";
        draw();
        break;
      }
    }
    saving = false;
  }

  function change(action) {
    const error = action() || "";
    message = error;
    if (!error) save();
    draw();
  }

  /* ---------- the clock ---------- */

  // A team's helmet, written out here so that it stands where the picture puts it.
  const helm = (id) => (id && window.HELMETS ? `<img class="helm" src="${window.HELMETS.src(id)}" alt="">` : "");
  const teamName = (id) => (id ? esc(team(id).name) : "TBD");
  const pickNo = (s) => `Round ${s.round}, Pick ${String(s.inRound).padStart(2, "0")}`;
  const who = (s, extra = "") => ({ pick: pickNo(s), holder: s.holder, extra });
  const note = (text) => ({ pick: "", holder: "", extra: `<small>${text}</small>` });
  // The slot of a pick, once there is a saved draft to read the order from. Online, the saved holders count.
  const slotOf = (d, number) => {
    const found = D.slot(world(), d, number);
    return live() && net.holders && !typedOrder ? { ...found, holder: net.holders[number - 1] } : found;
  };

  function countdown(d) {
    const ms = D.deadline(d) - Date.now();
    const seconds = ms >= 0 ? Math.ceil(ms / 1000) : Math.floor(-ms / 1000);
    const two = (n) => String(n).padStart(2, "0");
    const time = `${Math.floor(seconds / 3600)}:${two(Math.floor(seconds / 60) % 60)}:${two(seconds % 60)}`;
    return { label: ms >= 0 ? "On the clock" : "Time is up", time: ms >= 0 ? time : `+${time}`, over: ms < 0,
      share: Math.max(0, Math.min(1, ms / D.deadline({ clockFrom: 0 }))) };
  }

  let clockFor = null; // the draft the clock card is being drawn for, so that its "Up next" bar can read it
  // The green card: the pick and the time left on the left, the team on the clock on the right, the next picks along the bottom.
  const panel = (labelText, time, side, running = false, over = false, share = 1) =>
    `<section class="clockpanel${over ? " over" : ""}" style="--p: ${share.toFixed(4)}" aria-label="The clock"><i class="light l"></i><i class="light r"></i>` +
    `<div class="clockleft"><span class="pickno">${side.pick}</span><span class="ring"><b class="countdown"${running ? " data-clock" : ""}>${time}</b></span></div>` +
    `<div class="clockright"><span class="status" data-clock-label>${labelText}</span>` +
    (side.pick ? `<strong class="clockteam">${helm(side.holder)}<span class="nohelm">${teamName(side.holder)}</span></strong>` : "") +
    `<div class="clockextra">${side.extra}</div></div>${upNext(clockFor)}</section>`;
  const HOUR = 3600 * 1000;
  // Time left as 9:05:00, or in days and hours when it is more than a day.
  function remaining(ms) {
    const seconds = Math.max(0, Math.ceil(ms / 1000));
    const two = (n) => String(n).padStart(2, "0");
    if (seconds >= 86400) return `${Math.floor(seconds / 86400)}d ${Math.floor(seconds / 3600) % 24}h`;
    return `${Math.floor(seconds / 3600)}:${two(Math.floor(seconds / 60) % 60)}:${two(seconds % 60)}`;
  }
  const shareOf = (ms) => Math.max(0, Math.min(1, ms / (D.HOURS_PER_PICK * HOUR)));
  // What the online clock is counting down to: the start, or the end of these 12 hours.
  const clockEnd = () => (turn.opened ? turn.clockFrom + D.HOURS_PER_PICK * HOUR : net.starts);

  function liveClock(d) {
    const full = `${D.HOURS_PER_PICK}:00:00`;
    if (!turn.opened) {
      if (!net.order) return panel("Not started", full, note("The draft order is not saved yet."));
      if (!net.starts) return panel("Not started", full, who(slotOf(d, 1), "<small>No start time is set yet.</small>"));
      return panel("Opens in", remaining(net.starts - serverNow()), who(slotOf(d, 1)), true);
    }
    if (turn.done) return panel("Draft", "Done", note("Every pick is in."));
    // The newest open pick leads; any pick still waiting from before is listed under it.
    const newest = turn.open[turn.open.length - 1];
    const late = turn.open.slice(0, -1);
    const named = late.slice(0, 3).map((n) => `${label(slotOf(d, n))} ${teamName(slotOf(d, n).holder)}`).join(", ");
    const more = late.length > 3 ? ` and ${late.length - 3} more` : "";
    // The commissioner can stop the clock, and picking, at any time.
    const stop = !ctx.isAdmin() ? "" : turn.pausedAt ? button("resume", "Resume draft", busy ? "disabled" : "")
      : button("pause", "Pause draft", busy ? "disabled" : "");
    const side = who(slotOf(d, newest), (late.length ? `<small>Can also pick: ${named}${more}</small>` : "") + stop);
    if (turn.pausedAt) return panel("Paused", remaining(clockEnd() - turn.pausedAt), side, false, false, shareOf(clockEnd() - turn.pausedAt));
    if (turn.opened === D.total(world()) && serverNow() >= clockEnd()) return panel("Time is up", "0:00:00", side, false, true, 0);
    return panel("On the clock", remaining(clockEnd() - serverNow()), side, true, false, shareOf(clockEnd() - serverNow()));
  }

  function clockPanel(d) {
    clockFor = d;
    if (!d) return panel("The clock", "–", note(loadProblem ? "Not available" : "Loading…"));
    if (live()) return liveClock(d);
    const number = d.started ? D.current(world(), d) : 1;
    if (!number) {
      return panel("Draft", "Done", note(d.skipped.length ? "Skipped picks are still open." : "Every pick is in."));
    }
    const s = slotOf(d, number);
    const side = who(s, s.holder && s.holder !== s.from ? `<small>from ${teamName(s.from)}</small>` : "");
    // The length of each pick comes from the rules, so the waiting clock always matches them.
    if (!d.started) return panel("Not started", `${D.deadline({ clockFrom: 0 }) / 3600000}:00:00`, side);
    if (d.skipped.includes(number)) return panel("Skipped pick", "Open", side);
    const c = countdown(d);
    return panel(c.label, c.time, { ...side, extra: side.extra + button("skip", "Skip for now") }, true, c.over, c.share);
  }

  // The three picks after the one being made, along the bottom of the green card.
  function upNext(d) {
    let items = "";
    if (d) {
      const current = live() ? 0 : d.started ? D.current(world(), d) : 1;
      const first = live() ? Math.max(turn.opened, 1) + 1 : 1; // online, the picks that have not opened yet
      const coming = [];
      for (let n = first; n <= D.total(world()) && coming.length < 3; n++) {
        if (n !== current && !d.picks[n] && !d.skipped.includes(n)) coming.push(slotOf(d, n));
      }
      items = coming.map((s) => `<li>${helm(s.holder)}<b>${label(s)}</b><span class="nohelm">${teamName(s.holder)}</span></li>`).join("");
    }
    return `<div class="upnext"><span class="eyebrow">Up next</span><i class="chev" aria-hidden="true">›</i><ul>${items || "<li>No more picks</li>"}</ul></div>`;
  }

  function hero() {
    const top = window.AUCTION?.art?.banner;
    if (top) {
      return top([`${ctx.year} Season`, `${D.ROUNDS} Rounds`, `${D.size(world())} Teams`], ctx.tabs(), "", "Rookie Draft") + `<div class="drafthero banner"><p>Draft only ${ctx.year} NFL rookies</p>${ctx.starts()}</div>`;
    }
    return `<div class="drafthero"><p class="eyebrow">Rookie draft</p><h1>${ctx.year} Rookie Draft</h1>` +
      `<p class="facts"><span>Draft only ${ctx.year} NFL rookies</span><span>${D.ROUNDS} Rounds</span><span>${D.size(world())} Teams</span></p>${ctx.starts()}</div>`;
  }

  /* ---------- draft order ---------- */

  const CHECK = '<svg class="tick" viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12.500 4.500 4.500L19 7.500"/></svg>';
  const clearButtons = () => (confirming
    ? `<p>${live() ? "Erase every pick? The order is kept, and the draft runs again from the saved start time, so change that first. This cannot be undone." : "Erase the draft order and every pick? A backup is kept."}</p>` +
      `${button("clear-yes", "Yes, erase it")}${button("clear-no", "Keep it")}`
    : button("clear", "Clear the draft"));

  function setupOrder(d) {
    const teams = Object.values(ctx.state().teams).sort((a, b) => a.name.localeCompare(b.name));
    const choices = [["", "Choose a team"], ...teams.map((t) => [t.id, t.name])];
    const rows = d.order.map((id, i) => {
      const s = slotOf(d, i + 1);
      const traded = id && s.holder !== id ? `<small>now ${teamName(s.holder)}’s pick</small>` : "";
      return `<tr><td>${label(s)}</td><td><span class="dwho">${helm(s.holder)}<span><select id="draft-order-${i}" data-dset="order" data-place="${i}" ` +
        `aria-label="Original team for pick ${label(s)}">${options(choices, id)}</select>${traded}</span></span></td></tr>`;
    }).join("");
    return { rows, foot: `<p class="note">Choose each pick’s original team. A traded pick goes to its holder. Round 2 goes in the same order.</p>` +
      button("start", "Start the draft", `class="primary"${D.ready(world(), d) ? "" : " disabled"}`) +
      button("standings", "Fill from standings, worst first") + button("blank", "Clear the order") };
  }

  function liveOrder(d, round) {
    const w = world();
    const now = D.current(w, d);
    const rows = Array.from({ length: D.size(w) }, (_, i) => {
      const s = slotOf(d, (round - 1) * D.size(w) + i + 1);
      const p = d.picks[s.number];
      const holder = p ? p.team : s.holder;
      const skipped = !p && d.skipped.includes(s.number)
        ? button("make", s.number === now ? "Picking" : "Make", `data-number="${s.number}" aria-label="Make skipped pick ${label(s)}"`) : "";
      const cell = p ? `${CHECK}${esc(p.name)}` : s.number === now ? "On the Clock" : skipped ? "Skipped" : "–";
      return `<tr${s.number === now ? ' class="now"' : ""}><td>${label(s)}</td><td><span class="dwho" title="${holder !== s.from ? `from ${esc(team(s.from).name)}` : ""}">${helm(holder)}<span class="nohelm">${teamName(holder)}</span>${skipped}</span></td>` +
        `<td class="pk${p ? " made" : ""}">${cell}</td></tr>`;
    }).join("");
    return { third: true, rows, foot: (d.history.length ? button("undo", "Undo last") : "") + clearButtons() };
  }

  // Online: who holds each place, as far as it is known.
  function lookOrder(d, round) {
    const size = D.size(world());
    const rows = Array.from({ length: size }, (_, i) => {
      const s = slotOf(d, (round - 1) * size + i + 1);
      return `<tr><td>${label(s)}</td><td><span class="dwho">${helm(s.holder)}<span class="nohelm">${teamName(s.holder)}</span></span></td></tr>`;
    }).join("");
    const note = live() && net.order ? "This is the saved order. The draft opens at the start time."
      : "The order is set after the playoffs and consolation bracket. Picks & Prices shows who holds each round’s picks.";
    return { rows, foot: `<p class="note">${note}</p>` };
  }

  // Online, before the start: the commissioner chooses the order and saves it.
  function editOrder(d) {
    const { rows } = setupOrder(d);
    const changed = Boolean(typedOrder) || !net.order || holdersStale();
    const state = !net.order || typedOrder ? "Choose each pick’s original team, then save. A traded pick goes to its holder."
      : holdersStale() ? "A pick has been traded since this order was saved. Save it again."
        : net.starts ? "Saved. The draft opens by itself at the start time."
          : "Saved. Now set the draft start time on your Account page.";
    return { rows, foot: `<p class="note">${state}</p>` +
      button("save-order", "Save draft order", `class="primary"${changed && D.ready(world(), d) && !busy ? "" : " disabled"}`) +
      button("standings", "Fill from standings, worst first") + button("blank", "Clear the order") };
  }

  // Online, once it has started: every open pick is marked.
  function runningOrder(d, round) {
    const size = D.size(world());
    const mine = myOpen(d);
    const rows = Array.from({ length: size }, (_, i) => {
      const s = slotOf(d, (round - 1) * size + i + 1);
      const p = d.picks[s.number];
      const holder = p ? p.team : s.holder;
      const open = turn.open.includes(s.number);
      const cell = p ? `${CHECK}${esc(p.name)}` : open ? (s.number === turn.opened ? "On the Clock" : "Can still pick") : "–";
      const choose = mine.length > 1 && mine.includes(s.number)
        ? button("make", s.number === chosenPick(d) ? "Picking" : "Make", `data-number="${s.number}" aria-label="Make pick ${label(s)}"`) : "";
      return `<tr${open ? ' class="now"' : ""}><td>${label(s)}</td><td><span class="dwho" title="${holder !== s.from ? `from ${esc(team(s.from).name)}` : ""}">${helm(holder)}<span class="nohelm">${teamName(holder)}</span>${choose}</span></td>` +
        `<td class="pk${p ? " made" : ""}">${cell}</td></tr>`;
    }).join("");
    if (!ctx.isAdmin()) return { third: true, rows, foot: "" };
    const off = busy ? " disabled" : "";
    return { third: true, rows, foot: (turn.opened < D.total(world()) && !turn.pausedAt ? button("skip", "Open next pick now", off) : "") +
      (net.events.some((e) => e.kind === "pick" || e.kind === "skip") ? button("undo", "Undo last", off) : "") +
      (holdersStale() ? button("owners", "Update traded picks", off) : "") + clearButtons() };
  }

  function liveOrderCard(d) {
    const size = D.size(world());
    const editing = ctx.isAdmin() && !turn.opened;
    const newest = turn.open[turn.open.length - 1];
    const round = editing ? 1 : roundShown || (newest ? Math.ceil(newest / size) : turn.done ? D.ROUNDS : turn.opened ? Math.ceil(turn.opened / size) : 1);
    const { rows, foot, third } = editing ? editOrder(d) : turn.opened ? runningOrder(d, round) : lookOrder(d, round);
    return orderSection(rows, foot, editing ? 0 : round, third);
  }

  // The card around the draft order, with a button for each round unless "round" is 0.
  function orderSection(rows, foot, round, third = false) {
    const rounds = round ? `<div class="rounds">${Array.from({ length: D.ROUNDS }, (_, i) =>
      button("round", `Round ${i + 1}`, `data-round="${i + 1}" aria-pressed="${round === i + 1}"`)).join("")}</div>` : "";
    return `<section class="card ordercard"><h2>${LIST_ICON}Draft Order</h2>${rounds}<table${third ? ' class="three"' : ""}><thead><tr><th>PK</th><th>Team</th>${third ? "<th>Pick</th>" : ""}</tr></thead><tbody>${rows}</tbody></table>` +
      `<div class="orderfoot">${foot}</div></section>`;
  }

  function orderCard(d) {
    if (live()) return liveOrderCard(d);
    const current = d.started ? D.current(world(), d) : 0;
    const round = d.started ? roundShown || (current ? slotOf(d, current).round : D.ROUNDS) : viewOnly() ? roundShown || 1 : 1;
    const { rows, foot, third } = viewOnly() ? lookOrder(d, round) : d.started ? liveOrder(d, round) : setupOrder(d);
    return orderSection(rows, foot + (!d.started && confirming ? clearButtons() : ""), d.started || viewOnly() ? round : 0, third);
  }

  /* ---------- rookies to pick from ---------- */

  const school = (p) => {
    const logo = window.PROSPECT_ART?.schools[p.school];
    if (logo) return `<img class="logo" src="${esc(logo)}" alt="${esc(p.school)}" title="${esc(p.school)}" onerror="this.replaceWith(this.alt)">`;
    return esc(p.school || p.nfl || "—");
  };

  function rookieTable(d) {
    const w = world();
    // Online, a team may pick whenever its pick is open; on this screen, only the team on the clock.
    const number = live() ? chosenPick(d) : d.started ? D.current(w, d) : 0;
    const holder = number ? slotOf(d, number).holder : "";
    const allowed = live() ? Boolean(number) && !busy && !turn.pausedAt : Boolean(number) && holder === ctx.signedIn();
    const priced = number || (live() && turn.open[turn.open.length - 1]) || 1;
    // The pick being confirmed, if it is still open.
    const confirm = asking && turn?.open.includes(asking.number) && !turn.pausedAt ? asking : null;
    const confirmButtons = () => `${button("ask-yes", "Confirm", 'class="primary"')}${button("ask-no", "Cancel")}`;
    const q = searchable(query.trim());
    const matches = rookies().filter((p) => !isTaken(p) && (filter === "ALL" || p.pos === filter) && searchable(p.name).includes(q));
    const rows = matches.slice(0, shown).map((p) =>
      `<tr><td class="rk">${p.overall || "–"}</td>` +
      `<td>${opener(p, "dwho", `${face(p)}<span><b class="pname">${esc(p.name)}</b><small>${esc(p.school || p.nfl || "")} ${window.GUEST && !(window.GUEST.money.on && window.GUEST.money.holdovers) ? "" : ` · holdover&nbsp;${ctx.money(ctx.price(p.pos, priced))}`}</small></span>`)}</td>` +
      `<td class="mid">${ctx.position(p.pos)}</td><td class="mid wide">${school(p)}</td><td class="mid wide adp">${adp(p)}</td>` +
      `<td class="end">${confirm && keyOf(confirm.player) === keyOf(p) ? confirmButtons()
        : button("pick", "Draft", `class="primary" data-key="${esc(keyOf(p))}" title="Holdover if kept: ${ctx.money(ctx.price(p.pos, priced))}" aria-label="Draft ${esc(p.name)}"${allowed ? "" : " disabled"}`)}</td></tr>`).join("");
    const table = rows ? '<table><thead><tr><th>Rank</th><th>Player</th><th class="mid">Pos</th><th class="mid wide">School</th><th class="mid wide">ADP</th><th></th></tr></thead>' +
      `<tbody>${rows}</tbody></table>` : `<p class="sub">${filter === "ALL" ? "No rookie" : `No ${filter} rookie`} matches.</p>`;
    const more = matches.length > shown ? button("more", `Show more (${matches.length - shown} left)`) : "";
    // Someone missing from the list can be added by name.
    const exact = matches.some((p) => searchable(p.name) === q);
    const add = !allowed || exact || q.length < 3 ? "" : `<div class="addnew"><span>Not listed? Draft “${esc(query.trim())}” as:</span>` +
      POSITIONS.map((pos) => button("add", pos, `data-pos="${pos}"`)).join("") + "</div>";
    const who = live() ? liveWho(d, number)
      : !d.started ? "Drafting opens once the draft starts."
        : !number ? "Every pick has had its turn."
          : allowed ? `You are picking for ${teamName(holder)}.`
            : `Only ${teamName(holder)} can draft now (“Your team” on My Team).`;
    const prices = `Holdover is the price to keep a player taken with pick ${label(slotOf(d, priced))}.`;
    const check = confirm ? `<div class="notice askpick" role="status"><span>Draft <b>${esc(confirm.player.name)}</b> (${esc(confirm.player.pos)}) with pick ` +
      `${label(slotOf(d, confirm.number))} for ${teamName(slotOf(d, confirm.number).holder)}?</span>${confirmButtons()}</div>` : "";
    return `${check}${table}${more}${add}<p class="note">${who} ${prices}</p>`;
  }

  // Under the list online: whose pick it is, or why there is nothing to press.
  function liveWho(d, number) {
    if (!turn.opened) return net.order && net.starts ? "Picking opens by itself at the start time." : "Picking opens once the order and start time are set.";
    if (turn.done) return "Every pick is in.";
    if (turn.pausedAt) return "The draft is paused.";
    if (number) {
      return `You are picking ${label(slotOf(d, number))} for ${teamName(slotOf(d, number).holder)}.` +
        (myOpen(d).length > 1 ? " To use another open pick, press Make beside it in the draft order." : "");
    }
    const waiting = [...new Set(turn.open.map((n) => teamName(slotOf(d, n).holder)))].join(", ");
    return `Waiting on ${waiting}.${ctx.signedIn() ? "" : " Sign in to make your picks."}`;
  }

  function mainColumn(d) {
    const extra = rookies().some((p) => p.pos === "K") ? ["K"] : [];
    const pills = [["ALL", "All"], ...[...NEEDS, ...extra].map((pos) => [pos, pos])]
      .map(([value, text]) => button("filter", text, `data-pos="${value}" aria-pressed="${filter === value}"`)).join("");
    const college = !listed().length && rookies().length
      ? `<p class="note">These are ${ctx.year} college prospects; not all will enter the NFL draft. Refresh the player list after it.</p>` : "";
    return `<div class="draftmain">${clockPanel(d)}<section class="card rookiecard"><div class="rookiehead"><h2>${BARS_ICON}Top Rookie Prospects</h2>` +
      `<label class="rookiesearch">${SEARCH_ICON}<input type="search" id="draft-search" value="${esc(query)}" placeholder="Search prospects..." aria-label="Search rookies" autocomplete="off"></label></div>` +
      `<div class="pills">${pills}</div><div id="draft-results">${rookieTable(d)}</div>${college}</section></div>`;
  }

  /* ---------- your side ---------- */

  /* Whether a drafted rookie is kept at the price for the pick, or goes to the auction. A team can decide, and
     change its mind, from the pick until the auction starts. The choice is the one on its Finances tab. */
  function keepChoice(teamId, p, number) {
    const auction = window.AUCTION;
    const keeper = auction?.keeper(p.key);
    const held = Boolean(keeper?.rookie) && keeper.team === teamId;
    const price = ctx.money(ctx.price(p.pos, number));
    if (!ctx.canManage(teamId) || auction?.locked(p.key)) return `<span class="tag">${held ? `Kept at ${price}` : "Goes to auction"}</span>`;
    return `<select class="keepchoice" id="keep-pick-${number}" data-rookie-keep="${esc(p.key)}" data-team="${teamId}" ` +
      `aria-label="Keep ${esc(p.name)}?"${auction?.ready() ? "" : " disabled"}><option value="">Goes to auction</option>` +
      `<option value="holdover"${held ? " selected" : ""}>Keep at ${price}</option></select>`;
  }

  function myDraft(d) {
    const own = ctx.signedIn();
    // Online the commissioner can look at, and decide for, any team.
    const chooses = live() && ctx.isAdmin();
    const me = (chooses && shownTeam) || own;
    const mine = Array.from({ length: D.total(world()) }, (_, i) => slotOf(d, i + 1))
      .filter((s) => (d.picks[s.number] ? d.picks[s.number].team : s.holder) === me);
    // Before the order is set a team's picks are known, but not where they fall.
    const held = (ctx.state().picks[ctx.year] || []).filter((p) => p.holder === me)
      .map((p) => ({ name: `Round ${p.round}`, player: p.from === me ? "—" : `from ${teamName(p.from)}` }));
    let drafted = false;
    const list = D.ready(world(), d) ? mine.map((s) => {
      const p = d.picks[s.number];
      if (!p) return { name: label(s), player: "—" };
      drafted = true;
      return { name: label(s), player: `<div class="mdp">${opener(p, "dwho", `${face(p)}<span class="pname">${esc(p.name)}</span>`)}${ctx.position(p.pos)}</div>` + keepChoice(me, p, s.number) };
    }) : held;
    const rows = list.map((row) => `<tr><td>${row.name}</td><td>${row.player}</td></tr>`).join("");
    const teams = !chooses ? "" : `<select class="keepchoice" id="draft-watch" data-watch aria-label="Whose picks to show">` +
      `${options(Object.values(ctx.state().teams).sort((a, b) => a.name.localeCompare(b.name)).map((t) => [t.id, t.name]), me)}</select>`;
    const auction = window.AUCTION;
    const problem = drafted && auction?.unsaved() ? `<p class="notice bad" role="alert">${esc(auction.problem())}</p>` : "";
    const note = !drafted ? "" : auction && mine.some((s) => d.picks[s.number] && auction.locked(d.picks[s.number].key))
      ? '<p class="note">Choices are closed: the auction has started.</p>'
      : '<p class="note">Keep a rookie or send them to the auction. You can change this until the auction starts. ' +
        "A kept rookie can be given a 3-year contract after the auction.</p>";
    return `<section class="card mydraft"><h2>${PERSON_ICON}${me === own ? "My Draft" : `${teamName(me)}’s Draft`}</h2>${teams}${problem}` + (rows
      ? `<table><tbody>${rows}</tbody></table>${note}`
      : `<p class="sub">${teamName(me)} has no picks this year.</p>`) + "</section>";
  }

  // How many players each team already has for the draft's season: contracts, holdovers and this draft's rookies.
  function signed(teamId, d) {
    const held = new Set((window.AUCTION?.holdovers(teamId) || []).filter((k) => !k.rookie).map((k) => k.key));
    const counts = Object.fromEntries(NEEDS.map((pos) => [pos, 0]));
    const players = [...team(teamId).players.filter((p) => p.through >= ctx.year || held.has(keyOf(p))),
      ...Object.values(d.picks).filter((p) => p.team === teamId)];
    for (const p of players) if (Object.hasOwn(counts, p.pos)) counts[p.pos]++;
    return counts;
  }

  function needs(d) {
    const me = ctx.signedIn();
    const all = Object.keys(ctx.state().teams).map((id) => signed(id, d));
    const mine = signed(me, d);
    const rows = NEEDS.map((pos) => {
      const most = Math.max(...all.map((counts) => counts[pos]));
      const filled = most ? mine[pos] / most : 0; // how far along the team with the most it is
      return `<li>${ctx.position(pos)}<span class="bar" role="img" aria-label="${pos}: ${mine[pos]} signed, ${Math.round(filled * 100)} percent of the most">` +
        `<i class="${filled < 0.4 ? "low" : ""}" style="width: ${Math.max(Math.round(filled * 100), mine[pos] ? 6 : 0)}%"></i></span><b>${mine[pos]}</b></li>`;
    }).join("");
    return `<section class="card needs"><h2>${BARS_ICON}Roster Needs</h2><ul>${rows}</ul>` +
      `<p class="note">The number is ${teamName(me)}’s players signed for ${ctx.year}. A short red bar means further behind the team with the most.</p></section>`;
  }

  // The last few picks made, newest first.
  function recent(d) {
    const made = Object.entries(d.picks).map(([n, p]) => ({ s: slotOf(d, Number(n)), p })).sort((a, b) => b.s.number - a.s.number).slice(0, 5);
    const items = made.map(({ s, p }) => `<li><b>${label(s)}</b>${opener(p, "dwho", `<span class="pname">${esc(p.name)}</span>`)}` +
      `<span class="by">${helm(p.team)}<span class="nohelm">${teamName(p.team)}</span></span></li>`).join("");
    return `<section class="card recentcard"><h2>${CLOCK_ICON}Recent Picks</h2>` + (items ? `<ul>${items}</ul>` : '<p class="sub">No picks yet.</p>') + "</section>";
  }

  function roomView() {
    const d = saved && !loadProblem ? draft() : null;
    const notes = (viewOnly() ? '<p class="notice">View only for now. Picking opens here when the live draft room is ready.</p>' : "") +
      (live() ? `<p class="notice">Each pick has ${D.HOURS_PER_PICK} hours. When they run out the next team can pick too, and a late team can still pick any time.</p>` : "") +
      (saveProblem ? `<p class="notice bad" role="alert">${esc(saveProblem)} ${button("retry", "Save again")}</p>` : "") +
      (message ? `<p class="notice bad" role="status">${esc(message)}</p>` : "");
    // A visitor online has no team, so there are no picks or needs of their own to show.
    const side = !d ? "" : (ctx.signedIn() ? myDraft(d) + needs(d)
      : `<section class="card mydraft"><h2>${PERSON_ICON}My Draft</h2><p class="sub">Sign in to see your picks and roster needs.</p></section>`) + recent(d);
    clockFor = d;
    const body = d ? `<div class="draftcolumns">${orderCard(d)}${mainColumn(d)}<div class="draftside">${side}</div></div>`
      : `<div class="draftmain">${clockPanel(d)}</div><section class="card"><p>${loadProblem ? esc(loadProblem) : "Loading the draft…"}</p></section>`;
    return window.AUCTION?.art?.banner ? `${hero()}${notes}${body}` : `${hero()}${ctx.tabs()}${notes}${body}`;
  }

  /* ---------- prospects ---------- */

  // Prospects nobody has drafted yet.
  const undrafted = () => prospects().filter((p) => !isTaken(p));

  function prospectList() {
    const q = searchable(prospectQuery.trim());
    // Searching keeps each player's rank at the position.
    const items = undrafted().filter((p) => p.pos === position).map((p, i) => ({ ...p, rank: i + 1 }))
      .filter((p) => searchable(p.name).includes(q)).map((p) =>
        `<li><b class="rank">${p.rank}</b>${opener(p, "prospect", `${face(p)}<span><span class="pname">${esc(p.name)}</span>` +
          `<small>${esc(p.school)} · No. ${p.overall} overall</small></span>`)}</li>`).join("");
    if (items) return `<ul class="poolgrid">${items}</ul>`;
    return `<p class="sub">${position === "K" && !q ? "No kicker prospects are ranked." : `No ${position} prospect matches.`}</p>`;
  }

  function prospectsView() {
    const free = undrafted();
    const tabs = POSITIONS.map((pos) => button("pos", `${pos} <small>${free.filter((p) => p.pos === pos).length}</small>`,
      `data-pos="${pos}" aria-pressed="${pos === position}"`)).join("");
    const read = window.PROSPECTS ? new Date(`${window.PROSPECTS.updated}T12:00`).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" }) : "";
    return `<div class="toggle positions">${tabs}</div><section class="card draftcard"><div class="cardhead"><h2>${ctx.year} ${position} prospects</h2>` +
      `<label class="field poolsearch">Search<input type="search" id="prospect-search" value="${esc(prospectQuery)}" placeholder="Type a name" autocomplete="off"></label></div>` +
      `<p class="note">College players who may enter the ${ctx.year} NFL draft; not all will. Ranked left to right and then down, ` +
      `as a blend of three public superflex rankings on ${read}. Drafted players leave the list.</p>` +
      `<div id="prospect-list">${prospectList()}</div></section>`;
  }

  /* ---------- page ---------- */

  function draw() {
    if (!host || !host.isConnected) return;
    const focused = host.contains(document.activeElement) ? document.activeElement.id : "";
    // The prospects list is readable even without the saved draft.
    host.innerHTML = view === "prospects" ? prospectsView() : roomView();
    const back = focused ? document.getElementById(focused) : null;
    back?.focus();
    if (back?.type === "search") back.setSelectionRange(back.value.length, back.value.length);
  }

  const pickPlayer = (player) => change(() => {
    const d = draft();
    if (isTaken(player)) return `${player.name} has already been drafted.`;
    const number = D.current(world(), d);
    if (!d.started || !number) return "No pick is open.";
    const holder = D.slot(world(), d, number).holder;
    if (holder !== ctx.signedIn()) return `Only ${team(holder).name} can make this pick.`;
    const error = D.select(world(), d, player, keyOf(player), Date.now());
    if (!error) [query, roundShown] = ["", 0];
    return error;
  });

  const ACTIONS = {
    retry: () => { save(); },
    pos: (data) => { position = data.pos; draw(); },
    filter: (data) => { filter = data.pos; shown = STEP; draw(); },
    more: () => { shown += STEP; draw(); },
    round: (data) => { roundShown = Number(data.round); draw(); },
    standings: () => change(() => { draft().order = ctx.standingsWorstFirst(); }),
    blank: () => change(() => { draft().order = D.fresh(world()).order; }),
    start: () => change(() => D.start(world(), draft(), Date.now())),
    pick: (data) => pickPlayer(rookies().find((p) => keyOf(p) === data.key)),
    add: (data) => pickPlayer({ name: query.trim(), pos: data.pos, nfl: "", sleeper: "" }),
    skip: () => change(() => { roundShown = 0; return D.skip(world(), draft(), Date.now()); }),
    make: (data) => { change(() => { draft().target = Number(data.number); }); host.scrollIntoView(); },
    undo: () => change(() => {
      const d = draft();
      const last = d.history[d.history.length - 1];
      const key = last?.type === "pick" ? d.picks[last.number].key : "";
      const error = D.undo(d);
      roundShown = 0;
      if (!error && key) ctx.dropped(key); // a holdover declared for that rookie no longer applies
      return error;
    }),
    clear: () => { confirming = true; draw(); },
    "clear-no": () => { confirming = false; draw(); },
    "clear-yes": () => change(() => {
      for (const p of Object.values(draft().picks)) ctx.dropped(p.key);
      saved.drafts[ctx.year] = D.fresh(world());
      confirming = false;
      query = "";
      roundShown = 0;
    }),
  };
  const BROWSING = ["pos"]; // works before the saved draft has loaded
  const LOOKING = ["pos", "filter", "more", "round"]; // all that works online

  const SETTERS = {
    // A team can only hold one place, so choosing it again swaps the two places.
    order: (el, order = draft().order) => {
      const place = Number(el.dataset.place);
      const other = el.value ? order.indexOf(el.value) : -1;
      if (other >= 0 && other !== place) order[other] = order[place];
      order[place] = el.value;
    },
  };

  function attach(context) {
    ctx = context;
    document.addEventListener("click", (event) => {
      const el = event.target.closest("button[data-draft]");
      if (!el || !host?.contains(el) || (!saved && !BROWSING.includes(el.dataset.draft))) return;
      const act = el.dataset.draft;
      if (viewOnly() && !LOOKING.includes(act)) return;
      if (live() && ADMIN_ONLY.includes(act) && !ctx.isAdmin()) return;
      message = "";
      ((live() && ONLINE_ACTIONS[act]) || ACTIONS[act])(el.dataset);
    });
    document.addEventListener("change", (event) => {
      const el = event.target;
      if (host?.contains(el) && "watch" in el.dataset) { shownTeam = el.value; draw(); return; }
      if (viewOnly() || !saved || !host?.contains(el) || !el.dataset.dset) return;
      message = "";
      if (!live()) { change(() => SETTERS[el.dataset.dset](el)); return; }
      if (!ctx.isAdmin()) return;
      const order = [...draft().order];
      SETTERS.order(el, order);
      edit(order);
    });
    document.addEventListener("input", (event) => {
      if (event.target.id === "prospect-search") {
        prospectQuery = event.target.value;
        document.getElementById("prospect-list").innerHTML = prospectList();
      }
      if (event.target.id !== "draft-search" || !saved) return;
      query = event.target.value;
      shown = STEP;
      document.getElementById("draft-results").innerHTML = rookieTable(draft());
    });
    window.addEventListener("hashchange", () => { message = ""; confirming = false; roundShown = 0; asking = null; target = 0; }, true);
    const watching = () => Boolean(host?.isConnected && host.offsetParent) && document.visibilityState === "visible";
    setInterval(() => { if (online() && watching()) loadOnline(); }, REFRESH);
    document.addEventListener("visibilitychange", () => { if (online() && watching()) loadOnline(); });
    setInterval(() => {
      if (live()) { tick(); return; }
      const clock = host?.querySelector("[data-clock]");
      if (!clock || !saved) return;
      const now = countdown(draft());
      clock.textContent = now.time;
      host.querySelector("[data-clock-label]").textContent = now.label;
      clock.closest(".clockpanel").classList.toggle("over", now.over);
      clock.closest(".clockpanel").style.setProperty("--p", now.share.toFixed(4));
    }, 1000);
  }

  // The online clock, every second. When a pick opens or time runs out, the page is drawn again.
  function tick() {
    const now = clockNow();
    if (now.opened !== turn.opened) { fromServer(); show(); return; }
    const clock = host?.querySelector("[data-clock]");
    if (!clock) return;
    const left = clockEnd() - serverNow();
    if (left <= 0 && turn.opened === D.total(world())) draw();
    else {
      clock.textContent = remaining(left);
      clock.closest(".clockpanel").style.setProperty("--p", shareOf(left).toFixed(4));
    }
  }

  // Show the Draft Room or the Prospects list inside the given element, with the latest saved draft.
  function open(element, which = "room") {
    host = element;
    view = which;
    if (live()) fromServer(); // who is signed in, and the time, may have changed
    draw();
    if (!saving && !saveProblem) load();
  }

  // The rookies a team drafted, for its holdover choices.
  const drafted = (teamId) => (saved ? Object.entries(draft().picks)
    .filter(([, p]) => p.team === teamId).map(([number, p]) => ({ ...p, pick: Number(number) })) : []);

  // Who has drafted a prospect, and with which pick, for the player's profile.
  function takenBy(player) {
    if (!saved) return null;
    const found = Object.entries(draft().picks).find(([, p]) => same(p) === same(player));
    return found ? { team: team(found[1].team).name, pick: label(slotOf(draft(), Number(found[0]))) } : null;
  }

  window.DRAFT = { attach, open, load, redraw: draw, drafted, takenBy };
})();
