/* A team's HOF Stats tab: how close each player is to getting into that franchise's Hall Of Fame.
   The numbers come from hall.js (made by tools/hall.py). The marks below must stay in step with rules() in goats.js. */
(function () {
  "use strict";

  const CAREER = { QB: 2500, RB: 1500, WR: 1500, TE: 1100, K: 900, DST: 900 }; // The Franchise Great: career points
  const TWO = (pos) => (pos === "QB" ? 700 : 500); // The Franchise Great: two of the seasons added together
  const SEASON_MARK = (pos) => (pos === "QB" ? 350 : 250); // The Champion: regular-season points

  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const same = (name) => name.toLowerCase().replace(/[^a-z ]/g, "").split(/\s+/).filter((w) => !["jr", "sr", "ii", "iii", "iv", "v"].includes(w)).join("");
  const num = (n) => n.toLocaleString("en-US", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

  // The site opens a player's profile for any button with data-player.
  const who = (name) => `<button type="button" class="playerlink hs-name" data-player="${esc(name)}">${esc(name)}</button>`;

  const bar = (value, goal) => `<div class="hs-progress${value >= goal ? " met" : ""}"><span><b>${num(value)}</b> of ${goal.toLocaleString("en-US")}</span>` +
    `<i><u style="width:${Math.max(0, Math.min(100, (value / goal) * 100))}%"></u></i></div>`;
  const mark = (label, value, met) => `<span class="hs-mark${met ? " met" : ""}"><small>${label}</small>${value}</span>`;
  const row = (p, middle, marks, tag) => `<li><div class="hs-player"><span class="pos pos-${esc(p.pos)}">${esc(p.pos)}</span>${who(p.name)}${tag || ""}</div>${middle}<div class="hs-marks">${marks}</div></li>`;
  const card = (title, about, rows, none) => `<section class="card hs-card"><h2>${title}</h2>${about ? `<p>${about}</p>` : ""}${rows.length ? `<ol>${rows.join("")}</ol>` : `<p class="hs-none">${none}</p>`}</section>`;

  // One subtab for each way into the hall. The one open stays open while moving between teams.
  const PATHS = [["champion", "The Champion"], ["great", "The Franchise Great"], ["legendary", "Legendary Season"]];
  let open = "champion";

  document.addEventListener("click", (event) => {
    const button = event.target.closest("[data-hs]");
    if (!button) return;
    open = button.dataset.hs;
    const page = button.closest(".hofstats");
    page.querySelectorAll("[data-hs]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.hs === open)));
    page.querySelectorAll("[data-panel]").forEach((p) => { p.hidden = p.dataset.panel !== open; });
  });

  function render(team, roster) {
    const hall = window.HALL;
    if (!hall) return '<section class="card hs-card"><h2>Hall Of Fame Stats</h2><p>These numbers are not ready yet.</p></section>';
    const inducted = window.GOATS.inductees[team.id] || [];
    const isIn = (name) => inducted.some((p) => same(p.name) === same(name));
    const tag = (name) => (isIn(name) ? '<em class="hs-in">In the Hall</em>' : "");
    const alreadyIn = (path) => {
      const found = inducted.filter((p) => p.path === path);
      return found.length ? card("Already in", "", found.map((p) => `<li class="hs-done"><div class="hs-player">${who(p.name)}<em class="hs-in">In the Hall</em></div><div>${p.accolades.map(esc).join(" · ")}</div></li>`), "") : "";
    };
    const now = hall.now[team.id] || [];

    // This season: the players on the roster today.
    const held = new Set(roster.map((p) => same(p.name)));
    const rank = new Map(roster.map((p) => [same(p.name), p.rank]));
    const season = now.filter((p) => (!held.size || held.has(same(p.name))) && p.reg > 0)
      .map((p) => ({ ...p, place: rank.get(same(p.name)) || p.rank }));

    // The Champion: nearest the regular-season points mark first.
    const champion = [...season].sort((a, b) => b.reg / SEASON_MARK(b.pos) - a.reg / SEASON_MARK(a.pos))
      .map((p) => row(p, bar(p.reg, SEASON_MARK(p.pos)),
        mark("All season", p.weeks >= hall.weeks ? "Yes" : "No", p.weeks >= hall.weeks) +
        mark("Starts", `${p.starts || 0} of ${p.possible}`, p.possible > 0 && p.starts / p.possible >= 0.9) +
        mark("Playoff pts", `${num(p.post)} of 65`, p.post >= 65) +
        mark("Title game", `${num(p.title || 0)} of 20`, p.title >= 20), tag(p.name)));

    // Legendary Season: best position rank first.
    const legendary = [...season].sort((a, b) => (a.place || 999) - (b.place || 999) || b.reg - a.reg)
      .map((p) => row(p, `<div class="hs-place${p.place === 1 ? " met" : ""}"><b>${p.place ? `#${p.place}` : "—"}</b> at ${esc(p.pos)}</div>`,
        mark("Season points", num(p.reg + p.post), false) +
        mark("Games", `${p.games} of ${p.possible}`, false), tag(p.name)));

    // Career: every season a player has had with this franchise.
    const careers = new Map();
    const add = (p, year, finished) => {
      const key = same(p.name);
      const career = careers.get(key) || { name: p.name, pos: p.pos, seasons: [], full: 0 };
      career.name = p.name; // the newest spelling, which the profile knows
      career.seasons.push({ year, points: p.reg + p.post });
      if (finished) career.full += 1;
      careers.set(key, career);
    };
    Object.entries(hall.past).forEach(([year, teams]) => (teams[team.id] || []).forEach((p) => add(p, year, true)));
    now.forEach((p) => add(p, hall.season, false));
    const total = (c) => c.seasons.reduce((sum, s) => sum + s.points, 0);
    const bestTwo = (c) => c.seasons.map((s) => s.points).sort((a, b) => b - a).slice(0, 2).reduce((sum, v) => sum + v, 0);
    const career = [...careers.values()].filter((c) => CAREER[c.pos]) // everyone who has ever been on this franchise
      .sort((a, b) => total(b) / CAREER[b.pos] - total(a) / CAREER[a.pos])
      .map((c) => row(c, bar(total(c), CAREER[c.pos]),
        mark("Full seasons", `${c.full} of 3`, c.full >= 3) +
        mark("Two seasons", `${num(bestTwo(c))} of ${TWO(c.pos)}`, bestTwo(c) >= TWO(c.pos)) +
        mark("Played here", c.seasons.map((s) => s.year).join(", "), false), tag(c.name)));

    const panels = {
      champion: alreadyIn("champion") + card(`${hall.season} progress`,
        `On the roster all season and through the title, started in 90% of games (bye week not counted), 250 regular-season points (QB 350), 65 playoff points and 20 in the title game while starting. ${esc(team.name)} must also win the ${hall.season} title. Playoffs start Week 15.`,
        champion, "No points yet this season."),
      great: alreadyIn("great") + card("All time with this franchise",
        "Everyone who has ever been on this team. All-time points toward the mark for the position, playoffs included. Also needs 3 full seasons and 500 points (QB 700) across two of them.",
        career, "No points for this franchise yet.") +
        `<p class="note">${Object.keys(hall.past).join(", ")} counts the players bought at that auction for the whole season, in standard PPR; trades and drops from then are not recorded.</p>`,
      legendary: alreadyIn("legendary") + card(`${hall.season} progress`,
        `Finish the season #1 at the position, and ${esc(team.name)} wins the ${hall.season} title.`,
        legendary, "No points yet this season."),
    };

    return '<div class="hofstats">' +
      `<div class="hs-head"><h2>Hall Of Fame Stats</h2><p>How close players are to getting into ${esc(team.name)}'s Hall Of Fame. ${hall.season} is counted through Week ${hall.through || hall.weeks}.</p></div>` +
      `<div class="hs-tabs">${PATHS.map(([key, label]) => `<button type="button" data-hs="${key}" aria-pressed="${key === open}">${label}</button>`).join("")}</div>` +
      PATHS.map(([key]) => `<div class="hs-panel" data-panel="${key}"${key === open ? "" : " hidden"}>${panels[key]}</div>`).join("") + "</div>";
  }

  window.HOFSTATS = { render };
})();
