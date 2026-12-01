/* A team's Stats tab: career totals, the league's Legacy Tab and the admin's team ranks.
   The sheet's Legacy Tab covers seasons through legacy.through; later seasons are added from their schedules.
   Ranks are saved by the local server after every change. */
(function () {
  "use strict";

  let h; // helpers handed over by app.js
  // The sheet calls this BPOTYA. The "s" stays small where the label around it is in capitals.
  const MVPS = 'MVP<span class="asis">s</span>';
  let view = "all"; // the league table shows "all" time or one season
  let picked = { team: "", year: "all" }; // the same for a team's career card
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

  function career(team) {
    const years = seasonsFor(team);
    // The card starts on all time again for another team.
    if (picked.team !== team.id || (picked.year !== "all" && !years.includes(picked.year))) picked = { team: team.id, year: "all" };
    const x = picked.year === "all" ? allTime(team) : oneSeason(team, picked.year);
    const rows = [["Total wins", x.wins], ["Total losses", x.losses], ["Win %", percent(x.winPct)],
      ["Points scored", points(x.pf)], ["Points against", points(x.pa)]]
      .map(([label, value]) => `<tr><th scope="row">${label}</th><td class="num">${value}</td></tr>`).join("");
    const options = [["all", "All time"], ...years.map((y) => [y, seasonLabel(y)])]
      .map(([value, label]) => `<option value="${value}"${picked.year === value ? " selected" : ""}>${label}</option>`).join("");
    return `<section class="card statcard"><div class="cardhead"><h2>${h.esc(team.name)} career</h2>` +
      `<select class="yearpick" id="career-year" aria-label="Career years">${options}</select></div>` +
      `<table class="career"><tbody>${rows}</tbody></table>` +
      '<p class="note">Regular season only. Playoff results are under Honors.</p></section>';
  }

  function honors(team) {
    const x = allTime(team);
    const items = [["Highest scorer seasons", count(x.highScorer)], ["Playoff appearances", count(x.playoffs)],
      ["Playoff record", x.playoffRecord || "—"], ["#1 seed appearances", count(x.oneSeed)], ["Title appearances", count(x.titleGames)],
      ["Title wins", count(x.titles)], [MVPS, count(x.bpoty)], ["COTY", count(x.coty)], ["GOTW record", x.gotw || "—"]];
    return `<section class="card statcard"><h2>Honors</h2><dl class="honors">` +
      items.map(([label, value]) => `<div><dt>${label}</dt><dd>${h.esc(value)}</dd></div>`).join("") +
      `</dl><p class="note">All time: the Legacy Tab through ${h.league.legacy.through}, then ESPN results as they are decided. ` +
      "GOTW record adds each right and wrong Game of the Week pick made on this site.</p></section>";
  }

  // One season: the Legacy Tab's own season takes all but the record from the sheet, a later one its results.
  function oneSeason(team, season) {
    if (season === h.league.legacy.through) return { ...legacy(team), ...recordFor(team, [season]) };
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
  const RANK = { key: "rank", label: "Rank", value: (x, team) => rankOf(team), low: true };
  const COLUMNS = [
    { key: "wins", label: "Total<br>wins", show: (x) => x.wins, value: (x) => x.wins },
    { key: "losses", label: "Total<br>losses", show: (x) => x.losses, value: (x) => x.losses, low: true },
    { key: "winPct", label: "Win %", show: (x) => percent(x.winPct), value: (x) => numeric(x.winPct) },
    { key: "pf", label: "Points<br>scored", show: (x) => points(x.pf), value: (x) => x.pf },
    { key: "pa", label: "Points<br>against", show: (x) => points(x.pa), value: (x) => x.pa, low: true },
    honor("highScorer", "Highest<br>scorer", "highScorer"),
    honor("playoffs", "Playoff<br>apps", "playoffs"),
    standing("playoffRecord", "Playoff<br>record", "playoffRecord"),
    honor("oneSeed", "#1<br>seeds", "oneSeed"),
    honor("titleGames", "Title<br>apps", "titleGames"),
    honor("titles", "Title<br>wins", "titles"),
    honor("bpoty", MVPS, "bpoty"),
    honor("coty", "COTY", "coty"),
    standing("gotw", "GOTW<br>record", "gotw"),
  ];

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
    const list = ordered(all.map((team) => ({ team, x: view === "all" ? allTime(team) : oneSeason(team, view) })));
    if (held) list.sort((a, b) => held.indexOf(a.team.id) - held.indexOf(b.team.id));
    else if (editing) held = list.map((row) => row.team.id);
    const rows = list.map(({ team, x }) =>
      `<tr${team.id === marked ? ' class="current"' : ""}><td class="rank">${rankCell(team, all)}</td>` +
      `<td class="teamcol"><div class="playercell">${h.avatar(team)}${h.link(team.id, "stats")}</div></td>` +
      COLUMNS.map((c) => `<td class="num">${h.esc(c.show(x))}</td>`).join("") + "</tr>");
    const heading = (key, label, cls) => {
      const on = sort.key === key;
      // The arrow points down while the best (or A) is on top.
      return `<th class="${cls}"${on ? ` aria-sort="${sort.reversed ? "ascending" : "descending"}"` : ""}>` +
        `<button type="button" data-sort="${key}"><span>${label}</span><i aria-hidden="true">${on ? (sort.reversed ? "▲" : "▼") : ""}</i></button></th>`;
    };
    const head = heading(RANK.key, RANK.label, "rank") + heading("team", "Team", "teamcol") +
      COLUMNS.map((c) => heading(c.key, c.label, "num")).join("");
    const options = [["", "Pick a year"], ...years.map((y) => [y, seasonLabel(y)])]
      .map(([value, label]) => `<option value="${value}"${(view === "all" ? "" : view) === value ? " selected" : ""}${value ? "" : " disabled"}>${label}</option>`).join("");
    const edit = canRank() ? `<button type="button" data-ranks="edit" aria-pressed="${editing}">${editing ? "Done ranking" : "Edit ranks"}</button>` : "";
    const toggle = `${edit}<button type="button" data-stats="all" aria-pressed="${view === "all"}">All time</button>` +
      `<select class="yearpick${view === "all" ? "" : " on"}" id="stats-year" aria-label="Show one season">${options}</select>`;
    const note = "Wins, losses and win % are regular season only, from the weekly scores. " +
      (view === "all" ? `Points and honors are the ${through} Legacy Tab plus later results from ESPN. GOTW record adds the Game of the Week picks made on this site.`
        : view === through ? "Everything else is from your sheet’s Legacy Tab."
        : `Points and honors are worked out from ESPN scores and awards given; “—” is not decided yet.`);
    const hint = editing ? '<p class="note">Choose each team’s rank, 1 to 16. Picking a number another team has swaps the two. Changes save right away.</p>' : "";
    const warning = message && h.isAdmin() ? `<p class="note warn" role="alert">${message}</p>` : "";
    return `<section class="card statcard legacy"><div class="cardhead"><h2>All teams</h2><div class="toggle">${toggle}</div></div>${hint}${warning}` +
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

  /* The Divisonal tab covers its own season; later ones are added from their results. */
  function divisionLine(team, season) {
    const sheet = h.league.divisional.teams[team.id];
    if (season === h.league.divisional.through) return { ...sheet, ...recordFor(team, [season]) };
    const years = season === "all" ? later(team) : [season];
    const added = tally(team, years);
    const fields = ["playoffs", "titleGames", "titles", "awards"];
    if (season === "all") {
      const record = recordFor(team, [h.league.divisional.through, ...years]);
      const total = { ...sheet };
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

  const DIVISION_ROWS = [["wins", "Wins"], ["losses", "Losses"], ["pf", "Points scored"], ["pa", "Points against"],
    ["playoffs", "Playoffs made"], ["playoffRecord", "Playoff record"], ["titleGames", "Titles made"], ["titles", "Titles won"], ["awards", "Awards won"]];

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

  function divisionsPage() {
    const data = h.league.divisional;
    if (!data) return '<h1>Division Stats</h1><p class="sub">The Divisonal tab has not been imported.</p>';
    const everyone = new Map(h.teams().map((t) => [t.id, t]));
    const years = seasonsFor(everyone.values().next().value);
    if (divisionView !== "all" && !years.includes(divisionView)) divisionView = "all";
    const options = [["", "Pick a year"], ...years.map((y) => [y, seasonLabel(y)])]
      .map(([value, label]) => `<option value="${value}"${(divisionView === "all" ? "" : divisionView) === value ? " selected" : ""}${value ? "" : " disabled"}>${label}</option>`).join("");
    const cards = data.blocks.map((ids) => {
      const teams = ids.map((id) => everyone.get(id));
      const lines = teams.map((t) => divisionLine(t, divisionView));
      const head = teams.map((t) => `<th scope="col">${h.avatar(t)}${h.link(t.id, "stats")}</th>`).join("");
      const rows = DIVISION_ROWS.map(([field, label]) => `<tr><th scope="row">${label}</th>` +
        lines.map((x) => `<td>${h.esc(divisionValue(field, x[field]))}</td>`).join("") +
        `<td class="total">${h.esc(divisionValue(field, divisionTotal(field, lines)))}</td></tr>`).join("");
      return `<section class="card division divstats" style="--tone: var(--${h.esc(teams[0].division)})"><h2>${h.esc(teams[0].division)}</h2>` +
        `<div class="scroll"><table><thead><tr><th scope="col">Stats</th>${head}<th scope="col" class="total">Total</th></tr></thead><tbody>${rows}</tbody></table></div></section>`;
    }).join("");
    const through = data.through;
    const note = "Wins and losses are regular season only, from the weekly scores. " +
      (divisionView === "all" ? `Points, playoffs, titles and awards are your sheet’s Divisonal tab (${through}) plus later results from ESPN.`
        : divisionView === through ? "Everything else is from your sheet’s Divisonal tab."
        : `Points, playoffs and titles are worked out from ESPN scores; “—” is not decided yet.`);
    return `<div class="divhead"><div><h1>Division Stats</h1><p class="sub"><a href="#home">← Back to Standings</a></p></div>` +
      `<div class="toggle"><button type="button" data-divisions="all" aria-pressed="${divisionView === "all"}">All time</button>` +
      `<select class="yearpick${divisionView === "all" ? "" : " on"}" id="division-year" aria-label="Show one season">${options}</select></div></div>` +
      `<div class="divisions">${cards}</div><p class="divnote">${note}</p>`;
  }

  // The Stats page: the all teams table by itself, with the reader's own team standing out.
  function allPage(mine) {
    if (!h.league.legacy) return '<h1>Stats</h1><p class="sub">The Legacy Tab has not been imported.</p>';
    return `<h1>Stats</h1><p class="sub">Every team’s record and honors.</p>${everyTeam(h.teams()[0], mine)}`;
  }

  window.STATS = {
    load,
    divisions: divisionsPage,
    everyone: allPage,
    attach(helpers) {
      h = helpers;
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
        else if (id === "career-year") picked.year = value === "all" ? value : Number(value);
        else return;
        h.redraw();
        document.getElementById(id)?.focus({ preventScroll: true });
      });
    },
    render(team) {
      if (!h.league.legacy) return '<section class="card statcard"><p class="sub">The Legacy Tab has not been imported.</p></section>';
      return `<div class="statstop">${career(team)}${honors(team)}</div>${everyTeam(team)}`;
    },
  };
})();
