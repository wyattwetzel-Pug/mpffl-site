/* Career totals and honors (at the top of a team's History tab), and the Stats page's table of every team
   (the league's Legacy Tab and the admin's team ranks). A team's Team Analytics tab is drawn by analytics.js.
   The sheet's Legacy Tab covers seasons through legacy.through; later seasons are added from their schedules.
   Ranks are saved by the local server after every change. */
(function () {
  "use strict";

  let h; // helpers handed over by app.js
  // The sheet calls this BPOTYA. The "s" stays small where the label around it is in capitals.
  const MVPS = 'MVP<span class="asis">s</span>';
  let view = "all"; // the league table shows "all" time or one season
  let kind = "regular"; // and counts "regular" season games or "playoffs"
  let picked = { team: "", year: "all" }; // all time or one season, for a team's own two cards
  let sort = { key: "rank", reversed: false }; // the league table's order
  let ranks = null; // { teams: { id: place } } once read from the server
  let revision = 0;
  let editing = false; // the admin is choosing ranks
  let held = null; // while editing, rows stay in this order so they do not jump
  let message = "";
  let saving = false;
  let dirty = false;
  let unsaved = false;

  const count = (n) => n || 0;
  const points = (n) => n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const percent = (n) => (n === null ? "—" : `${Math.round(n * 100)}%`);
  const legacy = (team) => h.league.legacy.teams[team.id];
  const rankOf = (team) => ranks?.teams[team.id] || null;
  const canRank = () => Boolean(ranks) && h.isAdmin();

  /* ---------- saving ranks ---------- */

  const adopt = (data) => { ranks = { teams: { ...data?.teams } }; };

  async function load() {
    // Online, ranks the commissioner has saved there replace the copy published with the site.
    if (window.ACCOUNT?.on) {
      try {
        const kept = await window.ACCOUNT.state("ranks");
        if (kept) {
          if (!saving) adopt(kept);
          h.changed();
          return;
        }
      } catch { /* fall back to the published copy */ }
    }
    try {
      const response = await fetch(window.MPFFL_ONLINE ? "ranks.json" : "/api/ranks", { cache: "no-store" });
      if (!response.ok) throw new Error();
      const body = await response.json();
      if (ranks && (saving || unsaved || body.revision < revision)) return;
      revision = body.revision;
      adopt(body.ranks);
    } catch {
      return; // without the local server the ranks show as blank and cannot be changed
    }
    h.changed();
  }

  async function save() {
    dirty = true;
    if (saving) return;
    saving = true;
    while (dirty && window.MPFFL_ONLINE) {
      dirty = false;
      try {
        await window.ACCOUNT.saveState("ranks", ranks);
        unsaved = false;
        if (message) { message = ""; h.changed(); }
      } catch (error) {
        unsaved = true;
        message = `Not saved. ${error.message}`;
        h.changed();
      }
    }
    while (dirty) {
      dirty = false;
      try {
        const response = await fetch("/api/ranks", {
          method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ revision, ranks }),
        });
        const body = await response.json();
        if (response.status === 409) {
          revision = body.revision;
          adopt(body.ranks);
          dirty = false;
          unsaved = false;
          message = "The ranks changed in another window, so the latest are shown. Make your last change again.";
          h.changed();
        } else if (!response.ok) throw new Error(body.error);
        else {
          revision = body.revision;
          if (unsaved) { unsaved = false; message = ""; h.changed(); }
        }
      } catch {
        dirty = false;
        unsaved = true;
        message = "Not saved. Check that Start MPFFL is still running, then choose the rank again.";
        h.changed();
        break;
      }
    }
    saving = false;
  }

  // Places are never shared: a team already holding the new place takes this team's old one.
  function setRank(id, place) {
    if (!canRank()) return;
    const before = ranks.teams[id];
    const other = Object.keys(ranks.teams).find((t) => t !== id && ranks.teams[t] === place);
    if (other) {
      if (before) ranks.teams[other] = before;
      else delete ranks.teams[other];
    }
    if (place) ranks.teams[id] = place;
    else delete ranks.teams[id];
    message = "";
    save();
  }

  /* Regular season results from the weekly scores of the given seasons. */
  function tally(team, seasons) {
    const r = { wins: 0, losses: 0, pf: 0, pa: 0, won: 0, played: 0 };
    for (const season of seasons) {
      for (const g of team.seasons[season] || []) {
        if (g.pf === null || g.round || g.week > h.league.regularWeeks) continue;
        if (g.pf > g.pa) r.wins++;
        else if (g.pf < g.pa) r.losses++;
        r.played++;
        r.won += g.pf > g.pa ? 1 : g.pf === g.pa ? 0.5 : 0;
        r.pf += g.pf;
        r.pa += g.pa;
      }
    }
    r.winPct = r.played ? r.won / r.played : null;
    return r;
  }

  // Seasons the Legacy Tab does not include yet, oldest first.
  const later = (team) => Object.keys(team.seasons).map(Number).filter((s) => s > h.league.legacy.through).sort();

  // Wins, losses and win percentage for the sheet's season and any later ones. They always come from
  // the scores, because the sheet's records were left half filled in.
  function recordFor(team, seasons) {
    const { wins, losses, winPct } = tally(team, seasons);
    return { wins, losses, winPct };
  }

  // The sheet's totals plus what later seasons have settled. The GOTW record adds the picks made on this site.
  function allTime(team) {
    const old = legacy(team);
    const added = tally(team, later(team));
    const total = { ...old };
    for (const season of later(team)) {
      const won = h.honors(team.id, season);
      for (const field of ["highScorer", "playoffs", "oneSeed", "titleGames", "titles", "bpoty", "coty"]) {
        if (typeof won[field] === "number") total[field] = (total[field] || 0) + won[field];
      }
      total.playoffRecord = joinRecords([total.playoffRecord, won.playoffRecord]);
    }
    // Division titles come from the standings, including the sheet's own season.
    total.divisionTitles = [h.league.legacy.through, ...later(team)].reduce((n, season) => {
      const v = h.honors(team.id, season).divisionTitles;
      return n + (typeof v === "number" ? v : 0);
    }, 0);
    return {
      ...total, ...recordFor(team, [h.league.legacy.through, ...later(team)]),
      pf: old.pf + added.pf, pa: old.pa + added.pa,
      gotw: joinRecords([old.gotw, ...later(team).map((season) => h.picks(team.id, season))]),
    };
  }

  // "2-1" and "1-1" make "3-2"; blank when there are no records.
  function joinRecords(list) {
    const found = list.filter(Boolean).map((v) => v.split("-").map(Number));
    return found.length ? `${found.reduce((n, r) => n + r[0], 0)}-${found.reduce((n, r) => n + r[1], 0)}` : "";
  }

  // The seasons that can be picked, newest first.
  const seasonsFor = (team) => [...later(team).reverse(), h.league.legacy.through];
  const seasonLabel = (y) => (y === h.league.season ? `${y} season so far` : `${y} season`);

  // A line drawing for each honor.
  const ICONS = {
    trophy: "M10 5h12v8a6 6 0 0 1-12 0ZM10 8H5c0 5 2 7 6 7M22 8h5c0 5-2 7-6 7M16 19v5M11 27h10M12 27l1-3h6l1 3",
    laurel: "M11 27c-6-3-8-9-6-18M21 27c6-3 8-9 6-18M5 13l4 2M5 18l5 1M8 23l5-1M27 13l-4 2M27 18l-5 1M24 23l-5-1M7 8l3 3M25 8l-3 3",
    ribbon: "M16 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16ZM11 17l-3 11 8-4 8 4-3-11M16 7.5l1 2.5h2.5l-2 1.700.8 2.600L16 12.800l-2.300 1.500.8-2.600-2-1.700H15Z",
    star: "M16 4l3.600 7.800 8.400 1-6.200 5.800 1.700 8.400L16 22.800 8.500 27l1.700-8.400L4 12.800l8.400-1Z",
    crown: "M5 24L3 9l8 6 5-10 5 10 8-6-2 15ZM6 28h20",
    medal: "M4 10h24v17H4ZM11 10V6h10v4M16 15l1.500 3h3l-2.400 2 .9 3-3-1.800-3 1.800.9-3-2.400-2h3Z",
    football: "M5 27C3 15 13 4 27 5c1 13-9 23-22 22ZM11 21l10-10M13 16l3 3M16 13l3 3",
    bars: "M4 27h24M7 27v-7M13 27v-11M19 27V12M25 27V6",
    gamepad: "M9 9h14c5 0 7 10 6 14s-5 3-8-2H11c-3 5-7 6-8 2S4 9 9 9ZM10 12v6M7 15h6M21 13h.100M24 17h.100",
  };
  const icon = (name) => `<svg viewBox="0 0 32 32" aria-hidden="true"><path d="${ICONS[name]}"/></svg>`;

  // The title with its years menu, then the career figures and the honors for what is picked.
  function overview(team, title = "Team Statistics", note = "Career and league stats, performance, and all-time honors.") {
    const years = seasonsFor(team);
    // Starts on all time again for another team.
    if (picked.team !== team.id || (picked.year !== "all" && !years.includes(picked.year))) picked = { team: team.id, year: "all" };
    const all = picked.year === "all";
    const x = all ? allTime(team) : oneSeason(team, picked.year);
    const options = [["all", "All Time"], ...years.map((y) => [y, seasonLabel(y)])]
      .map(([value, label]) => `<option value="${value}"${picked.year === value ? " selected" : ""}>${label}</option>`).join("");
    const figure = (label, value) => `<div><dd>${value}</dd><dt>${label}</dt></div>`;
    const award = (title) => h.awardCount(team.id, title, picked.year);
    const honor = (name, label, value) => `<div>${icon(name)}<dd>${h.esc(value)}</dd><dt>${label}</dt></div>`;
    const honors = [
      honor("trophy", "Championships", count(x.titles)), honor("star", "Title Appearances", count(x.titleGames)),
      honor("medal", "Division Titles", count(x.divisionTitles)), honor("laurel", "Playoff Appearances", count(x.playoffs)),
      honor("ribbon", "Playoff Record", x.playoffRecord || "—"), honor("crown", "#1 Seed Appearances", count(x.oneSeed)),
      honor("trophy", "Highest Scorer Seasons", count(x.highScorer)), honor("medal", MVPS, count(x.bpoty)),
      honor("ribbon", "Coach of the Year", count(x.coty)), honor("football", `Super Bowl ${MVPS}`, award("Super Bowl MVP")),
      honor("bars", "Comeback Team of the Year", award("Comeback Team of the Year")), honor("gamepad", "Game of the Week Record", x.gotw || "—"),
    ].join("");
    return '<div class="stathead">' + icon("bars") + `<div><h2>${title}</h2><p>${note}</p></div>` +
      `<select class="yearpick" id="career-year" aria-label="Years for career and honors">${options}</select></div>` +
      `<div class="statstop"><section class="card statcard overview"><h2>${all ? "Career" : picked.year} Overview</h2>` +
      `<dl class="figures">${figure("Total Wins", x.wins)}${figure("Total Losses", x.losses)}${figure("Win %", percent(x.winPct))}</dl>` +
      `<dl class="figures two">${figure("Points Scored", points(x.pf))}${figure("Points Against", points(x.pa))}</dl></section>` +
      `<section class="card statcard honorcard"><h2>${all ? "All-Time" : picked.year} Honors</h2><dl class="honors">${honors}</dl></section></div>`;
  }

  // One season: the Legacy Tab's own season takes all but the record from the sheet, a later one its results.
  function oneSeason(team, season) {
    if (season === h.league.legacy.through) return { ...legacy(team), ...recordFor(team, [season]), divisionTitles: h.honors(team.id, season).divisionTitles };
    return { ...tally(team, [season]), ...h.honors(team.id, season), gotw: h.picks(team.id, season) };
  }

  // A number to sort by, or null where there is nothing to show.
  const numeric = (n) => (typeof n === "number" ? n : null);
  // A record such as "5-4" ranks by its winning share, then by the number of wins: 2-0 beats 1-0 beats 2-1.
  function recordScore(text) {
    const found = /^(\d+)-(\d+)$/.exec(text || "");
    if (!found) return null;
    const [wins, losses] = [Number(found[1]), Number(found[2])];
    return wins + losses ? (wins / (wins + losses)) * 1000 + wins : null;
  }

  // The league table's columns: what each shows, what it sorts by, and whether a low number is the good one.
  const honor = (key, label, field) => ({ key, label, show: (x) => count(x[field]), value: (x) => numeric(count(x[field])) });
  const standing = (key, label, field) => ({ key, label, show: (x) => x[field] || "—", value: (x) => recordScore(x[field]) });
  const RANK = { key: "rank", label: "#", value: (x, team) => rankOf(team), low: true };
  const COLUMNS = [
    { key: "wins", label: "W", show: (x) => x.wins, value: (x) => x.wins },
    { key: "losses", label: "L", show: (x) => x.losses, value: (x) => x.losses, low: true },
    { key: "winPct", label: "Win %", show: (x) => percent(x.winPct), value: (x) => numeric(x.winPct) },
    { key: "pf", label: "PF", show: (x) => (x.pf === null ? "—" : points(x.pf)), value: (x) => x.pf },
    { key: "pa", label: "PA", show: (x) => (x.pa === null ? "—" : points(x.pa)), value: (x) => x.pa, low: true },
    honor("highScorer", "High<br>score", "highScorer"),
    honor("playoffs", "Playoff<br>app", "playoffs"),
    standing("playoffRecord", "Playoff<br>rec", "playoffRecord"),
    honor("oneSeed", "#1<br>seed", "oneSeed"),
    honor("divisionTitles", "Div<br>titles", "divisionTitles"),
    honor("titles", "Titles", "titles"),
    honor("bpoty", MVPS, "bpoty"),
    honor("coty", "COTY", "coty"),
    standing("gotw", "GOTW", "gotw"),
  ];

  /* Wins, losses and points in playoff games (consolation games do not count). */
  function playoffLine(team, seasons) {
    const games = seasons.flatMap((s) => team.seasons[s] || []).filter((g) => g.pf !== null && g.round && g.round !== "Consolation");
    const wins = games.filter((g) => g.pf > g.pa).length;
    const losses = games.filter((g) => g.pf < g.pa).length;
    const sum = (field) => (games.length ? games.reduce((n, g) => n + g[field], 0) : null);
    return { wins, losses, winPct: games.length ? (wins + (games.length - wins - losses) / 2) / games.length : null, pf: sum("pf"), pa: sum("pa") };
  }

  // One team's row: the chosen years, with the record and points of the chosen kind of game.
  function tableLine(team) {
    const x = view === "all" ? allTime(team) : oneSeason(team, view);
    if (kind === "regular") return x;
    return { ...x, ...playoffLine(team, view === "all" ? [h.league.legacy.through, ...later(team)] : [view]) };
  }

  /* Best first for the chosen column, or worst first once it is clicked again. Blanks stay at the bottom,
     and level teams are separated by wins, win percentage and points scored. */
  function ordered(list) {
    const byName = (a, b) => a.team.name.localeCompare(b.team.name);
    const level = (a, b) => b.x.wins - a.x.wins || (b.x.winPct || 0) - (a.x.winPct || 0) || b.x.pf - a.x.pf || byName(a, b);
    const column = [RANK, ...COLUMNS].find((c) => c.key === sort.key);
    const flip = sort.reversed ? -1 : 1;
    return list.sort((a, b) => {
      if (!column) return byName(a, b) * flip; // the Team heading: A to Z
      const [va, vb] = [column.value(a.x, a.team), column.value(b.x, b.team)];
      if (va === null || vb === null) return (va === null) - (vb === null) || level(a, b);
      return (column.low ? va - vb : vb - va) * flip || level(a, b);
    });
  }

  function rankCell(team, all) {
    const place = rankOf(team);
    if (!editing) return place || "—";
    const options = [["", "—"], ...all.map((t, i) => {
      const holder = all.find((other) => other.id !== team.id && rankOf(other) === i + 1);
      return [i + 1, holder ? `${i + 1} · ${holder.name}` : i + 1];
    })].map(([value, label]) => `<option value="${value}"${(place || "") === value ? " selected" : ""}>${h.esc(label)}</option>`).join("");
    return `<select class="rankpick" id="rank-${team.id}" data-rank="${team.id}" aria-label="Rank for ${h.esc(team.name)}">${options}</select>`;
  }

  // "current" is the team whose years are offered; "marked" is the team whose row stands out.
  function everyTeam(current, marked = current.id) {
    if (!canRank()) editing = false;
    if (!editing) held = null;
    const through = h.league.legacy.through;
    const years = seasonsFor(current);
    if (view !== "all" && !years.includes(view)) view = "all";
    const all = h.teams();
    const list = ordered(all.map((team) => ({ team, x: tableLine(team) })));
    if (held) list.sort((a, b) => held.indexOf(a.team.id) - held.indexOf(b.team.id));
    else if (editing) held = list.map((row) => row.team.id);
    const rows = list.map(({ team, x }) =>
      `<tr${team.id === marked ? ' class="current"' : ""}><td class="rank">${rankCell(team, all)}</td>` +
      `<td class="teamcol">${h.link(team.id, "stats")}</td>` +
      COLUMNS.map((c) => `<td class="num">${h.esc(c.show(x))}</td>`).join("") + "</tr>");
    const heading = (key, label, cls) => {
      const on = sort.key === key;
      // The arrow points down while the best (or A) is on top.
      return `<th class="${cls}"${on ? ` aria-sort="${sort.reversed ? "ascending" : "descending"}"` : ""}>` +
        `<button type="button" data-sort="${key}"><span>${label}</span><i aria-hidden="true">${on ? (sort.reversed ? "▲" : "▼") : ""}</i></button></th>`;
    };
    const head = heading(RANK.key, RANK.label, "rank") + heading("team", "Team", "teamcol") +
      COLUMNS.map((c) => heading(c.key, c.label, "num")).join("");
    const options = [["", "By Season"], ...years.map((y) => [y, seasonLabel(y)])]
      .map(([value, label]) => `<option value="${value}"${(view === "all" ? "" : view) === value ? " selected" : ""}${value ? "" : " disabled"}>${label}</option>`).join("");
    const kinds = [["regular", "Regular Season"], ["playoffs", "Playoffs"]]
      .map(([value, label]) => `<option value="${value}"${kind === value ? " selected" : ""}>${label}</option>`).join("");
    const edit = canRank() ? `<button type="button" data-ranks="edit" aria-pressed="${editing}">${editing ? "Done ranking" : "Edit ranks"}</button>` : "";
    const toggle = `${edit}<button type="button" data-stats="all" aria-pressed="${view === "all"}">All Time</button>` +
      `<select class="yearpick${view === "all" ? "" : " on"}" id="stats-year" aria-label="Show one season">${options}</select>` +
      `<select class="yearpick" id="stats-kind" aria-label="Which games to count">${kinds}</select>`;
    const note = (kind === "regular" ? "W, L, Win %, PF and PA are regular season only, from the weekly scores. "
      : "W, L, Win %, PF and PA count playoff games only (no consolation games), from the weekly scores; the other columns are unchanged. ") +
      (view === "all" ? `Honors are the ${through} Legacy Tab plus later results from ESPN. GOTW adds the Game of the Week picks made on this site.`
        : view === through ? "Honors are from your sheet’s Legacy Tab."
        : "Honors are worked out from ESPN scores and awards given; “—” is not decided yet.");
    const hint = editing ? '<p class="note">Choose each team’s rank, 1 to 16. Picking a number another team has swaps the two. Changes save right away.</p>' : "";
    const warning = message && h.isAdmin() ? `<p class="note warn" role="alert">${message}</p>` : "";
    return `<section class="card statcard legacy"><div class="cardhead"><h2>League Standings</h2><div class="toggle">${toggle}</div></div>${hint}${warning}` +
      `<div class="scroll"><table><thead><tr>${head}</tr></thead><tbody>${rows.join("")}</tbody></table></div>` +
      `<p class="note">${note} Tap a heading to sort best to worst, and again to reverse. ` +
      "For losses and points against, fewer is best. Ranks are set by the admin.</p></section>";
  }

  // Redraws without losing a phone's sideways place in the table, then returns to the control just used.
  function redrawTable(selector) {
    const page = document.getElementById("page");
    const across = page.querySelector(".legacy .scroll").scrollLeft;
    h.redraw();
    page.querySelector(".legacy .scroll").scrollLeft = across;
    page.querySelector(selector)?.focus({ preventScroll: true });
  }

  /* ---------- division stats ---------- */

  let divisionView = "all"; // "all" time or one season
  let divisionTab = "breakdown";

  /* The Divisonal tab covers its own season; later ones are added from their results. */
  function divisionLine(team, season) {
    const sheet = h.league.divisional.teams[team.id];
    if (season === h.league.divisional.through) return { ...sheet, ...recordFor(team, [season]), divisionTitles: h.honors(team.id, season).divisionTitles };
    const years = season === "all" ? later(team) : [season];
    const added = tally(team, years);
    const fields = ["playoffs", "titleGames", "titles", "awards", "divisionTitles"];
    if (season === "all") {
      const record = recordFor(team, [h.league.divisional.through, ...years]);
      const total = { ...sheet, divisionTitles: 0 };
      // The sheet's own season counts too.
      const sheetWon = h.honors(team.id, h.league.divisional.through).divisionTitles;
      if (typeof sheetWon === "number") total.divisionTitles = sheetWon;
      for (const year of years) {
        const won = h.honors(team.id, year);
        for (const field of fields) if (typeof won[field] === "number") total[field] = (total[field] || 0) + won[field];
        total.playoffRecord = joinRecords([total.playoffRecord, won.playoffRecord]);
      }
      return { ...total, ...record, pf: sheet.pf + added.pf, pa: sheet.pa + added.pa };
    }
    const won = h.honors(team.id, season);
    const known = Object.fromEntries(fields.map((f) => [f, typeof won[f] === "number" ? won[f] : null]));
    return { ...added, ...known, playoffRecord: won.playoffRecord || null };
  }

  function divisionValue(field, value) {
    if (value === null || value === "") return "—";
    return field === "pf" || field === "pa" ? points(value) : value;
  }

  function divisionTotal(field, lines) {
    const values = lines.map((x) => x[field]);
    if (values.every((v) => v === null)) return null;
    if (field !== "playoffRecord") return values.reduce((sum, v) => sum + v, 0);
    const records = values.filter(Boolean).map((v) => v.split("-").map(Number));
    return records.length ? `${records.reduce((n, r) => n + r[0], 0)}-${records.reduce((n, r) => n + r[1], 0)}` : "";
  }

  const drawn = (paths) => `<svg viewBox="0 0 32 32" aria-hidden="true">${paths}</svg>`;
  const CUP = '<path d="M10 5h12v8a6 6 0 0 1-12 0ZM10 8H5c0 5 2 7 6 7M22 8h5c0 5-2 7-6 7M16 19v6M10 27h12"/>';
  const DIVISION_TABS = [
    ["breakdown", "Division Breakdown", '<path d="M7 27v-9M16 27V6M25 27V13"/>'],
    ["leaders", "Division Leaders", CUP],
    ["compare", "Comparison", '<path d="M4 24l8-9 5 4L28 8M20 8h8v8"/>'],
    ["totals", "Totals", '<path d="M16 4l12 6-12 6-12-6ZM4 16l12 6 12-6M4 22l12 6 12-6"/>'],
  ];
  const winShare = (wins, losses) => (wins + losses ? (wins / (wins + losses)).toFixed(3).replace(/^0/, "") : "—");
  const shown = (field, value) => h.esc(divisionValue(field, value));
  // Each team by its helmet (the one it is wearing this week), not its owner's face.
  const teamHelmet = (id) => (window.HELMETS.has(id) ? `<img class="dvhelm" data-helm="${h.esc(id)}" src="${h.esc(window.HELMETS.now(id))}" alt="">` : "");
  const teamCell = (team) => `<span class="dvteam nohelm">${teamHelmet(team.id)}${h.link(team.id, "stats")}</span>`;

  // A division's card with its ridge line across the top, used by the first two views.
  const divisionCard = (division, body) => `<section class="dvcard" data-division="${h.esc(division.name)}"><h2>${h.esc(division.name)}</h2>${body}</section>`;

  const BREAKDOWN = [["wins", "W"], ["losses", "L"], ["pf", "PF"], ["pa", "PA"], ["divisionTitles", "Div. Titles"], ["playoffs", "Playoffs"], ["titles", "Titles"], ["awards", "Awards"]];

  function breakdownView(divisions) {
    return `<div class="dvgrid">${divisions.map((d) => divisionCard(d,
      `<table><thead><tr><th scope="col">Team</th>${BREAKDOWN.map(([, label]) => `<th scope="col">${label}</th>`).join("")}</tr></thead><tbody>` +
      d.teams.map((team, i) => `<tr><th scope="row">${teamCell(team)}</th>` +
        BREAKDOWN.map(([field]) => `<td>${shown(field, d.lines[i][field])}</td>`).join("") + "</tr>").join("") +
      "</tbody></table>")).join("")}</div>`;
  }

  // Who is best in each division; everyone level at the top is named.
  const LEADERS = [["wins", "Most wins"], ["pf", "Most points scored"], ["pa", "Fewest points against", true],
    ["divisionTitles", "Most division titles"], ["playoffs", "Most playoffs"], ["titles", "Most titles"], ["awards", "Most awards"]];

  function leadersView(divisions) {
    return `<div class="dvgrid">${divisions.map((d) => divisionCard(d, `<table class="dvleaders"><tbody>${LEADERS.map(([field, label, low]) => {
      const values = d.lines.map((x) => (typeof x[field] === "number" ? x[field] : null));
      const known = values.filter((v) => v !== null);
      const best = known.length ? Math[low ? "min" : "max"](...known) : null;
      const who = best === null || (!low && best === 0) ? [] : d.teams.filter((_, i) => values[i] === best);
      return `<tr><th scope="row">${label}</th><td class="who"><div>${who.map(teamCell).join("") || "—"}</div></td>` +
        `<td>${who.length ? shown(field, best) : ""}</td></tr>`;
    }).join("")}</tbody></table>`)).join("")}</div>`;
  }

  // The four divisions against each other, a bar apiece.
  const COMPARED = [["wins", "Wins"], ["pf", "Points scored"], ["pa", "Points against"], ["divisionTitles", "Division titles"], ["playoffs", "Playoffs made"],
    ["titles", "Titles won"], ["awards", "Awards won"]];

  function compareView(divisions) {
    return `<div class="dvcompare">${COMPARED.map(([field, label]) => {
      const values = divisions.map((d) => d.total[field]);
      const most = Math.max(0, ...values.filter((v) => v !== null));
      return `<section class="dvpanel"><h2>${label}</h2>${divisions.map((d, i) => `<div class="dvbar" data-division="${h.esc(d.name)}">` +
        `<span>${h.esc(d.name)}</span><i><b style="width: ${most && values[i] ? (values[i] / most) * 100 : 0}%"></b></i>` +
        `<em>${shown(field, values[i])}</em></div>`).join("")}</section>`;
    }).join("")}</div>`;
  }

  const TOTALS = [["wins", "W"], ["losses", "L"], ["share", "Win %"], ["pf", "PF"], ["pa", "PA"], ["divisionTitles", "Div. titles"], ["playoffs", "Playoffs"],
    ["playoffRecord", "Playoff record"], ["titleGames", "Title games"], ["titles", "Titles"], ["awards", "Awards"]];

  function totalsView(divisions) {
    const league = Object.fromEntries(TOTALS.map(([field]) => [field, field === "share" ? null
      : divisionTotal(field, divisions.flatMap((d) => d.lines))]));
    const row = (name, total, division = "") => `<tr${division ? ` data-division="${h.esc(division)}"` : ' class="dvleague"'}>` +
      `<th scope="row">${h.esc(name)}</th>${TOTALS.map(([field]) =>
        `<td>${field === "share" ? winShare(total.wins, total.losses) : shown(field, total[field])}</td>`).join("")}</tr>`;
    return `<section class="dvpanel dvtotals"><div class="scroll"><table><thead><tr><th scope="col">Division</th>` +
      `${TOTALS.map(([, label]) => `<th scope="col">${label}</th>`).join("")}</tr></thead><tbody>` +
      `${divisions.map((d) => row(d.name, d.total, d.name)).join("")}${row("League", league)}</tbody></table></div></section>`;
  }

  function divisionsPage() {
    const data = h.league.divisional;
    if (!data) return '<h1>Division Stats</h1><p class="sub">The Divisonal tab has not been imported.</p>';
    const everyone = new Map(h.teams().map((t) => [t.id, t]));
    const years = seasonsFor(everyone.values().next().value);
    if (divisionView !== "all" && !years.includes(divisionView)) divisionView = "all";
    const options = [["", "Pick a Year"], ...years.map((y) => [y, `${y} Season`])]
      .map(([value, label]) => `<option value="${value}"${(divisionView === "all" ? "" : divisionView) === value ? " selected" : ""}${value ? "" : " disabled"}>${label}</option>`).join("");
    const divisions = data.blocks.map((ids) => {
      const teams = ids.map((id) => everyone.get(id));
      const lines = teams.map((t) => divisionLine(t, divisionView));
      const fields = ["wins", "losses", "pf", "pa", "divisionTitles", "playoffs", "playoffRecord", "titleGames", "titles", "awards"];
      return { name: teams[0].division, teams, lines, total: Object.fromEntries(fields.map((f) => [f, divisionTotal(f, lines)])) };
    }).sort((a, b) => h.league.divisions.indexOf(a.name) - h.league.divisions.indexOf(b.name));
    const summary = divisions.map((d) => `<section class="dvsum" data-division="${h.esc(d.name)}"><h2>${h.esc(d.name)}</h2><div>` +
      `<p><b>${d.total.wins} - ${d.total.losses}</b><span>${winShare(d.total.wins, d.total.losses)} Win %</span></p>` +
      `<p><b>${drawn(CUP)}${shown("playoffs", d.total.playoffs)}</b><span>Playoffs</span></p></div></section>`).join("");
    const tabs = DIVISION_TABS.map(([key, label, icon]) =>
      `<button type="button" data-dvtab="${key}" aria-pressed="${key === divisionTab}">${drawn(icon)}<span>${label}</span></button>`).join("");
    const view = { breakdown: breakdownView, leaders: leadersView, compare: compareView, totals: totalsView }[divisionTab];
    const through = data.through;
    const note = "Wins and losses are regular season only, from the weekly scores. " +
      (divisionView === "all" ? `Points, playoffs, titles and awards are your sheet’s Divisonal tab (${through}) plus later results from ESPN.`
        : divisionView === through ? "Everything else is from your sheet’s Divisonal tab."
        : `Points, playoffs and titles are worked out from ESPN scores; “—” is not decided yet.`);
    return `<div class="dv"><div class="dvpage"><header class="dvbanner"><p>League</p><h1><i aria-hidden="true"></i>Division Stats<i aria-hidden="true"></i></h1>` +
      `<p>Detailed Division Breakdown</p></header><div class="dvbody"><div class="dvpick"><a href="#home">← Back to Standings</a>` +
      `<button type="button" data-divisions="all" aria-pressed="${divisionView === "all"}">All Time</button>` +
      `<select class="yearpick${divisionView === "all" ? "" : " on"}" id="division-year" aria-label="Show one season">${options}</select></div>` +
      `<div class="dvsums">${summary}</div><div class="dvtabs">${tabs}</div>${view(divisions)}<p class="dvnote">${note}</p></div></div></div>`;
  }

  // The Stats page: the all teams table by itself, with the reader's own team standing out.
  function allPage(mine) {
    if (!h.league.legacy) return '<h1>Stats</h1><p class="sub">The Legacy Tab has not been imported.</p>';
    // The Stats page opens on the All-Time Franchise Greatness rankings (afg.js); the league table is its last tab.
    if (window.AFG) return window.AFG.page(() => everyTeam(h.teams()[0], mine));
    return `<h1>Stats</h1><p class="sub">Every team’s record and honors.</p>${everyTeam(h.teams()[0], mine)}`;
  }

  window.STATS = {
    load,
    divisions: divisionsPage,
    everyone: allPage,
    attach(helpers) {
      h = helpers;
      window.AFG?.attach(helpers);
      const page = document.getElementById("page");
      page.addEventListener("click", (event) => {
        const head = event.target.closest("button[data-sort]");
        if (head) {
          const key = head.dataset.sort;
          sort = { key, reversed: sort.key === key && !sort.reversed };
          held = null;
          redrawTable(`button[data-sort="${key}"]`);
          return;
        }
        if (event.target.closest("button[data-ranks]")) {
          if (!canRank()) return;
          editing = !editing;
          // Finishing shows the new order.
          if (!editing) sort = { key: "rank", reversed: false };
          redrawTable("button[data-ranks]");
          return;
        }
        const tab = event.target.closest("button[data-dvtab]");
        if (tab) {
          divisionTab = tab.dataset.dvtab;
          h.redraw();
          page.querySelector(`button[data-dvtab="${divisionTab}"]`)?.focus({ preventScroll: true });
          return;
        }
        if (event.target.closest("button[data-divisions]")) {
          divisionView = "all";
          h.redraw();
          page.querySelector("button[data-divisions]")?.focus({ preventScroll: true });
          return;
        }
        if (!event.target.closest("button[data-stats]")) return;
        view = "all";
        h.redraw();
        document.querySelector("button[data-stats]")?.focus({ preventScroll: true });
      });
      page.addEventListener("change", (event) => {
        const { id, value, dataset } = event.target;
        if (dataset.rank) {
          setRank(dataset.rank, Number(value));
          redrawTable(`#${id}`);
          return;
        }
        if (id === "division-year") divisionView = Number(value);
        else if (id === "stats-year") view = Number(value);
        else if (id === "stats-kind") kind = value;
        else if (id === "career-year") picked.year = value === "all" ? value : Number(value);
        else return;
        h.redraw();
        document.getElementById(id)?.focus({ preventScroll: true });
      });
    },
    // The career figures and honors, shown at the top of a team's History tab.
    career(team) {
      if (!h.league.legacy) return "";
      return `<div class="statpage careerhead">${overview(team, "Career &amp; Honors", "Career totals and all-time honors.")}</div>`;
    },
  };
})();
