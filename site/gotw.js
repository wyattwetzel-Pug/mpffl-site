/* Game of the Week: the page that shows it, each team's one vote on who wins, everyone's record of right and
   wrong picks, and the commissioner's list of who picked whom. Votes are kept online (database/gotw.sql), which
   also decides who may vote and when. The game counts like any other in the standings. */
(function () {
  "use strict";

  const REFRESH = 60 * 1000;

  /* { season, league, esc, avatar, link, team(id), teams(), espn(), signedIn(), isAdmin(), online,
       lineups(a, b), updated(), changed(), redraw() } */
  let ctx;
  let net = null; // what the database last said: { skew, seasons: { season: weeks } }
  let seen = "";
  let problem = ""; // why the votes could not be read: "missing" when the database step has not been run
  let picked = 0; // the week chosen from the menu, or 0 for the newest
  let ask = ""; // the team waiting to be confirmed as a pick
  let resetting = 0; // the week the commissioner is being asked about clearing
  let said = null; // the result of the last action: { text, bad }
  let busy = false;

  const esc = (v) => ctx.esc(v);
  const name = (id) => ctx.team(id)?.name || id;
  const now = () => Date.now() + (net?.skew || 0);
  const points = (n) => n.toLocaleString("en-US", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const when = (ms) => new Date(ms).toLocaleString("en-US", { weekday: "long", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short" });
  const weekInfo = (week, season = ctx.season) => net?.seasons[season]?.find((w) => w.week === week);

  /* ---------- picking the game ---------- */

  // The games of a week, as pairs of teams. In the playoffs, consolation games are passed over.
  function matchups(week) {
    const found = new Map();
    for (const team of ctx.teams()) {
      const game = team.seasons[ctx.season].find((g) => g.week === week);
      if (!game || !ctx.team(game.opponent)) continue;
      const ids = [team.id, game.opponent].sort();
      found.set(ids.join("|"), { ids, consolation: game.round === "Consolation" });
    }
    const all = [...found.values()];
    const real = all.filter((m) => !m.consolation);
    return (real.length ? real : all).map((m) => m.ids);
  }

  /* What a team has done going into a week: this season's regular season games before it,
     or for Week 1 all of last season's. */
  function basis(id, week) {
    const last = week === 1;
    const season = last ? ctx.season - 1 : ctx.season;
    const r = { w: 0, l: 0, t: 0, pf: 0, season };
    for (const g of ctx.team(id).seasons[season] || []) {
      if (g.round || g.pf === null || g.week > ctx.league.regularWeeks || (!last && g.week >= week)) continue;
      r.pf += g.pf;
      if (g.pf > g.pa) r.w++;
      else if (g.pf < g.pa) r.l++;
      else r.t++;
    }
    return r;
  }

  const better = (r) => r.w + r.t / 2;
  // The two teams of a game, the one with the better record (then more points) first.
  const ordered = (ids, week) => [...ids].sort((x, y) => {
    const [a, b] = [basis(x, week), basis(y, week)];
    return better(b) - better(a) || b.pf - a.pf;
  });
  const recordText = (r) => `${r.w}-${r.l}${r.t ? "-" + r.t : ""}`;

  /* The automatic choice: the game whose two teams have the most wins and the most points put together. Each is
     measured from the week's lowest (0) to its highest (1), so wins and points count the same. A level score goes
     to the game with more points. */
  function automatic(week) {
    const games = matchups(week).map((ids) => {
      const [a, b] = ids.map((id) => basis(id, week));
      return { ids: ordered(ids, week), wins: better(a) + better(b), pf: a.pf + b.pf };
    });
    if (!games.length) return null;
    const scale = (key) => {
      const values = games.map((g) => g[key]);
      const [low, high] = [Math.min(...values), Math.max(...values)];
      return (g) => (high - low > 1e-9 ? (g[key] - low) / (high - low) : 0);
    };
    const [wins, pf] = [scale("wins"), scale("pf")];
    for (const g of games) g.score = wins(g) + pf(g);
    return games.sort((a, b) => (Math.abs(b.score - a.score) > 1e-9 ? b.score - a.score : 0) || b.pf - a.pf ||
      name(a.ids[0]).localeCompare(name(b.ids[0])))[0];
  }

  // The choice is only made once every earlier game has a final score.
  const settledBefore = (week) => week === 1 ||
    ctx.teams().every((t) => t.seasons[ctx.season].every((g) => g.week >= week || g.pf !== null));

  // The final score of a week's game between two teams, or null while it is not decided.
  function result(season, week, a, b) {
    const game = ctx.team(a)?.seasons[season]?.find((g) => g.week === week && g.opponent === b);
    if (!game || game.pf === null) return null;
    return { scores: { [a]: game.pf, [b]: game.pa }, winner: game.pf > game.pa ? a : game.pf < game.pa ? b : "" };
  }

  /* ---------- records of picks ---------- */

  // How many winners a team has picked right and wrong. A tied game counts as neither.
  function tally(id, season) {
    const r = { right: 0, wrong: 0 };
    for (const [year, weeks] of Object.entries(net?.seasons || {})) {
      if (season && Number(year) !== season) continue;
      for (const w of weeks) {
        const vote = w.a && w.votes.find((v) => v.team === id);
        const end = vote && result(Number(year), w.week, w.a, w.b);
        if (!end?.winner) continue;
        if (vote.pick === end.winner) r.right++;
        else r.wrong++;
      }
    }
    return r;
  }
  // "3-1", or blank for a team with no decided picks.
  function record(id, season) {
    if (!ctx) return "";
    const r = tally(id, season);
    return r.right + r.wrong ? `${r.right}-${r.wrong}` : "";
  }

  /* ---------- the database ---------- */

  async function load() {
    if (!ctx?.online) return;
    const seasons = [];
    for (let s = (ctx.league.legacy?.through || ctx.season - 1) + 1; s <= ctx.season; s++) seasons.push(s);
    try {
      const views = await Promise.all(seasons.map((s) => window.ACCOUNT.rpc("gotw_view", { p_season: s })));
      net = { skew: views.length ? views[views.length - 1].now - Date.now() : 0, seasons: Object.fromEntries(seasons.map((s, i) => [s, views[i].weeks])) };
      problem = "";
    } catch (error) {
      problem = /could not find the function|does not exist/i.test(error.message) ? "missing" : error.message;
    }
    // Redraw when the votes change, or when voting opens or closes.
    const state = JSON.stringify([net?.seasons, problem, (net?.seasons[ctx.season] || []).map((w) => [w.opens <= now(), w.kickoff <= now()])]);
    if (state === seen) return;
    seen = state;
    ctx.changed();
  }

  async function send(fn, details, done) {
    if (busy) return;
    busy = true;
    said = null;
    ctx.redraw();
    try {
      await window.ACCOUNT.rpc(fn, details);
      said = { text: done };
    } catch (error) {
      said = { text: error.message, bad: true };
    }
    ask = "";
    resetting = 0;
    seen = "";
    await load();
    busy = false;
    ctx.redraw();
  }

  /* ---------- the page ---------- */

  // The weeks that can be looked at: those whose voting has opened.
  function weeks() {
    const online = net?.seasons[ctx.season];
    if (online?.length) {
      const opened = online.filter((w) => w.opens <= now()).map((w) => w.week);
      if (opened.length) return opened;
    }
    // Without the votes (such as on this computer), go as far as the week ESPN is on.
    const data = ctx.espn();
    const played = Math.max(0, ...ctx.teams().flatMap((t) => t.seasons[ctx.season].filter((g) => g.pf !== null).map((g) => g.week)));
    const latest = data?.season === ctx.season ? data.week : played + 1;
    return Array.from({ length: Math.max(1, Math.min(17, latest)) }, (_, i) => i + 1);
  }

  const button = (act, label, primary, extra = "") => `<button type="button" class="${primary ? "primary" : ""}" data-gotw="${act}"${extra}${busy ? " disabled" : ""}>${label}</button>`;

  // Votes this person may be shown. Until kickoff only their own, unless the Admin switch is on.
  const shownVotes = (info) => (!info ? [] : info.kickoff <= now() || ctx.isAdmin() ? info.votes : info.votes.filter((v) => v.team === ctx.signedIn()));

  // Who picked whom, for the commissioner.
  function whoPicked(info, ids, end) {
    const line = (label, list) => `<li><b>${label} (${list.length}):</b> ${list.length ? list.map((id) => esc(name(id))).join(", ") : "nobody"}</li>`;
    const sides = ids.map((id) => line(`Picked ${esc(name(id))}${end?.winner === id ? " ✓" : ""}`, info.votes.filter((v) => v.pick === id).map((v) => v.team)));
    const missing = ctx.teams().map((t) => t.id).filter((id) => !info.votes.some((v) => v.team === id));
    return `<ul class="gotwlist">${sides.join("")}${line(info.kickoff <= now() ? "Did not vote" : "Not voted yet", missing)}</ul>`;
  }

  function totals(info, ids) {
    const counts = ids.map((id) => info.votes.filter((v) => v.pick === id).length);
    const all = counts[0] + counts[1];
    if (!all) return '<p class="note">No team voted on this game.</p>';
    return `<div class="gotwtotals">${ids.map((id, i) => `<span><b>${counts[i]}</b> ${counts[i] === 1 ? "pick" : "picks"} ${esc(name(id))}</span>`).join("")}</div>` +
      `<div class="chance" aria-hidden="true"><i style="width:${Math.round((counts[0] / all) * 100)}%"></i></div>`;
  }

  function voting(week, ids, end) {
    if (!ctx.online) return '<p class="note">Teams vote on the league website.</p>';
    if (problem === "missing") return `<p class="note">Voting is not set up yet.${ctx.isAdmin() ? " Run the Game of the Week database step (database/gotw.sql)." : ""}</p>`;
    if (!net) return `<p class="note">${problem ? `The votes could not be read. ${esc(problem)}` : "Checking the votes…"}</p>`;
    const info = weekInfo(week);
    if (!info) return '<p class="note">There is no voting for this week.</p>';
    const me = ctx.signedIn();
    const mine = info.votes.find((v) => v.team === me);
    const message = said ? `<p class="notice${said.bad ? " bad" : ""}" role="status">${esc(said.text)}</p>` : "";
    const count = `${info.voted} of ${ctx.teams().length} teams ${info.voted === 1 ? "has" : "have"} voted.`;
    if (info.kickoff <= now()) {
      const verdict = !mine ? (me ? "Your team did not vote." : "")
        : `Your team picked <b>${esc(name(mine.pick))}</b>.${!end ? "" : !end.winner ? " The game was a tie, so it does not count."
          : mine.pick === end.winner ? ' <span class="win">Correct!</span>' : ' <span class="loss">Wrong.</span>'}`;
      return `${message}<h2>Voting is closed</h2>${verdict ? `<p>${verdict}</p>` : ""}${totals(info, ids)}`;
    }
    const closes = `<p class="note">Voting closes at the week’s first NFL kickoff: ${esc(when(info.kickoff))}. ${count}</p>`;
    let body;
    if (!window.ACCOUNT.signedIn()) body = '<p><a href="#account">Sign in</a> to vote.</p>';
    else if (!me) body = "<p>Your account needs a team before it can vote. Ask the commissioner.</p>";
    else if (mine) body = `<p>Your team picked <b>${esc(name(mine.pick))}</b>. A vote cannot be changed.</p>`;
    else if (ids.includes(ask)) {
      body = `<p>Pick <b>${esc(name(ask))}</b> to win? You get one vote and <b>cannot change it</b>.</p>` +
        `<div class="gotwbuttons">${button("vote", `Yes, pick ${esc(name(ask))}`, true)}${button("cancel", "Go back")}</div>`;
    } else {
      body = `<div class="gotwbuttons">${ids.map((id) => button("ask", `${esc(name(id))} wins`, true, ` data-pick="${id}"`)).join("")}</div>`;
    }
    return `${message}<h2>${mine ? "Your pick" : "Who wins?"}</h2>${body}${closes}`;
  }

  function side(id, week, end, match) {
    const r = basis(id, week);
    const espn = match?.sides.find((s) => s.team === id);
    const started = match?.sides.some((s) => s.score > 0);
    const known = (n) => n !== null && n !== undefined;
    let big = "";
    let lines = [];
    if (end) {
      big = end.scores[id].toFixed(2);
      lines = [end.winner === id ? "Winner" : "Final"];
    } else if (espn) {
      const chance = known(espn.win) ? `${Math.round(espn.win * 100)}% to win` : "";
      if (started) {
        big = espn.score.toFixed(2);
        lines = [known(espn.proj) ? `Proj ${espn.proj.toFixed(1)}` : "", chance];
      } else if (known(espn.proj)) {
        big = espn.proj.toFixed(1);
        lines = ["Projected", chance];
      }
    }
    return `<div class="side">${ctx.avatar(ctx.team(id))}<div class="club">${ctx.link(id)}` +
      `<span>${recordText(r)}${week === 1 ? ` in ${r.season}` : ""} · ${points(r.pf)} points</span></div>` +
      `<div class="tally">${big ? `<b>${big}</b>` : ""}${lines.filter(Boolean).map((t) => `<span>${t}</span>`).join("")}</div></div>`;
  }

  function body(week) {
    const info = weekInfo(week);
    const auto = settledBefore(week) ? automatic(week) : null;
    // Once a team has voted, that game stays the game of the week.
    const stored = info?.a && ctx.team(info.a) && ctx.team(info.b) ? ordered([info.a, info.b], week) : null;
    const ids = stored || auto?.ids;
    if (!ids) {
      const wait = settledBefore(week) ? `Week ${week}’s games are not set yet.`
        : `Waiting for the final scores of Week ${week - 1}. The game is chosen as soon as they are in.`;
      return `<section class="card matchup gotwcard"><p class="sub">${wait}</p></section>`;
    }
    const data = ctx.espn();
    const current = data?.season === ctx.season && data.week === week;
    const match = current ? data.matchups.find((m) => m.sides.length === 2 && m.sides.every((s) => ids.includes(s.team))) : null;
    const end = result(ctx.season, week, ids[0], ids[1]);
    let outlook = "";
    if (end) {
      outlook = end.winner
        ? `Final: <b>${esc(name(end.winner))}</b> won ${Object.values(end.scores).sort((x, y) => y - x).map((n) => n.toFixed(2)).join("–")}.`
        : "Final: a tie.";
    } else if (match && match.sides.every((s) => typeof s.proj === "number")) {
      const [first, second] = [...match.sides].sort((x, y) => y.proj - x.proj);
      outlook = first.proj === second.proj ? "ESPN projects an even game."
        : `ESPN’s prediction: <b>${esc(name(first.team))}</b> wins, ${first.proj.toFixed(1)} to ${second.proj.toFixed(1)}.`;
    } else if (!current) outlook = `ESPN’s prediction and the lineups appear here when ESPN moves to Week ${week}.`;
    const wins = ids.reduce((n, id) => n + better(basis(id, week)), 0);
    const total = ids.reduce((n, id) => n + basis(id, week).pf, 0);
    const chosenByRule = auto && ids.every((id) => auto.ids.includes(id));
    const why = chosenByRule ? `Chosen automatically as the game with the best mix of wins and points: ${wins} wins and ${points(total)} points between them ` +
      `${week === 1 ? `in ${ctx.season - 1}` : `going into Week ${week}`}. ` : "";
    let admin = "";
    if (ctx.isAdmin() && info) {
      if (auto && !chosenByRule) {
        admin += `<div class="notice bad"><p>The automatic pick is now ${esc(name(auto.ids[0]))} vs ${esc(name(auto.ids[1]))}, but the votes are about this game ` +
          `(first vote: ${esc(name(info.setBy))}). Clearing removes this week’s votes, and teams vote again.</p>` +
          (resetting === week ? `<div class="gotwbuttons">${button("reset-yes", "Yes, clear the votes", true)}${button("reset-no", "Keep them")}</div>`
            : `<div class="gotwbuttons">${button("reset", "Clear this week’s votes")}</div>`) + "</div>";
      }
      admin += `<h2>Who picked whom <span class="tag">Admin</span></h2>${whoPicked(info, ids, end)}`;
    }
    const lineups = match ? `<section class="card matchup gotwlineups"><div class="cardhead"><h2>Week ${week} Lineups</h2>` +
      `<a class="comparer" href="#matchup/${ids[0]}">Box score</a></div>${ctx.lineups(ids[0], ids[1])}` +
      `<p class="note"><span data-stamp>${esc(ctx.updated())}</span></p></section>` : "";
    return `<section class="card matchup gotwcard"><div class="versus">${side(ids[0], week, end, match)}<span class="vs">vs</span>${side(ids[1], week, end, match)}</div>` +
      (outlook ? `<p class="gotwoutlook">${outlook}</p>` : "") +
      `<div class="gotwvote">${voting(week, ids, end)}</div>${admin ? `<div class="gotwvote">${admin}</div>` : ""}` +
      `<p class="note">${why}It counts like any other game in the standings. Each team’s record of right and wrong picks is on its Stats tab.</p></section>${lineups}`;
  }

  function render() {
    const list = weeks();
    const week = list.includes(picked) ? picked : list[list.length - 1];
    const options = [...list].reverse().map((w) => `<option value="${w}"${w === week ? " selected" : ""}>Week ${w}</option>`).join("");
    return `<div class="gotw"><div class="divhead"><div><h1>Game of the Week</h1><p class="sub"><a href="#home">← Back to Standings</a></p></div>` +
      `<div class="toggle"><select class="yearpick on" id="gotw-week" aria-label="Week">${options}</select></div></div>${body(week)}</div>`;
  }

  /* ---------- the commissioner's results, on the Account page ---------- */

  function adminCard() {
    if (!ctx?.online || !ctx.isAdmin()) return "";
    const card = (inside) => `<section class="card account gotwadmin"><h2>Game of the Week votes</h2>${inside}</section>`;
    if (problem === "missing") return card('<p class="note">Run the Game of the Week database step (database/gotw.sql) to start voting.</p>');
    if (!net) return card(`<p class="note">${problem ? `The votes could not be read. ${esc(problem)}` : "Checking the votes…"}</p>`);
    const list = (net.seasons[ctx.season] || []).filter((w) => w.a || (w.opens <= now() && w.kickoff > now())).reverse();
    const blocks = list.map((info) => {
      if (!info.a) return `<div class="gotwweek"><h3>Week ${info.week}</h3><p class="note">Voting is open. No team has voted yet.</p></div>`;
      const ids = [info.a, info.b];
      const end = result(ctx.season, info.week, info.a, info.b);
      const state = end ? (end.winner ? `Final: ${esc(name(end.winner))} won ${ids.map((id) => end.scores[id]).sort((x, y) => y - x).map((n) => n.toFixed(2)).join("–")}.` : "Final: a tie.")
        : info.kickoff > now() ? `Voting is open until ${esc(when(info.kickoff))}.` : "Voting is closed. Waiting for the final score.";
      return `<div class="gotwweek"><h3>Week ${info.week}: ${esc(name(info.a))} vs ${esc(name(info.b))}</h3><p class="note">${state}</p>${whoPicked(info, ids, end)}</div>`;
    }).join("");
    const records = ctx.teams().map((t) => ({ t, r: tally(t.id, ctx.season) })).filter(({ r }) => r.right + r.wrong)
      .sort((a, b) => b.r.right - a.r.right || a.r.wrong - b.r.wrong || a.t.name.localeCompare(b.t.name));
    const table = records.length ? `<h3>${ctx.season} pick records</h3><div class="scroll"><table><thead><tr><th>Team</th><th class="num">Right</th><th class="num">Wrong</th></tr></thead><tbody>` +
      `${records.map(({ t, r }) => `<tr><td class="player">${esc(t.name)}</td><td class="num">${r.right}</td><td class="num">${r.wrong}</td></tr>`).join("")}</tbody></table></div>` : "";
    return card((blocks || '<p class="note">No votes yet.</p>') + table);
  }

  /* ---------- pressing things ---------- */

  function press(el) {
    const act = el.dataset.gotw;
    const list = weeks();
    const week = list.includes(picked) ? picked : list[list.length - 1];
    if (act === "ask") { ask = el.dataset.pick; said = null; }
    else if (act === "cancel") ask = "";
    else if (act === "reset") resetting = week;
    else if (act === "reset-no") resetting = 0;
    else if (act === "reset-yes") {
      send("gotw_reset", { p_season: ctx.season, p_week: week }, "This week’s votes are cleared.");
      return;
    } else if (act === "vote") {
      const info = weekInfo(week);
      const ids = info?.a ? [info.a, info.b] : automatic(week)?.ids;
      if (!ids?.includes(ask)) return;
      send("gotw_vote", { p_season: ctx.season, p_week: week, p_a: ids[0], p_b: ids[1], p_pick: ask }, "Your vote is in.");
      return;
    }
    ctx.redraw();
    document.querySelector('.gotwvote button[data-gotw]')?.focus({ preventScroll: true });
  }

  function attach(context) {
    ctx = context;
    document.addEventListener("click", (event) => {
      const el = event.target.closest("button[data-gotw]");
      if (el) press(el);
    });
    document.addEventListener("change", (event) => {
      if (event.target.id !== "gotw-week") return;
      picked = Number(event.target.value);
      ask = "";
      said = null;
      resetting = 0;
      ctx.redraw();
      document.getElementById("gotw-week")?.focus({ preventScroll: true });
    });
    // A choice or message belongs to the visit it was made on.
    window.addEventListener("hashchange", () => {
      ask = "";
      said = null;
      resetting = 0;
      if (!location.hash.startsWith("#gotw")) picked = 0;
      if (/^#(gotw|account)/.test(location.hash)) load();
    });
    if (!ctx.online) return;
    setInterval(() => { if (document.visibilityState === "visible") load(); }, REFRESH);
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") load(); });
  }

  window.GOTW = { attach, load, render, record, adminCard };
})();
