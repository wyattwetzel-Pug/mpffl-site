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

  const storageKey = (teamId) => `${window.GUEST ? `league-site.${window.GUEST.id}` : "mpffl"}.lineup.${teamId}`;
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
    const slots = data.bestBall ? {} : readPlan(teamId, data.week); // nobody sets a best ball lineup here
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
    const text = slot === "SFLEX" ? "S FLEX" : label;
    const color = COLORS[slot] ? ` s-${COLORS[slot]}` : "";
    if (!edit) return `<span class="slot${color}">${text}</span>`;
    const { data, players, from } = edit;
    const act = (attributes, cls, aria) => `<button type="button" class="slot${color} ${cls}" ${attributes} aria-label="${h.esc(aria)}">${text}</button>`;
    if (from) {
      if (p && p.name === from.name) return act(`data-move="${h.esc(p.name)}" aria-pressed="true"`, "moving", `Stop moving ${p.name}`);
      return canMove(data, players, from, slot, p)
        ? act(`data-to="${label}" data-with="${h.esc(p?.name || "")}"`, "target", `Move ${from.name} to ${slot}${p ? `, swapping with ${p.name}` : ""}`)
        : `<span class="slot${color} off">${text}</span>`;
    }
    if (!p) return `<span class="slot${color}">${text}</span>`;
    return played(p) ? `<span class="slot${color} locked" title="Locked: this game has started">${text}</span>`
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

  // One line of the Lineup tab, laid out like the owner's picture. "Rank" is how the opponent ranks against the position.
  function row(slot, p, edit) {
    const label = `<td>${slotCell(edit, slot, p)}</td>`;
    if (!p) return `<tr>${label}<td class="player vacant">Empty</td><td colspan="4"></td></tr>`;
    const tough = !p.against ? "" : p.against <= 10 ? "loss" : p.against >= 21 ? "win" : "";
    const id = p.sleeper ? ` data-sleeper="${h.esc(p.sleeper)}"` : "";
    const injury = p.injury ? ` <span class="injury">${h.esc(p.injury)}</span>` : "";
    return `<tr>${label}<td class="player"><button type="button" class="playerlink" data-player="${h.esc(p.name)}"${id}>${h.face(p.name)}` +
      `<span><span class="pname">${h.esc(p.name)}</span>${injury}</span></button></td>` +
      `<td class="lu-opp" title="${h.esc(gameText(p))}">${p.game ? h.esc(p.game.opp) : "BYE"}</td>` +
      `<td class="num">${one(p.proj)}</td><td class="num points">${points(p)}</td>` +
      `<td class="lu-rank">${p.against ? `<span class="${tough}">${ordinal(p.against)}</span>` : dash}</td></tr>`;
  }
  const lineupTable = (rows) => h.table([["Pos"], ["Player"], ["Opp"], ["Proj", 1], ["Score", 1], ["Rank"]], rows);

  // Everyone not starting. While moving a player, an open bench or injured reserve spot shows if they can take it.
  function benchRows(data, roster, edit) {
    return ["Bench", "IR"].flatMap((slot) => {
      const rows = roster.players.filter((p) => p.slot === slot).map((p) => row(slot, p, edit));
      if (edit?.from && canMove(data, roster.players, edit.from, slot)) rows.push(row(slot, undefined, edit));
      return rows;
    });
  }

  /* ---------- the Matchup tab ---------- */

  // This week's matchup for a team: its side and the other one.
  function pairing(data, teamId) {
    const match = data.matchups.find((m) => m.sides.some((s) => s.team === teamId));
    const mine = match?.sides.find((s) => s.team === teamId);
    const other = match?.sides.find((s) => s.team !== teamId);
    return mine && other ? { match, mine, other } : null;
  }
  const underWay = ({ match, mine, other }) => match.decided || mine.score > 0 || other.score > 0;
  const chances = ({ match, mine, other }) => {
    if (match.decided || !number(mine.win)) return null;
    const first = Math.round(mine.win * 100);
    return [first, number(other.win) ? Math.round(other.win * 100) : 100 - first];
  };
  const COLORS = { QB: "qb", RB: "rb", WR: "wr", TE: "te", FLEX: "flex", SFLEX: "sflex", "D/ST": "dst", K: "k" };
  const against = (p) => {
    const opp = p.game?.opp;
    if (!opp) return "BYE";
    return opp.startsWith("@") ? `@ ${opp.slice(1)}` : `vs ${opp.replace(/^vs\.? */, "")}`;
  };
  const laurel = (side) => `<img class="mu-leaf ${side}" src="art/laurel.svg" alt="">`;

  // One team's starters. "side" is its half of the matchup; the figure shown for a player is their points once their game starts.
  function starterCard(data, side, roster, moved) {
    const chosen = starters(data, roster);
    const players = chosen.map((s) => s.p).filter(Boolean);
    const live = players.some(played);
    const projected = !moved && number(side.proj) ? side.proj : sum(players, "proj");
    const rows = chosen.map(({ slot, p }) => {
      const label = `<td><span class="mu-pos ${COLORS[slot] || "flex"}">${h.esc(slot)}</span></td>`;
      if (!p) return `<tr>${label}<td class="player vacant" colspan="3">Empty</td></tr>`;
      const figure = played(p) ? `<b>${points(p)}</b><small>proj ${one(p.proj)}</small>`
        : live ? `<b class="waiting">${one(p.proj)}</b><small>proj</small>` : `<b>${one(p.proj)}</b>`;
      return `<tr>${label}<td class="player">${who(p)}</td><td class="mu-opp">${h.esc(against(p))}` +
        `${played(p) ? `<small>${h.esc(gameText(p))}</small>` : ""}</td><td class="mu-num">${figure}</td></tr>`;
    }).join("");
    const club = h.team(side.team);
    const total = live ? `Score <b>${sum(players.filter(played), "points").toFixed(2)}</b>` : `Proj <b>${projected.toFixed(1)}</b>`;
    return `<section class="card mu-lineup"><header>${window.HELMETS.has(side.team) ? "" : '<img class="mu-wreath" src="art/laurel.svg" alt="">'}<h2>${h.esc(club.name)}’s Lineup</h2><p>${total}</p></header>` +
      `<table><thead><tr><th>Pos</th><th>Player</th><th class="mu-opp">Opp</th><th class="mu-num">${live ? "Pts" : "Proj"}</th></tr></thead><tbody>${rows}</tbody></table></section>`;
  }

  // The scoreboard over the two lineups. The team whose page it is stands on the left, in the green helmet.
  function scoreboard(data, pair) {
    const { match, mine, other } = pair;
    const started = underWay(pair);
    const odds = chances(pair);
    const name = (s) => `<div class="mu-name">${h.link(s.team)}<span>${recordText(data.teams[s.team].record)}</span></div>`;
    const box = (s, rival) => {
      const big = started ? s.score.toFixed(2) : number(s.proj) ? s.proj.toFixed(1) : dash;
      const under = match.decided ? (s.score > rival.score ? "Winner" : "Final")
        : started ? (number(s.proj) ? `Proj ${s.proj.toFixed(1)}` : "Live") : "Proj";
      return `<div class="mu-score"><b>${big}</b><span>${under}</span></div>`;
    };
    const chance = (value, cls) => `<div class="mu-chance ${cls}"><b>${value}%</b><span>Win Probability</span></div>`;
    return `<section class="card mu-board"><header>${laurel("left")}<h2>Week ${data.week} Matchup</h2>${laurel("right")}` +
      '<a class="mu-all" href="#league">All matchups</a></header>' +
      '<div class="mu-teams"><img class="mu-helmet left" src="' + window.HELMETS.src(mine.team, match.sides.indexOf(mine) === 1) + '" alt="">' +
      `${name(mine)}${box(mine, other)}<span class="mu-vs">VS</span>${box(other, mine)}${name(other)}` +
      '<img class="mu-helmet right" src="' + window.HELMETS.src(other.team, match.sides.indexOf(other) === 1, true) + '" alt=""></div>' +
      (odds ? `<div class="mu-odds">${chance(odds[0], "left")}<div class="mu-bar" aria-hidden="true"><i style="width:${odds[0]}%"></i></div>${chance(odds[1], "right")}</div>` : "") +
      "</section>";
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

  // The Lineup tab: the starters' card, and the bench's card that goes under it. "picker" is the year menu beside the title.
  function render(team, picker = "") {
    const { data, roster, missing } = loaded(team, "Lineup", picker);
    if (missing) return { lineup: missing, bench: "" };
    const mine = team.id === h.signedIn();
    let shown = roster;
    let edit;
    let notes = "";
    if (data.bestBall) notes = '<p class="movehint">Best ball: this is the lineup on ESPN, with the best projections in any empty spots. The top scorers count once games are played.</p>';
    else if (mine) {
      const { players, changed } = planned(data, team.id);
      const from = moving?.team === team.id ? players.find((p) => p.name === moving.name && !played(p)) : undefined;
      if (!from) moving = null;
      shown = { ...roster, players };
      edit = { data, players, from };
      notes = moveNotes(data, team, changed, from);
    }
    const bench = benchRows(data, shown, edit);
    return {
      lineup: `<section class="card lineup"><div class="cardhead"><h2>Week ${data.week} Lineup</h2>${picker}</div>${notes}` +
        `${lineupTable(starters(data, shown).map((s) => row(s.slot, s.p, edit)))}</section>`,
      bench: (bench.length ? `<section class="card lineup bench"><div class="cardhead"><h2>Bench</h2></div>${lineupTable(bench)}</section>` : "") +
        `<p class="note" data-stamp>${h.esc(updatedText())}</p>`,
    };
  }

  // The Matchup tab: the scoreboard, then this week's two lineups side by side.
  function versus(team) {
    const { data, missing } = loaded(team, "Matchup");
    if (missing) return missing;
    const pair = pairing(data, team.id);
    if (!pair) return `<section class="card lineup"><h2>Week ${data.week} Matchup</h2><p class="sub">No matchup this week.</p></section>`;
    return `${scoreboard(data, pair)}${lineups(data, pair)}<p class="note" data-stamp>${h.esc(updatedText())}</p>`;
  }

  // A few figures about the week's matchup, beside it.
  function insights(team) {
    const { data, missing } = loaded(team, "Matchup");
    const pair = !missing && pairing(data, team.id);
    if (!pair) return "";
    const { match, mine, other } = pair;
    const recent = (id) => {
      const scores = (h.team(id).seasons[h.league.season] || []).filter((g) => g.pf !== null).slice(-3).map((g) => g.pf);
      return scores.length ? (scores.reduce((a, b) => a + b, 0) / scores.length).toFixed(1) : dash;
    };
    const [a, b] = match.decided ? [mine.score, other.score] : [mine.proj, other.proj];
    const margin = number(a) && number(b) ? a - b : null;
    const odds = chances(pair);
    const rows = [
      [match.decided ? "Final Margin" : "Projected Margin", margin === null ? dash : `${margin < 0 ? "−" : "+"}${Math.abs(margin).toFixed(1)}`, margin === null ? "" : margin < 0 ? "bad" : "good"],
      ...(odds ? [["Win Probability", `${odds[0]}%`]] : []),
      ["Avg. Points (Last 3)", recent(mine.team)],
      [`${h.team(other.team).name} Avg. (Last 3)`, recent(other.team)],
    ];
    const bars = '<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M4 28V16h6v12M13 28V9h6v19M22 28V4h6v24M2 28h28"/></svg>';
    return `<section class="card mu-insights"><header>${bars}<h2>Matchup Insights</h2></header><dl>` +
      rows.map(([label, value, cls = ""]) => `<div><dt>${h.esc(label)}</dt><dd class="${cls}">${value}</dd></div>`).join("") + "</dl></section>";
  }

  /* ---------- the Matchups page: every game of a week ---------- */

  let chosenWeek = 0; // the week picked in the menu; 0 follows the week ESPN is on
  let onlyMine = false; // the "My Matchup" tab

  // A team's regular season record going into a week.
  function recordBefore(id, week) {
    const r = [0, 0, 0];
    for (const g of h.team(id).seasons[h.league.season] || []) {
      if (!g.round && g.pf !== null && g.week < week && g.week <= h.league.regularWeeks) r[g.pf > g.pa ? 0 : g.pf < g.pa ? 1 : 2]++;
    }
    return r;
  }

  // The weeks on the schedule, and the one being played (or else the first without final scores).
  function calendar() {
    const { data } = h.espn();
    const live = data?.season === h.league.season ? data : null;
    const games = h.league.teams.flatMap(({ id }) => h.team(id).seasons[h.league.season] || []);
    const weeks = [...new Set(games.map((g) => g.week))].sort((a, b) => a - b);
    const open = games.filter((g) => g.pf === null).map((g) => g.week);
    const now = live ? live.week : open.length ? Math.min(...open) : weeks[weeks.length - 1];
    return { live, weeks: weeks.includes(now) ? weeks : [...weeks, now].sort((a, b) => a - b), now };
  }

  // A week's games. The week being played has ESPN's live scores and projections; others come from the schedule.
  function weekGames(live, week) {
    if (live && live.week === week) {
      return live.matchups.filter((m) => m.sides.length === 2).map((m) => {
        const leader = Math.max(...m.sides.map((s) => s.score));
        return {
          live: true,
          sides: m.sides.map((s, i) => ({ away: i === 1, team: s.team, score: s.score, record: live.teams[s.team].record,
            proj: m.decided ? null : s.proj, win: m.decided ? null : s.win, note: m.decided ? (s.score === leader ? "Winner" : "Final") : "" })),
        };
      });
    }
    const found = new Map();
    for (const { id } of h.league.teams) {
      const g = (h.team(id).seasons[h.league.season] || []).find((x) => x.week === week);
      if (!g || !h.team(g.opponent)) continue;
      const key = [id, g.opponent].sort().join("|");
      if (found.has(key)) continue;
      const side = (team, score, against) => ({ team, score, record: recordBefore(team, week), proj: null, win: null,
        note: [g.round === "Consolation" ? "Consolation" : "", score === null ? "Not played" : score > against ? "Winner" : "Final"]
          .filter(Boolean).join(" · ") });
      found.set(key, { past: score !== null && live ? week : 0, sides: [side(id, g.pf, g.pa), side(g.opponent, g.pa, g.pf)] });
    }
    return [...found.values()];
  }

  // The sides in the order given, so the first stands on the left.
  const leading = (game, id) => ({ ...game, sides: [...game.sides].sort((a, b) => (b.team === id) - (a.team === id)) });

  // One game. "size" is "feature" for the two big cards, or "small"; "labels" is what its badge says.
  // One game, laid out like the owner's picture. "size" is "feature" for the two big gold-edged cards, or "small";
  // "wide" stretches a small card across two columns; "labels" is what its badge says.
  const ordinalOf = (n) => `${n}${[, "st", "nd", "rd"][n % 100 > 10 && n % 100 < 14 ? 0 : n % 10] || "th"}`;
  function figure(s) {
    // Before a game starts the big number is the projection; once it has points, the score.
    const started = number(s.score) && (s.score > 0 || !number(s.proj));
    if (started) return { big: s.score.toFixed(2), small: s.note ? h.esc(s.note) : number(s.proj) ? `Proj ${s.proj.toFixed(1)}` : "Score" };
    if (number(s.proj)) return { big: s.proj.toFixed(1), small: "Proj" };
    return { big: dash, small: s.note ? h.esc(s.note) : "Not played" };
  }
  function gameCard(game, size, labels = [], wide = false) {
    const [a, b] = game.sides;
    const helm = (s) => `<img class="mt-helm" src="${window.HELMETS.src(s.team, s.away)}" alt="">`;
    const num = (s) => { const f = figure(s); return `<span class="mt-num"><b>${f.big}</b><small>${f.small}</small></span>`; };
    const open = game.live ? `#matchup/${a.team}` : game.past ? `#matchup/${a.team}/${game.past}` : "";
    const names = `${h.team(a.team).name} against ${h.team(b.team).name}`;
    let inside;
    if (size === "feature") {
      const gotw = labels.includes("Game of the Week");
      const side = (s, where) => {
        const club = h.team(s.team), rank = h.leagueRank?.(s.team);
        return `<span class="mt-fside ${where}">${s.team === h.signedIn() || !gotw ? h.avatar(club) : ""}${helm(s)}` +
          `<span class="mt-who nohelm"><b>${h.esc(club.name)}</b><span>${recordText(s.record)}</span>${rank ? `<small>${ordinalOf(rank)} in League</small>` : ""}</span></span>`;
      };
      const badge = `<span class="mt-badge${gotw ? " laurels" : ""}">${labels.join(" · ")}</span>`;
      inside = `${badge}${side(a, "left")}<span class="mt-mid">${num(a)}<em class="mt-vs">VS</em>${num(b)}</span>${side(b, "right")}`;
      const classes = `mt-feature${gotw ? " gotw" : ""}`;
      return open ? `<a class="${classes}" href="${open}" aria-label="${h.esc(names)}: see both lineups">${inside}</a>` : `<div class="${classes}">${inside}</div>`;
    }
    const side = (s, where) => `<span class="mt-side ${where}"><span class="mt-team nohelm">${helm(s)}<b>${h.esc(h.team(s.team).name)}</b><small>${recordText(s.record)}</small></span>${num(s)}</span>`;
    inside = `${side(a, "left")}<em class="mt-vs">VS</em>${side(b, "right")}`;
    const classes = `mt-card${wide ? " wide" : ""}`;
    return open ? `<a class="${classes}" href="${open}" aria-label="${h.esc(names)}: see both lineups">${inside}</a>` : `<div class="${classes}">${inside}</div>`;
  }

  // Both starting lineups of this week's matchup, the signed-in team's with its unsent moves.
  function lineups(data, pair) {
    const me = h.signedIn();
    let moved = false;
    // Either side of the comparison may be your team, shown with your moves applied.
    const card = (side) => {
      const plan = side.team === me ? planned(data, me) : null;
      const changed = Boolean(plan?.changed.length);
      moved = moved || changed;
      return starterCard(data, side, plan ? { ...data.teams[me], players: plan.players } : data.teams[side.team], changed);
    };
    const cards = card(pair.mine) + card(pair.other);
    return `<div class="mu-lineups">${cards}</div>` +
      (moved ? '<p class="note">These lineups include your moves that are not on ESPN yet. The scores above are ESPN’s.</p>' : "");
  }

  function league() {
    const { live, weeks, now } = calendar();
    const week = weeks.includes(chosenWeek) ? chosenWeek : now;
    const games = weekGames(live, week);
    const me = h.signedIn();
    const found = games.find((g) => g.sides.some((s) => s.team === me));
    const mine = found && leading(found, me);
    const tab = onlyMine && Boolean(me);
    const pick = h.gameOf(week);
    const same = (game) => pick && game.sides.every((s) => pick.includes(s.team));
    const gotw = games.find(same);

    const featured = [];
    if (mine) featured.push(gameCard(mine, "feature", ["My Matchup", ...(gotw === found ? ["Game of the Week"] : [])]));
    if (!tab && gotw && gotw !== found) featured.push(gameCard(leading(gotw, pick[0]), "feature", ["Game of the Week"]));
    // Four to a row; a short last row stretches its cards to fill it.
    const others = games.filter((g) => g !== found && g !== gotw);
    const extra = others.length % 4;
    const rest = others.map((g, i) => gameCard(g, "small", [], extra && i >= others.length - extra));

    let body;
    if (tab) {
      const pair = mine?.live && pairing(live, me);
      body = mine ? featured.join("") + (pair ? lineups(live, pair) : "") : '<p class="sub">No matchup this week.</p>';
    } else if (!games.length) {
      body = '<p class="sub">No matchups this week.</p>';
    } else {
      body = featured.join("") +
        (rest.length ? `<h2 class="mt-heading">League Matchups</h2><div class="mt-grid rows${extra || 4}">${rest.join("")}</div>` : "");
    }

    const at = weeks.indexOf(week);
    const step = (to, label, mark) => `<button type="button" data-mweek="${to || ""}" aria-label="${label}"${to ? "" : " disabled"}>${mark}</button>`;
    const options = weeks.map((w) => `<option value="${w}"${w === week ? " selected" : ""}>Week ${w}</option>`).join("");
    const view = (value, label) => `<button type="button" data-mview="${value}" aria-pressed="${tab === (value === "mine")}">${label}</button>`;
    const note = games.some((g) => g.live) ? "Tap a matchup to view the lineups."
      : week < now ? (games.some((g) => g.past) ? "Final scores. Tap a matchup to view the lineups." : "Final scores.") : week > now ? "Not played yet." : "This week’s lineups have not loaded yet.";
    return '<div class="mp-page mt-page"><header class="prtopbar"><p class="prkick"><img src="art/laurel.svg" alt="">MPFFL<img class="flip" src="art/laurel.svg" alt=""></p>' +
      `<h1>Matchups</h1><p class="prweek"><span>Week ${week}, ${h.league.season}</span></p></header><div class="mp-controls mt-controls">` +
      `<div class="mp-weeks">${step(weeks[at - 1], "Week before", "‹")}<select class="yearpick" id="match-week" aria-label="Week">${options}</select>` +
      `${step(weeks[at + 1], "Week after", "›")}</div>` +
      (me ? `<div class="mp-tabs">${view("all", "All Matchups")}${view("mine", "My Matchup")}</div>` : "") +
      `</div><p class="mt-note">${note}</p>${body}` + (live ? `<p class="sub updated" data-stamp>${h.esc(updatedText())}</p>` : "") + "</div>";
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

  // A faded helmet and jersey in the team's color, drawn behind the lineup.
  function kit(id, right) {
    const H = window.HELMETS;
    const color = (H && H.shade(id)) || "#4b5d52";
    const helmet = H && H.has(id) ? `<image href="${h.esc(H.src(id, right, right))}" x="42" y="0" width="216" height="173"${right ? ' transform="translate(300 0) scale(-1 1)"' : ""}/>` : "";
    const u = H && H.uniform(id, right);
    if (window.GUEST && !u?.jersey) return ""; // an added league has jerseys only once its admin uploads them
    const jersey = u?.jersey ? `<image href="${h.esc(u.jersey)}" x="35" y="166" width="230" height="230" preserveAspectRatio="xMidYMin meet"/>`
      : `<g transform="translate(0 -22)"><path d="M92 196 L62 214 L8 290 L40 330 L76 300 L84 470 L216 470 L224 300 L260 330 L292 290 L238 214 L208 196 Q150 240 92 196Z" fill="${color}"/>` +
        '<path d="M92 196 Q150 240 208 196" fill="none" stroke="#fff" stroke-width="5" opacity=".55"/>' +
        '<path d="M8 290 L40 330 L52 318 L22 276Z M292 290 L260 330 L248 318 L278 276Z" fill="#fff" opacity=".45"/></g>';
    return '<svg class="boxkit" viewBox="0 0 300 410" aria-hidden="true" preserveAspectRatio="xMidYMin meet">' + helmet + jersey + "</svg>";
  }

  function boxScore(data, side, index) {
    const club = h.team(side.team);
    const roster = data.teams[side.team];
    const first = starters(data, roster);
    const chosen = first.map((s) => s.p).filter(Boolean);
    const totals = [sum(chosen, "proj").toFixed(1), chosen.some(played) ? score(sum(chosen.filter(played), "points")) : "--"];
    const rest = ["Bench", "IR"].flatMap((slot) => roster.players.filter((p) => p.slot === slot).map((p) => playerRow(slot, p)));
    return `<div class="boxteam">${kit(side.team, index === 1)}<h2>${h.avatar(club)}${h.esc(club.name)} Box Score</h2>` +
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

  /* The lineups of weeks that are over, read once when a finished matchup is opened: { week: { data } or { failed } }. */
  const older = {};
  function readWeek(week) {
    const weeks = window.GUEST?.nflWeeks(week) || [week];
    older[week] = {};
    Promise.resolve().then(() => window.ESPN_LIVE.past(week, weeks[weeks.length - 1]))
      .then((data) => { older[week] = { data, long: weeks.length > 1 }; }, (problem) => { console.warn("Could not read that week:", problem.message); older[week] = { failed: true }; })
      .then(() => { if (new RegExp(`^#matchup/[^/]+/${week}$`).test(location.hash)) h.redraw(); });
  }

  // A finished matchup, with that week's lineups. The scores come from the schedule, as on the page it was opened from.
  function finished(teamId, week, back) {
    const box = (words) => `${back}<section class="card boxscore"><p class="sub">${words}</p></section>`;
    const game = h.team(teamId)?.seasons[h.league.season]?.find((g) => g.week === week && g.pf !== null);
    if (!game || !h.team(game.opponent)) return box("This matchup is not available.");
    if (!older[week]) readWeek(week);
    const { data, long, failed } = older[week];
    if (failed) {
      delete older[week]; // opening it again tries again
      return box("That week’s lineups did not load. Check your internet, then open the matchup again.");
    }
    if (!data) return box("Loading that week’s lineups…");
    const sides = [{ team: teamId, score: game.pf }, { team: game.opponent, score: game.pa }];
    if (!sides.every((s) => data.teams[s.team])) return box("This matchup’s lineups are not available.");
    const header = sides.map((s) => `<div class="boxside">${h.avatar(h.team(s.team))}<div><h1>${h.link(s.team)}</h1>` +
      `<p>${s.score > (s === sides[0] ? sides[1] : sides[0]).score ? "Winner" : "Final"}</p></div></div>`);
    const [left, right] = sides.map((s) => `<b>${s.score.toFixed(2)}</b>`);
    return `${back}<section class="card boxscore"><div class="boxhead">${header[0]}<div class="boxscores">${left}<em>Final</em>${right}</div>${header[1]}</div></section>` +
      `<section class="card boxscore"><div class="boxes">${sides.map((s, i) => boxScore(data, s, i)).join("")}</div>` +
      `<p class="note">Week ${data.week} lineups from ESPN.${long ? " This round lasted more than one week: the score at the top counts all of it, and the lineups are from its last week." : ""}</p></section>`;
  }

  function boxscore(teamId, week) {
    const { data } = h.espn();
    const back = '<p class="back"><a href="#league">← All matchups</a></p>';
    if (Number(week)) return finished(teamId, Number(week), back);
    const match = data?.season === h.league.season && data.matchups.find((m) => m.sides.length === 2 && m.sides.some((s) => s.team === teamId));
    if (!match) return `${back}<section class="card boxscore"><p class="sub">This matchup is not available.</p></section>`;
    // The team asked for goes on the left.
    const sides = [...match.sides].sort((a, b) => (b.team === teamId) - (a.team === teamId));
    const live = !match.decided && sides.some((s) => data.teams[s.team].players.some((p) => p.slot !== "Bench" && p.slot !== "IR" && played(p)));
    const header = sides.map((s) => {
      const club = h.team(s.team);
      const [w, l, t] = data.teams[s.team].record;
      return `<div class="boxside">${h.avatar(club)}<div><h1>${h.link(s.team)}</h1>` +
        `<p>${w}-${l}-${t}, ${ordinal(h.place(s.team))} in ${window.GUEST && !window.GUEST.divided ? "the league" : `${h.esc(club.division)} Division`}</p></div></div>`;
    });
    const [left, right] = sides.map((s) => `<b>${s.score.toFixed(1)}</b>`);
    const state = match.decided ? "Final" : live ? "Live" : "vs";
    const unsent = sides.some((s) => s.team === h.signedIn()) && planned(data, h.signedIn()).changed.length;
    return `${back}<section class="card boxscore"><div class="boxhead">${header[0]}` +
      `<div class="boxscores">${left}<em class="${live ? "live" : ""}">${state}</em>${right}</div>${header[1]}</div>` +
      `<div class="boxprogress"><div>${progress(data, sides[0])}</div><div>${progress(data, sides[1])}</div></div></section>` +
      `<section class="card boxscore"><div class="boxes">${sides.map((s, i) => boxScore(data, s, i)).join("")}</div>` +
      `<p class="note"><span data-stamp>${h.esc(updatedText())}</span>${unsent ? " Your moves that are not on ESPN yet are not shown here." : ""}</p></section>`;
  }

  window.LINEUP = {
    versus,
    insights,
    league,
    boxscore,
    attach(helpers) {
      h = helpers;
      const page = document.getElementById("page");
      const focus = (name) => [...page.querySelectorAll("button[data-move]")].find((b) => b.dataset.move === name)?.focus({ preventScroll: true });
      // The Matchups page: its week arrows and menu, and its two tabs.
      page.addEventListener("click", (event) => {
        const button = event.target.closest("button[data-mweek], button[data-mview]");
        if (!button) return;
        const { mweek, mview } = button.dataset;
        if (mview) onlyMine = mview === "mine";
        else chosenWeek = Number(mweek);
        const label = button.getAttribute("aria-label");
        h.redraw();
        (mview ? page.querySelector(`button[data-mview="${mview}"]`) : page.querySelector(`.mp-weeks button[aria-label="${label}"]`))
          ?.focus({ preventScroll: true });
      });
      page.addEventListener("change", (event) => {
        if (event.target.id !== "match-week") return;
        chosenWeek = Number(event.target.value);
        h.redraw();
        document.getElementById("match-week")?.focus({ preventScroll: true });
      });
      // Leaving the Matchups pages goes back to this week and every matchup.
      window.addEventListener("hashchange", () => {
        if (!/^#(league|matchup)/.test(location.hash)) { chosenWeek = 0; onlyMine = false; }
      }, true);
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
