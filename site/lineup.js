/* A team's Lineup tab (this week's fantasy matchup and the full ESPN roster) and the League page of all matchups.
   Your own team can move players between spots. Those moves are kept in this browser only: nothing is sent to ESPN. */
(function () {
  "use strict";

  let h; // helpers handed over by app.js
  let moving = null; // { team, name } of the player waiting for a new spot
  let dropped = ""; // why saved moves were thrown away, shown once
  const FITS = { QB: ["QB"], RB: ["RB"], WR: ["WR"], TE: ["TE"], K: ["K"], "D/ST": ["D/ST"], FLEX: ["RB", "WR", "TE"], SFLEX: ["QB", "RB", "WR", "TE"] };

  const dash = "—";
  const number = (n) => n !== null && n !== undefined;
  const one = (n) => (number(n) ? n.toFixed(1) : dash);
  // Real scores keep two decimals when they have them: 24.96, but 8.3 and 0.0.
  const score = (n) => (number(n) ? n.toFixed(2).replace(/0$/, "") : dash);
  const ordinal = (n) => n + (["th", "st", "nd", "rd"][n % 100 > 10 && n % 100 < 14 ? 0 : n % 10] || "th");
  const plain = (name) => name.toLowerCase().replace(/[^a-z ]/g, "").split(" ")
    .filter((word) => !["jr", "sr", "ii", "iii", "iv", "v"].includes(word)).join("");
  const recordText = ([w, l, t]) => `${w}-${l}${t ? "-" + t : ""}`;

  // The contract this team holds on a player, from the league sheet plus recorded moves.
  const contract = (team, p) => team.players.find((c) => (p.sleeper && c.sleeper === p.sleeper) || plain(c.name) === plain(p.name));

  const played = (p) => Boolean(p.game) && p.game.state !== "pre";
  const points = (p) => (played(p) && number(p.points) ? score(p.points) : "--");
  const kickoff = (ms) => new Date(ms).toLocaleString("en-US", { weekday: "short", hour: "numeric", minute: "2-digit" }).replace(",", "");

  function gameText(p) {
    const g = p.game;
    if (!g) return "";
    if (g.state === "pre") return kickoff(g.start);
    const tally = `${g.us}-${g.them}`;
    if (g.state === "in") return `${tally}, ${g.detail.replace(" - ", " ")}`;
    return `${g.us > g.them ? "W" : g.us < g.them ? "L" : "T"} ${tally}`;
  }

  function who(p) {
    const id = p.sleeper ? ` data-sleeper="${h.esc(p.sleeper)}"` : "";
    const injury = p.injury ? ` <span class="injury">${h.esc(p.injury)}</span>` : "";
    const nfl = p.nfl === "WSH" ? "WAS" : p.nfl; // the logos use the other spelling
    const when = p.game ? `${p.game.opp} ${gameText(p)}` : "Bye";
    return `<button type="button" class="playerlink" data-player="${h.esc(p.name)}"${id}>${h.face(p.name)}<span>` +
      `<span class="pname">${h.esc(p.name)}</span>${injury}<small>${p.nfl === "FA" ? "" : h.badge(nfl)}${h.esc(p.nfl)} ${h.esc(p.pos)}` +
      `<span class="phone">${h.esc(when)}</span></small></span></button>`;
  }

  /* ---------- your own moves ---------- */

  const storageKey = (teamId) => `mpffl.lineup.${teamId}`;
  function readPlan(teamId, week) {
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey(teamId)));
      return saved && saved.week === week ? saved.slots : {};
    } catch { return plans[teamId]?.week === week ? plans[teamId].slots : {}; }
  }
  const plans = {}; // a copy for when the browser blocks storage
  function writePlan(teamId, week, slots) {
    plans[teamId] = { week, slots };
    try {
      if (Object.keys(slots).length) localStorage.setItem(storageKey(teamId), JSON.stringify(plans[teamId]));
      else localStorage.removeItem(storageKey(teamId));
    } catch { /* the moves last until reload */ }
  }

  const capacity = (data, slot) => data.slots.find(([name]) => name === slot)?.[1] || 0;
  // The injured reserve spot takes players who are out or on injured reserve, as on ESPN.
  const eligible = (p, slot) => slot === "Bench" || (slot === "IR" ? ["O", "IR"].includes(p.injury) : Boolean(FITS[slot]?.includes(p.pos)));

  // The ESPN roster with your saved moves applied. Moves that no longer fit are discarded.
  function planned(data, teamId) {
    const espn = data.teams[teamId].players;
    const slots = readPlan(teamId, data.week);
    const players = espn.map((p) => ({ ...p, espnSlot: p.slot, slot: slots[p.name] || p.slot }));
    const changed = players.filter((p) => p.slot !== p.espnSlot);
    const count = (list, slot, field) => list.filter((p) => p[field] === slot).length;
    const broken = changed.some((p) => played(p) || !eligible(p, p.slot) ||
      count(players, p.slot, "slot") > Math.max(capacity(data, p.slot), count(players, p.slot, "espnSlot")));
    if (broken) {
      writePlan(teamId, data.week, {});
      dropped = "Your saved moves no longer fit (a game started or ESPN changed), so the ESPN lineup is shown.";
      return { players: espn.map((p) => ({ ...p, espnSlot: p.slot })), changed: [] };
    }
    return { players, changed };
  }

  // Whether the player can go to a spot, swapping with whoever is in it.
  function canMove(data, players, from, slot, other) {
    if (slot === from.slot || played(from) || !eligible(from, slot)) return false;
    if (other) return !played(other) && eligible(other, from.slot);
    return players.filter((p) => p.slot === slot).length < capacity(data, slot);
  }

  function move(teamId, name, slot, otherName) {
    const { data } = h.espn();
    const { players } = planned(data, teamId);
    const from = players.find((p) => p.name === name);
    const other = players.find((p) => p.name === otherName);
    if (!from || !canMove(data, players, from, slot, other)) return;
    if (other) other.slot = from.slot;
    from.slot = slot;
    writePlan(teamId, data.week, Object.fromEntries(players.filter((p) => p.slot !== p.espnSlot).map((p) => [p.name, p.slot])));
  }

  // The position label on a row: plain for other teams, a button on your own.
  function slotCell(edit, slot, p) {
    const label = h.esc(slot);
    if (!edit) return `<span class="slot">${label}</span>`;
    const { data, players, from } = edit;
    const act = (attributes, cls, aria) => `<button type="button" class="slot ${cls}" ${attributes} aria-label="${h.esc(aria)}">${label}</button>`;
    if (from) {
      if (p && p.name === from.name) return act(`data-move="${h.esc(p.name)}" aria-pressed="true"`, "moving", `Stop moving ${p.name}`);
      return canMove(data, players, from, slot, p)
        ? act(`data-to="${label}" data-with="${h.esc(p?.name || "")}"`, "target", `Move ${from.name} to ${slot}${p ? `, swapping with ${p.name}` : ""}`)
        : `<span class="slot off">${label}</span>`;
    }
    if (!p) return `<span class="slot">${label}</span>`;
    return played(p) ? `<span class="slot off" title="Locked: this game has started">${label}</span>`
      : act(`data-move="${h.esc(p.name)}"`, "movable", `Move ${p.name} from ${slot}`);
  }

  // Starting spots in ESPN's order, each with the player in it (or nobody).
  function starters(data, roster) {
    return data.slots.filter(([slot]) => slot !== "Bench" && slot !== "IR").flatMap(([slot, count]) => {
      const inSlot = roster.players.filter((p) => p.slot === slot);
      return Array.from({ length: Math.max(count, inSlot.length) }, (_, i) => ({ slot, p: inSlot[i] }));
    });
  }

  const sum = (list, field) => list.reduce((total, p) => total + (p && number(p[field]) ? p[field] : 0), 0);

  /* What each player on a roster is paid: the contract, or for a 1-year deal the auction bid ($0 for a player
     who was not auctioned), which ends with this season. */
  function deals(team) {
    const single = new Map(h.oneYearPlayers(team.id).map((p) => [p.name, p.salary]));
    return (p) => contract(team, p) || h.league.teams.map((other) => contract(h.team(other.id), p)).find(Boolean) ||
      (single.has(p.name) ? { salary: single.get(p.name), through: h.league.season } : undefined);
  }

  function row(deal, slot, p, edit) {
    const label = `<td>${slotCell(edit, slot, p)}</td>`;
    if (!p) return `<tr>${label}<td class="player vacant">Empty</td><td colspan="10"></td></tr>`;
    const held = deal(p);
    const tough = !p.against ? "" : p.against <= 10 ? "loss" : p.against >= 21 ? "win" : "";
    return `<tr>${label}<td class="player">${who(p)}</td>` +
      `<td class="extra when">${p.game ? h.esc(p.game.opp) : "BYE"}<small>${h.esc(gameText(p))}</small></td>` +
      `<td class="num">${one(p.proj)}</td><td class="num points">${points(p)}</td>` +
      `<td class="num extra divide">${p.against ? `<span class="${tough}">${ordinal(p.against)}</span>` : dash}</td>` +
      `<td class="num extra">${p.rank || dash}</td><td class="num extra">${score(p.total)}</td>` +
      `<td class="num extra">${one(p.average)}</td><td class="num extra">${score(p.last)}</td>` +
      `<td class="num divide">${held ? h.amount(held.salary) : dash}</td><td class="num extra">${held ? held.through : dash}</td></tr>`;
  }

  function lineupTable(data, team, roster, edit) {
    const first = starters(data, roster);
    const chosen = first.map((s) => s.p).filter(Boolean);
    const anyPlayed = chosen.some(played);
    const deal = deals(team);
    const salary = (list) => list.reduce((total, p) => total + (deal(p)?.salary || 0), 0);
    const totals = `<tr class="totals"><td></td><td>Starters</td><td class="extra"></td>` +
      `<td class="num">${sum(chosen, "proj").toFixed(1)}</td><td class="num">${anyPlayed ? score(sum(chosen.filter(played), "points")) : "--"}</td>` +
      `<td class="extra divide"></td><td class="extra"></td><td class="num extra">${sum(chosen, "total").toFixed(1)}</td>` +
      `<td class="num extra">${sum(chosen, "average").toFixed(1)}</td><td class="num extra">${score(sum(chosen, "last"))}</td>` +
      `<td class="num divide">${h.amount(salary(chosen))}</td><td class="extra"></td></tr>`;
    const rest = ["Bench", "IR"].flatMap((slot) => {
      const rows = roster.players.filter((p) => p.slot === slot).map((p) => row(deal, slot, p, edit));
      // While moving, show an open bench or injured reserve spot if the player can take it.
      if (edit?.from && canMove(data, roster.players, edit.from, slot)) rows.push(row(deal, slot, undefined, edit));
      return rows;
    });
    const headings = [["Slot"], ["Player"], ["Game", 0, 1], ["Proj", 1], ["Score", 1], ["Opp<br>rank", 1, 1],
      ["Pos<br>rank", 1, 1], ["Points", 1, 1], ["Avg", 1, 1], ["Last", 1, 1], ["Salary", 1], ["Thru", 1, 1]];
    return h.table(headings, [...first.map((s) => row(deal, s.slot, s.p, edit)), totals, ...rest]);
  }

  function compareTable(data, mine, theirs) {
    const left = starters(data, mine);
    const right = starters(data, theirs);
    const side = (p, cls) => (p
      ? [`<td class="player ${cls}">${who(p)}</td>`, `<td class="num"><b>${points(p)}</b><small>proj ${one(p.proj)}</small></td>`]
      : [`<td class="player vacant ${cls}">Empty</td>`, "<td></td>"]);
    const rows = left.map(({ slot, p }, i) => {
      const [name, pts] = side(p, "");
      const [otherName, otherPts] = side(right[i]?.p, "far");
      return `<tr>${name}${pts}<td class="middle"><span class="slot">${h.esc(slot)}</span></td>${otherPts}${otherName}</tr>`;
    });
    return `<div class="scroll"><table class="compare"><tbody>${rows.join("")}</tbody></table></div>`;
  }

  // "shown" holds the rosters to compare: ESPN's, or with your own moves applied.
  function matchup(data, team, shown, moved) {
    const title = `<h2>Week ${data.week} Matchup</h2>`;
    const match = data.matchups.find((m) => m.sides.some((s) => s.team === team.id));
    const mine = match?.sides.find((s) => s.team === team.id);
    const other = match?.sides.find((s) => s.team !== team.id);
    if (!mine || !other) return `<section class="card matchup">${title}<p class="sub">No matchup this week.</p></section>`;
    const chance = (s) => (!match.decided && number(s.win) ? `${Math.round(s.win * 100)}% to win` : "");
    const result = (a, b) => (!match.decided ? "" : a.score > b.score ? "Winner" : "");
    const column = (s, against) => {
      const club = h.team(s.team);
      const roster = data.teams[s.team];
      return `<div class="side">${h.avatar(club)}<div class="club">${h.link(s.team)}<span>${recordText(roster.record)}</span></div>` +
        `<div class="tally"><b>${s.score.toFixed(2)}</b><span>${number(s.proj) && !match.decided ? `Proj ${s.proj.toFixed(1)}` : result(s, against)}</span>` +
        `<span>${chance(s)}</span></div></div>`;
    };
    const bar = !match.decided && number(mine.win)
      ? `<div class="chance" aria-hidden="true"><i style="width:${Math.round(mine.win * 100)}%"></i></div>` : "";
    return `<section class="card matchup"><div class="cardhead">${title}` +
      '<a class="comparer" href="#league">League</a></div>' +
      `<div class="versus">${column(mine, other)}<span class="vs">vs</span>${column(other, mine)}</div>${bar}` +
      compareTable(data, shown(team.id), shown(other.team)) +
      (moved ? '<p class="note">These lineups include your moves that are not on ESPN yet. The scores above are ESPN’s.</p>' : "") + "</section>";
  }

  function updatedText() {
    const { data, live } = h.espn();
    const when = new Date(data.updated).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
    if (window.MPFFL_ONLINE) return live ? `Live from your ESPN league, checked ${when}.` : `From your ESPN league, updated ${when}.`;
    return live ? `Live from your ESPN league, checked ${when}.`
      : `Saved copy from ESPN, ${when}. Open the site with "Start MPFFL" for live updates.`;
  }

  // What to say above your own lineup: how to move, or which moves still need making on ESPN.
  function moveNotes(data, team, changed, from) {
    const lost = dropped ? `<p class="notice bad" role="alert">${h.esc(dropped)}</p>` : "";
    dropped = "";
    const hint = from ? `<p class="movehint" role="status">Tap a highlighted position to move <b>${h.esc(from.name)}</b>, or tap their position again to cancel.</p>`
      : changed.length ? "" : '<p class="movehint">Tap a position next to a player to move them.</p>';
    if (!changed.length) return lost + hint;
    const list = changed.map((p) => `<li><b>${h.esc(p.name)}</b>: ${h.esc(p.espnSlot)} → ${h.esc(p.slot)}</li>`).join("");
    const url = data.teams[team.id].url || "https://fantasy.espn.com/football/";
    return `${lost}<div class="notice unsent"><p><b>Not changed on ESPN.</b> These moves are saved ${window.MPFFL_ONLINE ? "in this browser" : "on this site"} only. ` +
      `Make them on ESPN too, or your ESPN lineup is the one that scores.</p><ul>${list}</ul>` +
      `<a href="${h.esc(url)}" target="_blank" rel="noopener noreferrer">Open your ESPN team</a>` +
      `<button type="button" data-reset>Undo all moves</button></div>${hint}`;
  }

  // This week's ESPN roster for a team, or a card saying it has not loaded (with "extra" beside the title).
  function loaded(team, title, extra = "") {
    const { data } = h.espn();
    const roster = data?.teams[team.id];
    if (roster && data.season === h.league.season) return { data, roster };
    return { missing: `<section class="card lineup"><div class="cardhead"><h2>${title}</h2>${extra}</div><p class="sub">The ESPN lineup has not loaded yet. ` +
      `${window.MPFFL_ONLINE ? "Try again in a few minutes." : 'Open the site with "Start MPFFL" while connected to the internet.'}</p></section>` };
  }

  // The Lineup tab. "picker" is the year menu, which sits beside the title.
  function render(team, picker = "") {
    const { data, roster, missing } = loaded(team, "Lineup", picker);
    if (missing) return missing;
    const mine = team.id === h.signedIn();
    let shown = roster;
    let edit;
    let notes = "";
    if (mine) {
      const { players, changed } = planned(data, team.id);
      const from = moving?.team === team.id ? players.find((p) => p.name === moving.name && !played(p)) : undefined;
      if (!from) moving = null;
      shown = { ...roster, players };
      edit = { data, players, from };
      notes = moveNotes(data, team, changed, from);
    }
    return `<section class="card lineup"><div class="cardhead"><h2>Week ${data.week} Lineup</h2>${picker}</div>${notes}${lineupTable(data, team, shown, edit)}` +
      `<p class="note"><span data-stamp>${h.esc(updatedText())}</span> Contract salaries come from your league sheet; 1-year salaries are the auction price, or $0 for a player who was not in the auction. “Thru” is the last year of the deal.</p></section>`;
  }

  // The Matchup tab: this week's two lineups side by side.
  function versus(team) {
    const { data, missing } = loaded(team, "Matchup");
    if (missing) return missing;
    const me = h.signedIn();
    // Either side of the comparison may be your team.
    let moved = false;
    const compared = (id) => {
      if (id !== me) return data.teams[id];
      const plan = planned(data, id);
      moved = moved || plan.changed.length > 0;
      return { ...data.teams[id], players: plan.players };
    };
    const opponent = data.matchups.find((m) => m.sides.some((s) => s.team === team.id))?.sides.find((s) => s.team !== team.id);
    const playing = [team.id, opponent?.team].includes(me) && Boolean(data.teams[me]) && planned(data, me).changed.length > 0;
    return matchup(data, team, compared, playing);
  }

  /* ---------- the League page: every matchup this week ---------- */

  function matchCard(data, match, me) {
    // Your own matchup reads with you on top.
    const sides = [...match.sides].sort((a, b) => (b.team === me) - (a.team === me));
    const leader = Math.max(...sides.map((s) => s.score));
    const rows = sides.map((s) => {
      const club = h.team(s.team);
      const detail = match.decided ? (s.score === leader ? "Winner" : "")
        : [number(s.proj) ? `Proj ${s.proj.toFixed(1)}` : "", number(s.win) ? `${Math.round(s.win * 100)}% to win` : ""].filter(Boolean).join(" · ");
      return `<span class="matchside">${h.avatar(club)}<span class="club"><b>${h.esc(club.name)}</b><small>${recordText(data.teams[s.team].record)}</small></span>` +
        `<span class="tally"><b>${s.score.toFixed(2)}</b><small>${detail}</small></span></span>`;
    }).join("");
    const own = sides[0].team === me;
    return `<a class="card matchcard${own ? " own" : ""}" href="#matchup/${sides[0].team}" ` +
      `aria-label="${h.esc(sides.map((s) => h.team(s.team).name).join(" against "))}: see both lineups">${rows}</a>`;
  }

  function league() {
    const { data } = h.espn();
    if (!data || data.season !== h.league.season) {
      return '<h1>Matchups</h1><p class="sub">This week’s matchups have not loaded yet. ' +
        `${window.MPFFL_ONLINE ? "Try again in a few minutes." : 'Open the site with "Start MPFFL".'}</p>`;
    }
    const me = h.signedIn();
    const has = (m) => m.sides.some((s) => s.team === me);
    const cards = data.matchups.filter((m) => m.sides.length === 2).sort((a, b) => has(b) - has(a)).map((m) => matchCard(data, m, me)).join("");
    return `<h1>Matchups</h1><p class="sub">Week ${data.week}, ${data.season}. Tap a matchup to compare the lineups.</p>` +
      `<div class="leaguewide">${cards || '<p class="sub">No matchups this week.</p>'}</div>` +
      `<p class="sub updated" data-stamp>${h.esc(updatedText())}</p>`;
  }

  /* ---------- one matchup, laid out like a box score ---------- */

  function playerRow(slot, p) {
    const label = `<td class="slotname">${h.esc(slot)}</td>`;
    if (!p) return `<tr>${label}<td class="player vacant">Empty</td><td class="extra first"></td><td class="extra"></td><td class="num">--</td><td class="num total">--</td></tr>`;
    const status = p.game ? gameText(p) : "";
    return `<tr>${label}<td class="player">${who(p)}</td><td class="extra first opp">${p.game ? h.esc(p.game.opp) : "BYE"}</td>` +
      `<td class="extra${p.game?.state === "in" ? " playing" : ""}">${h.esc(status) || "--"}</td>` +
      `<td class="num">${number(p.proj) ? p.proj.toFixed(1) : "--"}</td><td class="num total">${points(p)}</td></tr>`;
  }

  function boxTable(data, title, rows, totals) {
    const head = `<thead><tr class="groups"><th colspan="2">${title}</th><th colspan="3" class="first">NFL Week ${data.week}</th><th class="total">Total</th></tr>` +
      '<tr><th>Slot</th><th>Player</th><th class="extra first">Opp</th><th class="extra">Status</th><th class="num">Proj</th><th class="num total">Fpts</th></tr></thead>';
    const foot = totals ? `<tfoot><tr><td></td><td>Totals</td><td class="extra first"></td><td class="extra"></td>` +
      `<td class="num">${totals[0]}</td><td class="num total">${totals[1]}</td></tr></tfoot>` : "";
    return `<div class="scroll"><table class="box">${head}<tbody>${rows.join("")}</tbody>${foot}</table></div>`;
  }

  function boxScore(data, side) {
    const club = h.team(side.team);
    const roster = data.teams[side.team];
    const first = starters(data, roster);
    const chosen = first.map((s) => s.p).filter(Boolean);
    const totals = [sum(chosen, "proj").toFixed(1), chosen.some(played) ? score(sum(chosen.filter(played), "points")) : "--"];
    const rest = ["Bench", "IR"].flatMap((slot) => roster.players.filter((p) => p.slot === slot).map((p) => playerRow(slot, p)));
    return `<div class="boxteam"><h2>${h.avatar(club)}${h.esc(club.name)} Box Score</h2>` +
      boxTable(data, "Starters", first.map((s) => playerRow(s.slot, s.p)), totals) + boxTable(data, "Bench", rest) + "</div>";
  }

  // Who is on the field, who is still to play, and how much playing time the starters have left.
  function progress(data, side) {
    const chosen = starters(data, data.teams[side.team]).map((s) => s.p).filter((p) => p?.game);
    const playing = chosen.filter((p) => p.game.state === "in").length;
    const waiting = chosen.filter((p) => p.game.state === "pre").length;
    const minutes = chosen.every((p) => number(p.game.left)) ? Math.floor(chosen.reduce((total, p) => total + p.game.left, 0)) : dash;
    const item = (label, value, cls = "") => `<span>${label}: <b class="${cls}">${value}</b></span>`;
    return item("Currently playing", playing, playing ? "live" : "") + item("Yet to play", waiting) +
      item("Proj total", number(side.proj) ? side.proj.toFixed(1) : dash) + item("Mins left", minutes);
  }

  function boxscore(teamId) {
    const { data } = h.espn();
    const back = '<p class="back"><a href="#league">← All matchups</a></p>';
    const match = data?.season === h.league.season && data.matchups.find((m) => m.sides.length === 2 && m.sides.some((s) => s.team === teamId));
    if (!match) return `${back}<section class="card boxscore"><p class="sub">This matchup is not available.</p></section>`;
    // The team asked for goes on the left.
    const sides = [...match.sides].sort((a, b) => (b.team === teamId) - (a.team === teamId));
    const live = !match.decided && sides.some((s) => data.teams[s.team].players.some((p) => p.slot !== "Bench" && p.slot !== "IR" && played(p)));
    const header = sides.map((s) => {
      const club = h.team(s.team);
      const [w, l, t] = data.teams[s.team].record;
      return `<div class="boxside">${h.avatar(club)}<div><h1>${h.link(s.team)}</h1>` +
        `<p>${w}-${l}-${t}, ${ordinal(h.place(s.team))} in ${h.esc(club.division)} Division</p></div></div>`;
    });
    const [left, right] = sides.map((s) => `<b>${s.score.toFixed(1)}</b>`);
    const state = match.decided ? "Final" : live ? "Live" : "vs";
    const unsent = sides.some((s) => s.team === h.signedIn()) && planned(data, h.signedIn()).changed.length;
    return `${back}<section class="card boxscore"><div class="boxhead">${header[0]}` +
      `<div class="boxscores">${left}<em class="${live ? "live" : ""}">${state}</em>${right}</div>${header[1]}</div>` +
      `<div class="boxprogress"><div>${progress(data, sides[0])}</div><div>${progress(data, sides[1])}</div></div></section>` +
      `<section class="card boxscore"><div class="boxes">${sides.map((s) => boxScore(data, s)).join("")}</div>` +
      `<p class="note"><span data-stamp>${h.esc(updatedText())}</span>${unsent ? " Your moves that are not on ESPN yet are not shown here." : ""}</p></section>`;
  }

  window.LINEUP = {
    versus,
    league,
    boxscore,
    attach(helpers) {
      h = helpers;
      const page = document.getElementById("page");
      const focus = (name) => [...page.querySelectorAll("button[data-move]")].find((b) => b.dataset.move === name)?.focus({ preventScroll: true });
      page.addEventListener("click", (event) => {
        const button = event.target.closest("button[data-move], button[data-to], button[data-reset]");
        if (!button) return;
        const teamId = h.signedIn();
        if (button.hasAttribute("data-reset")) {
          moving = null;
          writePlan(teamId, h.espn().data.week, {});
          h.redraw();
        } else if (button.hasAttribute("data-move")) {
          const name = button.dataset.move;
          moving = moving?.name === name ? null : { team: teamId, name };
          h.redraw();
          focus(name);
        } else if (moving) {
          const { name } = moving;
          move(teamId, name, button.dataset.to, button.dataset.with);
          moving = null;
          h.redraw();
          focus(name);
        }
      });
      document.addEventListener("keydown", (event) => {
        if (event.key !== "Escape" || !moving || !page.querySelector(".lineup")) return;
        moving = null;
        h.redraw();
      });
      window.addEventListener("hashchange", () => { moving = null; }, true);
    },
    render,
    // A team's ESPN starters (in ESPN's order) and bench, and when ESPN was last read (for the Game of the Week).
    roster: (id) => {
      const { data } = h.espn();
      return { starters: starters(data, data.teams[id]), bench: data.teams[id].players.filter((p) => p.slot === "Bench" || p.slot === "IR") };
    },
    updated: updatedText,
    // Refresh only the "checked at" line when nothing else has changed.
    stamp(root) {
      const line = root.querySelector("[data-stamp]");
      if (line) line.textContent = updatedText();
    },
  };
})();
