/* The Draft Room (the clock, the order, the rookies to pick from and your own picks) and the Prospects list.
   The rules live in draft-engine.js. The draft is saved by the local server after every change. */
(function () {
  "use strict";

  const D = window.DRAFT_ENGINE;
  const POSITIONS = ["QB", "RB", "WR", "TE", "K"];
  const NEEDS = ["QB", "RB", "WR", "TE"];
  const STEP = 10; // how many rookies show at first, and each "Show more" adds
  const SEARCH_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.500" cy="10.500" r="6.500"/><path d="m15.500 15.500 5 5"/></svg>';
  const PERSON_ICON = '<svg class="solid" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="7" r="4.500"/><path d="M3.500 21c.500-5 4-7.500 8.500-7.500s8 2.500 8.500 7.500Z"/></svg>';
  const BARS_ICON = '<svg class="solid" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 13h4.500v8H3zM9.800 8h4.500v13H9.800zM16.500 3H21v18h-4.500z"/></svg>';

  // { year, state(), signedIn(), standingsWorstFirst(), esc, money, avatar, position, tabs(), price(pos, pick), changed(), dropped(key) }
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
  // The live draft room is not online yet, so online the page is for looking only.
  const viewOnly = () => Boolean(window.MPFFL_ONLINE);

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

  async function load() {
    if (viewOnly()) {
      adopt(null);
      loadProblem = "";
      draw();
      ctx.changed();
      return undefined;
    }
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

  const dot = (id) => `<i class="dot" style="--tone: var(--${id ? esc(team(id).division) : "line"})"></i>`;
  const teamName = (id) => (id ? esc(team(id).name) : "TBD");
  // The slot of a pick, once there is a saved draft to read the order from.
  const slotOf = (d, number) => D.slot(world(), d, number);

  function countdown(d) {
    const ms = D.deadline(d) - Date.now();
    const seconds = ms >= 0 ? Math.ceil(ms / 1000) : Math.floor(-ms / 1000);
    const two = (n) => String(n).padStart(2, "0");
    const time = `${Math.floor(seconds / 3600)}:${two(Math.floor(seconds / 60) % 60)}:${two(seconds % 60)}`;
    return { label: ms >= 0 ? "On the clock" : "Time is up", time: ms >= 0 ? time : `+${time}`, over: ms < 0 };
  }

  function clockPanel(d) {
    const panel = (labelText, time, side, running = false, over = false) => `<section class="clockpanel${over ? " over" : ""}" aria-label="The clock">` +
      `<div><span class="eyebrow" data-clock-label>${labelText}</span><b class="countdown"${running ? " data-clock" : ""}>${time}</b></div>` +
      `<div class="clockpick">${side}</div></section>`;
    if (!d) return panel("The clock", "–", `<small>${loadProblem ? "Not available" : "Loading…"}</small>`);
    const number = d.started ? D.current(world(), d) : 1;
    if (!number) {
      return panel("Draft", "Done", `<small>${d.skipped.length ? "Skipped picks are still open." : "Every pick is in."}</small>`);
    }
    const s = slotOf(d, number);
    const via = s.holder && s.holder !== s.from ? `<small>from ${teamName(s.from)}</small>` : "";
    const who = `<span>Pick <b>${label(s)}</b></span><strong>${dot(s.holder)}${teamName(s.holder)}</strong>${via}`;
    // The length of each pick comes from the rules, so the waiting clock always matches them.
    if (!d.started) return panel("Not started", `${D.deadline({ clockFrom: 0 }) / 3600000}:00:00`, who);
    if (d.skipped.includes(number)) return panel("Skipped pick", "Open", who);
    const c = countdown(d);
    return panel(c.label, c.time, `${who}${button("skip", "Skip for now")}`, true, c.over);
  }

  // The two picks after the one being made.
  function nextPanel(d) {
    let items = "";
    if (d) {
      const current = d.started ? D.current(world(), d) : 1;
      const coming = [];
      for (let n = 1; n <= D.total(world()) && coming.length < 2; n++) {
        if (n !== current && !d.picks[n] && !d.skipped.includes(n)) coming.push(slotOf(d, n));
      }
      items = coming.map((s) => `<li><b>${label(s)}</b>${dot(s.holder)}<span>${teamName(s.holder)}</span></li>`).join("");
    }
    return `<section class="card nextpanel"><span class="eyebrow">Up next</span><ul>${items || "<li>No more picks</li>"}</ul></section>`;
  }

  function hero(d) {
    return `<div class="drafthero"><div class="drafttitle"><p class="eyebrow">Rookie draft</p><h1>${ctx.year} Rookie Draft</h1>` +
      `<p class="facts"><span>Draft only ${ctx.year} NFL rookies.</span><span>${D.ROUNDS} Rounds</span><span>${D.size(world())} Teams</span></p>${ctx.starts()}</div>` +
      `${clockPanel(d)}${nextPanel(d)}</div>`;
  }

  /* ---------- draft order ---------- */

  const clearButtons = () => (confirming
    ? `<p>Erase the draft order and every pick? A backup is kept.</p>${button("clear-yes", "Yes, erase it")}${button("clear-no", "Keep it")}`
    : button("clear", "Clear the draft"));

  function setupOrder(d) {
    const teams = Object.values(ctx.state().teams).sort((a, b) => a.name.localeCompare(b.name));
    const choices = [["", "Choose a team"], ...teams.map((t) => [t.id, t.name])];
    const rows = d.order.map((id, i) => {
      const s = slotOf(d, i + 1);
      const traded = id && s.holder !== id ? `<small>now ${teamName(s.holder)}’s pick</small>` : "";
      return `<tr><td>${label(s)}</td><td><span class="dwho">${dot(s.holder)}<span><select id="draft-order-${i}" data-dset="order" data-place="${i}" ` +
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
      const detail = p ? `<small class="picked">${esc(p.name)} · ${esc(p.pos)}</small>`
        : holder !== s.from ? `<small>from ${teamName(s.from)}</small>` : "";
      const skipped = !p && d.skipped.includes(s.number)
        ? button("make", s.number === now ? "Picking" : "Make", `data-number="${s.number}" aria-label="Make skipped pick ${label(s)}"`) : "";
      return `<tr${s.number === now ? ' class="now"' : ""}><td>${label(s)}</td><td><span class="dwho">${dot(holder)}<span>${teamName(holder)}${detail}</span>${skipped}</span></td></tr>`;
    }).join("");
    return { rows, foot: (d.history.length ? button("undo", "Undo last") : "") + clearButtons() };
  }

  // Online: who holds each place, as far as it is known.
  function lookOrder(d, round) {
    const size = D.size(world());
    const rows = Array.from({ length: size }, (_, i) => {
      const s = slotOf(d, (round - 1) * size + i + 1);
      return `<tr><td>${label(s)}</td><td><span class="dwho">${dot(s.holder)}<span>${teamName(s.holder)}</span></span></td></tr>`;
    }).join("");
    return { rows, foot: '<p class="note">The order is set after the playoffs and consolation bracket. Picks & Prices shows who holds each round’s picks.</p>' };
  }

  function orderCard(d) {
    const current = d.started ? D.current(world(), d) : 0;
    const round = d.started ? roundShown || (current ? slotOf(d, current).round : D.ROUNDS) : viewOnly() ? roundShown || 1 : 1;
    const { rows, foot } = viewOnly() ? lookOrder(d, round) : d.started ? liveOrder(d, round) : setupOrder(d);
    const rounds = d.started || viewOnly() ? `<div class="rounds">${Array.from({ length: D.ROUNDS }, (_, i) =>
      button("round", `Round ${i + 1}`, `data-round="${i + 1}" aria-pressed="${round === i + 1}"`)).join("")}</div>` : "";
    return `<section class="card ordercard"><h2>Draft Order</h2>${rounds}<table><thead><tr><th>PK</th><th>Team</th></tr></thead><tbody>${rows}</tbody></table>` +
      `<div class="orderfoot">${foot}${!d.started && confirming ? clearButtons() : ""}</div></section>`;
  }

  /* ---------- rookies to pick from ---------- */

  const school = (p) => {
    const logo = window.PROSPECT_ART?.schools[p.school];
    if (logo) return `<img class="logo" src="${esc(logo)}" alt="${esc(p.school)}" title="${esc(p.school)}" onerror="this.replaceWith(this.alt)">`;
    return esc(p.school || p.nfl || "—");
  };

  function rookieTable(d) {
    const w = world();
    const number = d.started ? D.current(w, d) : 0;
    const holder = number ? slotOf(d, number).holder : "";
    const allowed = Boolean(number) && holder === ctx.signedIn(); // only the team on the clock picks
    const priced = number || 1;
    const q = searchable(query.trim());
    const matches = rookies().filter((p) => !isTaken(p) && (filter === "ALL" || p.pos === filter) && searchable(p.name).includes(q));
    const rows = matches.slice(0, shown).map((p) =>
      `<tr><td><span class="rankpill">${p.overall || "–"}</span></td>` +
      `<td>${opener(p, "dwho", `${face(p)}<span><b class="pname">${esc(p.name)}</b><small>${esc(p.school || p.nfl || "")} · holdover&nbsp;${ctx.money(ctx.price(p.pos, priced))}</small></span>`)}</td>` +
      `<td class="mid">${ctx.position(p.pos)}</td><td class="mid wide">${school(p)}</td><td class="mid wide">${ctx.money(ctx.price(p.pos, priced))}</td>` +
      `<td class="end">${button("pick", "Draft", `class="primary" data-key="${esc(keyOf(p))}" aria-label="Draft ${esc(p.name)}"${allowed ? "" : " disabled"}`)}</td></tr>`).join("");
    const table = rows ? '<table><thead><tr><th>Rank</th><th>Player</th><th class="mid">Pos</th><th class="mid wide">School</th><th class="mid wide">Holdover</th><th></th></tr></thead>' +
      `<tbody>${rows}</tbody></table>` : `<p class="sub">${filter === "ALL" ? "No rookie" : `No ${filter} rookie`} matches.</p>`;
    const more = matches.length > shown ? button("more", `Show more (${matches.length - shown} left)`) : "";
    // Someone missing from the list can be added by name.
    const exact = matches.some((p) => searchable(p.name) === q);
    const add = !allowed || exact || q.length < 3 ? "" : `<div class="addnew"><span>Not listed? Draft “${esc(query.trim())}” as:</span>` +
      POSITIONS.map((pos) => button("add", pos, `data-pos="${pos}"`)).join("") + "</div>";
    const who = !d.started ? "Drafting opens once the draft starts."
      : !number ? "Every pick has had its turn."
      : allowed ? `You are picking for ${teamName(holder)}.`
      : `Only ${teamName(holder)} can draft now (“Your team” on My Team).`;
    const prices = `Holdover is the price to keep a player taken with pick ${label(slotOf(d, priced))}.`;
    return `${table}${more}${add}<p class="note">${who} ${prices}</p>`;
  }

  function mainColumn(d) {
    const extra = rookies().some((p) => p.pos === "K") ? ["K"] : [];
    const pills = [["ALL", "All Rookies"], ...[...NEEDS, ...extra].map((pos) => [pos, pos])]
      .map(([value, text]) => button("filter", text, `data-pos="${value}" aria-pressed="${filter === value}"`)).join("");
    const college = !listed().length && rookies().length
      ? `<p class="note">These are ${ctx.year} college prospects; not all will enter the NFL draft. Refresh the player list after it.</p>` : "";
    return `<div class="draftmain"><div class="rookiebar"><div class="pills">${pills}</div><label class="rookiesearch">${SEARCH_ICON}` +
      `<input type="search" id="draft-search" value="${esc(query)}" placeholder="Search rookies..." aria-label="Search rookies" autocomplete="off"></label></div>` +
      `<section class="card rookiecard"><h2>Top Rookie Prospects</h2><div id="draft-results">${rookieTable(d)}</div>${college}</section></div>`;
  }

  /* ---------- your side ---------- */

  function myDraft(d) {
    const me = ctx.signedIn();
    const mine = Array.from({ length: D.total(world()) }, (_, i) => slotOf(d, i + 1))
      .filter((s) => (d.picks[s.number] ? d.picks[s.number].team : s.holder) === me);
    // Before the order is set a team's picks are known, but not where they fall.
    const held = (ctx.state().picks[ctx.year] || []).filter((p) => p.holder === me)
      .map((p) => ({ name: `Round ${p.round}`, player: p.from === me ? "—" : `from ${teamName(p.from)}` }));
    const list = D.ready(world(), d) ? mine.map((s) => {
      const p = d.picks[s.number];
      return { name: label(s), player: p ? opener(p, "dwho", `${face(p)}<span class="pname">${esc(p.name)}</span>`) : "—" };
    }) : held;
    const rows = list.map((row) => `<tr><td>${row.name}</td><td>${row.player}</td></tr>`).join("");
    return `<section class="card mydraft"><h2>${PERSON_ICON}My Draft</h2>` + (rows
      ? `<table><thead><tr><th>Pick</th><th>Player</th></tr></thead><tbody>${rows}</tbody></table>`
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
      const need = most ? 1 - mine[pos] / most : 1;
      return `<li>${ctx.position(pos)}<span class="bar" role="img" aria-label="${pos} need ${Math.round(need * 100)} percent">` +
        `<i style="width: ${Math.round(need * 100)}%; opacity: ${(0.45 + need * 0.55).toFixed(2)}"></i></span><b>${mine[pos]}</b></li>`;
    }).join("");
    return `<section class="card needs"><h2>${BARS_ICON}Roster Needs</h2><ul>${rows}</ul>` +
      `<p class="note">The number is ${teamName(me)}’s players signed for ${ctx.year}. A longer bar means further behind the team with the most.</p></section>`;
  }

  function roomView() {
    const d = saved && !loadProblem ? draft() : null;
    const notes = (viewOnly() ? '<p class="notice">View only for now. Picking opens here when the live draft room is ready.</p>' : "") +
      (saveProblem ? `<p class="notice bad" role="alert">${esc(saveProblem)} ${button("retry", "Save again")}</p>` : "") +
      (message ? `<p class="notice bad" role="status">${esc(message)}</p>` : "");
    // A visitor online has no team, so there are no picks or needs of their own to show.
    const side = !d ? "" : ctx.signedIn() ? myDraft(d) + needs(d)
      : `<section class="card mydraft"><h2>${PERSON_ICON}My Draft</h2><p class="sub">Sign in to see your picks and roster needs.</p></section>`;
    const body = d ? `<div class="draftcolumns">${orderCard(d)}${mainColumn(d)}<div class="draftside">${side}</div></div>`
      : `<section class="card"><p>${loadProblem ? esc(loadProblem) : "Loading the draft…"}</p></section>`;
    return `${hero(d)}${ctx.tabs()}${notes}${body}`;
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
    if (focused) document.getElementById(focused)?.focus();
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
    order: (el) => {
      const { order } = draft();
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
      if (viewOnly() && !LOOKING.includes(el.dataset.draft)) return;
      message = "";
      ACTIONS[el.dataset.draft](el.dataset);
    });
    document.addEventListener("change", (event) => {
      const el = event.target;
      if (viewOnly() || !saved || !host?.contains(el) || !el.dataset.dset) return;
      message = "";
      change(() => SETTERS[el.dataset.dset](el));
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
    window.addEventListener("hashchange", () => { message = ""; confirming = false; roundShown = 0; }, true);
    setInterval(() => {
      const clock = host?.querySelector("[data-clock]");
      if (!clock || !saved) return;
      const now = countdown(draft());
      clock.textContent = now.time;
      host.querySelector("[data-clock-label]").textContent = now.label;
      clock.closest(".clockpanel").classList.toggle("over", now.over);
    }, 1000);
  }

  // Show the Draft Room or the Prospects list inside the given element, with the latest saved draft.
  function open(element, which = "room") {
    host = element;
    view = which;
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

  window.DRAFT = { attach, open, load, drafted, takenBy };
})();
