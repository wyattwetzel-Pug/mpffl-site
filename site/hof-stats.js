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

  const bar = (value, goal) => `<div class="hs-progress${value >= goal ? " met" : ""}"><span><b>${num(value)}</b> of ${goal.toLocaleString("en-US")}</span>` +
    `<i><u style="width:${Math.min(100, (value / goal) * 100)}%"></u></i></div>`;
  const mark = (label, value, met) => `<span class="hs-mark${met ? " met" : ""}"><small>${label}</small>${value}</span>`;
  const row = (p, middle, marks, tag) => `<li><div class="hs-player"><span class="pos pos-${esc(p.pos)}">${esc(p.pos)}</span><b>${esc(p.name)}</b>${tag || ""}</div>${middle}<div class="hs-marks">${marks}</div></li>`;
  const card = (title, about, rows, none) => `<section class="card hs-card"><h2>${title}</h2><p>${about}</p>${rows.length ? `<ol>${rows.join("")}</ol>` : `<p class="hs-none">${none}</p>`}</section>`;

  function render(team, roster) {
    const hall = window.HALL;
    if (!hall) return '<section class="card hs-card"><h2>Hall Of Fame Stats</h2><p>These numbers are not ready yet.</p></section>';
    const inducted = window.GOATS.inductees[team.id] || [];
    const isIn = (name) => inducted.some((p) => same(p.name) === same(name));
    const tag = (name) => (isIn(name) ? '<em class="hs-in">In the Hall</em>' : "");
    const now = hall.now[team.id] || [];

    // This season: the players on the roster today, nearest the points mark first.
    const held = new Set(roster.map((p) => same(p.name)));
    const rank = new Map(roster.map((p) => [same(p.name), p.rank]));
    const season = now.filter((p) => (!held.size || held.has(same(p.name))) && p.reg > 0)
      .sort((a, b) => b.reg / SEASON_MARK(b.pos) - a.reg / SEASON_MARK(a.pos))
      .map((p) => {
        const place = rank.get(same(p.name)) || p.rank;
        return row(p, bar(p.reg, SEASON_MARK(p.pos)),
          mark("Games", `${p.games} of ${p.possible}`, p.possible > 0 && p.games / p.possible >= 0.9) +
          mark("All season", p.weeks >= hall.weeks ? "Yes" : "No", p.weeks >= hall.weeks) +
          mark("Position rank", place ? `#${place}` : "—", place === 1), tag(p.name));
      });

    // Career: every season a player has had with this franchise.
    const careers = new Map();
    const add = (p, year, finished) => {
      const key = same(p.name);
      const career = careers.get(key) || { name: p.name, pos: p.pos, seasons: [], full: 0 };
      career.seasons.push({ year, points: p.reg + p.post });
      if (finished) career.full += 1;
      careers.set(key, career);
    };
    Object.entries(hall.past).forEach(([year, teams]) => (teams[team.id] || []).forEach((p) => add(p, year, true)));
    now.forEach((p) => add(p, hall.season, false));
    const total = (c) => c.seasons.reduce((sum, s) => sum + s.points, 0);
    const bestTwo = (c) => c.seasons.map((s) => s.points).sort((a, b) => b - a).slice(0, 2).reduce((sum, v) => sum + v, 0);
    const career = [...careers.values()].filter((c) => CAREER[c.pos] && total(c) > 0)
      .sort((a, b) => total(b) / CAREER[b.pos] - total(a) / CAREER[a.pos]).slice(0, 15)
      .map((c) => row(c, bar(total(c), CAREER[c.pos]),
        mark("Full seasons", `${c.full} of 3`, c.full >= 3) +
        mark("Two seasons", `${num(bestTwo(c))} of ${TWO(c.pos)}`, bestTwo(c) >= TWO(c.pos)) +
        mark("Played here", c.seasons.map((s) => s.year).join(", "), false), tag(c.name)));

    return '<div class="hofstats">' +
      `<div class="hs-head"><h2>Hall Of Fame Stats</h2><p>How close players are to getting into ${esc(team.name)}'s Hall Of Fame. ${hall.season} is counted through Week ${hall.weeks}.</p></div>` +
      (inducted.length ? card("Already in", "In for good.", inducted.map((p) => `<li class="hs-done"><div class="hs-player"><b>${esc(p.name)}</b><em class="hs-in">In the Hall</em></div><div>${p.accolades.map(esc).join(" · ")}</div></li>`), "") : "") +
      card(`${hall.season}: Champion and Legendary Season paths`,
        `Regular-season points toward 250 (QB 350). Both paths also need the ${hall.season} title. The Champion path then needs 65 playoff points and 20 in the title game; the Legendary Season needs to finish #1 at the position.`,
        season, "No points yet this season.") +
      card("The Franchise Great", "Career points for this franchise, playoffs included. Needs 3 full seasons and 500 points (QB 700) across two of them.", career, "No points for this franchise yet.") +
      `<p class="note">${Object.keys(hall.past).join(", ")} counts the players bought at that auction for the whole season, in standard PPR; trades and drops from then are not recorded.</p></div>`;
  }

  window.HOFSTATS = { render };
})();
