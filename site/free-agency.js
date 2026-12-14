/* The Players page, with three tabs. Rankings: every player, on a team or not, ranked at their position by the season's
   points. Free Agency: everyone nobody has in the ESPN league (free agents and players on waivers), by position, ordered
   by ESPN's projection for this week. Compare: two to four players side by side. The data comes with the rest of the
   ESPN data; the week by week points in Compare are read from ESPN when a player is added. */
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
  const weeks = {}; // { key: { week: points } } once read from ESPN; null while reading or if it could not be read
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

  // Reads a player's points week by week, once.
  async function readWeeks(p) {
    const key = keyOf(p);
    if (key in weeks || !window.ESPN_LIVE?.player) return;
    weeks[key] = null;
    try {
      const found = await window.ESPN_LIVE.player(p.name, p.pos, ctx.espn().data.week);
      weeks[key] = found?.weeks || {};
    } catch {
      delete weeks[key]; // tried again the next time the page is drawn
      return;
    }
    // Only the table is redrawn, so someone typing the next name is not disturbed.
    const table = document.getElementById("compare-table");
    if (table && compared.includes(key)) table.innerHTML = comparison();
  }

  function comparison() {
    const players = chosen();
    const columns = players.map((p) => `<th scope="col"><button type="button" class="compareoff" data-compare-off="${ctx.esc(keyOf(p))}" aria-label="Take ${ctx.esc(p.name)} off">×</button>` +
      `${profile(p, `${face(p)}<span><span class="pname">${ctx.esc(p.name)}</span><small>${ctx.esc(p.pos)} · ${ctx.esc(p.nfl)}</small></span>`)}</th>`).join("");
    // A row of figures; the best of them is marked (the lowest when low wins).
    const row = (label, values, show, low) => {
      const known = values.filter((v) => v !== null && v !== undefined);
      const best = known.length > 1 && new Set(known).size > 1 ? (low ? Math.min(...known) : Math.max(...known)) : null;
      return `<tr><th scope="row">${label}</th>${values.map((v, i) => `<td${v === best && best !== null ? ' class="best"' : ""}>` +
        `${v === null || v === undefined ? "–" : show(v, i)}</td>`).join("")}</tr>`;
    };
    const words = (label, values) => `<tr><th scope="row">${label}</th>${values.map((v) => `<td>${v}</td>`).join("")}</tr>`;
    const scored = players.map((p) => Object.entries(weeks[keyOf(p)] || {}).map(([week, n]) => [Number(week), n]).filter(([, n]) => n !== null).sort((a, b) => a[0] - b[0]));
    const each = (get) => scored.map((list) => (list.length ? get(list.map(([, n]) => n)) : null));
    const average = (list) => list.reduce((a, b) => a + b, 0) / list.length;
    const salary = (p) => { const found = ctx.find(p.name); return found?.owner?.id === p.club && p.club && found.contract?.salary !== undefined ? `$${found.contract.salary}` : "–"; };
    const played = [...new Set(scored.flatMap((list) => list.map(([week]) => week)))].sort((a, b) => a - b);
    const byWeek = players.length && played.length ? `<tr class="comparehead"><th colspan="${players.length + 1}">Week by week</th></tr>` +
      played.map((week) => row(`Week ${week}`, scored.map((list) => list.find(([w]) => w === week)?.[1] ?? null), one)).join("") : "";
    const reading = players.some((p) => weeks[keyOf(p)] === null) ? '<p class="note">Reading week by week points from ESPN…</p>' : "";
    players.forEach(readWeeks);
    const { data } = ctx.espn();
    return `<div class="scroll"><table class="comparetable" style="--n:${players.length}"><thead><tr><td></td>${columns}</tr></thead><tbody>` +
      words("MPFFL team", players.map(owner)) + words("Salary", players.map(salary)) +
      row("Position rank", players.map((p) => p.place), (v, i) => `${players[i].pos}${v}`, true) +
      row("Season points", players.map((p) => p.total ?? null), one) +
      row("Points per game", players.map((p) => p.average ?? null), one) +
      row("Games played", each((list) => list.length), String) +
      row("Last 3 games avg", each((list) => average(list.slice(-3))), one) +
      row("Best week", each((list) => Math.max(...list)), one) +
      row("Worst week", each((list) => Math.min(...list)), one) +
      row(`Week ${data.week} projection`, players.map((p) => p.proj ?? null), one) +
      words(`Week ${data.week} game`, players.map((p) => ctx.esc(game(p)))) +
      words("Injury", players.map((p) => ctx.esc(p.injury || "–"))) + byWeek + `</tbody></table></div>${reading}`;
  }

  function compareView() {
    const players = chosen();
    const full = players.length >= MOST;
    return `<section class="card comparecard"><div class="poolcardhead"><span class="poolball">${FOOTBALL}</span><div><h2>Compare players</h2>` +
      `<p class="note">${full ? "Four is the most. Take one off to add another." : "Pick 2 to 4 players. The best figure in each row is highlighted."}</p></div>` +
      `${full ? "" : search("Add a player...")}</div><div id="free-list">${full ? "" : matches()}</div>` +
      (players.length ? `<div id="compare-table">${comparison()}</div>` : '<p class="sub">No players picked yet. Type a name above.</p>') + "</section>";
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
        const add = event.target.closest("button[data-compare-add]");
        const off = event.target.closest("button[data-compare-off]");
        if (add || off) {
          if (add && compared.length < MOST) { compared.push(add.dataset.compareAdd); query = ""; }
          if (off) compared = compared.filter((key) => key !== off.dataset.compareOff);
          ctx.redraw();
          if (add) page.querySelector("#free-search")?.focus({ preventScroll: true });
          return;
        }
        const tab = event.target.closest("button[data-free-pos]");
        if (!tab) return;
        position = tab.dataset.freePos;
        shown = STEP;
        ctx.redraw();
        page.querySelector(`button[data-free-pos="${position}"]`)?.focus({ preventScroll: true });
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
      if (next !== view) { view = next; query = ""; shown = STEP; }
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
