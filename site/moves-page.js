// The Moves page: record a trade or a cut, preview its effect, and see the history.
(function () {
  "use strict";

  const E = window.ENGINE;
  const esc = (v) => String(v).replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const PERIODS = {
    closed: "In season, after the trade deadline",
    open: "In season, before the trade deadline",
    offseason: "Offseason, before the auction",
  };
  const NUMBERS = (season) => [["nextCap", `${season + 1} cap money ($)`], ["fab", "Free agent money ($)"],
    ["toppers", "Toppers"], ["holdovers", "Holdovers"], ["practice", "Practice squad spots"],
    ["conditional", "Conditional cuts"], ["unconditional", "Unconditional cuts"], ["buk", "BUK Tokens"]];

  const emptySide = () => ({ team: "", players: [], picks: [], nextCap: 0, fab: 0, toppers: 0, holdovers: 0,
    practice: 0, conditional: 0, unconditional: 0, buk: 0 });
  const today = () => new Date().toLocaleDateString("en-CA"); // YYYY-MM-DD, local time

  let ctx; // { league, host, get(), saved(records) }
  let draft;
  let canSave = false;
  let message = "";
  let confirmingUndo = false;
  let saving = false;

  function newDraft(type = "trade") {
    return { type, date: today(), period: "closed", sides: [emptySide(), emptySide()], team: "", player: "", how: "regular", note: "" };
  }

  function currentMove() {
    const base = { type: draft.type, date: draft.date, period: draft.period, season: ctx.league.season, note: draft.note.trim() };
    if (draft.type === "trade") return { ...base, sides: E.clone(draft.sides) };
    return { ...base, team: draft.team, player: draft.player, how: draft.how };
  }

  const options = (list, chosen) => list.map(([value, label]) =>
    `<option value="${esc(value)}"${value === chosen ? " selected" : ""}>${esc(label)}</option>`).join("");
  const teamOptions = (chosen) => options([["", "Choose a team"],
    ...ctx.league.teams.map((t) => [t.id, t.name]).sort((a, b) => a[1].localeCompare(b[1]))], chosen);

  function sideForm(i, state) {
    const side = draft.sides[i];
    const team = state.teams[side.team];
    let body = '<p class="sub">Choose a team to see what it can send.</p>';
    if (team) {
      const players = [...team.players].sort((a, b) => b.salary - a.salary).map((p) =>
        `<label class="check"><input type="checkbox" data-side="${i}" data-player="${esc(p.name)}"` +
        `${side.players.includes(p.name) ? " checked" : ""}> <span>${esc(p.pos)} ${esc(p.name)}</span>` +
        `<small>${E.money(p.salary)} through ${p.through}</small></label>`).join("");
      const picks = Object.entries(state.picks).flatMap(([year, list]) =>
        list.filter((p) => p.holder === side.team).sort((a, b) => a.round - b.round).map((p) => {
          const on = side.picks.some((q) => q.year === year && q.round === p.round && q.from === p.from);
          const origin = p.from === side.team ? "own" : `from ${state.teams[p.from].name}`;
          return `<label class="check"><input type="checkbox" data-side="${i}" data-pick="${year}|${p.round}|${esc(p.from)}"` +
            `${on ? " checked" : ""}> <span>${year} ${p.round === 1 ? "1st" : "2nd"}</span><small>${esc(origin)}</small></label>`;
        })).join("");
      const numbers = NUMBERS(ctx.league.season).map(([key, label]) =>
        `<label class="field">${esc(label)}<input type="number" min="0" step="1" inputmode="numeric" ` +
        `data-side="${i}" data-number="${key}" value="${side[key]}"></label>`).join("");
      body = `<h3>Players</h3><div class="picker">${players || "<p>No players under contract.</p>"}</div>` +
        `<h3>Rookie picks</h3><div class="picker">${picks || "<p>No picks.</p>"}</div>` +
        `<h3>Money and extras</h3><div class="numbers">${numbers}</div>`;
    }
    return `<fieldset class="card"><legend>Team ${i ? "B" : "A"} sends</legend>` +
      `<label class="field">Team<select data-side="${i}" data-key="team">${teamOptions(side.team)}</select></label>${body}</fieldset>`;
  }

  function cutForm(state) {
    const team = state.teams[draft.team];
    const players = team ? [...team.players].sort((a, b) => b.salary - a.salary)
      .map((p) => [p.name, `${p.pos} ${p.name} — ${E.money(p.salary)} through ${p.through}`]) : [];
    return `<div class="card form">` +
      `<label class="field">Team<select data-key="team">${teamOptions(draft.team)}</select></label>` +
      `<label class="field">Player<select data-key="player">${options([["", "Choose a player"], ...players], draft.player)}</select></label>` +
      `<label class="field">Type of cut<select data-key="how">${options(Object.entries(E.CUT_TYPES), draft.how)}</select></label></div>`;
  }

  /* Before and after, for the teams the draft touches. */
  function preview() {
    const { state } = ctx.get();
    const move = currentMove();
    const ids = (move.type === "trade" ? move.sides.map((s) => s.team) : [move.team]).filter((id) => state.teams[id]);
    const ready = move.type === "trade" ? ids.length === 2 : ids.length === 1 && move.player;
    if (!ready) return { ok: false, html: '<p class="sub">The effect will show here.</p>' };

    const { errors, warnings } = E.check(state, move);
    let html = errors.map((t) => `<p class="notice bad">${esc(t)}</p>`).join("") +
      warnings.map((t) => `<p class="notice">${esc(t)}</p>`).join("");
    if (!errors.length) {
      const after = E.clone(state);
      E.apply(after, move);
      const years = [0, 1, 2, 3].map((n) => move.season + n);
      const rows = ids.map((id) => {
        const cells = years.map((y) => {
          const was = E.committed(state.teams[id], y);
          const now = E.committed(after.teams[id], y);
          const cap = E.capFor(after, after.teams[id], y);
          const over = y > move.season && now > cap;
          return `<td class="num${over ? " over" : ""}">${was === now ? E.money(now) : `${E.money(was)} → <b>${E.money(now)}</b>`}` +
            `${cap === after.cap ? "" : `<small> of ${E.money(cap)}</small>`}</td>`;
        }).join("");
        return `<tr><td>${esc(state.teams[id].name)}</td>${cells}</tr>`;
      }).join("");
      html += `<div class="scroll"><table><thead><tr><th>Committed</th>${years.map((y) => `<th class="num">${y}</th>`).join("")}` +
        `</tr></thead><tbody>${rows}</tbody></table></div>`;
    }
    return { ok: !errors.length, html };
  }

  function history() {
    const { records, problems } = ctx.get();
    if (!records.moves.length) return '<p class="sub">No moves recorded yet.</p>';
    return records.moves.map((move, index) => {
      const lines = E.describe(ctx.league, move).map((t) => `<div>${esc(t)}</div>`).join("");
      const problem = problems[move.id]
        ? `<p class="notice bad">Not counted, needs review: ${esc(problems[move.id].join(" "))}</p>` : "";
      const last = index === records.moves.length - 1;
      const undo = !last || !canSave ? "" : confirmingUndo
        ? '<button type="button" data-act="undo-yes">Yes, remove it</button> <button type="button" data-act="undo-no">Keep it</button>'
        : '<button type="button" data-act="undo">Undo this move</button>';
      return `<div class="entry"><span class="tag">${esc(move.date)}</span> <span class="tag">${move.type === "trade" ? "Trade" : "Cut"}</span>` +
        `${lines}${move.note ? `<div class="sub">${esc(move.note)}</div>` : ""}${problem}${undo}</div>`;
    }).reverse().join("");
  }

  function draw() {
    const { state } = ctx.get();
    const tabs = [["trade", "Record a trade"], ["cut", "Record a cut"]].map(([type, label]) =>
      `<button type="button" data-type="${type}" aria-pressed="${draft.type === type}">${label}</button>`).join("");
    // The commissioner's own computer shows how to record moves; online visitors only read them.
    const local = !window.MPFFL_ONLINE && ["", "localhost", "127.0.0.1"].includes(location.hostname);
    let form = local ? '<section class="card"><p>To record moves, close this page and double-click <strong>Start MPFFL</strong> ' +
      "in the MPFFL Site folder.</p></section>" : "";
    const intro = local ? "Moves made after the sheet was downloaded. Do not also change them in the sheet."
      : "Moves are recorded by the commissioner.";
    if (canSave) {
      const result = preview();
      const periods = Object.entries(PERIODS).filter(([key]) => draft.type === "trade" || key !== "open")
        .map(([key, label]) => [key, draft.type === "cut" && key === "closed" ? "In season" : label]);
      form = `<div class="toggle">${tabs}</div><div class="card form">` +
        `<label class="field">Date<input type="date" data-key="date" value="${esc(draft.date)}"></label>` +
        `<label class="field">When<select data-key="period">${options(periods, draft.period)}</select></label></div>` +
        (draft.type === "trade" ? `<div class="grid">${sideForm(0, state)}${sideForm(1, state)}</div>` : cutForm(state)) +
        `<section class="card"><h2>What changes</h2><div id="preview">${result.html}</div>` +
        `<label class="field">Note (optional)<input type="text" maxlength="200" data-key="note" value="${esc(draft.note)}"></label>` +
        `<button type="button" class="primary" id="save" data-act="save"${result.ok && !saving ? "" : " disabled"}>` +
        `Save ${draft.type}</button></section>`;
    }
    ctx.host.innerHTML = `<h1>Trades and cuts</h1><p class="sub">${intro}</p>${message ? `<p class="notice" role="status">${esc(message)}</p>` : ""}` +
      `${form}<section class="card"><h2>History</h2>${history()}</section>`;
  }

  function read(target) {
    const d = target.dataset;
    if (d.side !== undefined) {
      const side = draft.sides[Number(d.side)];
      if (d.key === "team") draft.sides[Number(d.side)] = { ...emptySide(), team: target.value };
      else if (d.player !== undefined) {
        side.players = side.players.filter((n) => n !== d.player);
        if (target.checked) side.players.push(d.player);
      } else if (d.pick !== undefined) {
        const [year, round, from] = d.pick.split("|");
        side.picks = side.picks.filter((p) => !(p.year === year && p.round === Number(round) && p.from === from));
        if (target.checked) side.picks.push({ year, round: Number(round), from });
      } else if (d.number) side[d.number] = target.value === "" ? 0 : Number(target.value);
      return d.key === "team";
    }
    if (d.key) {
      draft[d.key] = target.value;
      if (d.key === "team") draft.player = "";
      return d.key === "team";
    }
    return false;
  }

  function refreshPreview() {
    const box = document.getElementById("preview");
    if (!box) return;
    const result = preview();
    box.innerHTML = result.html;
    document.getElementById("save").disabled = !result.ok || saving;
  }

  async function send(moves, done) {
    saving = true;
    try {
      const response = await fetch("/api/moves", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ revision: ctx.get().records.revision, moves }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error);
      saving = false;
      ctx.saved(body);
      done();
    } catch (error) {
      saving = false;
      message = `Not saved. ${error.message || "Check that Start MPFFL is still running."}`;
    }
    draw();
  }

  function save() {
    const move = currentMove();
    const { state, records } = ctx.get();
    if (saving || E.check(state, move).errors.length) return;
    move.id = `${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
    document.getElementById("save").disabled = true;
    send([...records.moves, move], () => {
      message = `Saved the ${move.type}.`;
      draft = { ...newDraft(move.type), period: move.period };
      window.scrollTo(0, 0);
    });
  }

  function attach(context) {
    ctx = context;
    draft = newDraft();
    ctx.host.addEventListener("change", (event) => {
      if (!event.target.closest("[data-key], [data-side]")) return;
      message = "";
      if (read(event.target)) draw();
      else refreshPreview();
    });
    ctx.host.addEventListener("input", (event) => {
      if (event.target.matches('input[type="number"], input[type="text"]')) {
        read(event.target);
        refreshPreview();
      }
    });
    ctx.host.addEventListener("click", (event) => {
      const button = event.target.closest("button[data-type], button[data-act]");
      if (!button) return;
      const { type, act } = button.dataset;
      message = "";
      if (type) {
        draft = newDraft(type);
        draw();
      } else if (act === "save") save();
      else if (act === "undo" || act === "undo-no") {
        confirmingUndo = act === "undo";
        draw();
      } else if (act === "undo-yes") {
        confirmingUndo = false;
        send(ctx.get().records.moves.slice(0, -1), () => { message = "Removed the move."; });
      }
    });
  }

  function open(editable) {
    canSave = editable;
    confirmingUndo = false;
    draw();
  }

  window.MOVES_PAGE = { attach, open };
})();
