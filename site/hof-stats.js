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
    check: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM8 12.200l2.800 2.800L16.200 9.500",
  };
  const icon = (name) => `<svg class="hs-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[name]}"/></svg>`;

  // The site opens a player's profile for any button with data-player.
  const who = (name) => `<button type="button" class="playerlink hs-name" data-player="${esc(name)}">${esc(name)}</button>`;

  // A player's line: who, the number against its mark, a bar, and how many requirements are met.
  // reqs is a list of [where it stands, met]; hovering the count reads them out. won turns the count gold.
  const row = (p, face, value, goal, reqs, won) => {
    const part = Math.max(0, value / goal);
    const detail = reqs.map(([text, met]) => `${met ? "\u2713" : "\u2013"} ${text}`).join("\n");
    return `<li class="hs-row"><div class="hs-who">${face(p.name)}<span class="pos pos-${esc(p.pos)}">${esc(p.pos)}</span>${who(p.name)}</div>` +
      `<div class="hs-points"><b>${num(value)}</b> / ${goal.toLocaleString("en-US")}</div>` +
      `<div class="hs-progress"><i><u style="width:${Math.min(100, part * 100)}%"></u></i><em>${Math.round(part * 100)}%</em></div>` +
      `<div class="hs-count${won ? " met" : ""}" title="${detail}" aria-label="${detail}">${reqs.filter(([, met]) => met).length} / ${reqs.length}</div></li>`;
  };

  const requirements = (title, mark, items) => `<aside class="hs-side"><h3>${icon(mark)}<span>${title}</span></h3><ul>` +
    items.map(([name, text, below]) => `<li>${icon("check")}<div><b>${name}</b>${text ? `${below ? "<br>" : " "}<span>(${text})</span>` : ""}</div></li>`).join("") + '</ul><p class="hs-one">One induction per team each year. If more than one player qualifies, the team picks.</p></aside>';

  // One card for each way into the hall. The one open stays open while moving between teams.
  const PATHS = [
    ["champion", "The Champion", "trophy", "Win a title & meet 4 marks."],
    ["great", "The Franchise Great", "bars", "Long-term production & loyalty."],
    ["legendary", "The Legendary Season", "crown", "A historic season for the ages."],
  ];
  let open = "champion";

  document.addEventListener("click", (event) => {
    const button = event.target.closest("[data-hs]");
    if (!button) return;
    open = button.dataset.hs;
    const page = button.closest(".hofstats");
    page.querySelectorAll("[data-hs]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.hs === open)));
    page.querySelectorAll("[data-panel]").forEach((p) => { p.hidden = p.dataset.panel !== open; });
  });
  // allPro(name) lists the player's All Pro picks as { year, team: 1, 2 or 3 }. field is everyone ESPN lists this season,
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
        pro: allPro(p.name).find((a) => a.year === hall.season)?.team || 0 })); // 1, 2 or 3 once voting is over
    const proText = (p) => (p.pro ? `All Pro ${["1st", "2nd", "3rd"][p.pro - 1]} Team` : "No All Pro pick yet");

    // Every playoff game the team has played, each at the mark.
    const rounds = (p) => p.rounds || [];
    const everyRound = (p) => PLAYOFF_MARK(p) !== null && rounds(p).length > 0 && rounds(p).length === hall.playoffs?.[team.id] &&
      rounds(p).every((score) => score >= PLAYOFF_MARK(p));
    const playoffText = (p) => `${rounds(p).length ? `Playoff games: ${rounds(p).map(num).join(", ")}` : "No playoff games yet"}` +
      `${PLAYOFF_MARK(p) === null ? "" : `, each needs ${num(PLAYOFF_MARK(p))}`}`;

    // The Champion: the most requirements met first, then nearest the points mark.
    const champion = season.map((p) => ({
      p,
      met: [p.possible > 0 && p.starts >= p.possible, p.reg >= SEASON_MARK(p.pos), everyRound(p), HERO_MARK(p) !== null && p.title >= HERO_MARK(p), p.pro > 0], // a 1st, 2nd or 3rd Team pick
    }))
      .sort((a, b) => b.met.filter(Boolean).length - a.met.filter(Boolean).length || b.p.reg / SEASON_MARK(b.p.pos) - a.p.reg / SEASON_MARK(a.p.pos))
      .map(({ p, met }) => row(p, face, p.reg, SEASON_MARK(p.pos), [
        [`Started ${p.starts || 0} of ${p.possible} games`, met[0]], [`${num(p.reg)} regular-season points`, met[1]],
        [playoffText(p), met[2]], [`${num(p.title || 0)} title game points${HERO_MARK(p) === null ? "" : `, needs ${num(HERO_MARK(p))}`}`, met[3]],
        [proText(p), met[4]]],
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
        return row(p, face, scored, LEGEND[p.pos], [
          [p.place ? `Ranked #${p.place} at ${esc(p.pos)}` : "Not ranked yet", met[0]],
          [next > 0 ? `Next best ${esc(p.pos)} has ${num(next)}, needs ${num(next * (1 + LEAD))}` : "No one to compare with yet", met[1]],
          [`${num(scored)} of ${LEGEND[p.pos]} points`, met[2]], [`Started ${p.starts || 0} of ${p.possible} games`, met[3]],
          [`${num(p.title || 0)} title game points${HERO_MARK(p) === null ? "" : `, needs ${num(HERO_MARK(p))}`}`, met[4]],
          [champions ? "Won the title" : "Title not decided", met[5]], [proText(p), met[6]]],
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
        // All Pro picks (1st, 2nd or 3rd Team) count only for seasons the player was with this team.
        const picks = allPro(c.name).filter((a) => c.seasons.some((s) => Number(s.year) === a.year)).length;
        const met = [total(c) >= CAREER[c.pos], c.full >= 4, bestTwo(c) >= TWO(c.pos), picks >= 3];
        return row(c, face, total(c), CAREER[c.pos], [
          [`${num(total(c))} career points`, met[0]], [`${c.full} of 4 seasons`, met[1]],
          [`${num(bestTwo(c))} across two seasons`, met[2]], [`${picks} of 3 All Pro picks`, met[3]]],
          met.every(Boolean));
      });

    const panel = (path, mark, title, rows, foot, side) => {
      const done = inducted.filter((p) => p.path === path);
      return `<section class="hs-main"><header>${icon(mark)}<h3>${title}</h3></header>` +
        (done.length ? `<div class="hs-done">${done.map((p) => `<div>${face(p.name)}<span>${who(p.name)}<small>${p.accolades.map(esc).join(" · ")}</small></span><em>In the Hall</em></div>`).join("")}</div>` : "") +
        '<div class="hs-row hs-cols"><span>Player</span><span>Points</span><span>Progress</span><span>Reqs</span></div>' +
        (rows.length ? `<ol>${rows.join("")}</ol>` : '<p class="hs-foot">No points yet.</p>') +
        (foot ? `<p class="hs-foot">${foot}</p>` : "") + `</section>${side}`;
    };

    const panels = {
      champion: panel("champion", "trophy", "Champion Progress", champion, "",
        requirements("Champion Requirements", "trophy", [
          ["Win a Championship"],
          ["Franchise Starter", "100% of games"],
          ["Elite Producer", "QB\u00a0285, RB\u00a0260, WR\u00a0250, TE\u00a0200, K\u00a0140", true],
          ["Playoff Performer", "25% above season avg"],
          ["Championship Hero", "30% above season avg"],
          ["All Pro", "earn a selection"]])),
      great: panel("great", "bars", "Franchise Great Progress", career,
        `${Object.keys(hall.past).join(", ")} counts the players bought at that auction for the whole season; trades and drops from then are not recorded.`,
        requirements("Franchise Great Requirements", "bars", [
          ["Career Points", "QB\u00a02,500, RB\u00a01,500, WR\u00a01,500, TE\u00a01,100, K\u00a0900, DST\u00a0900", true],
          ["Four Seasons", "with the franchise"],
          ["Three All Pro Teams", "while here"],
          ["Two Big Seasons", "500 points, QB 600"],
          ["Franchise Only", "playoffs count"]])),
      legendary: panel("legendary", "crown", "Legendary Season Progress", legendary, "",
        requirements("Legendary Requirements", "crown", [
          ["#1 at the Position", "QB, RB, WR, TE only"],
          ["Win by a Lot", "10% above the #2"],
          ["Huge Season", "QB\u00a0350, RB\u00a0320, WR\u00a0310, TE\u00a0250", true],
          ["Every Start", "100% of games"],
          ["Big Title Game", "30% above season avg"],
          ["Win a Championship"],
          ["All Pro 1st Team", "earn a selection"]])),
    };

    return '<div class="hofstats">' +
      '<h2 class="sr-only">Hall of Fame Progress</h2>' +
      `<div class="hs-tabs">${PATHS.map(([key, label, mark, about]) => `<button type="button" data-hs="${key}" aria-pressed="${key === open}">${icon(mark)}<span><b>${label}</b><small>${about}</small></span></button>`).join("")}</div>` +
      PATHS.map(([key]) => `<div class="hs-panel" data-panel="${key}"${key === open ? "" : " hidden"}>${panels[key]}</div>`).join("") + "</div>";
  }

  window.HOFSTATS = { render };
})();
