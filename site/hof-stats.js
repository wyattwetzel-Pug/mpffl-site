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

  const ICONS = {
    trophy: "M7 4h10v5a5 5 0 0 1-10 0zM7 6H4v1a4 4 0 0 0 4 4M17 6h3v1a4 4 0 0 1-4 4M12 14v4M8 21h8M9.5 18h5",
    bars: "M4 21V11h4v10M10 21V4h4v17M16 21V8h4v13M2 21h20",
    crown: "M4 18 3 7l5 4 4-6 4 6 5-4-1 11zM5 21h14",
    info: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 11v6M12 7.5v.5",
  };
  const icon = (name) => `<svg class="hs-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[name]}"/></svg>`;

  // A player's progress: the number, how far along, and a bar that turns gold at the mark.
  const bar = (value, goal) => {
    const part = Math.max(0, value / goal);
    return `<div class="hs-progress${value >= goal ? " met" : ""}"><span><b>${num(value)}</b> of ${goal.toLocaleString("en-US")}</span>` +
      `<em>${Math.round(part * 100)}%</em><i><u style="width:${Math.min(100, part * 100)}%"></u></i></div>`;
  };
  // One circle for each requirement, ticked once it is met, with the number it stands on.
  const req = (code, detail, met) => `<span class="hs-req${met ? " met" : ""}"><i role="img" aria-label="${met ? "Met" : "Not yet"}"></i><b>${code}</b><small>${detail}</small></span>`;
  const row = (p, face, points, middle, reqs, won, inHall) => `<li class="hs-row"><div class="hs-who">${face(p.name)}<div><div><span class="pos pos-${esc(p.pos)}">${esc(p.pos)}</span>${who(p.name)}</div>` +
    `<small>${num(points)} PTS${inHall ? ' <em class="hs-in">In the Hall</em>' : ""}</small></div></div>${middle}` +
    `<div class="hs-reqs">${reqs}<span class="hs-cup${won ? " met" : ""}" role="img" aria-label="${won ? "Inducted" : "Not in yet"}">${icon("trophy")}</span></div></li>`;

  const criteria = (title, mark, items) => `<aside class="hs-side"><section class="hs-criteria"><h3>${icon(mark)}${title}</h3><ul>` +
    items.map(([name, text, code]) => `<li><b>${name}${code ? ` <em>${code}</em>` : ""}</b><span>${text}</span></li>`).join("") +
    '</ul></section><div class="hs-shrine" aria-hidden="true"><i></i><img src="art/goats/wyatt/c1-gold.webp" alt=""><i></i></div></aside>';

  // One subtab for each way into the hall. The one open stays open while moving between teams.
  const PATHS = [["champion", "The Champion", "trophy"], ["great", "The Franchise Great", "bars"], ["legendary", "The Legendary Season", "crown"]];
  let open = "champion";

  document.addEventListener("click", (event) => {
    const button = event.target.closest("[data-hs]");
    if (!button) return;
    open = button.dataset.hs;
    const page = button.closest(".hofstats");
    page.querySelectorAll("[data-hs]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.hs === open)));
    page.querySelectorAll("[data-panel]").forEach((p) => { p.hidden = p.dataset.panel !== open; });
  });

  function render(team, roster, face) {
    const hall = window.HALL;
    if (!hall) return '<section class="card"><h2>Hall Of Fame Progress</h2><p>These numbers are not ready yet.</p></section>';
    const inducted = window.GOATS.inductees[team.id] || [];
    const isIn = (name) => inducted.some((p) => same(p.name) === same(name));
    const champions = hall.champion === team.id; // known once the season is over
    const now = hall.now[team.id] || [];
    const rules = location.hash.replace(/\/hofstats.*$/, "/goats");

    // This season: the players on the roster today.
    const held = new Set(roster.map((p) => same(p.name)));
    const rank = new Map(roster.map((p) => [same(p.name), p.rank]));
    const season = now.filter((p) => (!held.size || held.has(same(p.name))) && p.reg > 0)
      .map((p) => ({ ...p, place: rank.get(same(p.name)) || p.rank }));

    // The Champion: nearest the regular-season points mark first.
    const champion = [...season].sort((a, b) => b.reg / SEASON_MARK(b.pos) - a.reg / SEASON_MARK(a.pos))
      .map((p) => {
        const met = [p.reg >= SEASON_MARK(p.pos), p.post >= 65, p.title >= 20, p.possible > 0 && p.starts / p.possible >= 0.9];
        return row(p, face, p.reg, bar(p.reg, SEASON_MARK(p.pos)),
          req("PT", num(p.reg), met[0]) + req("PLY", num(p.post), met[1]) + req("GM", num(p.title || 0), met[2]) + req("STR", `${p.starts || 0}/${p.possible}`, met[3]),
          champions && met.every(Boolean) && p.weeks >= hall.weeks, isIn(p.name));
      });

    // Legendary Season: best position rank first.
    const legendary = [...season].sort((a, b) => (a.place || 999) - (b.place || 999) || b.reg - a.reg)
      .map((p) => row(p, face, p.reg + p.post,
        `<div class="hs-place${p.place === 1 ? " met" : ""}"><b>${p.place ? `#${p.place}` : "—"}</b> at ${esc(p.pos)}</div>`,
        req("#1", p.place ? `#${p.place}` : "—", p.place === 1) + req("TTL", champions ? "Won" : "Open", champions),
        champions && p.place === 1, isIn(p.name)));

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
      .map((c) => {
        const met = [total(c) >= CAREER[c.pos], c.full >= 3, bestTwo(c) >= TWO(c.pos)];
        return row(c, face, total(c), bar(total(c), CAREER[c.pos]),
          req("PTS", num(total(c)), met[0]) + req("YRS", `${c.full}/3`, met[1]) + req("2YR", num(bestTwo(c)), met[2]),
          met.every(Boolean), isIn(c.name));
      });

    const panel = (path, mark, title, about, columns, rows, none, foot, side) => {
      const done = inducted.filter((p) => p.path === path);
      return `<section class="hs-main"><header>${icon(mark)}<div><h3>${title}</h3><p>${about}</p></div><a class="hs-info" href="${rules}" title="All the Hall Of Fame rules" aria-label="All the Hall Of Fame rules">${icon("info")}</a></header>` +
        (done.length ? `<div class="hs-done">${done.map((p) => `<div>${face(p.name)}<span>${who(p.name)}<small>${p.accolades.map(esc).join(" · ")}</small></span><em class="hs-in">In the Hall</em></div>`).join("")}</div>` : "") +
        `<div class="hs-row hs-cols"><span>Player</span><span>Progress</span><span>${columns}</span></div>` +
        (rows.length ? `<ol>${rows.join("")}</ol>` : `<p class="hs-none">${none}</p>`) +
        `<p class="hs-foot">${foot}</p></section>${side}`;
    };
    const through = `${hall.season} is counted through Week ${hall.through || hall.weeks}.`;

    const panels = {
      champion: panel("champion", "trophy", "The Champion", "Win a title and meet all four performance requirements to be inducted into the Hall of Fame.",
        "Requirements (4/4 + title)", champion, "No points yet this season.", `${through} Playoffs start Week 15.`,
        criteria("The Champion Criteria", "trophy", [
          ["Win a Championship", "Be on the championship roster all season."],
          ["Franchise Starter", "Start ≥ 90% of regular-season games (bye week not counted).", "STR"],
          ["Elite Producer", "≥ 250 PPR points (≥ 350 for QB).", "PT"],
          ["Playoff Performer", "≥ 65 total playoff points.", "PLY"],
          ["Championship Hero", "≥ 20 points in the championship game while starting.", "GM"]])),
      great: panel("great", "bars", "The Franchise Great", "Everyone who has ever been on this team, counted all time.",
        "Requirements (3/3)", career, "No points for this franchise yet.",
        `${through} ${Object.keys(hall.past).join(", ")} counts the players bought at that auction for the whole season, in standard PPR; trades and drops from then are not recorded.`,
        criteria("Franchise Great Criteria", "bars", [
          ["Career Points", "QB 2,500 · RB and WR 1,500 · TE 1,100 · K and DST 900.", "PTS"],
          ["Three Full Seasons", "At least 3 full seasons with the franchise.", "YRS"],
          ["Two Big Seasons", "≥ 500 points across two seasons (≥ 700 for QB), not necessarily in a row.", "2YR"],
          ["Franchise Only", "Only points for this team count, playoffs included."]])),
      legendary: panel("legendary", "crown", "The Legendary Season", "Finish the season #1 at the position and win the title.",
        "Requirements (2/2)", legendary, "No points yet this season.", through,
        criteria("Legendary Season Criteria", "crown", [
          ["Best at the Position", "Finish the season ranked #1 at the position.", "#1"],
          ["Win a Championship", `${esc(team.name)} wins the ${hall.season} title.`, "TTL"]])),
    };

    return '<div class="hofstats">' +
      '<header class="hs-title"><i aria-hidden="true"></i><div><h2>Hall Of Fame Progress</h2><p>Track your players’ progress towards MPFFL immortality</p></div><i aria-hidden="true"></i></header>' +
      `<div class="hs-tabs">${PATHS.map(([key, label, mark]) => `<button type="button" data-hs="${key}" aria-pressed="${key === open}">${icon(mark)}<span>${label}</span></button>`).join("")}</div>` +
      PATHS.map(([key]) => `<div class="hs-panel" data-panel="${key}"${key === open ? "" : " hidden"}>${panels[key]}</div>`).join("") + "</div>";
  }

  window.HOFSTATS = { render };
})();
