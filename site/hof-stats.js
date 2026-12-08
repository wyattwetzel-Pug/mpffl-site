/* A team's HOF Stats tab: how close each player is to getting into that franchise's Hall Of Fame, laid out like the
   owner's picture: the hall banner (the title is part of the art), a card for each way in, then the players beside
   that way's requirements. The numbers come from hall.js (made by tools/hall.py). The marks below must stay in step
   with rules() in goats.js. */
(function () {
  "use strict";

  const CAREER = { QB: 2500, RB: 1500, WR: 1500, TE: 1100, K: 900, DST: 900 }; // The Franchise Great: career points
  const TWO = (pos) => (pos === "QB" ? 600 : 500); // The Franchise Great: two of the seasons added together
  const ELITE = { QB: 285, RB: 260, WR: 250, TE: 200, K: 140 }; // The Champion: regular-season points
  const SEASON_MARK = (pos) => ELITE[pos] || 250;
  // The Legendary Season: whole-season points, only for these positions, and this far ahead of the next best.
  const LEGEND = { QB: 350, RB: 320, WR: 310, TE: 250 };
  const LEAD = 0.1;
  // The Champion: playoff games must beat the player's regular-season points per game, by 25% every time
  // and by 30% in the title game.
  const MARK = (p, above) => (p.games > 0 ? (p.reg / p.games) * (1 + above) : null);
  const PLAYOFF_MARK = (p) => MARK(p, 0.25);
  const HERO_MARK = (p) => MARK(p, 0.3);

  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const same = (name) => name.toLowerCase().replace(/[^a-z ]/g, "").split(/\s+/).filter((w) => !["jr", "sr", "ii", "iii", "iv", "v"].includes(w)).join("");
  const num = (n) => n.toLocaleString("en-US", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

  const ICONS = {
    trophy: "M7 4h10v5a5 5 0 0 1-10 0zM7 6H4v1a4 4 0 0 0 4 4M17 6h3v1a4 4 0 0 1-4 4M12 14v4M8 21h8M9.5 18h5",
    bars: "M4 21V11h4v10M10 21V4h4v17M16 21V8h4v13M2 21h20",
    crown: "M4 17 3 7l5 4 4-6 4 6 5-4-1 10zM5 21h14",
    people: "M9 11a3.2 3.2 0 1 0 0-6.4 3.2 3.2 0 0 0 0 6.4zM3 19v-1a5 5 0 0 1 5-5h2a5 5 0 0 1 5 5v1zM16 11a2.8 2.8 0 1 0-1-5.4M17 13.2a4.6 4.6 0 0 1 4 4.6V19h-3",
    bracket: "M3 5h5v6H3M8 8h5v8H8M13 12h4M17 9h4v6h-4z",
    star: "m12 3 2.7 5.8 6.3.8-4.6 4.4 1.2 6.2-5.6-3.1-5.6 3.1 1.2-6.2L3 9.6l6.3-.8z",
    calendar: "M4 6h16v14H4zM4 10h16M8 3v5M16 3v5",
    shield: "M12 3 5 6v5c0 5 3 8 7 10 4-2 7-5 7-10V6z",
  };
  const icon = (name) => `<svg class="hs-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[name]}"/></svg>`;

  // The site opens a player's profile for any button with data-player.
  const who = (name) => `<button type="button" class="playerlink hs-name" data-player="${esc(name)}">${esc(name)}</button>`;

  // The number, how far along it is, and (when there is a mark to reach) a bar.
  const points = (value, goal) => {
    const part = Math.max(0, value / goal);
    return `<div class="hs-points"><span><b>${num(value)}</b> / ${goal.toLocaleString("en-US")}</span><em>${Math.round(part * 100)}%</em>` +
      `<i><u style="width:${Math.min(100, part * 100)}%"></u></i></div>`;
  };
  // One requirement: its short name over a circle that is ticked once it is met. Hovering says where it stands.
  const req = (code, detail, met) => `<span class="hs-req${met ? " met" : ""}" title="${detail}"><b>${code}</b><i role="img" aria-label="${met ? "Met" : "Not yet"}: ${detail}"></i></span>`;
  const row = (p, face, middle, reqs, won) => `<li class="hs-row" data-pos="${esc(p.pos)}"${only && p.pos !== only ? " hidden" : ""}><div class="hs-who">${face(p.name)}<span class="pos pos-${esc(p.pos)}">${esc(p.pos)}</span>${who(p.name)}</div>${middle}` +
    `<div class="hs-reqs">${reqs}<span class="hs-cup${won ? " met" : ""}" role="img" aria-label="${won ? "Inducted" : "Not in yet"}">${icon("trophy")}</span></div></li>`;

  const requirements = (title, mark, items) => `<aside class="hs-side"><h3>${icon(mark)}<span>${title}</span></h3><ul>` +
    items.map(([symbol, name, text]) => `<li>${icon(symbol)}<div><b>${name}</b><span>${text}</span></div></li>`).join("") + "</ul></aside>";

  // One card for each way into the hall. The one open stays open while moving between teams.
  const PATHS = [
    ["champion", "The Champion", "trophy", "Win a title, make All Pro and meet all 4 performance marks."],
    ["great", "The Franchise Great", "bars", "Long-term production and loyalty to your franchise."],
    ["legendary", "The Legendary Season", "crown", "A single historic season for the ages."],
  ];
  const POSITIONS = ["QB", "RB", "WR", "TE", "K"];
  let open = "champion";
  let only = ""; // the position picked in the list, or everyone

  document.addEventListener("click", (event) => {
    const button = event.target.closest("[data-hs]");
    if (!button) return;
    open = button.dataset.hs;
    const page = button.closest(".hofstats");
    page.querySelectorAll("[data-hs]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.hs === open)));
    page.querySelectorAll("[data-panel]").forEach((p) => { p.hidden = p.dataset.panel !== open; });
  });
  document.addEventListener("change", (event) => {
    if (!event.target.matches(".hs-filter")) return;
    only = event.target.value;
    const page = event.target.closest(".hofstats");
    page.querySelectorAll(".hs-filter").forEach((s) => { s.value = only; });
    page.querySelectorAll("li[data-pos]").forEach((li) => { li.hidden = Boolean(only) && li.dataset.pos !== only; });
  });

  // allPro(name) lists the player's All Pro picks as { year, team: 1 or 2 }. field is everyone ESPN lists this season,
  // rostered or free, as { name, pos, total }.
  function render(team, roster, face, allPro, field) {
    const hall = window.HALL;
    if (!hall) return '<section class="card"><h2>Hall Of Fame Progress</h2><p>These numbers are not ready yet.</p></section>';
    const inducted = window.GOATS.inductees[team.id] || [];
    const champions = hall.champion === team.id; // known once the season is over
    const now = hall.now[team.id] || [];

    // This season: the players on the roster today.
    const held = new Set(roster.map((p) => same(p.name)));
    const rank = new Map(roster.map((p) => [same(p.name), p.rank]));
    const season = now.filter((p) => (!held.size || held.has(same(p.name))) && p.reg > 0)
      .map((p) => ({ ...p, place: rank.get(same(p.name)) || p.rank,
        pro: allPro(p.name).find((a) => a.year === hall.season)?.team || 0 })); // 1 or 2 once voting is over
    const proText = (p) => (p.pro ? `All Pro ${p.pro === 1 ? "1st" : "2nd"} Team` : "No All Pro pick yet");

    // Every playoff game the team has played, each at the mark.
    const rounds = (p) => p.rounds || [];
    const everyRound = (p) => PLAYOFF_MARK(p) !== null && rounds(p).length > 0 && rounds(p).length === hall.playoffs?.[team.id] &&
      rounds(p).every((score) => score >= PLAYOFF_MARK(p));
    const playoffText = (p) => `${rounds(p).length ? `Playoff games: ${rounds(p).map(num).join(", ")}` : "No playoff games yet"}` +
      `${PLAYOFF_MARK(p) === null ? "" : `, each needs ${num(PLAYOFF_MARK(p))}`}`;

    // The Champion: the most requirements met first, then nearest the points mark.
    const champion = season.map((p) => ({
      p,
      met: [p.possible > 0 && p.starts >= p.possible, p.reg >= SEASON_MARK(p.pos), everyRound(p), HERO_MARK(p) !== null && p.title >= HERO_MARK(p), p.pro > 0],
    }))
      .sort((a, b) => b.met.filter(Boolean).length - a.met.filter(Boolean).length || b.p.reg / SEASON_MARK(b.p.pos) - a.p.reg / SEASON_MARK(a.p.pos))
      .map(({ p, met }) => row(p, face, points(p.reg, SEASON_MARK(p.pos)),
        req("STR", `Started ${p.starts || 0} of ${p.possible} games`, met[0]) + req("PTS", `${num(p.reg)} regular-season points`, met[1]) +
        req("PLY", playoffText(p), met[2]) + req("GM", `${num(p.title || 0)} title game points${HERO_MARK(p) === null ? "" : `, needs ${num(HERO_MARK(p))}`}`, met[3]) +
        req("PRO", proText(p), met[4]),
        champions && met.every(Boolean) && p.weeks >= hall.weeks));

    // Legendary Season: best position rank first.
    const totals = new Map(field.map((p) => [same(p.name), p.total]));
    const whole = (p) => totals.get(same(p.name)) ?? p.reg + p.post; // his whole season
    const nextBest = (p) => Math.max(0, ...field.filter((o) => o.pos === p.pos && same(o.name) !== same(p.name)).map((o) => o.total || 0));
    const legendary = season.filter((p) => LEGEND[p.pos])
      .sort((a, b) => (a.place || 999) - (b.place || 999) || b.reg - a.reg)
      .map((p) => {
        const scored = whole(p);
        const next = nextBest(p);
        const met = [p.place === 1, next > 0 && scored >= next * (1 + LEAD), scored >= LEGEND[p.pos], p.possible > 0 && p.starts >= p.possible,
          HERO_MARK(p) !== null && p.title >= HERO_MARK(p), champions, p.pro === 1];
        return row(p, face, `<div class="hs-points"><span><b>${num(scored)}</b> points</span><em>${p.place ? `#${p.place} ${esc(p.pos)}` : "—"}</em></div>`,
          req("#1", p.place ? `Ranked #${p.place} at ${esc(p.pos)}` : "Not ranked yet", met[0]) +
          req("10%", next > 0 ? `Next best ${esc(p.pos)} has ${num(next)}, needs ${num(next * (1 + LEAD))}` : "No one to compare with yet", met[1]) +
          req("PTS", `${num(scored)} of ${LEGEND[p.pos]} points`, met[2]) +
          req("STR", `Started ${p.starts || 0} of ${p.possible} games`, met[3]) +
          req("GM", `${num(p.title || 0)} title game points${HERO_MARK(p) === null ? "" : `, needs ${num(HERO_MARK(p))}`}`, met[4]) +
          req("TTL", champions ? "Won the title" : "Title not decided", met[5]) + req("1ST", proText(p), met[6]),
          met.every(Boolean));
      });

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
        // All Pro picks count only for seasons the player was with this team.
        const picks = allPro(c.name).filter((a) => c.seasons.some((s) => Number(s.year) === a.year)).length;
        const met = [total(c) >= CAREER[c.pos], c.full >= 4, bestTwo(c) >= TWO(c.pos), picks >= 3];
        return row(c, face, points(total(c), CAREER[c.pos]),
          req("PTS", `${num(total(c))} career points`, met[0]) + req("YRS", `${c.full} of 4 seasons`, met[1]) + req("2YR", `${num(bestTwo(c))} across two seasons`, met[2]) +
          req("PRO", `${picks} of 3 All Pro picks`, met[3]),
          met.every(Boolean));
      });

    const filter = `<select class="hs-filter" aria-label="Show players"><option value="">All Players</option>${POSITIONS.map((pos) => `<option value="${pos}"${pos === only ? " selected" : ""}>${pos}</option>`).join("")}</select>`;
    const panel = (path, mark, title, about, columns, rows, foot, side) => {
      const done = inducted.filter((p) => p.path === path);
      return `<section class="hs-main"><header>${icon(mark)}<div><h3>${title}</h3><p>${about}</p></div>${filter}</header>` +
        (done.length ? `<div class="hs-done">${done.map((p) => `<div>${face(p.name)}<span>${who(p.name)}<small>${p.accolades.map(esc).join(" · ")}</small></span><em>In the Hall</em></div>`).join("")}</div>` : "") +
        `<div class="hs-row hs-cols"><span>Player</span><span>Points</span><span>${columns}</span></div>` +
        (rows.length ? `<ol>${rows.join("")}</ol>` : '<p class="hs-foot">No points yet.</p>') +
        (foot ? `<p class="hs-foot">${foot}</p>` : "") + `</section>${side}`;
    };

    const panels = {
      champion: panel("champion", "trophy", "The Champion Progress", "Players closest to meeting all requirements for Hall of Fame induction.",
        "Progress (5/5 + title)", champion, "",
        requirements("The Champion Requirements", "trophy", [
          ["trophy", "Win a Championship", "Be on the championship roster."],
          ["people", "Franchise Starter", "Start 100% of regular-season games (bye week not counted)."],
          ["bars", "Elite Producer", "PPR points: QB\u00a0285, RB\u00a0260, WR\u00a0250, TE\u00a0200, K\u00a0140."],
          ["bracket", "Playoff Performer", "Every playoff game 25% above his season average."],
          ["star", "Championship Hero", "Title game 30% above his season average, while starting."],
          ["shield", "All Pro", "Picked for the All Pro 1st or 2nd Team that season."]])),
      great: panel("great", "bars", "The Franchise Great Progress", "Everyone who has ever been on this team, counted all time.",
        "Progress (4/4)", career,
        `${Object.keys(hall.past).join(", ")} counts the players bought at that auction for the whole season; trades and drops from then are not recorded.`,
        requirements("The Franchise Great Requirements", "bars", [
          ["bars", "Career Points", "QB 2,500 · RB and WR 1,500 · TE 1,100 · K and DST 900."],
          ["calendar", "Four Seasons", "At least 4 total seasons with the franchise."],
          ["crown", "Three All Pro Teams", "Picked 3 times, 1st or 2nd, while with the franchise."],
          ["star", "Two Big Seasons", "≥ 500 points across two seasons (≥ 600 for QB)."],
          ["shield", "Franchise Only", "Only points for this team count, playoffs included."]])),
      legendary: panel("legendary", "crown", "The Legendary Season Progress", "Players closest to finishing a season for the ages.",
        "Progress (7/7)", legendary, "",
        requirements("The Legendary Season Requirements", "crown", [
          ["crown", "Best at the Position", "Finish the season ranked #1. QB, RB, WR and TE only."],
          ["bars", "Win by a Lot", "Score 10% or more above the #2 at the position."],
          ["bars", "Huge Season", "PPR points: QB\u00a0350, RB\u00a0320, WR\u00a0310, TE\u00a0250."],
          ["calendar", "Every Start", "Start 100% of regular-season games (bye not counted)."],
          ["star", "Big Title Game", "Start it and score 30% above the regular-season average."],
          ["trophy", "Win a Championship", `${esc(team.name)} wins the ${hall.season} title.`],
          ["star", "All Pro 1st Team", `Picked for the ${hall.season} 1st Team.`]])),
    };

    return '<div class="hofstats">' +
      '<h2 class="sr-only">Hall of Fame Progress</h2>' +
      `<div class="hs-tabs">${PATHS.map(([key, label, mark, about]) => `<button type="button" data-hs="${key}" aria-pressed="${key === open}">${icon(mark)}<span><b>${label}</b><small>${about}</small></span></button>`).join("")}</div>` +
      PATHS.map(([key]) => `<div class="hs-panel" data-panel="${key}"${key === open ? "" : " hidden"}>${panels[key]}</div>`).join("") + "</div>";
  }

  window.HOFSTATS = { render };
})();
