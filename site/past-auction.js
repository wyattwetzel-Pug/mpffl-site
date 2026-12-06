/* An earlier season on the Auction page. A season with an auction list opens on its Results (a card for each
   team, or every player) and has an Auction Pool tab: players by position, ranked by the fantasy points owners
   had to go on (the season before). A season without a list shows only that, for the whole player pool.
   The data is in past.js. */
(function () {
  "use strict";

  const POSITIONS = ["QB", "RB", "WR", "TE", "K"];
  const STEP = 100; // how many players show at first, and each "Show more" adds
  const CARD_ROWS = 3; // players on a team's card before it is opened
  const VIEWS = [["pool", "Auction Pool"], ["results", "Results"]];

  let ctx; // { esc, money, position, teams(), teamName(id), redraw() }
  let year = 0;
  let position = "QB";
  let query = "";
  let shown = STEP;
  let view = "results";
  let resultsBy = "teams"; // or "all" players
  let resultsQuery = "";
  const openCards = new Set(); // teams whose every pick is showing

  const auction = (y) => window.PAST?.auctions[y];
  const searchable = (text) => text.toLowerCase().replace(/[^a-z ]/g, "");

  function face(player) {
    const initials = player.name.split(" ").slice(0, 2).map((word) => word[0]).join("");
    const photo = /^\d+$/.test(player.sleeper) ? `<img src="https://sleepercdn.com/content/nfl/players/thumb/${player.sleeper}.jpg" alt="" ` +
      'referrerpolicy="no-referrer" onerror="this.remove()">' : "";
    return `<span class="face" aria-hidden="true">${ctx.esc(initials)}${photo}</span>`;
  }

  function list() {
    const { statsSeason, players, everyone } = auction(year);
    const q = searchable(query.trim());
    const score = (p) => p.points ?? -Infinity;
    // Best first. Anyone without points that season comes after: highest price first, or A to Z.
    const level = (a, b) => (everyone ? a.name.localeCompare(b.name) : b.bid - a.bid || a.pick - b.pick);
    const ordered = players.filter((p) => p.pos === position)
      .sort((a, b) => (score(a) === score(b) ? level(a, b) : score(b) - score(a)))
      .map((p, i) => ({ p, rank: p.points === undefined ? 0 : i + 1 }));
    // Searching keeps each player's rank.
    const matches = ordered.filter(({ p }) => searchable(p.name).includes(q));
    const items = matches.slice(0, shown).map(({ p, rank }) => {
      const scored = rank ? `${p.points.toFixed(1)} pts · ${p.average.toFixed(1)} avg` : `No ${statsSeason} points`;
      const tag = everyone ? (p.rookie ? `${year} rookie` : "") : `${ctx.teamName(p.team)} · ${ctx.money(p.bid)}`;
      return `<li><b class="rank">${rank || "–"}</b>` +
        `<button type="button" class="playerlink" data-player="${ctx.esc(p.name)}" data-sleeper="${ctx.esc(p.sleeper)}">${face(p)}` +
        `<span><span class="pname">${ctx.esc(p.name)}</span><small>${p.nfl ? `${ctx.esc(p.nfl)} · ` : ""}${scored}</small>` +
        `${tag ? `<span class="tag">${ctx.esc(tag)}</span>` : ""}</span></button></li>`;
    });
    if (!items.length) return `<p class="sub">No ${position} matches.</p>`;
    const more = matches.length > shown ? `<button type="button" data-act="past-more">Show more (${matches.length - shown} left)</button>` : "";
    return `<ul class="poolgrid">${items.join("")}</ul>${more}`;
  }

  /* ---------- results ---------- */

  const listed = (y) => Boolean(auction(y)) && !auction(y).everyone;
  const dearest = (x, y) => y.bid - x.bid || x.pick - y.pick;
  const button = (act, label, extra = "") => `<button type="button" data-act="${act}" ${extra}>${label}</button>`;
  const subtabs = () => `<div class="toggle subtabs">${VIEWS.map(([key, label]) =>
    button("past-view", `${window.AUCTION.art.TAB_ICONS[key] || ""}<span>${label}</span>`, `id="past-${key}" data-view="${key}" aria-pressed="${view === key}"`)).join("")}</div>`;
  const playerButton = (p, extra = "") => `<button type="button" class="rplayer" data-player="${ctx.esc(p.name)}" data-sleeper="${ctx.esc(p.sleeper)}">` +
    `${face(p)}<span><b>${ctx.esc(p.name)}</b>${extra}</span></button>`;
  const dot = (t) => `<i class="rdot" style="--tone: var(--${ctx.esc(t.division)})" aria-hidden="true"></i>`;
  const sum = (picks) => picks.reduce((total, p) => total + p.bid, 0);
  const dollars = (n) => `$${n.toLocaleString("en-US")}`;
  const byName = () => ctx.teams().sort((x, y) => x.name.localeCompare(y.name));

  function teamCard(t, q) {
    const picks = auction(year).players.filter((p) => p.team === t.id).sort(dearest);
    // A search for a player shows just the matches; a search for the team leaves its card as it was.
    const byPlayer = q && !searchable(t.name).includes(q);
    const found = byPlayer ? picks.filter((p) => searchable(p.name).includes(q)) : null;
    if (!picks.length || (found && !found.length)) return "";
    const open = !found && openCards.has(t.id);
    const rows = (found || (open ? picks : picks.slice(0, CARD_ROWS))).map((p) =>
      `<tr><td>${playerButton(p)}</td><td class="rpos">${ctx.position(p.pos)}</td><td class="rprice">${ctx.money(p.bid)}</td>` +
      `${open ? `<td class="rdeal">#${p.pick}</td>` : ""}</tr>`).join("");
    const hidden = picks.length - CARD_ROWS;
    const more = !found && !open && hidden > 0 ? `<p class="rmore">+ ${hidden} more player${hidden === 1 ? "" : "s"}</p>` : "";
    const full = !found && hidden > 0
      ? button("past-open", open ? 'Show Less <span aria-hidden="true">\u2191</span>' : 'View All Picks <span aria-hidden="true">\u2192</span>',
        `class="rfull" id="past-full-${t.id}" data-team="${t.id}" aria-expanded="${open}"`) : "";
    return `<section class="rcard${open ? " open" : ""}"><header><h2>${dot(t)}<a href="#teams/${t.id}">${ctx.esc(t.name)}</a></h2>` +
      `<p class="rmoney"><b>${dollars(sum(picks))} Spent</b><span>${dollars(Math.round(sum(picks) / picks.length))} Average</span></p></header>` +
      `<table><thead><tr><th>Player</th><th class="rpos">Pos</th><th class="rprice">Price</th>${open ? '<th class="rdeal">Pick</th>' : ""}</tr></thead><tbody>${rows}</tbody></table>` +
      `${more}<div class="rfoot"><span>${picks.length} Players Bought</span>${full}</div></section>`;
  }

  function resultsList() {
    const q = searchable(resultsQuery.trim());
    const none = '<p class="rempty">No player or team matches.</p>';
    if (resultsBy === "teams") {
      const cards = byName().map((t) => teamCard(t, q)).join("");
      return cards ? `<div class="rgrid">${cards}</div>` : none;
    }
    const teams = new Map(byName().map((t) => [t.id, t]));
    const rows = [...auction(year).players].sort(dearest)
      .filter((p) => searchable(p.name).includes(q) || searchable(teams.get(p.team).name).includes(q))
      .map((p) => {
        const t = teams.get(p.team);
        return `<tr><td>${playerButton(p, `<small class="rsmall">${ctx.esc(t.name)} · ${ctx.esc(p.pos)}</small>`)}</td><td class="rpos">${ctx.position(p.pos)}</td>` +
          `<td class="rclub"><span class="rteam">${dot(t)}<a href="#teams/${t.id}">${ctx.esc(t.name)}</a></span></td>` +
          `<td class="rhow">#${p.pick}</td><td class="rprice">${ctx.money(p.bid)}</td></tr>`;
      }).join("");
    if (!rows) return none;
    return '<section class="rcard rall"><table><thead><tr><th>Player</th><th class="rpos">Pos</th><th class="rclub">Team</th><th class="rhow">Pick</th>' +
      `<th class="rprice">Price</th></tr></thead><tbody>${rows}</tbody></table></section>`;
  }

  function resultsView() {
    const { players } = auction(year);
    const { art } = window.AUCTION;
    const by = [["teams", "Teams"], ["all", "All Players"]].map(([key, label]) =>
      button("past-by", label, `id="past-by-${key}" data-by="${key}" aria-pressed="${resultsBy === key}"`)).join("");
    const facts = art.fact(art.GAVEL, new Set(players.map((p) => p.team)).size, "Teams") + art.fact(art.COINS, dollars(sum(players)), "Spent") +
      art.fact(art.PEOPLE, players.length, "Players") + art.fact(art.PAPER, year, "Season");
    return '<div id="past-auction" class="aresults"><div class="rhead"><div class="rtitle"><p class="eyebrow">League</p><h1>Auction Draft Results</h1>' +
      `<p class="sub">Complete results from the ${year} auction draft.</p></div>` +
      `<ul class="leaguefacts rfacts">${facts}</ul>${subtabs()}</div>` +
      `<div class="rbar">${button("past-download", `${art.SAVE}Download Results (Spreadsheet)`, 'class="rdownload"')}</div>` +
      `<div class="rview"><span>View By:</span><div class="rtoggle">${by}</div><label class="rsearch">${art.FIND}` +
      `<input type="search" id="past-results-search" value="${ctx.esc(resultsQuery)}" placeholder="Search players or teams..." aria-label="Search players or teams" autocomplete="off"></label></div>` +
      `<div id="past-results-list">${resultsList()}</div></div>`;
  }

  function download() {
    const cell = (v) => `"${String(v).replace(/"/g, '""')}"`;
    const rows = [["Pick", "Team", "Player", "Position", "Price"], ...[...auction(year).players].sort((x, y) => x.pick - y.pick)
      .map((p) => [p.pick, ctx.teamName(p.team), p.name, p.pos, p.bid])];
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([rows.map((r) => r.map(cell).join(",")).join("\n")], { type: "text/csv" }));
    link.download = `MPFFL ${year} auction.csv`;
    link.click();
    URL.revokeObjectURL(link.href);
  }

  window.PAST_AUCTION = {
    attach(helpers) {
      ctx = helpers;
      const page = document.getElementById("page");
      // Redraws, then returns to the control just used.
      const redraw = (id) => { ctx.redraw(); document.getElementById(id)?.focus({ preventScroll: true }); };
      page.addEventListener("click", (event) => {
        const control = event.target.closest('button[data-act^="past-"]');
        const act = control?.dataset.act;
        if (act === "past-view") { view = control.dataset.view; redraw(control.id); return; }
        if (act === "past-by") { resultsBy = control.dataset.by; redraw(control.id); return; }
        if (act === "past-open") {
          const { team } = control.dataset;
          if (!openCards.delete(team)) openCards.add(team);
          redraw(control.id);
          return;
        }
        if (act === "past-download") { download(); return; }
        if (event.target.closest('button[data-act="past-more"]')) {
          shown += STEP;
          document.getElementById("past-pool").innerHTML = list();
          return;
        }
        const tab = event.target.closest("button[data-past-pos]");
        if (!tab) return;
        position = tab.dataset.pastPos;
        shown = STEP;
        ctx.redraw();
        page.querySelector(`button[data-past-pos="${position}"]`)?.focus({ preventScroll: true });
      });
      page.addEventListener("input", (event) => {
        if (event.target.id === "past-results-search") {
          resultsQuery = event.target.value;
          document.getElementById("past-results-list").innerHTML = resultsList();
          return;
        }
        if (event.target.id !== "past-search") return;
        query = event.target.value;
        shown = STEP;
        document.getElementById("past-pool").innerHTML = list();
      });
    },
    has: (y) => Boolean(auction(y)),
    render(y) {
      if (y !== year) {
        [year, position, query, shown, view, resultsBy, resultsQuery] = [y, "QB", "", STEP, "results", "teams", ""];
        openCards.clear();
      }
      // A season with Results uses the width of the screen, like the coming auction.
      document.body.classList.toggle("auctionwide", listed(year));
      if (listed(year) && view === "results") return resultsView();
      const { held, statsSeason, players, everyone } = auction(year);
      const spent = () => players.reduce((sum, p) => sum + p.bid, 0).toLocaleString("en-US");
      const summary = everyone
        ? `${year} season. ${players.length} players, ranked by ${statsSeason} fantasy points.`
        : `${year} season auction${held ? `, held ${held}` : ""}. ${players.length} players for $${spent()}.`;
      const note = everyone
        ? `Every ${position} who played in ${statsSeason}, ranked by ${statsSeason} points with this league’s scoring, left to right and then down. ` +
          `${year} rookies come last, A to Z. NFL teams are the ones they played for in ${year}.`
        : `Every ${position} bought in the auction, ranked by ${statsSeason} fantasy points, left to right and then down. ` +
          "Each shows the winning team and price.";
      const tabs = POSITIONS.map((pos) => `<button type="button" data-past-pos="${pos}" aria-pressed="${pos === position}">` +
        `${pos} <small>${players.filter((p) => p.pos === pos).length}</small></button>`).join("");
      return `<div id="past-auction"><div class="pasthead"><h1>Auction</h1><p class="sub">${summary}</p>${listed(year) ? subtabs() : ""}</div>` +
        `<div class="toggle positions">${tabs}</div><section class="card"><div class="cardhead"><h2>${year} ${position}s</h2>` +
        `<label class="field poolsearch">Search<input type="search" id="past-search" value="${ctx.esc(query)}" placeholder="Type a name" autocomplete="off"></label></div>` +
        `<p class="note">${note}</p><div id="past-pool">${list()}</div></section></div>`;
    },
  };
})();
