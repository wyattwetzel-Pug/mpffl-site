/* The Players page, with three tabs. Rankings: every player, on a team or not, ranked at their position by the season's
   points. Free Agency: everyone nobody has in the ESPN league (free agents and players on waivers), by position, ordered
   by ESPN's projection for this week. Compare: two to four players' stats side by side. The data comes with the rest of
   the ESPN data; the season figures in Compare are read from ESPN when a player is added. */
(function () {
  "use strict";

  const POSITIONS = ["QB", "RB", "WR", "TE", "K"];
  const STEP = 60; // how many players show at first, and each "Show more" adds
  const FOOTBALL = '<svg viewBox="0 0 40 40" aria-hidden="true"><g transform="rotate(-38 20 20)"><path d="M3 20c4-8 10-11.500 17-11.500S33 12 37 20c-4 8-10 11.500-17 11.500S7 28 3 20Z"/>' +
    '<path class="laces" d="M13 20h14M16 17.500v5M20 17.500v5M24 17.500v5"/></g></svg>';
  const FIND = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.500" cy="10.500" r="6.500"/><path d="m15.500 15.500 5 5"/></svg>';

  const TABS = [["", "Rankings"], ["agency", "Free Agency"], ["compare", "Compare"]];
  const MOST = 4; // how many players can be compared

  let ctx; // { esc, espn(), find(name), team(id), link(teamId), redraw() }
  let view = ""; // the tab open: "" (Rankings), "agency" or "compare"
  let position = "QB";
  let compared = []; // the players being compared, by key
  let adding = false; // the search for a player to compare is open
  let mode = "season"; // what Compare shows: "season", "game" or "projection"
  let year = 0; // the season Compare shows
  const lines = {}; // { ESPN player number: season figures } once read from ESPN; null while reading
  let query = "";
  let shown = STEP;

  const searchable = (text) => text.toLowerCase().replace(/-/g, " ").replace(/[^a-z ]/g, "");
  const one = (n) => (n || 0).toFixed(1);
  const everyone = () => ctx.espn().data?.free || null;

  function face(player) {
    const initials = player.name.split(" ").slice(0, 2).map((word) => word[0]).join("");
    const photo = /^\d+$/.test(player.sleeper || "") ? `<img src="https://sleepercdn.com/content/nfl/players/thumb/${player.sleeper}.jpg" alt="" ` +
      'referrerpolicy="no-referrer" onerror="this.remove()">' : "";
    return `<span class="face" aria-hidden="true">${ctx.esc(initials)}${photo}</span>`;
  }

  // This week's game: when it is, how it is going, or a bye.
  function game(player) {
    const g = player.game;
    if (!g) return player.nfl === "FA" ? "No NFL team" : "Bye";
    if (g.state !== "pre") return `${g.opp} · ${g.state === "post" ? "Final" : g.detail}`;
    // Kickoff in this computer's time, kept short: "Sun 10a", "Sun 1:25p".
    const start = new Date(g.start);
    const hour = start.getHours() % 12 || 12;
    const minute = start.getMinutes() ? `:${String(start.getMinutes()).padStart(2, "0")}` : "";
    return `${g.opp} · ${start.toLocaleDateString("en-US", { weekday: "short" })} ${hour}${minute}${start.getHours() < 12 ? "a" : "p"}`;
  }

  function list() {
    const q = searchable(query.trim());
    // Highest projection first; level players are ordered by the season's points.
    const ordered = everyone().filter((p) => p.pos === position)
      .sort((a, b) => b.proj - a.proj || (b.total || 0) - (a.total || 0) || a.name.localeCompare(b.name))
      .map((p, i) => ({ p, rank: i + 1 }));
    // Searching keeps each player's rank.
    const matches = ordered.filter(({ p }) => searchable(p.name).includes(q));
    const items = matches.slice(0, shown).map(({ p, rank }) => {
      const started = p.game && p.game.state !== "pre";
      const notes = [p.waivers && "On waivers", p.injury && `Injury: ${p.injury}`].filter(Boolean).join(" · ");
      return `<li><button type="button" class="playerlink" data-player="${ctx.esc(p.name)}" data-sleeper="${ctx.esc(p.sleeper || "")}">` +
        `<b class="rank">${rank}</b>${face(p)}<span><span class="pname">${ctx.esc(p.name)}</span>` +
        `<small>${ctx.esc(p.nfl)} · ${ctx.esc(game(p))}</small><small>${one(p.total)} pts · ${one(p.average)} avg</small>` +
        `${notes ? `<em>${ctx.esc(notes)}</em>` : ""}</span>` +
        `<span class="projected"><b>${one(p.proj)}</b><small>proj</small>${started ? `<small class="actual">${one(p.points)} pts</small>` : ""}</span></button></li>`;
    }).join("");
    if (!items) return `<p class="sub">No free ${position} matches.</p>`;
    const more = matches.length > shown ? `<button type="button" data-act="free-more">Show more (${matches.length - shown} left)</button>` : "";
    return `<ul class="poolgrid">${items}</ul>${more}`;
  }

  function heading(sub) {
    const tabs = TABS.map(([id, label]) => `<button type="button" data-players-tab="${id}" aria-pressed="${id === view}">${label}</button>`).join("");
    return `<div class="livehead poolhead"><div><p class="eyebrow">League</p><h1>Players</h1><p class="sub">${sub}</p></div></div>` +
      `<nav class="toggle playertabs" aria-label="Players">${tabs}</nav>`;
  }

  const positionButtons = (count) => `<div class="toggle positions">${POSITIONS.map((pos) => `<button type="button" data-free-pos="${pos}" ` +
    `aria-pressed="${pos === position}">${pos} <small>${count(pos)}</small></button>`).join("")}</div>`;
  const search = (words) => `<label class="poolfind">${FIND}<input type="search" id="free-search" value="${ctx.esc(query)}" placeholder="${words}" ` +
    `aria-label="${words}" autocomplete="off"></label>`;

  /* ---------- everyone, ranked ---------- */

  const keyOf = (p) => p.sleeper || `${p.name}|${p.pos}`;
  // Every player at these positions, on a team (club) or not, each with their place at the position by season points.
  function allPlayers() {
    const { data } = ctx.espn();
    const found = new Map();
    for (const [club, team] of Object.entries(data.teams)) for (const p of team.players) found.set(`${p.name}|${p.pos}`, { ...p, club });
    for (const p of data.free || []) if (!found.has(`${p.name}|${p.pos}`)) found.set(`${p.name}|${p.pos}`, { ...p, club: "" });
    const players = [...found.values()].filter((p) => POSITIONS.includes(p.pos));
    for (const pos of POSITIONS) {
      const list = players.filter((p) => p.pos === pos).sort((a, b) => (b.total || 0) - (a.total || 0) || a.name.localeCompare(b.name));
      list.forEach((p, i) => { p.place = !(p.total > 0) ? null : i && p.total === list[i - 1].total ? list[i - 1].place : i + 1; });
    }
    return players;
  }
  const owner = (p) => (p.club ? ctx.link(p.club) : '<span class="unowned">Free agent</span>');
  const profile = (p, inner) => `<button type="button" class="playerlink" data-player="${ctx.esc(p.name)}" data-sleeper="${ctx.esc(p.sleeper || "")}">${inner}</button>`;

  function rankings() {
    const q = searchable(query.trim());
    const ranked = allPlayers().filter((p) => p.pos === position && p.place).sort((a, b) => a.place - b.place);
    const matches = ranked.filter((p) => searchable(p.name).includes(q));
    if (!matches.length) return `<p class="sub">No ${position} matches.</p>`;
    const rows = matches.slice(0, shown).map((p) => `<tr><td class="place"><b>${p.place}</b></td>` +
      `<td>${profile(p, `${face(p)}<span><span class="pname">${ctx.esc(p.name)}</span><small>${ctx.esc(p.nfl)}${p.injury ? ` · <em>${ctx.esc(p.injury)}</em>` : ""}<span class="phoneowner"> · ${ctx.esc(p.club ? ctx.team(p.club).name : "Free agent")}</span></small></span>`)}</td>` +
      `<td class="club">${owner(p)}</td><td class="num"><strong>${one(p.total)}</strong></td><td class="num">${one(p.average)}</td></tr>`).join("");
    const more = matches.length > shown ? `<button type="button" data-act="free-more">Show more (${matches.length - shown} left)</button>` : "";
    return `<div class="scroll"><table class="playertable"><thead><tr><th class="place">Rank</th><th class="who">Player</th><th class="club">MPFFL Team</th>` +
      `<th class="num">Points</th><th class="num">Avg</th></tr></thead><tbody>${rows}</tbody></table></div>${more}`;
  }

  /* ---------- compare ---------- */

  // Every row the table can have: [what it is, the figure's name, how it behaves]. "low": fewer is better. "rate": already
  // an average, so Per Game leaves it as it is.
  const ROWS = [["Points", "points"], ["PPG", "ppg", "rate"], ["Passing Yards", "passYards"], ["Passing TD", "passTds"],
    ["Completion %", "compPct", "rate"], ["Interceptions", "interceptions", "low"], ["Carries", "carries"], ["Rushing Yards", "rushYards"],
    ["Yards per Carry", "perCarry", "rate"], ["Rushing TD", "rushTds"], ["Targets", "targets"], ["Receptions", "receptions"],
    ["Receiving Yards", "recYards"], ["Yards per Catch", "perCatch", "rate"], ["Receiving TD", "recTds"], ["Field Goals Made", "fgMade"],
    ["Field Goals Tried", "fgAtt"], ["Field Goal %", "fgPct", "rate"], ["50+ Yard FGs", "fg50"], ["Extra Points", "xpMade"]];
  // The rows that matter at each position. Players at different positions get each one's rows together.
  const catching = ["points", "ppg", "targets", "receptions", "recYards", "perCatch", "recTds"];
  const MATTERS = {
    QB: ["points", "ppg", "passYards", "passTds", "compPct", "interceptions", "carries", "rushYards", "rushTds"],
    RB: ["points", "ppg", "carries", "rushYards", "perCarry", "rushTds", "targets", "receptions", "recYards", "recTds"],
    WR: catching,
    TE: catching,
    K: ["points", "ppg", "fgMade", "fgAtt", "fgPct", "fg50", "xpMade"],
  };
  // With nobody picked yet, a bit of everything.
  const ANYONE = ["points", "ppg", "passYards", "passTds", "interceptions", "rushYards", "rushTds", "recYards", "recTds", "targets"];
  const rowsFor = (players) => {
    const wanted = new Set(players.length ? players.flatMap((p) => MATTERS[p.pos] || ANYONE) : ANYONE);
    return ROWS.filter(([, name]) => wanted.has(name));
  };
  const MODES = [["season", "Season"], ["game", "Per Game"], ["projection", "Projections"]];
  const PLUS = '<svg viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="20" r="18"/><path d="M20 12v16M12 20h16"/></svg>';
  const SILHOUETTES = '<svg class="compareart" viewBox="0 0 250 122" aria-hidden="true">' +
    [["12 20) rotate(-15 40 50", 0], ["158 20) rotate(15 40 50", 0], ["85 4", 1]].map(([at]) => `<g transform="translate(${at})">` +
      '<rect width="80" height="96" rx="7"/><circle cx="40" cy="36" r="15"/><path d="M14 90c0-22 12-32 26-32s26 10 26 32Z"/></g>').join("") + "</svg>";

  const chosen = () => { const all = allPlayers(); return compared.map((key) => all.find((p) => keyOf(p) === key)).filter(Boolean); };

  // The players matching what is typed, to add to the comparison.
  function matches() {
    const q = searchable(query.trim());
    if (!q) return "";
    const found = allPlayers().filter((p) => !compared.includes(keyOf(p)) && searchable(p.name).includes(q))
      .sort((a, b) => (b.total || 0) - (a.total || 0)).slice(0, 8);
    if (!found.length) return '<p class="sub">No player matches.</p>';
    return `<ul class="comparefinds">${found.map((p) => `<li><button type="button" data-compare-add="${ctx.esc(keyOf(p))}">${face(p)}` +
      `<span><span class="pname">${ctx.esc(p.name)}</span><small>${ctx.esc(p.pos)} · ${ctx.esc(p.nfl)} · ${one(p.total)} pts</small></span><b aria-hidden="true">+</b></button></li>`).join("")}</ul>`;
  }

  // Reads the season figures of any picked player not read yet, then redraws only the table.
  async function readLines(players) {
    const wanted = players.filter((p) => p.id && !(p.id in lines));
    if (!wanted.length || !window.ESPN_LIVE?.statlines) return;
    wanted.forEach((p) => { lines[p.id] = null; });
    try {
      const found = await window.ESPN_LIVE.statlines(wanted.map((p) => p.id));
      wanted.forEach((p) => { lines[p.id] = found[p.id] || {}; });
    } catch {
      wanted.forEach((p) => { delete lines[p.id]; }); // tried again the next time the page is drawn
      return;
    }
    const table = document.getElementById("compare-table");
    if (table) table.innerHTML = comparison();
  }

  function slot(p) {
    if (!p) return `<button type="button" class="compareslot empty" data-compare-open>${PLUS}<span>Add Player</span></button>`;
    const contract = ctx.find(p.name);
    const salary = p.club && contract?.owner?.id === p.club && contract.contract?.salary !== undefined ? ` · $${contract.contract.salary}` : "";
    return `<div class="compareslot"><button type="button" class="compareoff" data-compare-off="${ctx.esc(keyOf(p))}" aria-label="Take ${ctx.esc(p.name)} off">×</button>` +
      `${profile(p, `${face(p)}<span><span class="pname">${ctx.esc(p.name)}</span><small>${ctx.esc(p.pos)} · ${ctx.esc(p.nfl)}${p.injury ? ` · ${ctx.esc(p.injury)}` : ""}</small></span>`)}` +
      `<small>${p.place ? `${ctx.esc(p.pos)}${p.place}` : "Unranked"}${salary}</small><span class="club">${owner(p)}</span></div>`;
  }

  // A player's figures as the table shows them now, or null if ESPN has none.
  function figures(p) {
    const read = lines[p.id];
    const line = read && (mode === "projection" ? read.ahead : year === ctx.espn().data.season ? read.now : read.last);
    if (!line) return null;
    const each = (n) => (line.games ? n / line.games : null);
    const ratio = (n, of, times = 1) => (of ? (n * times) / of : null);
    const out = { ...line, ppg: each(line.points), compPct: ratio(line.passComp, line.passAtt, 100), perCarry: ratio(line.rushYards, line.carries),
      perCatch: ratio(line.recYards, line.receptions), fgPct: ratio(line.fgMade, line.fgAtt, 100) };
    if (mode === "game") for (const [, name, kind] of ROWS) if (kind !== "rate") out[name] = each(line[name]);
    return out;
  }

  function comparison() {
    const players = chosen();
    readLines(players);
    const shownRows = rowsFor(players);
    const labels = `<div class="statnames"><b>Stats</b>${shownRows.map(([label]) => `<span>${label}</span>`).join("")}</div>`;
    if (players.length < 2) {
      return `<div class="comparebox empty">${labels}<div class="compareempty">${SILHOUETTES}<h3>Add 2–4 players to compare</h3>` +
        "<p>Search for players above to see a side-by-side breakdown of their stats, projections, and performance.</p></div></div>";
    }
    const all = players.map(figures);
    const format = (name, kind, v) => {
      if (v === null || v === undefined) return "–";
      if (name === "compPct" || name === "fgPct") return `${one(v)}%`;
      if (name === "points" || kind === "rate" || mode === "game") return one(v);
      return Math.round(v).toLocaleString("en-US");
    };
    const rows = shownRows.map(([, name, kind]) => {
      // A row from another player's position is a dash, unless this player has done some of it too.
      const values = players.map((p, i) => {
        const v = all[i]?.[name];
        if (v === null || v === undefined) return null;
        return (MATTERS[p.pos] || ANYONE).includes(name) || v ? v : null;
      });
      const known = values.filter((v) => v !== null);
      const best = known.length > 1 && new Set(known).size > 1 ? (kind === "low" ? Math.min(...known) : Math.max(...known)) : null;
      return values.map((v) => `<span${best !== null && v === best ? ' class="best"' : ""}>${format(name, kind, v)}</span>`);
    });
    const columns = players.map((p, i) => `<div class="statcol"><b>${ctx.esc(p.name)}</b>${rows.map((row) => row[i]).join("")}</div>`).join("");
    const reading = players.some((p) => p.id && !lines[p.id]) ? "Reading stats from ESPN…" : "";
    const note = reading || (mode === "projection" ? "ESPN’s projection for the rest of the season." : "The best figure in each row is highlighted.");
    return `<div class="comparebox">${labels}${columns}</div><p class="note">${note}</p>`;
  }

  function compareView() {
    const { data } = ctx.espn();
    year ||= data.season;
    const players = chosen();
    const modes = MODES.map(([id, label]) => `<button type="button" data-compare-mode="${id}" aria-pressed="${id === mode}">${label}</button>`).join("");
    const years = [data.season, data.season - 1].map((y) => `<option value="${y}"${y === year ? " selected" : ""}>${y} Season</option>`).join("");
    const slots = Array.from({ length: MOST }, (_, i) => slot(players[i])).join("");
    const finder = adding && players.length < MOST ? `<div class="comparefind">${search("Search for a player...")}<div id="free-list">${matches()}</div></div>` : "";
    return `<section class="card comparecard"><div class="poolcardhead"><span class="poolball">${FOOTBALL}</span><div><h2>Compare Players</h2>` +
      `<p class="note">Pick 2 to 4 players to compare stats, projections, and more.</p></div>` +
      `<div class="comparecontrols"><div class="comparemodes">${modes}</div>` +
      `<select id="compare-year" aria-label="Season"${mode === "projection" ? " disabled" : ""}>${years}</select></div></div>` +
      `<div class="compareslots">${slots}</div>${finder}<div id="compare-table">${comparison()}</div></section>`;
  }

  // The part of the page that changes while typing.
  const typed = () => (view === "compare" ? matches() : view === "agency" ? list() : rankings());

  window.FREE_AGENCY = {
    attach(helpers) {
      ctx = helpers;
      const page = document.getElementById("page");
      page.addEventListener("click", (event) => {
        if (event.target.closest('button[data-act="free-more"]')) {
          shown += STEP;
          document.getElementById("free-list").innerHTML = typed();
          return;
        }
        const section = event.target.closest("button[data-players-tab]");
        if (section) {
          location.hash = section.dataset.playersTab ? `free/${section.dataset.playersTab}` : "free";
          return;
        }
        const shows = event.target.closest("button[data-compare-mode]");
        if (shows) {
          mode = shows.dataset.compareMode;
          ctx.redraw();
          page.querySelector(`button[data-compare-mode="${mode}"]`)?.focus({ preventScroll: true });
          return;
        }
        if (event.target.closest("button[data-compare-open]")) {
          adding = true;
          ctx.redraw();
          page.querySelector("#free-search")?.focus();
          return;
        }
        const add = event.target.closest("button[data-compare-add]");
        const off = event.target.closest("button[data-compare-off]");
        if (add || off) {
          if (add && compared.length < MOST) { compared.push(add.dataset.compareAdd); query = ""; adding = false; }
          if (off) compared = compared.filter((key) => key !== off.dataset.compareOff);
          ctx.redraw();
          return;
        }
        const tab = event.target.closest("button[data-free-pos]");
        if (!tab) return;
        position = tab.dataset.freePos;
        shown = STEP;
        ctx.redraw();
        page.querySelector(`button[data-free-pos="${position}"]`)?.focus({ preventScroll: true });
      });
      page.addEventListener("change", (event) => {
        if (event.target.id !== "compare-year") return;
        year = Number(event.target.value);
        ctx.redraw();
      });
      page.addEventListener("input", (event) => {
        if (event.target.id !== "free-search") return;
        query = event.target.value;
        shown = STEP;
        document.getElementById("free-list").innerHTML = typed();
      });
    },
    render(tab) {
      const next = TABS.some(([id]) => id === tab) ? tab : "";
      if (next !== view) { view = next; query = ""; shown = STEP; adding = false; }
      const { data, live } = ctx.espn();
      if (!everyone()) {
        return `<div class="freeagents">${heading("Players nobody has in your ESPN league.")}` +
          `<section class="card"><p>${window.MPFFL_ONLINE ? "The list from ESPN has not loaded. Try again in a few minutes."
            : "The list comes from ESPN and needs Start MPFFL and an internet connection. It appears here as soon as ESPN answers."}</p></section></div>`;
      }
      const updated = new Date(data.updated).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
      const fresh = live || window.MPFFL_ONLINE ? `Updated ${updated}.` : `Saved copy from ${updated}; not live.`;
      if (view === "compare") return `<div class="freeagents">${heading(`Put players side by side. ${fresh}`)}${compareView()}</div>`;
      if (view === "") {
        const all = allPlayers();
        return `<div class="freeagents">${heading(`Every player, ranked at their position by ${data.season} points. ${fresh}`)}` +
          `<div class="poolview">${positionButtons((pos) => all.filter((p) => p.pos === pos && p.place).length)}<section class="card"><div class="poolcardhead">` +
          `<span class="poolball">${FOOTBALL}</span><div><h2>${position} Rankings</h2><p class="note">By the season’s total points. Click a name for the profile.</p></div>` +
          `${search("Search players...")}</div><div id="free-list">${rankings()}</div></section></div></div>`;
      }
      return `<div class="freeagents">${heading(`Week ${data.week} free agents and waivers in your ESPN league. ${fresh}`)}` +
        `<div class="poolview">${positionButtons((pos) => everyone().filter((p) => p.pos === pos).length)}<section class="card"><div class="poolcardhead">` +
        `<span class="poolball">${FOOTBALL}</span><div><h2>Available ${position}s</h2>` +
        `<p class="note">Ordered by ESPN’s projected points for Week ${data.week}, left to right and then down. “On waivers” players need a claim.</p></div>` +
        `${search("Search players...")}</div>` +
        `<div id="free-list">${list()}</div></section></div></div>`;
    },
  };
})();
