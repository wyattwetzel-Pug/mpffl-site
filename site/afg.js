/* All-Time Franchise Greatness (AFG): the league's historical ranking of its 16 franchises, out of 1,000 points.
   It lives on the Stats page and is worked out live, in the reader's browser, from the same weekly scores, awards and
   All Pro teams the rest of the site already uses: nothing is stored twice, and every result, award or corrected score
   that arrives changes the ranking the next time the page opens. Past seasons keep their results, so "ranking history"
   is simply the same formula run again as of the end of each completed season.

   Everything that can be tuned is in CONFIG just below: the weights, the points for titles, how fast repeated
   achievements level off, the values of the other awards and the commissioner's official rivalries.

   How a metric earns points (see "How AFG works" on the page):
   - Rate metrics (win %, points per game, ...) are ranked against the other 15 franchises. Percentile score =
     100 x (N - rank) / (N - 1), tied franchises sharing the average rank. Points = metric weight x score / 100.
   - Counts that pile up (titles, MVPs, ...) use points that level off, so a 6th title is worth less than the 1st,
     and nothing is worth more just because a franchise has been around longer.
   - Everything is measured against the season it happened in (points per game against that season's league average,
     finish against that season's 16 teams), so a change in rules, scoring or team count never rewrites history.
   - A figure that cannot be worked out yet is never counted as zero and never given full credit: it is left out, the
     rest of that category is scaled to fill it, and the franchise is marked as having incomplete data. */
(function () {
  "use strict";

  const CONFIG = {
    total: 1000,
    // The nine categories and what each metric inside is worth. Each category's metrics add up to its maximum.
    categories: [
      { key: "titles", name: "Championships & Titles", max: 200, metrics: [["titles", "Championship titles", 150], ["runnerUps", "Runner-up finishes", 25], ["appearances", "Championship appearances", 25]] },
      { key: "regular", name: "Regular-Season Dominance", max: 130, metrics: [["winPct", "All-time regular-season win %", 35], ["finish", "Average season finish percentile", 35], ["ppg", "Era-adjusted points per game", 25], ["diff", "Average points differential per game", 20], ["firsts", "Regular-season first-place finishes", 15]] },
      { key: "playoffs", name: "Playoff Dominance", max: 130, metrics: [["poWinPct", "Playoff win %", 35], ["poAdvance", "Playoff advancement rate", 30], ["poQualify", "Playoff qualification rate", 20], ["poPpg", "Era-adjusted playoff points per game", 20], ["poLate", "Win % in later playoff rounds", 25]] },
      { key: "consistency", name: "Consistency", max: 105, metrics: [["winSeasons", "Winning seasons", 30], ["qualify", "Playoff qualification", 30], ["topThree", "Top-three finishes", 20], ["aboveAvg", "Seasons scoring above the league average", 15], ["winStreak", "Longest streak of winning seasons", 10]] },
      { key: "peak", name: "Peak Seasons", max: 125, metrics: [["bestRecord", "Best regular-season record", 25], ["bestScoring", "Best single-season scoring", 25], ["topFiveScoring", "Top-five scoring seasons", 25], ["topFiveWins", "Top-five win-total seasons", 25], ["dominance", "Greatest single-season dominance", 25]] },
      { key: "awards", name: "Player Awards", max: 55, metrics: [["mvp", "Fantasy MVP awards", 20], ["scoringTitles", "Regular-season scoring titles", 10], ["allLeague", "All-League (All-Pro) selections", 15], ["playerHonors", "Super Bowl MVP and League Winner awards", 10]] },
      { key: "coach", name: "Coach Awards", max: 90, metrics: [["coachOfYear", "Coach of the Year awards", 50], ["comeback", "Comeback Team of the Year awards", 20], ["gameOfYear", "Game of the Year awards", 20]] },
      { key: "h2h", name: "Head-to-Head Legacy", max: 65, metrics: [["h2hPct", "All-time head-to-head win %", 30], ["rivalry", "Rivalry records", 15], ["h2hPlayoff", "Head-to-head playoff win %", 20]] },
      { key: "longevity", name: "Longevity & Sustained Success", max: 100, metrics: [["seasons", "Seasons competed", 20], ["gamesPlayed", "Games played per season", 10], ["winsPerSeason", "Average wins per season", 15], ["sustained", "Sustained winning success", 30], ["dynasty", "Multi-year dynasty stretches", 25]] },
    ],
    // Points for the nth title: 42, 30, 24, 18, 12, then 6 each. Capped at the metric's weight.
    titlePoints: [42, 30, 24, 18, 12], titleExtra: 6, runnerUpEach: 5, appearanceEach: 2.5,
    // How fast repeated achievements level off: score = 100 x (1 - keep ^ n). A lower number levels off sooner.
    keep: { mvp: 0.6, scoringTitles: 0.6, allLeague: 0.8, otherAwards: 0.75, coachOfYear: 0.7, coachOther: 0.75, topFive: 0.75, dynasty: 0.7 },
    seasonsHalfLife: 10, // seasons competed: half of the full score after this many seasons
    // What the other official awards count for, in units. Awards are only counted if they are in the league's records.
    otherAwards: { "Coach of the Year": 1, "Super Bowl MVP": 1, "League Winner of the Year": 0.75, "Game of the Year": 0.5, "Comeback Team of the Year": 0.75 },
    allLeague: { first: 2, second: 1 }, // points for a player on the All Pro 1st / 2nd Team
    // Official rivalries are named by the commissioner, never worked out. Each is a pair of team ids, for example
    // ["wyatt", "will-t"]. Until some are named, the rivalry figures say so instead of guessing.
    rivalries: [],
    shrink: { playoffWins: 4, laterRounds: 2, playoffPoints: 2, h2hPlayoff: 2 }, // pseudo-games at an even record so a few games do not decide a ranking
    minGames: 7,          // fewest games before a win % counts
    minMeetings: 2,       // fewest games against one opponent before that series counts
    window: 3,            // years in the "sustained success" window
  };

  let h; // helpers handed over by app.js: { league, esc, teams, avatar, link, redraw, awardCount, allPro }
  let view = "rankings"; // rankings, compare, records, history, table
  let open = ""; // a franchise's legacy profile
  let ptab = "overview"; // which tab of the profile is shown
  let recKind = "all"; // which group the profile Records tab shows
  let awardYear = ""; // the season the Awards tab is narrowed to ("" = every season)
  let pair = ["", ""]; // the two franchises being compared
  let showMethod = false;
  let atNow = null; // the ranking the Records view was drawn from
  let showAllMeetings = false; // Compare lists every game the two franchises have played

  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  // A team with two coaches shows both photos side by side (the first on the left); "" for a team with one.
  const duoPic = (id, cls, extra = "") => {
    const duo = h.coCoaches?.(id) || [];
    return duo.length > 1 ? `<span class="duopic ${cls}"${extra}>${duo.map(([who, src]) => `<img src="${esc(src)}" alt="${esc(who)}" loading="lazy">`).join("")}</span>` : "";
  };
  const sum = (list) => list.reduce((n, x) => n + x, 0);
  const mean = (list) => (list.length ? sum(list) / list.length : null);
  const dim = (n, keep) => 100 * (1 - Math.pow(keep, n)); // levels off
  const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
  const pct3 = (n) => (n === null || n === undefined ? "—" : n.toFixed(3).replace(/^0/, ""));
  const one = (n) => (n === null || n === undefined ? "—" : n.toFixed(1));
  const ordinal = (n) => `${n}${[, "st", "nd", "rd"][n % 100 > 10 && n % 100 < 14 ? 0 : n % 10] || "th"}`;

  /* ---------- the league, season by season ---------- */

  const playoffGames = (team, year) => (team.seasons[year] || []).filter((g) => g.round && g.round !== "Consolation");

  // Everything about one season across the whole league: who finished where, the averages to measure against,
  // whether the regular season and the playoffs are finished.
  function leagueSeason(year, teams) {
    const weeks = h.league.regularWeeks;
    const rows = teams.map((team) => {
      const reg = (team.seasons[year] || []).filter((g) => !g.round && g.week <= weeks);
      const done = reg.filter((g) => g.pf !== null);
      const w = done.filter((g) => g.pf > g.pa).length;
      const l = done.filter((g) => g.pf < g.pa).length;
      const pf = sum(done.map((g) => g.pf));
      const pa = sum(done.map((g) => g.pa));
      return { id: team.id, scheduled: reg.length, played: done.length, w, l, t: done.length - w - l, pf, pa,
        pct: done.length ? (w + (done.length - w - l) / 2) / done.length : null };
    });
    const complete = rows.every((r) => r.scheduled >= weeks && r.played === r.scheduled);
    // Finish: win %, then points scored. (The site's own tie-break rules decide seeding; this is for comparing years.)
    const ordered = [...rows].filter((r) => r.played).sort((a, b) => b.pct - a.pct || b.pf - a.pf);
    ordered.forEach((r, i) => { r.finish = i + 1; });
    const winsRank = [...rows].filter((r) => r.played).sort((a, b) => b.w - a.w);
    winsRank.forEach((r) => { r.winsRank = 1 + winsRank.filter((o) => o.w > r.w).length; }); // ties share a rank
    const pfRank = [...rows].filter((r) => r.played).sort((a, b) => b.pf - a.pf);
    pfRank.forEach((r, i) => { r.pfRank = i + 1; });
    const played = sum(rows.map((r) => r.played));
    const avgPf = played ? sum(rows.map((r) => r.pf)) / played : null; // league points per game this season
    const spread = (f) => {
      const v = rows.filter((r) => r.played).map(f), m = mean(v);
      const sd = Math.sqrt(mean(v.map((x) => (x - m) ** 2)) || 0);
      return (x) => (sd ? (x - m) / sd : 0);
    };
    const zPct = spread((r) => r.pct), zPf = spread((r) => r.pf / r.played), zDiff = spread((r) => (r.pf - r.pa) / r.played);
    rows.forEach((r) => { r.dominance = r.played ? (zPct(r.pct) + zPf(r.pf / r.played) + zDiff((r.pf - r.pa) / r.played)) / 3 : null; });
    // The playoffs: the rounds that season had, whether the title is settled, the points per game to measure against.
    const po = teams.flatMap((t) => playoffGames(t, year).map((g) => ({ ...g, id: t.id })));
    const roundNames = [...new Set(po.map((g) => g.round))]
      .sort((a, b) => Math.min(...po.filter((g) => g.round === a).map((g) => g.week)) - Math.min(...po.filter((g) => g.round === b).map((g) => g.week)));
    const finished = po.filter((g) => g.pf !== null);
    return {
      year, rows, byId: Object.fromEntries(rows.map((r) => [r.id, r])), complete, avgPf, teamCount: rows.length,
      rounds: roundNames, firstRound: roundNames[0], playoffsDone: po.some((g) => g.round === "Title" && g.pf !== null) && complete,
      poAvgPf: finished.length ? mean(finished.map((g) => g.pf)) : null,
    };
  }

  /* ---------- one franchise's history, up to a season ---------- */

  function facts(team, seasonsMap, cutoff) {
    const years = Object.keys(team.seasons).map(Number).filter((y) => y <= cutoff).sort((a, b) => a - b);
    const list = years.map((year) => {
      const ls = seasonsMap[year];
      const r = ls.byId[team.id];
      const po = playoffGames(team, year).sort((a, b) => a.week - b.week);
      const doneGames = po.filter((g) => g.pf !== null);
      const final = ls.playoffsDone;
      const title = po.find((g) => g.round === "Title");
      const titleDone = Boolean(title) && title.pf !== null && final;
      const lastLoss = doneGames.filter((g) => g.pf < g.pa).pop();
      const wonRounds = doneGames.filter((g) => g.pf > g.pa).length;
      const bye = final && po.length > 0 && po[0].round !== ls.firstRound;
      const qualified = final ? po.length > 0 : null;
      return {
        year, ls, r, complete: ls.complete, final, played: r.played,
        winning: ls.complete ? r.pct > 0.5 : null,
        qualified, bye, po, doneGames,
        champion: titleDone ? title.pf > title.pa : false,
        runnerUp: titleDone ? title.pf < title.pa : false,
        advanced: qualified ? wonRounds + (bye ? 1 : 0) : 0,
        ppgRatio: r.played >= 4 && ls.avgPf ? r.pf / r.played / ls.avgPf : null,
        diffRatio: r.played >= 4 && ls.avgPf ? (r.pf - r.pa) / r.played / ls.avgPf : null,
        highScorer: ls.complete && r.pf === Math.max(...ls.rows.map((o) => o.pf)),
        divisionTitle: ls.complete && (h.divisionWinners?.(year) || []).includes(team.id),
        result: !final ? (r.played ? "In progress" : "—")
          : titleDone && title.pf > title.pa ? "Champion"
          : titleDone && title.pf < title.pa ? "Lost the title game"
          : po.length ? (lastLoss ? `Lost in ${lastLoss.round}` : "Made the playoffs") : "Missed the playoffs",
      };
    });
    return { id: team.id, years, list };
  }

  const streak = (list, ok) => { let best = 0, run = 0; for (const s of list) { run = ok(s) ? run + 1 : 0; best = Math.max(best, run); } return best; };

  /* ---------- the metrics ---------- */

  const none = (reason) => ({ v: null, note: reason });
  const rate = (v, show, how) => ({ v, d: show, how });
  const direct = (points, show, how, weight) => ({ v: points, d: show, how, direct: true, score: clamp((points / weight) * 100, 0, 100) });

  // Each metric: (franchise's facts, everything else) -> { v: number|null, d: shown figure, how: the explanation }
  // A metric with direct: true is already worth points on its own scale; the others are ranked against the league.
  function metrics(ctx) {
    const { cfg, awardsOf, allPro, rivals } = ctx;
    const done = (f) => f.list.filter((s) => s.complete);
    const full = (f) => f.list.filter((s) => s.final);
    const games = (f) => sum(f.list.map((s) => s.r.played));
    const winsAll = (f) => sum(f.list.map((s) => s.r.w + s.r.t / 2));
    const playoffRecord = (f) => {
      const g = f.list.flatMap((s) => s.doneGames);
      return { w: g.filter((x) => x.pf > x.pa).length, l: g.filter((x) => x.pf < x.pa).length, games: g };
    };
    const anyPlayoffs = ctx.facts.some((f) => full(f).length);
    const noSeason = "Needs a season whose regular season is finished.";
    const noPlayoffs = "Needs a season whose playoffs are finished.";
    const m = {};

    m.titles = (f) => {
      const n = f.list.filter((s) => s.champion).length;
      const p = sum(Array.from({ length: n }, (_, i) => cfg.titlePoints[i] ?? cfg.titleExtra));
      return direct(Math.min(150, p), `${n} title${n === 1 ? "" : "s"}`, "1st title 42 points, then 30, 24, 18, 12 and 6 for each more, up to 150.", 150);
    };
    m.runnerUps = (f) => { const n = f.list.filter((s) => s.runnerUp).length; return direct(Math.min(25, n * cfg.runnerUpEach), `${n}`, "5 points for each runner-up finish, up to 25.", 25); };
    m.appearances = (f) => { const n = f.list.filter((s) => s.champion || s.runnerUp).length; return direct(Math.min(25, n * cfg.appearanceEach), `${n}`, "2.5 points for each title-game appearance, up to 25. Titles and runner-ups are counted above; this only credits getting there.", 25); };

    m.winPct = (f) => games(f) >= cfg.minGames ? rate(winsAll(f) / games(f), pct3(winsAll(f) / games(f)), `Regular-season wins over games played (${games(f)} games), ranked against the league.`) : none(`Needs ${cfg.minGames} games.`);
    m.finish = (f) => { const s = done(f); return s.length ? rate(mean(s.map((x) => (x.ls.teamCount - x.r.finish) / (x.ls.teamCount - 1))), `${Math.round(100 * mean(s.map((x) => (x.ls.teamCount - x.r.finish) / (x.ls.teamCount - 1))))}%`, `Each finished season's finish against that season's ${s[0].ls.teamCount} teams (1st = 100%, last = 0%), averaged.`) : none(noSeason); };
    m.ppg = (f) => { const s = f.list.filter((x) => x.ppgRatio !== null); return s.length ? rate(mean(s.map((x) => x.ppgRatio)), `${(100 * mean(s.map((x) => x.ppgRatio))).toFixed(0)}`, "Points per game as a share of that season's league average (100 = average), so changes in scoring never matter.") : none(noSeason); };
    m.diff = (f) => { const s = f.list.filter((x) => x.diffRatio !== null); return s.length ? rate(mean(s.map((x) => x.diffRatio)), `${(100 * mean(s.map((x) => x.diffRatio))).toFixed(1)}`, "Points for minus points against per game, as a share of that season's league average points per game.") : none(noSeason); };
    m.firsts = (f) => { const s = done(f); return s.length ? rate(s.filter((x) => x.r.finish === 1).length / s.length, `${s.filter((x) => x.r.finish === 1).length}`, "Seasons finishing first in the regular season, as a share of finished seasons.") : none(noSeason); };

    m.poWinPct = (f) => {
      if (!anyPlayoffs) return none(noPlayoffs);
      const r = playoffRecord(f), k = cfg.shrink.playoffWins;
      return rate((r.w + k / 2) / (r.w + r.l + k), `${r.w}-${r.l}`, `Playoff wins over playoff games, with ${k} games at .500 added so one game cannot decide it (no consolation games).`);
    };
    m.poAdvance = (f) => {
      if (!anyPlayoffs) return none(noPlayoffs);
      const s = full(f).filter((x) => x.qualified);
      if (!s.length) return rate(0, "0%", "Never made the playoffs, so no rounds were advanced.");
      const got = sum(s.map((x) => x.advanced)), possible = sum(s.map((x) => x.ls.rounds.length));
      return rate(got / possible, `${Math.round((100 * got) / possible)}%`, "Rounds cleared (a first-round bye counts) over the rounds that season's bracket had, in seasons the team qualified.");
    };
    m.poQualify = (f) => { const s = full(f); return s.length ? rate(s.filter((x) => x.qualified).length / s.length, `${s.filter((x) => x.qualified).length} of ${s.length}`, "Seasons in the playoffs over seasons finished.") : none(noPlayoffs); };
    m.poPpg = (f) => {
      if (!anyPlayoffs) return none(noPlayoffs);
      const g = f.list.flatMap((s) => s.doneGames.map((x) => x.pf / s.ls.poAvgPf)), k = cfg.shrink.playoffPoints;
      return rate((sum(g) + k) / (g.length + k), g.length ? `${Math.round((100 * sum(g)) / g.length)}` : "—", `Points in playoff games as a share of that season's average playoff score (100 = average), with ${k} average games added.`);
    };
    m.poLate = (f) => {
      if (!anyPlayoffs) return none(noPlayoffs);
      const g = f.list.flatMap((s) => s.doneGames.filter((x) => x.round !== s.ls.firstRound)), k = cfg.shrink.laterRounds;
      const w = g.filter((x) => x.pf > x.pa).length;
      return rate((w + k / 2) / (g.length + k), `${w}-${g.length - w}`, "Win % after the first round (semi-finals and the title game), with 2 games at .500 added.");
    };

    m.winSeasons = (f) => { const s = done(f); return s.length ? rate(s.filter((x) => x.winning).length / s.length, `${s.filter((x) => x.winning).length} of ${s.length}`, "Finished seasons with a winning record.") : none(noSeason); };
    m.qualify = (f) => m.poQualify(f);
    m.topThree = (f) => { const s = done(f); return s.length ? rate(s.filter((x) => x.r.finish <= 3).length / s.length, `${s.filter((x) => x.r.finish <= 3).length}`, "Finished seasons ending in the league's top three.") : none(noSeason); };
    m.aboveAvg = (f) => { const s = f.list.filter((x) => x.ppgRatio !== null && x.complete); return s.length ? rate(s.filter((x) => x.ppgRatio > 1).length / s.length, `${s.filter((x) => x.ppgRatio > 1).length} of ${s.length}`, "Finished seasons with points per game above that season's league average.") : none(noSeason); };
    m.winStreak = (f) => { const s = done(f); return s.length ? rate(streak(s, (x) => x.winning), `${streak(s, (x) => x.winning)}`, "Most winning seasons in a row.") : none(noSeason); };

    m.bestRecord = (f) => { const s = done(f); return s.length ? rate(Math.max(...s.map((x) => x.r.pct)), `${s.reduce((b, x) => (x.r.pct > b.r.pct ? x : b)).r.w}-${s.reduce((b, x) => (x.r.pct > b.r.pct ? x : b)).r.l}`, "Best win % in a single finished season.") : none(noSeason); };
    m.bestScoring = (f) => { const s = f.list.filter((x) => x.ppgRatio !== null && x.complete); return s.length ? rate(Math.max(...s.map((x) => x.ppgRatio)), `${(100 * Math.max(...s.map((x) => x.ppgRatio))).toFixed(0)}`, "Best season of points per game against that season's league average (100 = average).") : none(noSeason); };
    m.topFiveScoring = (f) => { const s = done(f); return s.length ? direct(dim(s.filter((x) => x.r.pfRank <= 5).length, cfg.keep.topFive) * 25 / 100, `${s.filter((x) => x.r.pfRank <= 5).length}`, "Finished seasons with a top-five points total. Each one adds less than the last.", 25) : none(noSeason); };
    m.topFiveWins = (f) => { const s = done(f); return s.length ? direct(dim(s.filter((x) => x.r.winsRank <= 5).length, cfg.keep.topFive) * 25 / 100, `${s.filter((x) => x.r.winsRank <= 5).length}`, "Finished seasons with a top-five win total (ties share a place). Each one adds less than the last.", 25) : none(noSeason); };
    m.dominance = (f) => { const s = done(f); return s.length ? rate(Math.max(...s.map((x) => x.r.dominance)), `${Math.max(...s.map((x) => x.r.dominance)).toFixed(2)}`, "Best single season, measured against its own league: win %, points per game and point margin, each in standard deviations above that season's average.") : none(noSeason); };

    m.mvp = (f) => { const n = awardsOf(f.id, "MVP"); return direct(dim(n, cfg.keep.mvp) * 20 / 100, `${n}`, "Fantasy MVP awards, each worth less than the last.", 20); };
    m.scoringTitles = (f) => { const n = f.list.filter((s) => s.highScorer).length; return direct(dim(n, cfg.keep.scoringTitles) * 10 / 100, `${n}`, "Seasons with the most regular-season points, each worth less than the last.", 10); };
    m.allLeague = (f) => {
      if (!allPro) return none("The All-Pro teams are not available.");
      const own = allPro(f.id);
      const pts = own.first * cfg.allLeague.first + own.second * cfg.allLeague.second;
      return direct(dim(pts, cfg.keep.allLeague) * 15 / 100, `${own.first} + ${own.second}`, "Players on the All-Pro 1st Team (2 points) and 2nd Team (1 point) while with the franchise, each worth less than the last.", 15);
    };
    m.playerHonors = (f) => {
      const units = awardsOf(f.id, "Super Bowl MVP") * cfg.otherAwards["Super Bowl MVP"] + awardsOf(f.id, "League Winner of the Year") * cfg.otherAwards["League Winner of the Year"];
      const n = awardsOf(f.id, "Super Bowl MVP") + awardsOf(f.id, "League Winner of the Year");
      return direct(dim(units, cfg.keep.otherAwards) * 10 / 100, `${n}`, "Super Bowl MVP and League Winner of the Year awards, each worth less than the last.", 10);
    };
    // Coach awards are worth the most of the awards: the coach's own skill, not a player's season.
    m.coachOfYear = (f) => { const n = awardsOf(f.id, "Coach of the Year"); return direct(dim(n, cfg.keep.coachOfYear) * 50 / 100, `${n}`, "Coach of the Year awards, each worth less than the last.", 50); };
    m.comeback = (f) => { const n = awardsOf(f.id, "Comeback Team of the Year"); return direct(dim(n, cfg.keep.coachOther) * 20 / 100, `${n}`, "Comeback Team of the Year awards, each worth less than the last.", 20); };
    m.gameOfYear = (f) => { const n = awardsOf(f.id, "Game of the Year"); return direct(dim(n, cfg.keep.coachOther) * 20 / 100, `${n}`, "Game of the Year awards, each worth less than the last.", 20); };

    const meetings = (f) => { // every game against each opponent, regular season and playoffs
      const by = {};
      const team = ctx.byId[f.id];
      for (const y of f.years) for (const g of (team.seasons[y] || [])) {
        if (g.pf === null || g.round === "Consolation") continue;
        const o = (by[g.opponent] = by[g.opponent] || { w: 0, l: 0, t: 0, po: false });
        if (g.pf > g.pa) o.w++; else if (g.pf < g.pa) o.l++; else o.t++;
      }
      return by;
    };
    ctx.meetings = meetings;
    m.h2hPct = (f) => {
      const series = Object.values(meetings(f)).filter((o) => o.w + o.l + o.t >= cfg.minMeetings).map((o) => (o.w + o.t / 2) / (o.w + o.l + o.t));
      return series.length ? rate(mean(series), pct3(mean(series)), `Win % against each opponent met at least ${cfg.minMeetings} times, averaged over the opponents (so every rival counts the same).`) : none(`Needs ${cfg.minMeetings} meetings with an opponent.`);
    };
    m.rivalry = (f) => {
      const mine = rivals.filter((p) => p.includes(f.id)).map((p) => p.find((id) => id !== f.id));
      if (!mine.length) return none("No official rivalry has been named for this franchise.");
      const by = meetings(f);
      let w = 0, g = 0;
      for (const id of mine) { const o = by[id]; if (o) { w += o.w + o.t / 2; g += o.w + o.l + o.t; } }
      return g ? rate(w / g, pct3(w / g), "Win % against the franchise's official rivals.") : none("The rivals have not met yet.");
    };
    m.h2hPlayoff = (f) => {
      if (!anyPlayoffs) return none(noPlayoffs);
      const r = playoffRecord(f), k = cfg.shrink.h2hPlayoff;
      return rate((r.w + k / 2) / (r.w + r.l + k), `${r.w}-${r.l}`, "Win % in playoff games (every playoff game is against another franchise), with 2 games at .500 added.");
    };

    const withGames = (f) => f.list.filter((s) => s.r.played > 0);
    m.seasons = (f) => direct(100 * (1 - Math.pow(0.5, withGames(f).length / cfg.seasonsHalfLife)) * 20 / 100, `${withGames(f).length}`, `Seasons played, with returns that level off: ${cfg.seasonsHalfLife} seasons earns half, so age alone cannot win it.`, 20);
    m.gamesPlayed = (f) => { const s = withGames(f); const sched = sum(s.map((x) => x.r.scheduled)); return sched ? rate(sum(s.map((x) => x.r.played)) / sched, `${Math.round((100 * sum(s.map((x) => x.r.played))) / sched)}%`, "Games played over games scheduled. Everyone plays the same schedule, so this separates teams only if one ever misses games.") : none(noSeason); };
    m.winsPerSeason = (f) => games(f) >= cfg.minGames ? rate((winsAll(f) / games(f)) * h.league.regularWeeks, one((winsAll(f) / games(f)) * h.league.regularWeeks), `Wins in a ${h.league.regularWeeks}-game season, from the whole record.`) : none(`Needs ${cfg.minGames} games.`);
    m.sustained = (f) => {
      const s = withGames(f);
      const len = Math.min(cfg.window, s.length);
      if (s.length < 2) return none("Needs at least 2 seasons.");
      const w = [];
      for (let i = 0; i + len <= s.length; i++) { const part = s.slice(i, i + len); w.push(sum(part.map((x) => x.r.w + x.r.t / 2)) / sum(part.map((x) => x.r.played))); }
      return rate(mean(w), pct3(mean(w)), `Win % over every ${len}-season stretch, averaged: a franchise has to stay good, not just have a peak.`);
    };
    m.dynasty = (f) => {
      const s = full(f);
      if (s.length < 2) return none("Needs at least 2 seasons with finished playoffs.");
      const good = (x) => x.qualified && x.r.finish <= 3;
      let inStretch = 0, run = [];
      const close = () => { if (run.length >= 2) inStretch += run.length; run = []; };
      for (const x of s) { if (good(x)) run.push(x); else close(); }
      close();
      return direct(dim(inStretch, cfg.keep.dynasty) * 25 / 100, `${inStretch}`, "Seasons inside a stretch of 2 or more in a row that reached the playoffs and finished top three. Each adds less than the last.", 25);
    };
    return m;
  }

  /* ---------- the ranking ---------- */

  // Average ranks for ties; best (highest) = rank 1.
  function percentiles(values) {
    const ids = Object.keys(values).filter((id) => values[id] !== null);
    const sorted = ids.map((id) => values[id]).sort((a, b) => b - a);
    const out = {};
    const n = ids.length + 0;
    for (const id of ids) {
      const above = sorted.filter((x) => x > values[id] + 1e-12).length;
      const equal = sorted.filter((x) => Math.abs(x - values[id]) <= 1e-12).length;
      const rank = above + (equal + 1) / 2;
      out[id] = n > 1 ? (100 * (n - rank)) / (n - 1) : 50;
    }
    return out;
  }

  const signature = (teams, cutoff) => `${cutoff}|${h.league.updated}|${teams.map((t) => Object.values(t.seasons).flat().reduce((n, g) => n + (g.pf === null ? 0 : g.pf + (g.round ? 1000 : 0)), 0).toFixed(2)).join(",")}`;
  const memo = new Map();

  // A franchise's record against one opponent (regular season and playoffs, no consolation games).
  function series(team, opponentId, years) {
    const out = { w: 0, l: 0, t: 0 };
    for (const y of years) for (const g of team.seasons[y] || []) {
      if (g.opponent !== opponentId || g.pf === null || g.round === "Consolation") continue;
      if (g.pf > g.pa) out.w++; else if (g.pf < g.pa) out.l++; else out.t++;
    }
    return out;
  }

  function compute(cutoff) {
    const teams = h.teams();
    const key = signature(teams, cutoff);
    if (memo.has(key)) return memo.get(key);
    const allYears = [...new Set(teams.flatMap((t) => Object.keys(t.seasons).map(Number)))].filter((y) => y <= cutoff).sort((a, b) => a - b);
    const seasonsMap = Object.fromEntries(allYears.map((y) => [y, leagueSeason(y, teams)]));
    const byId = Object.fromEntries(teams.map((t) => [t.id, t]));
    const fs = teams.map((t) => facts(t, seasonsMap, cutoff));
    const rangeOfAwards = (id, title) => sum(allYears.map((y) => { const n = h.awardCount(id, title, y); return typeof n === "number" ? n : 0; }));
    const allProFor = h.allPro ? (id) => {
      const own = { first: 0, second: 0 };
      for (const y of allYears) for (const p of h.allPro(y) || []) if (p.team === id) own[p.which === 1 ? "first" : "second"]++;
      return own;
    } : null;
    const ctx = { cfg: CONFIG, facts: fs, byId, awardsOf: rangeOfAwards, allPro: allProFor, rivals: CONFIG.rivalries };
    const fns = metrics(ctx);
    const results = {};
    for (const f of fs) results[f.id] = { id: f.id, facts: f, cats: [] };
    const metricKeys = CONFIG.categories.flatMap((c) => c.metrics.map(([k]) => k));
    // Work out every metric for every franchise, then rank the rate metrics against each other.
    const raw = {};
    for (const k of metricKeys) {
      raw[k] = Object.fromEntries(fs.map((f) => [f.id, fns[k](f)]));
      if (!Object.values(raw[k]).some((x) => x.direct)) {
        const pc = percentiles(Object.fromEntries(fs.map((f) => [f.id, raw[k][f.id].v])));
        const ties = new Set(Object.values(raw[k]).filter((x) => x.v !== null).map((x) => x.v.toFixed(9))).size === 1;
        for (const f of fs) { const x = raw[k][f.id]; if (x.v !== null) { x.score = pc[f.id]; x.tied = ties; } }
      }
    }
    for (const f of fs) {
      let total = 0, availableWeight = 0;
      const gaps = [];
      for (const cat of CONFIG.categories) {
        const rows = cat.metrics.map(([k, label, weight]) => {
          const x = raw[k][f.id];
          const ok = x.v !== null && x.score !== undefined;
          return { key: k, label, weight, ok, d: x.d, how: x.how, note: x.note, score: ok ? x.score : null, points: ok ? (weight * x.score) / 100 : null, tied: x.tied };
        });
        const have = rows.filter((r) => r.ok);
        const haveWeight = sum(have.map((r) => r.weight));
        const earned = sum(have.map((r) => r.points));
        // A category is scaled to its maximum over the metrics that could be worked out.
        const points = haveWeight ? (cat.max * earned) / haveWeight : null;
        for (const r of rows) if (!r.ok) gaps.push(`${cat.name}: ${r.label} (${r.note || "no data"})`);
        availableWeight += haveWeight;
        results[f.id].cats.push({ key: cat.key, name: cat.name, max: cat.max, points, earned, haveWeight, rows });
        total += points || 0;
      }
      Object.assign(results[f.id], { score: total, coverage: availableWeight / CONFIG.total, gaps });
    }
    // How each franchise stands in each area (used for the written profile, never shown as a number).
    CONFIG.categories.forEach((cat, i) => {
      const vals = Object.values(results).map((r) => ({ r, v: r.cats[i].points === null ? null : r.cats[i].points / cat.max })).filter((x) => x.v !== null);
      for (const x of vals) { x.r.catRank = x.r.catRank || {}; x.r.catRank[cat.key] = { rank: 1 + vals.filter((o) => o.v > x.v + 1e-9).length, n: vals.length }; }
    });
    for (const r of Object.values(results)) r.catRank = r.catRank || {};
    // The official order is always 1 through N, with no ties. Level franchises are separated by their head-to-head
    // record against each other, then titles, playoff wins, win % and points scored.
    const tally = (r) => ({ titles: r.facts.list.filter((s) => s.champion).length, poW: sum(r.facts.list.map((s) => s.doneGames.filter((g) => g.pf > g.pa).length)),
      pct: (() => { const g = sum(r.facts.list.map((s) => s.r.played)); return g ? sum(r.facts.list.map((s) => s.r.w + s.r.t / 2)) / g : 0; })(), pf: sum(r.facts.list.map((s) => s.r.pf)) });
    for (const r of Object.values(results)) r.tally = tally(r);
    const order = Object.values(results).sort((a, b) => {
      if (Math.abs(a.score - b.score) > 1e-9) return b.score - a.score;
      const m = series(byId[a.id], b.id, allYears);
      return (m.l - m.w) || (b.tally.titles - a.tally.titles) || (b.tally.poW - a.tally.poW) || (b.tally.pct - a.tally.pct) || (b.tally.pf - a.tally.pf) || (a.id < b.id ? -1 : 1);
    });
    order.forEach((r, i) => { r.rank = i + 1; });
    const completed = allYears.filter((y) => seasonsMap[y].playoffsDone);
    const out = { cutoff, results, order, seasonsMap, completed, years: allYears, teams };
    if (memo.size > 12) memo.clear();
    memo.set(key, out);
    return out;
  }

  // The ranking as of the end of each finished season, and now.
  function snapshots() {
    const teams = h.teams();
    const years = [...new Set(teams.flatMap((t) => Object.keys(t.seasons).map(Number)))].sort((a, b) => a - b);
    const out = [];
    for (const y of years) {
      const at = compute(y);
      if (at.seasonsMap[y].playoffsDone) out.push({ label: `After ${y}`, year: y, data: snapshotOf(at) });
    }
    const now = compute(years[years.length - 1]);
    out.push({ label: "Now", year: null, data: snapshotOf(now) });
    return out;
  }
  const snapshotOf = (at) => Object.fromEntries(at.order.map((r) => [r.id, { rank: r.rank }]));
  
  /* ---------- what each franchise has done ---------- */

  function career(r, at) {
    const f = r.facts;
    const sum2 = (g) => sum(f.list.map(g));
    const po = f.list.flatMap((s) => s.doneGames);
    const w = sum2((s) => s.r.w), l = sum2((s) => s.r.l), t = sum2((s) => s.r.t);
    const played = w + l + t;
    const best = f.list.filter((s) => s.complete).sort((a, b) => b.r.dominance - a.r.dominance)[0];
    const awards = (title) => sum(at.years.map((y) => { const n = h.awardCount(f.id, title, y); return typeof n === "number" ? n : 0; }));
    return {
      titles: f.list.filter((s) => s.champion).length, runnerUps: f.list.filter((s) => s.runnerUp).length,
      divTitles: f.list.filter((s) => s.divisionTitle).length,
      w, l, t, played, pct: played ? (w + t / 2) / played : null,
      poW: po.filter((g) => g.pf > g.pa).length, poL: po.filter((g) => g.pf < g.pa).length,
      appearances: f.list.filter((s) => s.qualified).length,
      pf: sum2((s) => s.r.pf), pa: sum2((s) => s.r.pa), ppg: played ? sum2((s) => s.r.pf) / played : null,
      mvps: awards("MVP"), winningSeasons: f.list.filter((s) => s.winning).length,
      best: best ? `${best.year}: ${best.r.w}-${best.r.l}${best.champion ? ", champions" : ""}` : "—",
    };
  }

  /* ---------- drawing ---------- */

  // An added league can turn awards off: those are left out of the tables, and nobody is said to have few of them.
  const gives = (title) => !window.GUEST || window.GUEST.gives(title);
  const MVP = gives("MVP");
  const COACHED = ["Coach of the Year", "Comeback Team of the Year", "Game of the Year"].some(gives);
  const PLAYERS = MVP || ["All Pro", "Super Bowl MVP", "League Winner of the Year"].some(gives);
  const SOME = COACHED || PLAYERS;

  const face = (team) => h.avatar(team);
  const teamName = (id) => h.teams().find((t) => t.id === id)?.name || id;
  const byIdTeam = (id) => h.teams().find((t) => t.id === id);
  const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
  const SHORT = { titles: "its championship résumé", regular: "regular-season dominance", playoffs: "playoff success", consistency: "consistency", peak: "peak seasons", awards: "player awards", coach: "coach awards", h2h: "head-to-head history", longevity: "longevity" };
  const listOf = (items) => (items.length < 2 ? items.join("") : items.length === 2 ? items.join(" and ") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`);

  function tabs() {
    const items = [["rankings", "Rankings"], ["compare", "Compare"], ["records", "Records"], ["history", "Ranking History"], ["table", "League Table"]];
    return `<nav class="afgtabs" aria-label="Stats views">${items.map(([k, label]) => `<button type="button" data-afg="view:${k}" aria-pressed="${view === k && !open}">${label}</button>`).join("")}</nav>`;
  }

  // The notable things a franchise has done, most important first.
  // Every honor a franchise has, one entry each: the season, the award, the result and the icon on its card.
  function honors(r) {
    const f = r.facts, out = [];
    const add = (year, title, result, icon) => out.push({ year, title, result, icon });
    for (const s of f.list) {
      if (s.champion) add(s.year, "League Champions", "Champion", "trophy");
      if (s.runnerUp) add(s.year, "Title-Game Runner-Up", "Runner-Up", "trophy");
      if (h.awardCount(f.id, "MVP", s.year) > 0) add(s.year, "MVP", "Winner", "star");
      for (const title of Object.keys(CONFIG.otherAwards)) if (h.awardCount(f.id, title, s.year) > 0) add(s.year, title, "Winner", "trophy");
      if (s.highScorer) add(s.year, "Regular-Season Scoring Leader", "Winner", "bars");
      if (s.complete && s.r.finish === 1) add(s.year, "#1 Regular-Season Finish", "Winner", "bars");
    }
    return out.sort((a, b) => b.year - a.year);
  }

  // The Awards tab, laid out like the owner's picture: a header with a season picker, a card for each honor, then the
  // award history as a table.
  function awardsTab(r) {
    const all = honors(r), years = [...new Set(all.map((x) => x.year))];
    if (awardYear && !years.includes(Number(awardYear))) awardYear = "";
    const shown = awardYear ? all.filter((x) => x.year === Number(awardYear)) : all;
    const pick = `<label class="awpick"><span class="sr-only">Season</span><select id="afg-ay"><option value="">All Seasons</option>` +
      years.map((y) => `<option value="${y}"${String(y) === awardYear ? " selected" : ""}>${y} Season</option>`).join("") + "</select></label>";
    const head = `<section class="awhead">${picon("laurel")}<h3>Awards &amp; Achievements</h3>${years.length ? pick : ""}</section>`;
    if (!all.length) return `${head}<section class="pfpanel"><p class="pfnone">No major honors yet.</p></section>`;
    const cards = `<div class="awcards">${shown.map((x) => `<div class="awcard"><span class="awicon">${picon(x.icon, true)}</span>` +
      `<small>${x.year}</small><b class="nohelm">${esc(x.title)}</b></div>`).join("")}</div>`;
    const rows = shown.map((x) => `<tr><td class="awyear">${x.year}</td><td class="nohelm">${esc(x.title)}</td><td>${x.result}</td></tr>`).join("");
    const table = `<section class="pfpanel"><h3>${picon("clock")}Award History</h3><div class="scroll"><table class="awtable"><thead><tr><th>Season</th><th>Award</th><th>Result</th></tr></thead><tbody>${rows}</tbody></table></div></section>`;
    return head + cards + table;
  }

  function accomplishments(r, at) {
    const f = r.facts, out = [];
    for (const s of f.list) if (s.champion) out.push(`${s.year} champions`);
    for (const s of f.list) if (s.runnerUp) out.push(`${s.year} title-game runner-up`);
    for (const s of f.list) {
      if (h.awardCount(f.id, "MVP", s.year) > 0) out.push(`${s.year} MVP`);
      for (const title of Object.keys(CONFIG.otherAwards)) if (h.awardCount(f.id, title, s.year) > 0) out.push(`${s.year} ${title}`);
    }
    for (const s of f.list) if (s.highScorer) out.push(`${s.year} regular-season scoring leader`);
    for (const s of f.list) if (s.complete && s.r.finish === 1) out.push(`${s.year} #1 regular-season finish`);
    return out;
  }

  // Where the middle of the head is in each coach's portrait, in pixels down a 1000 pixel tall photo, so the small
  // pictures in the list show the whole head. A new portrait needs its number changed; one not listed sits high.
  const HEADS = { adrian: 354, dalton: 259, diego: 294, dylan: 331, griff: 277, "griff-x-lucca": 277, leif: 326, lucca: 277,
    ludda: 270, marco: 295, noah: 280, qasim: 337, "rob-t": 396, robby: 284, trey: 280, "will-t": 278, wyatt: 300,
    xavier: 293, "zane-x-charlie": 259 };
  // The small picture is as wide as the portrait and shows 595 of its 1000 pixels: this picks which 595.
  const headAt = (src) => {
    const middle = HEADS[/([^/]+)-full\./.exec(src || "")?.[1]];
    return middle ? ` style="object-position:center ${Math.round(Math.min(1, Math.max(0, (middle - 297) / 405)) * 100)}%"` : "";
  };

  // The Rankings view, laid out like the owner's picture: the top three as photo cards, then everyone else in a list.
  function powerRankings(at) {
    const photo = (team, cls) => {
      const src = h.coachPhoto?.(team.id);
      return duoPic(team.id, cls) || (src ? `<img class="${cls}" src="${esc(src)}"${cls === "prthumb" ? headAt(src) : ""} alt="${esc(team.owner || team.name)}" loading="lazy">`
        : `<span class="${cls} prnone"><img src="${esc(window.HELMETS?.logo?.(team.id) || "")}" alt="" onerror="this.remove()"></span>`);
    };
    const rec = (r) => { const c = career(r, at); return `${c.w} \u2013 ${c.l}${c.t ? ` \u2013 ${c.t}` : ""}`; };
    const card = (r, size) => {
      const team = byIdTeam(r.id);
      return `<button type="button" class="prcard pr${r.rank} ${size}" data-afg="open:${r.id}">` +
        (size === "big" ? '<img class="prlaurel" src="art/laurel.svg" alt="">' : "") + photo(team, "prphoto") +
        `<span class="prnum">#${r.rank}</span><span class="prname nohelm">${esc(team.name)}</span><span class="prrec">${rec(r)}</span></button>`;
    };
    const [first, second, third, ...rest] = at.order;
    const rows = rest.map((r) => {
      const team = byIdTeam(r.id);
      // A team with two coaches shows both photos side by side (the first coach on the left).
      const duo = h.coCoaches?.(r.id) || [];
      const pics = duo.length > 1 ? `<span class="prduo">${duo.map(([who, src]) => `<img class="prthumb" src="${esc(src)}"${headAt(src)} alt="${esc(who)}" loading="lazy">`).join("")}</span>` : photo(team, "prthumb");
      return `<li><button type="button" data-afg="open:${r.id}"${duo.length > 1 ? ' class="duo"' : ""} style="--tone: var(--${esc(team.division)})"><b class="prrank">${r.rank}</b>` +
        `${pics}<i class="prbar"></i><span class="prteam nohelm">${esc(team.name)}</span><span class="prlist-rec">${rec(r)}</span></button></li>`;
    }).join("");
    return `<div class="prgrid"><div class="prtop">${first ? card(first, "big") : ""}<div class="prpair">${second ? card(second, "small") : ""}${third ? card(third, "small") : ""}</div></div>` +
      `<section class="prlist"><div class="prhead"><span>#</span><span>Franchise</span><span>Record</span></div><ol>${rows}</ol></section></div>` +
      `<p class="prnote">` +
      `The order is the All-Time Franchise Greatness score. Records are all-time regular season. Click a franchise to see its story.</p>`;
  }

  function rankings(at) {
    const rows = at.order.map((r) => {
      const team = byIdTeam(r.id), c = career(r, at), acc = accomplishments(r, at);
      const medal = r.rank <= 3 ? ` top${r.rank}` : "";
      const shown = acc.length ? acc.slice(0, 2).join(" · ") + (acc.length > 2 ? ` · +${acc.length - 2} more` : "") : c.best !== "—" ? `Best season ${c.best}` : "—";
      return `<tr class="afgrow${medal}"><td class="afgrank"><b>${r.rank}</b></td>` +
        `<td class="afgteam"><span class="dvteam nohelm">${face(team)}<button type="button" class="afglink" data-afg="open:${r.id}">${esc(team.name)}</button></span></td>` +
        `<td class="num">${c.titles}</td><td class="num">${c.divTitles}</td><td class="num">${c.w}-${c.l}${c.t ? `-${c.t}` : ""}</td><td class="num">${c.poW}-${c.poL}</td>` +
        `<td class="num">${pct3(c.pct)}</td><td class="num">${c.appearances}</td>${MVP ? `<td class="num">${c.mvps}</td>` : ""}<td class="afgacc">${esc(shown)}</td></tr>`;
    }).join("");
    return `<section class="card statcard afgcard"><div class="cardhead"><h2>All-Time Franchise Rankings</h2></div>` +
      `<div class="scroll"><table class="afgtable"><thead><tr><th class="afgrank">Rank</th><th>Franchise</th><th class="num">Championships</th><th class="num">Division titles</th><th class="num">All-time record</th>` +
      `<th class="num">Playoff record</th><th class="num">Win %</th><th class="num">Playoff appearances</th>${MVP ? '<th class="num">MVP awards</th>' : ""}<th>Greatest accomplishments</th></tr></thead><tbody>${rows}</tbody></table></div>` +
      `<p class="note">The official order of the league's 16 franchises, greatest first. Click a franchise to see its story. Records are regular season; playoffs have their own column.</p></section>`;
  }

  // Why a franchise sits where it does, in words.
  function story(r, at) {
    const c = career(r, at), f = r.facts;
    const finished = f.list.filter((s) => s.complete).length;
    // Up to the four areas where it ranks best, and up to three where it ranks worst.
    const rated = r.cats.map((cat) => ({ key: cat.key, ...r.catRank[cat.key] })).filter((x) => x.rank && (x.key !== "awards" || PLAYERS) && (x.key !== "coach" || COACHED));
    // A strength needs something real behind it, so teams level at zero are not praised.
    const real = { titles: c.titles + c.runnerUps > 0, playoffs: c.poW > 0, awards: c.mvps > 0 || accomplishments(r, at).some((a) => /MVP|Winner/.test(a)), consistency: c.winningSeasons > 0, coach: accomplishments(r, at).some((a) => /Coach of the Year|Game of the Year|Comeback/.test(a)) };
    const strong = rated.filter((x) => x.rank <= 4 && real[x.key] !== false).sort((a, b) => a.rank - b.rank).slice(0, 4).map((x) => x.key);
    const weak = rated.filter((x) => x.n >= 8 && x.rank > x.n - 4 && !strong.includes(x.key)).sort((a, b) => b.rank - a.rank).slice(0, 3).map((x) => x.key);
    const S = {
      titles: () => (c.titles ? `Won ${plural(c.titles, "championship")}${c.runnerUps ? `, and reached the title game ${plural(c.runnerUps, "more time")} without winning` : ""}.` : c.runnerUps ? `Has played in the championship game ${plural(c.runnerUps, "time")}.` : "A strong championship résumé compared with the rest of the league."),
      regular: () => `A ${pct3(c.pct)} regular-season win percentage over ${plural(c.played, "game")}, among the league's best.`,
      playoffs: () => (c.poW + c.poL ? `Delivers when it matters: ${c.poW}-${c.poL} in the playoffs.` : "Strong playoff results for what has been played."),
      consistency: () => (finished ? `Reliable: ${c.winningSeasons} of ${finished} finished ${finished === 1 ? "season" : "seasons"} with a winning record.` : "Steady results from season to season."),
      peak: () => `Has produced a season among the league's best (${c.best}).`,
      awards: () => (c.mvps ? `Honored by the league, including ${plural(c.mvps, "MVP award")}.` : "Recognized with player awards and All-Pro selections."),
      coach: () => "Recognized for its coaching with league awards.",
      h2h: () => "Holds the edge in head-to-head matchups.",
      longevity: () => `Sustained success across ${plural(f.list.filter((s) => s.r.played).length, "season")}.`,
    };
    const W = {
      titles: () => (c.titles ? "Fewer titles than the top franchises." : "Still looking for a first championship."),
      regular: () => `Its ${pct3(c.pct)} regular-season win percentage trails most of the league.`,
      playoffs: () => (c.poW + c.poL ? `A ${c.poW}-${c.poL} playoff record lags the contenders.` : "Little playoff success so far."),
      consistency: () => "Results have swung from one season to the next.",
      peak: () => "Has not yet had a standout season.",
      awards: () => "Few player awards so far.",
      coach: () => "Few coach awards so far.",
      h2h: () => "Struggles in head-to-head matchups.",
      longevity: () => "A shorter track record so far.",
    };
    const i = at.order.findIndex((o) => o.id === r.id);
    const above = at.order[i - 1], below = at.order[i + 1];
    const place = i === 0 ? `Sits atop the all-time ranking, ahead of ${teamName(below.id)}.`
      : i === at.order.length - 1 ? `Sits at the bottom of the all-time ranking, just behind ${teamName(above.id)}.`
      : `Sits just behind ${teamName(above.id)} and just ahead of ${teamName(below.id)}.`;
    const why = `${strong.length ? `Its case rests on ${listOf(strong.map((k) => SHORT[k]))}` : "Its standing rests on a balanced record without one dominant area"}${weak.length ? `, held back by ${listOf(weak.map((k) => SHORT[k]))}` : ""}. ${place}`;
    return { strengths: strong.map((k) => S[k]()), weaknesses: weak.map((k) => W[k]()), achievements: accomplishments(r, at), why };
  }

  // A franchise's profile, laid out like the owner's picture: helmet, name and coach across the top with the all-time
  // rank badge, five tabs, then Overview (photo, career legacy, why, strengths, weaknesses, achievements, seasons).
  const PICON = {
    trophy: '<path d="M7 4h10v5a5 5 0 0 1-10 0ZM7 6H4c0 3 1.500 4.500 3.500 4.500M17 6h3c0 3-1.500 4.500-3.500 4.500M12 14v4M8 20h8"/>',
    laurel: '<path d="M8 20c-4-2-5-7-3-13M16 20c4-2 5-7 3-13M4 10l3 1M4 14l3.500.5M6 18l3-1M20 10l-3 1M20 14l-3.500.5M18 18l-3-1"/>',
    bars: '<path d="M4 20v-6h4v6ZM10 20V9h4v11ZM16 20V4h4v16Z"/>',
    target: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="4"/><path d="m12 12 8-8M17 4h3v3"/>',
    ball: '<ellipse cx="12" cy="12" rx="9.500" ry="5.500" transform="rotate(-40 12 12)"/><path d="m9 15 6-6M10 11l1 1M12 9l1 1M11 13l1 1"/>',
    star: '<path d="m12 3 2.700 5.800 6.300.700-4.700 4.300 1.300 6.200L12 16.900 6.400 20l1.300-6.200L3 9.500l6.300-.700Z"/>',
    calendar: '<rect x="3.500" y="5" width="17" height="15" rx="2"/><path d="M3.500 10h17M8 3v4M16 3v4M8 14h1M11.500 14h1M15 14h1M8 17h1M11.500 17h1M15 17h1"/>',
    up: '<path d="m3 17 6-6 4 4 8-8M15 7h6v6"/>',
    down: '<path d="m3 7 6 6 4-4 8 8M15 17h6v-6"/>',
    flame: '<path d="M12 21c-4 0-7-2.700-7-6.500 0-3 2-5 3.500-6.500.300 2 1.300 3 2.500 3.500C11 8 11.500 5 14 3c0 3 5 5.500 5 11.500 0 3.800-3 6.500-7 6.500Z"/>',
    snow: '<path d="M12 2v20M3.300 7l17.400 10M3.300 17 20.700 7M9 3.500l3 2.500 3-2.500M9 20.500l3-2.500 3 2.500M3.500 11l3.500 1-1 3.500M20.500 13 17 12l1-3.500M3.500 13 7 12 6 8.500M20.500 11 17 12l1 3.500"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    check: '<circle cx="12" cy="12" r="9"/><path d="m8 12.500 3 3 5-6"/>',
    cross: '<circle cx="12" cy="12" r="9"/><path d="m9 9 6 6M15 9l-6 6"/>',
    crown: '<path d="M4 18 3 7l5 4 4-7 4 7 5-4-1 11ZM5 21h14"/>',
  };
  const picon = (name, fill) => `<svg viewBox="0 0 24 24" aria-hidden="true"${fill ? ' class="fill"' : ""}>${PICON[name]}</svg>`;
  const PTABS = [["overview", "Overview"], ["seasons", "Season History"], ["h2h", "Head-to-Head"], ["awards", "Awards"], ["records", "Records"]];

  function profile(id, at) {
    const r = at.results[id];
    if (!r) { open = ""; return rankings(at); }
    const team = byIdTeam(id), c = career(r, at), st = story(r, at);
    const helm = window.HELMETS?.has?.(id) ? `<img class="pfhelm" src="${esc(window.HELMETS.src(id))}" alt="">` : "";
    const head = `<div class="pfhead">${helm}<div class="pfname"><h2 class="nohelm">${esc(team.name)}</h2><p class="nohelm">${esc(team.owner || "")}</p>` +
      `<nav class="pftabs" aria-label="Profile views">${PTABS.map(([k, label]) => `<button type="button" data-afg="ptab:${k}"${ptab === k ? ' class="on" aria-current="true"' : ""}>${label}</button>`).join("")}</nav></div>` +
      `<div class="pfbadge"><svg class="pfshield" viewBox="0 0 140 190" preserveAspectRatio="none" aria-hidden="true"><path d="M3 3h134v148L70 187 3 151Z"/></svg>` +
      `<small>All-Time<br>Rank</small><b>#${r.rank}</b><svg class="pfsprig" viewBox="0 0 100 26" aria-hidden="true"><g><ellipse cx="14" cy="8" rx="5" ry="2.2" transform="rotate(-30 14 8)"/><ellipse cx="22" cy="12" rx="5" ry="2.2" transform="rotate(-20 22 12)"/><ellipse cx="30" cy="15" rx="5" ry="2.2" transform="rotate(-10 30 15)"/><ellipse cx="38" cy="17" rx="5" ry="2.2" transform="rotate(0 38 17)"/><ellipse cx="18" cy="15" rx="5" ry="2.2" transform="rotate(40 18 15)"/><ellipse cx="26" cy="18" rx="5" ry="2.2" transform="rotate(30 26 18)"/><ellipse cx="34" cy="20" rx="5" ry="2.2" transform="rotate(20 34 20)"/><path d="M8 6c8 10 20 15 40 15" fill="none" stroke="currentColor" stroke-width="1.6"/></g><g transform="matrix(-1 0 0 1 100 0)"><g><ellipse cx="14" cy="8" rx="5" ry="2.2" transform="rotate(-30 14 8)"/><ellipse cx="22" cy="12" rx="5" ry="2.2" transform="rotate(-20 22 12)"/><ellipse cx="30" cy="15" rx="5" ry="2.2" transform="rotate(-10 30 15)"/><ellipse cx="38" cy="17" rx="5" ry="2.2" transform="rotate(0 38 17)"/><ellipse cx="18" cy="15" rx="5" ry="2.2" transform="rotate(40 18 15)"/><ellipse cx="26" cy="18" rx="5" ry="2.2" transform="rotate(30 26 18)"/><ellipse cx="34" cy="20" rx="5" ry="2.2" transform="rotate(20 34 20)"/><path d="M8 6c8 10 20 15 40 15" fill="none" stroke="currentColor" stroke-width="1.6"/></g></g></svg></div></div>`;
    const back = `<p class="pfback"><button type="button" data-afg="back">← All franchises</button><a href="#teams/${esc(id)}/stats">Team page →</a></p>`;
    const body = ptab === "seasons" ? panel("calendar", "Season History", seasonTable(r, at, true))
      : ptab === "h2h" ? headToHead(id, at)
      : ptab === "awards" ? awardsTab(r)
      : ptab === "records" ? franchiseRecords(id)
      : overview(r, c, st, team, at);
    return `${back}${head}${body}`;
  }

  const panel = (icon, title, inner, extra = "") => `<section class="pfpanel ${extra}"><h3>${picon(icon, icon === "star")}${title}</h3>${inner}</section>`;
  const achieve = (items, big) => (items.length
    ? `<ul class="pfach${big ? " big" : ""}">${items.map((x) => `<li>${(/Champion|Winner|title/i.test(x) ? picon("trophy") : /Scor|points|Lead/i.test(x) ? picon("bars") : picon("star", true))}<span>${esc(x)}</span></li>`).join("")}</ul>`
    : '<p class="pfnone">No major honors yet.</p>');

  function overview(r, c, st, team, at) {
    const src = h.coachPhoto?.(team.id);
    const photo = duoPic(team.id, "pfphoto") || (src ? `<img class="pfphoto" src="${esc(src)}" alt="${esc(team.owner || team.name)}">`
      : `<div class="pfphoto pfnologo">${window.HELMETS?.has?.(team.id) ? `<img src="${esc(window.HELMETS.src(team.id))}" alt="">` : ""}</div>`);
    // The extra four: playoff trips and record, the highest single-game score and the best season by win %.
    const games = gamesOf(team.id);
    const high = games.length ? games.reduce((x, g) => (g.pf > x.pf ? g : x)) : null;
    const bestYear = r.facts.list.filter((x) => x.r.played).sort((x, y) => (y.r.w + y.r.t / 2) / y.r.played - (x.r.w + x.r.t / 2) / x.r.played || y.r.pf - x.r.pf)[0];
    const tile = (icon, value, label) => `<div class="pftile">${picon(icon, icon === "star")}<div><b>${value}</b><small>${label}</small></div></div>`;
    const tiles = [tile("trophy", c.titles, "Championships"), tile("laurel", c.runnerUps, "Runner-ups"), tile("crown", c.divTitles, "Division Titles"), tile("bars", `${c.w} – ${c.l}${c.t ? ` – ${c.t}` : ""}`, "Record"),
      tile("target", pct3(c.pct), "Win %"), tile("ball", c.pf.toLocaleString("en-US", { maximumFractionDigits: 0 }), "Points Scored"), tile("bars", one(c.ppg), "PPG"),
      ...(MVP ? [tile("star", c.mvps, "MVPs")] : []), tile("calendar", c.winningSeasons, "Winning Seasons"),
      tile("laurel", c.appearances, "Playoff Trips"), tile("check", c.poW + c.poL ? `${c.poW} \u2013 ${c.poL}` : "\u2014", "Playoff Record"),
      tile("ball", high ? high.pf.toFixed(1) : "\u2014", "Highest Score"), tile("trophy", bestYear ? `${bestYear.r.w} \u2013 ${bestYear.r.l}` : "\u2014", bestYear ? `Best Season (${bestYear.year})` : "Best Season")].join("");
    const bullets = (items, empty) => `<ul class="pflist">${items.length ? items.map((x) => `<li>${esc(x)}</li>`).join("") : `<li>${esc(empty)}</li>`}</ul>`;
    return `<div class="pftop">${photo}<section class="pfpanel pflegacy"><h3 class="plain">Career Legacy</h3><div class="pftiles">${tiles}</div></section></div>` +
      `<div class="pfthree"><section class="pfpanel pfwhy"><h3 class="plain">Why #${r.rank}</h3><p>${esc(st.why)}</p></section>` +
      `<section class="pfpanel"><h3>${picon("check")}Strengths</h3>${bullets(st.strengths, "No single area stands out yet.")}</section>` +
      `<section class="pfpanel"><h3>${picon("cross")}Weaknesses</h3>${bullets(st.weaknesses, "No clear weakness yet.")}</section></div>` +
      `<div class="pftwo">${panel("laurel", "Achievements", achieve(st.achievements))}${panel("calendar", "Season History", seasonTable(r, at, false))}</div>`;
  }

  // One row per season, newest first; the latest finished season is lit gold.
  function seasonTable(r, at, full) {
    const snaps = snapshots();
    const list = [...r.facts.list].reverse();
    const lit = list.find((s) => s.final)?.year;
    const rows = list.map((s) => {
      const after = snaps.find((x) => x.year === s.year) || snaps[snaps.length - 1];
      const awards = Object.keys({ MVP: 1, ...CONFIG.otherAwards }).filter((title) => typeof h.awardCount(r.id, title, s.year) === "number" && h.awardCount(r.id, title, s.year) > 0);
      const pw = s.doneGames.filter((g) => g.pf > g.pa).length, pl = s.doneGames.filter((g) => g.pf < g.pa).length;
      return `<tr${s.year === lit ? ' class="lit"' : ""}><td>${s.year}${s.final ? "" : " <small>so far</small>"}</td>` +
        `<td>${s.r.played ? `${s.r.w} – ${s.r.l}${s.r.t ? ` – ${s.r.t}` : ""}` : "—"}</td>` +
        `<td>${s.r.played ? ordinal(s.r.finish) : "—"}</td><td>${s.qualified && pw + pl ? `${pw} – ${pl}` : s.qualified ? "In" : "—"}</td>` +
        `<td>${s.r.played ? s.r.pf.toLocaleString("en-US", { maximumFractionDigits: 0 }) : "—"}</td>` +
        `${SOME ? `<td class="pfaw">${awards.length ? esc(awards.join(", ")) : "—"}</td>` : ""}<td><b>#${after.data[r.id].rank}</b></td>` +
        (full ? `<td>${esc(s.result)}${s.champion ? " 🏆" : ""}</td>` : "") + "</tr>";
    }).join("");
    return `<div class="scroll"><table class="pftable"><thead><tr><th>Season</th><th>Record</th><th>Finish</th><th>Playoffs</th><th>Points</th>${SOME ? "<th>Awards</th>" : ""}<th>All-Time Rank</th>${full ? "<th>Result</th>" : ""}</tr></thead><tbody>${rows}</tbody></table></div>` +
      (full ? '<p class="pfnone">All-Time Rank is where the franchise stood when that season ended (or now, for a season still going).</p>' : "");
  }

  // Every game the franchise has played that counts (consolation games do not).
  const gamesOf = (id) => Object.entries(byIdTeam(id).seasons).flatMap(([y, list]) => list.filter((g) => g.pf !== null && g.round !== "Consolation").map((g) => ({ ...g, year: Number(y) })))
    .sort((a, b) => a.year - b.year || a.week - b.week);

  // Head-to-Head, laid out like the owner's picture: the biggest rival (with the rival manager's face) beside the
  // franchise's overall figures, every opponent's record, and the most recent games.
  function headToHead(id, at) {
    const games = gamesOf(id);
    const rec = (w, l, t) => `${w} – ${l}${t ? ` – ${t}` : ""}`;
    const helmOf = (oid, cls = "rhhelm") => (window.HELMETS?.has?.(oid) ? `<img class="${cls}" src="${esc(window.HELMETS.src(oid))}" alt="">` : "");
    const rows = at.order.filter((o) => o.id !== id).map((o) => {
      const met = games.filter((g) => g.opponent === o.id);
      const w = met.filter((g) => g.pf > g.pa).length, l = met.filter((g) => g.pf < g.pa).length, t = met.length - w - l;
      return { id: o.id, w, l, t, n: met.length, pf: sum(met.map((g) => g.pf)), pa: sum(met.map((g) => g.pa)), last: met[met.length - 1] };
    }).sort((a, b) => b.n - a.n || (b.w - b.l) - (a.w - a.l) || b.pf / (b.n || 1) - a.pf / (a.n || 1));

    // The biggest rival: the team met most often; ties go to the closest series, then the most recent meeting.
    const most = rows[0]?.n || 0;
    const rival = rows.filter((x) => x.n === most && most > 0)
      .sort((a, b) => Math.abs(a.w - a.l) - Math.abs(b.w - b.l) || (b.last.year - a.last.year) || (b.last.week - a.last.week))[0];
    const w = games.filter((g) => g.pf > g.pa).length, l = games.filter((g) => g.pf < g.pa).length, t = games.length - w - l;
    // How much it wins (or loses) by against the rival on average, and its current streak against the rival
    // (regular season and playoffs).
    const vsRival = rival ? games.filter((g) => g.opponent === rival.id) : [];
    let streak = "\u2014";
    if (vsRival.length) {
      const res = (g) => (g.pf > g.pa ? "W" : g.pf < g.pa ? "L" : "T"), kind = res(vsRival[vsRival.length - 1]);
      let n = 0;
      for (let k = vsRival.length - 1; k >= 0 && res(vsRival[k]) === kind; k--) n++;
      streak = `${kind}${n}`;
    }
    const avgMargin = vsRival.length ? sum(vsRival.map((g) => g.pf - g.pa)) / vsRival.length : null;
    const margin = avgMargin === null ? "\u2014" : `${avgMargin >= 0 ? "+" : "\u2212"}${Math.abs(avgMargin).toFixed(1)}`;
    const face = (oid) => {
      const src = h.coachPhoto?.(oid);
      return duoPic(oid, "h2face") || (src ? `<img class="h2face" src="${esc(src)}" alt="${esc(byIdTeam(oid)?.owner || "")}">` : helmOf(oid, "h2face helm"));
    };
    const stat = (big, label) => `<div class="h2stat"><b>${big}</b><small>${label}</small></div>`;
    const bar = `<section class="h2bar">${picon("laurel")}<span class="h2label">Biggest Rival</span>` +
      (rival ? `<button type="button" class="h2rival nohelm" data-afg="open:${rival.id}">${face(rival.id)}<span><b>${esc(teamName(rival.id))}</b><small>${rec(rival.w, rival.l, rival.t)} head-to-head</small></span></button>`
        : '<span class="h2rival"><span><b>None yet</b><small>No games played</small></span></span>') +
      `<div class="h2stats">${stat(margin, "Avg Margin vs Rival")}` +
      `${stat(games.length ? one(sum(games.map((g) => g.pf)) / games.length) : "—", "Avg For")}${stat(games.length ? one(sum(games.map((g) => g.pa)) / games.length) : "—", "Avg Against")}` +
      `${stat(streak, "Streak vs Rival")}</div></section>`;

    const tone = (x) => (x.w > x.l ? "pfwin" : x.l > x.w ? "pfloss" : "");
    const body = rows.map((x) => `<tr><td><button type="button" class="rhteam nohelm" data-afg="open:${x.id}">${helmOf(x.id)}<span>${esc(teamName(x.id))}</span></button></td>` +
      `<td class="${tone(x)}">${x.n ? rec(x.w, x.l, x.t) : "—"}</td><td>${x.n ? pct3((x.w + x.t / 2) / x.n) : "—"}</td>` +
      `<td>${x.n ? one(x.pf / x.n) : "—"}</td><td>${x.n ? one(x.pa / x.n) : "—"}</td></tr>`).join("");
    const table = `<section class="pfpanel"><h3 class="plain">Vs League Opponents</h3><div class="scroll"><table class="pftable left"><thead><tr><th>Opponent</th><th>Record</th><th>Win %</th><th>Avg For</th><th>Avg Against</th></tr></thead><tbody>${body}</tbody></table></div>` +
      '<p class="pfnone">Regular-season and playoff games. Click a team to open its profile.</p></section>';

    // Recent games against the biggest rival only, newest first.
    const recent = (rival ? games.filter((g) => g.opponent === rival.id) : []).slice(-6).reverse().map((g) => {
      const res = g.pf > g.pa ? "W" : g.pf < g.pa ? "L" : "T";
      return `<li><button type="button" class="nohelm" data-afg="open:${g.opponent}">${helmOf(g.opponent, "h2helm")}<span class="h2vs">vs ${esc(teamName(g.opponent))}</span>` +
        `<span class="h2score"><span><b class="${res === "W" ? "pfwin" : res === "L" ? "pfloss" : ""}">${res}</b> ${g.pf.toFixed(1)} – ${g.pa.toFixed(1)}</span><small>${g.round || `Week ${g.week}`}, ${g.year}</small></span></button></li>`;
    }).join("");
    const matchups = `<section class="pfpanel"><h3>${picon("calendar")}<span class="nohelm">Recent Matchups${rival ? ` vs ${esc(byIdTeam(rival.id)?.owner || teamName(rival.id))}` : ""}</span></h3>${recent ? `<ul class="h2recent">${recent}</ul>` : '<p class="pfnone">No games played yet.</p>'}</section>`;
    return `${bar}<div class="h2grid">${table}${matchups}</div>`;
  }

  // The profile's Records tab, laid out like the owner's picture: a header with group buttons, then a card per record
  // (four single-game records on the first row, the streaks and the best season on the second).
  function franchiseRecords(id) {
    const games = gamesOf(id);
    if (!games.length) return panel("star", "Franchise Records", '<p class="pfnone">No games played yet.</p>');
    const when = (g) => `${g.year} ${g.round || `Week ${g.week}`} vs ${esc(teamName(g.opponent))}`;
    const by = (f) => games.reduce((b, g) => (f(g) > f(b) ? g : b));
    const high = by((g) => g.pf), low = by((g) => -g.pf), margin = by((g) => g.pf - g.pa), worst = by((g) => g.pa - g.pf);
    let run = 0, best = 0, lrun = 0, lbest = 0;
    for (const g of games) { run = g.pf > g.pa ? run + 1 : 0; lrun = g.pf < g.pa ? lrun + 1 : 0; best = Math.max(best, run); lbest = Math.max(lbest, lrun); }
    const seasons = byIdTeam(id).seasons;
    const yearPts = Object.entries(seasons).map(([y, list]) => [y, sum(list.filter((g) => g.pf !== null && !g.round).map((g) => g.pf))]).sort((a, b) => b[1] - a[1])[0];
    const rows = (n) => (n ? (n === 1 ? "Game" : "Games in a Row") : "None yet");
    const items = [
      ["game", "trophy", "Most Points in a Game", high.pf.toFixed(2), when(high)],
      ["game", "bars", "Fewest Points in a Game", low.pf.toFixed(2), when(low)],
      ["game", "up", "Biggest Win", margin.pf > margin.pa ? `+${(margin.pf - margin.pa).toFixed(2)}` : "—", margin.pf > margin.pa ? when(margin) : "No wins yet"],
      ["game", "down", "Biggest Loss", worst.pa > worst.pf ? `−${(worst.pa - worst.pf).toFixed(2)}` : "—", worst.pa > worst.pf ? when(worst) : "No losses yet"],
      ["streak", "flame", "Longest Winning Streak", best, rows(best)],
      ["streak", "snow", "Longest Losing Streak", lbest, rows(lbest)],
      ["season", "laurel", "Most Regular-Season Points", yearPts ? yearPts[1].toLocaleString("en-US", { maximumFractionDigits: 0 }) : "—", yearPts ? `${yearPts[0]} Season` : ""],
    ];
    const KINDS = [["all", "All Records"], ["game", "Single Game"], ["streak", "Streaks"], ["season", "Season"]];
    const shown = items.filter((x) => recKind === "all" || x[0] === recKind);
    const tabs = `<nav class="frtabs" aria-label="Record groups">${KINDS.map(([k, label]) => `<button type="button" data-afg="rec:${k}"${recKind === k ? ' class="on" aria-current="true"' : ""}>${label}</button>`).join("")}</nav>`;
    const card = ([, icon, label, value, note]) => `<div class="frcard">${picon(icon, icon === "flame")}<small>${label}</small><b>${value}</b><em class="nohelm">${note}</em></div>`;
    const games4 = shown.filter((x) => x[0] === "game"), others = shown.filter((x) => x[0] !== "game");
    const grid = (list, cls) => (list.length ? `<div class="frgrid ${cls}">${list.map(card).join("")}</div>` : "");
    return `<section class="pfpanel frpanel"><h3 class="frhead"><span class="frstar">${picon("star", true)}</span>Franchise Records${tabs}</h3>` +
      `${grid(games4, "four")}${grid(others, "three")}</section>`;
  }

  function timelineOf(r, at) {
    const snaps = snapshots();
    const rows = [...r.facts.list].reverse().map((s) => {
      const after = snaps.find((x) => x.year === s.year);
      const before = snaps.filter((x) => x.year !== null && x.year < s.year).pop();
      const now = after ? after.data[r.id] : snaps[snaps.length - 1].data[r.id];
      const was = before ? before.data[r.id] : null;
      const move = was && now ? was.rank - now.rank : null;
      const awards = Object.keys({ MVP: 1, ...CONFIG.otherAwards }).filter((title) => h.awardCount(r.id, title, s.year) > 0 && typeof h.awardCount(r.id, title, s.year) === "number");
      return `<tr><td>${s.year}${s.final ? "" : " <small>so far</small>"}</td><td class="num">${s.r.played ? `${s.r.w}-${s.r.l}${s.r.t ? `-${s.r.t}` : ""}` : "—"}</td>` +
        `<td class="num">${s.complete ? ordinal(s.r.finish) : s.r.played ? `${ordinal(s.r.finish)} so far` : "—"}</td><td>${esc(s.result)}${s.champion ? " 🏆" : ""}</td>` +
        `<td class="num">${s.r.played ? s.r.pf.toLocaleString("en-US", { maximumFractionDigits: 1 }) : "—"}</td>${SOME ? `<td>${awards.length ? esc(awards.join(", ")) : "—"}</td>` : ""}` +
        `<td class="num">${now ? `#${now.rank}` : "—"}${move ? ` <small class="${move > 0 ? "up" : "down"}">${move > 0 ? "▲" : "▼"}${Math.abs(move)}</small>` : ""}</td></tr>`;
    }).join("");
    return `<div class="scroll"><table class="afgtable"><thead><tr><th>Season</th><th class="num">Record</th><th class="num">Finish</th><th>Playoffs</th><th class="num">Points</th>${SOME ? "<th>Awards</th>" : ""}<th class="num">All-time rank after</th></tr></thead><tbody>${rows}</tbody></table></div>` +
      `<p class="note">All-time rank after is where the franchise stood in the all-time ranking when that season ended. Past seasons keep their results permanently.</p>`;
  }

  // Compare, laid out like the owner's picture: the two franchises as cards, then takeaways, the figures side by
  // side and their head-to-head games.
  function compare(at) {
    const ids = at.order.map((r) => r.id);
    if (!ids.includes(pair[0])) pair[0] = ids[0];
    if (!ids.includes(pair[1]) || pair[1] === pair[0]) pair[1] = ids.find((id) => id !== pair[0]);
    const [a, b] = pair.map((id) => at.results[id]);
    const [ca, cb] = [career(a, at), career(b, at)];
    const [ta, tb] = [byIdTeam(a.id), byIdTeam(b.id)];
    // Over each card, the Kits tab's button: the team's logo and name. It opens every franchise to pick from.
    const logo = (id) => esc(window.HELMETS?.logo?.(id) || "art/laurel.svg");
    const choose = (n, team) => {
      const all = at.order.map((r) => ({ id: r.id, name: teamName(r.id) })).sort((x, y) => x.name.localeCompare(y.name));
      return `<div class="cmpteam ${n}"><button type="button" class="cmpwho nohelm" data-afg="who:${n}" aria-expanded="false" aria-haspopup="true" aria-controls="cmp-menu-${n}">` +
        `<img src="${logo(team.id)}" alt=""><span>${esc(team.name)}</span><svg viewBox="0 0 12 8" aria-hidden="true"><path d="M1 1.500 6 6.500 11 1.500"/></svg></button>` +
        `<div class="cmpmenu nohelm" id="cmp-menu-${n}" hidden>${all.map((t) => `<button type="button" data-afg="pick:${n}:${esc(t.id)}"${t.id === team.id ? ' aria-current="true"' : ""}>` +
          `<img src="${logo(t.id)}" alt=""><span>${esc(t.name)}</span></button>`).join("")}</div></div>`;
    };
    const ICON = {
      trophy: '<path d="M7 4h10v5a5 5 0 0 1-10 0ZM7 6H4c0 3 1.500 4.500 3.500 4.500M17 6h3c0 3-1.500 4.500-3.500 4.500M12 14v4M8 20h8"/>',
      laurel: '<path d="M8 20c-4-2-5-7-3-13M16 20c4-2 5-7 3-13M4 10l3 1M4 14l3.500.5M6 18l3-1M20 10l-3 1M20 14l-3.500.5M18 18l-3-1"/>',
      crown: '<path d="M4 18 3 7l5 4 4-7 4 7 5-4-1 11ZM5 21h14"/>',
      bars: '<path d="M5 20v-6M10 20V9M15 20v-8M20 20V4"/>',
      target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.200"/>',
      scale: '<path d="M12 4v16M7 20h10M5 7h14M5 7l-3 7c0 1.700 1.300 2.500 3 2.500S8 15.700 8 14ZM19 7l-3 7c0 1.700 1.300 2.500 3 2.500s3-.800 3-2.500Z"/>',
    };
    const svg = (name) => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICON[name]}</svg>`;
    const photo = (team) => {
      const src = h.coachPhoto?.(team.id);
      return duoPic(team.id, "cmpphoto") || (src ? `<img class="cmpphoto" src="${esc(src)}" alt="${esc(team.owner || team.name)}">`
        : `<span class="cmpphoto cmpnone"><img src="${esc(window.HELMETS?.logo?.(team.id) || "")}" alt="" onerror="this.remove()"></span>`);
    };
    const rec = (c) => `${c.w} – ${c.l}${c.t ? ` – ${c.t}` : ""}`;
    const card = (r, c, team, side) => `<div class="cmpcard ${side}">${photo(team)}<div class="cmpinfo">` +
      `<div class="cmptop"><div><span class="cmprank">${svg("laurel")}<b>#${r.rank}</b></span><h3 class="nohelm${team.name.length > 7 ? " long" : ""}">${esc(team.name)}</h3><p class="cmprec">${rec(c)}</p></div>` +
      (window.HELMETS?.has?.(team.id) ? `<img class="cmphelm" src="${esc(window.HELMETS.src(team.id))}" alt="">` : "") + `</div>` +
      `<dl class="cmpfig"><div>${svg("trophy")}<dd>${c.titles}</dd><dt>Titles</dt></div><div>${svg("laurel")}<dd>${c.appearances}</dd><dt>Playoffs</dt></div>` +
      `${MVP ? `<div>${svg("crown")}<dd>${c.mvps}</dd><dt>MVPs</dt></div>` : ""}</dl></div></div>`;

    // Key takeaways: who leads in each part, in words.
    const nameA = esc(ta.name), nameB = esc(tb.name);
    const who = (x, y, high = true) => (x === null || y === null || x === y ? null : (high ? x > y : x < y) ? [nameA, nameB] : [nameB, nameA]);
    const playoffCat = (r) => { const c = r.cats.find((k) => k.key === "playoffs"); return c && c.points !== null ? c.points : null; };
    const rank = who(a.rank, b.rank, false);
    const regular = who(ca.pct, cb.pct);
    const post = who(ca.titles * 100 + ca.poW, cb.titles * 100 + cb.poW) || who(playoffCat(a), playoffCat(b));
    const postBy = post && post[0] === nameA ? ca : cb;
    const items = [
      ["trophy", `All-Time Edge: ${rank[0]}`, `Ranks #${Math.min(a.rank, b.rank)} all-time, ahead of ${rank[1]} at #${Math.max(a.rank, b.rank)}.`],
      ["bars", regular ? `Regular Season Edge: ${regular[0]}` : "Regular Season: Even", regular
        ? `Better win percentage: ${pct3(regular[0] === nameA ? ca.pct : cb.pct)} to ${pct3(regular[0] === nameA ? cb.pct : ca.pct)}.` : "The same regular-season win percentage."],
      ["target", post ? `Playoff Edge: ${post[0]}` : "Playoffs: Even", post
        ? `More playoff success: ${postBy.poW}-${postBy.poL} in the playoffs${postBy.titles ? `, with ${postBy.titles} title${postBy.titles === 1 ? "" : "s"}` : ""}.` : "Neither has the better playoff record."],
      ["scale", `Overall: ${rank[0]}`, `Holds the overall advantage across league history (${Math.round(rank[0] === nameA ? a.score : b.score)} to ${Math.round(rank[0] === nameA ? b.score : a.score)} of ${CONFIG.total} franchise points).`],
    ];
    const takeaways = `<section class="cmppanel"><h3>Key Takeaways</h3><ul class="cmptake">${items.map(([i, t, p]) =>
      `<li>${svg(i)}<div><b class="nohelm">${t}</b><p class="nohelm">${p}</p></div></li>`).join("")}</ul></section>`;

    // The figures side by side, each with a bar split by share.
    const meet = series(ta, b.id, a.facts.years);
    const seasons = (r) => Math.max(1, r.facts.list.filter((x) => x.r.played).length);
    const rows = [
      ["All-Time Rank", `#${a.rank}`, `#${b.rank}`, 1 / a.rank, 1 / b.rank],
      ["Win Percentage", pct3(ca.pct), pct3(cb.pct), ca.pct || 0, cb.pct || 0],
      ["Playoff Appearances", ca.appearances, cb.appearances, ca.appearances, cb.appearances],
      ["Division Titles", ca.divTitles, cb.divTitles, ca.divTitles, cb.divTitles],
      ["Championships", ca.titles, cb.titles, ca.titles, cb.titles],
      ["Average Season Wins", one(ca.w / seasons(a)), one(cb.w / seasons(b)), ca.w / seasons(a), cb.w / seasons(b)],
      ["Points per Game", one(ca.ppg), one(cb.ppg), ca.ppg || 0, cb.ppg || 0],
      ["Head-to-Head", `${meet.w} – ${meet.l}`, `${meet.l} – ${meet.w}`, meet.w, meet.l],
    ].map(([label, x, y, vx, vy]) => {
      const share = vx + vy > 0 ? (vx / (vx + vy)) * 100 : 50;
      return `<li><b class="${vx > vy ? "lead" : ""}">${x}</b><span class="cmpbar" style="--share:${share.toFixed(1)}%"><i>${label}</i></span><b class="${vy > vx ? "lead" : ""}">${y}</b></li>`;
    }).join("");
    const figures = `<section class="cmppanel"><h3 class="center">Franchise Comparison</h3><p class="cmpnames nohelm"><span>${nameA}</span><span>${nameB}</span></p><ul class="cmprows">${rows}</ul></section>`;

    // Their games against each other, newest first.
    const ROUNDS = { "Round 1": "Wild Card", "Round 2": "Conference Championship", Title: "Super Bowl" };
    const met = Object.entries(ta.seasons).flatMap(([y, list]) => list.filter((g) => g.opponent === b.id && g.pf !== null && g.round !== "Consolation")
      .map((g) => ({ ...g, year: Number(y) }))).sort((x, y) => y.year - x.year || y.week - x.week);
    const shown = showAllMeetings ? met : met.slice(0, 5);
    const games = shown.map((g) => {
      const won = g.pf > g.pa, tied = g.pf === g.pa;
      const score = won ? `${nameA} ${g.pf.toFixed(1)} – ${g.pa.toFixed(1)} ${nameB}` : `${nameB} ${g.pa.toFixed(1)} – ${g.pf.toFixed(1)} ${nameA}`;
      return `<li><span>${g.year} ${g.round ? ROUNDS[g.round] || g.round : `Week ${g.week}`}</span><span class="nohelm">${score}</span><i class="${won ? "w" : tied ? "t" : "l"}">${won ? "W" : tied ? "T" : "L"}</i></li>`;
    }).join("");
    const more = met.length > 5 ? `<button type="button" class="cmpmore" data-afg="meetings">${showAllMeetings ? "Show Fewer" : `View Full Head-to-Head (${met.length})`} →</button>` : "";
    const h2h = `<section class="cmppanel"><h3>Head-to-Head Results</h3>${met.length ? `<ul class="cmpgames">${games}</ul>${more}` : '<p class="cmpempty">They have not played each other yet.</p>'}` +
      `<p class="cmpkey nohelm">W and L are from ${nameA}'s side.</p></section>`;

    return `<div class="cmp"><div class="cmphead"><div><h2>Franchise Comparison</h2><p>Head-to-head, accolades and performance breakdown between two franchises.</p></div></div>` +
      `<div class="cmpcards"><div class="cmpside">${choose("a", ta)}${card(a, ca, ta, "gold")}</div><span class="cmpvs">VS</span>` +
      `<div class="cmpside">${choose("b", tb)}${card(b, cb, tb, "silver")}</div></div>` +
      `<div class="cmpgrid">${takeaways}${figures}${h2h}</div></div>`;
  }

  /* ---------- records ---------- */

  function records(at) {
    const fs = at.order.map((r) => r.facts);
    const named = (items) => (items.length > 3 ? `${items.length} franchises tied` : items.map((i) => esc(teamName(i))).join(", "));
    const top = (score, better = (a, b) => a > b) => {
      const scored = fs.map((f) => ({ f, v: score(f) })).filter((x) => x.v !== null);
      if (!scored.length) return null;
      const best = scored.reduce((b, x) => (better(x.v, b.v) ? x : b));
      return { v: best.v, who: scored.filter((x) => Math.abs(x.v - best.v) < 1e-9).map((x) => x.f.id) };
    };
    const have = at.completed.length;
    const needs = (n) => `Needs ${n} finished seasons (${have} so far).`;
    // Each record as { title, value, who, extra }; value is null while it is not set yet.
    const card = (title, value, who, extra = "", when = "") => ({ title, value, who, extra, when });
    const stretch = (n) => {
      if (have < n) return card(`Greatest ${n}-Year Stretch`, null, null, needs(n));
      const best = top((f) => {
        const s = f.list.filter((x) => x.complete);
        let b = null;
        for (let i = 0; i + n <= s.length; i++) { const w = s.slice(i, i + n); const v = sum(w.map((x) => x.r.w + x.r.t / 2)) / sum(w.map((x) => x.r.played)) + 0.05 * w.filter((x) => x.champion).length; b = b === null ? v : Math.max(b, v); }
        return b;
      });
      return card(`Greatest ${n}-Year Stretch`, best ? pct3(best.v) : null, best?.who, "Best win % over any run of seasons, with a small bonus for each title.");
    };
    const dyn = (() => {
      if (have < 2) return card("Greatest Dynasty Ever", null, null, needs(2));
      const best = top((f) => {
        const s = f.list.filter((x) => x.final);
        let b = null, run = [];
        const close = () => { if (run.length >= 2) { const v = sum(run.map((x) => x.r.dominance + (x.champion ? 1.5 : 0) + (x.runnerUp ? 0.5 : 0))); b = b === null ? v : Math.max(b, v); } run = []; };
        for (const x of s) { if (x.qualified && x.r.finish <= 3) run.push(x); else close(); }
        close();
        return b;
      });
      return card("Greatest Dynasty Ever", best ? best.v.toFixed(2) : null, best?.who, best ? "The strongest run of 2 or more straight seasons reaching the playoffs and finishing top three, by dominance and titles." : "No franchise has had a multi-year dynasty yet.");
    })();
    const bestSeason = (() => {
      let pick = null;
      for (const f of fs) for (const s of f.list) if (s.complete && (!pick || s.r.dominance > pick.s.r.dominance)) pick = { f, s };
      return pick ? card("Greatest Single Season Ever", `${pick.s.r.w} \u2013 ${pick.s.r.l}`, [pick.f.id], `Highest season dominance measured against its own league (${pick.s.r.dominance.toFixed(2)} standard deviations above average).`, `${pick.s.year} season`) : card("Greatest Single Season Ever", null, null, needs(1));
    })();
    const titles = top((f) => f.list.filter((s) => s.champion).length);
    const consecutive = top((f) => streak(f.list.filter((s) => s.final), (s) => s.champion));
    const divTitles = top((f) => f.list.filter((s) => s.divisionTitle).length);
    const winPct = top((f) => { const p = sum(f.list.map((s) => s.r.played)); return p >= CONFIG.minGames ? sum(f.list.map((s) => s.r.w + s.r.t / 2)) / p : null; });
    const wins = top((f) => sum(f.list.map((s) => s.r.w)));
    const poWins = top((f) => sum(f.list.map((s) => s.doneGames.filter((g) => g.pf > g.pa).length)));
    const poStreak = top((f) => (f.list.some((s) => s.final) ? streak(f.list.filter((s) => s.final), (s) => s.qualified) : null));
    const winStreak = top((f) => (f.list.some((s) => s.complete) ? streak(f.list.filter((s) => s.complete), (s) => s.winning) : null));
    const mvps = top((f) => sum(at.years.map((y) => { const n = h.awardCount(f.id, "MVP", y); return typeof n === "number" ? n : 0; })));
    // Scoring records: season points from finished seasons, and single games from every played game but consolation.
    const seasonPts = top((f) => { const d = f.list.filter((x) => x.complete); return d.length ? Math.max(...d.map((x) => x.r.pf)) : null; });
    const allPts = top((f) => sum(f.list.map((x) => x.r.pf)));
    const games = h.teams().flatMap((t) => at.years.flatMap((y) => (t.seasons[y] || [])
      .filter((g) => g.pf !== null && g.pa !== null && g.round !== "Consolation").map((g) => ({ id: t.id, y, g }))));
    const gameCard = (title, score, label) => {
      const best = games.reduce((b, x) => (score(x.g) > (b ? score(b.g) : -Infinity) ? x : b), null);
      if (!best) return card(title, null, null, "No game has been played yet.");
      const when = best.g.round ? ({ "Round 1": "Wild Card", "Round 2": "Conference Championship", Title: "Super Bowl" }[best.g.round] || best.g.round) : `Week ${best.g.week}`;
      return card(title, label(best.g), [best.id], `${when}, ${best.y}.`);
    };
    const highGame = gameCard("Highest Single-Game Score", (g) => g.pf, (g) => g.pf.toFixed(2));
    const blowout = gameCard("Biggest Blowout", (g) => g.pf - g.pa, (g) => `+${(g.pf - g.pa).toFixed(2)}`);
    const rival = !CONFIG.rivalries.length;
    const rivalNote = "No official rivalries have been named yet. The commissioner names them in CONFIG.rivalries (site/afg.js); they are never guessed.";
    const items = [dyn, bestSeason,
      card("Most Championships", titles && titles.v > 0 ? titles.v : null, titles?.who, titles && titles.v > 0 ? "" : "No title has been decided yet."),
      card("Most Consecutive Championships", consecutive && consecutive.v > 0 ? consecutive.v : null, consecutive?.who, consecutive && consecutive.v > 0 ? "" : "No title has been decided yet."),
      card("Best All-Time Winning Percentage", winPct ? pct3(winPct.v) : null, winPct?.who, `At least ${CONFIG.minGames} games.`),
      card("Most All-Time Wins", wins ? wins.v : null, wins?.who),
      card("Most Playoff Wins", poWins && poWins.v > 0 ? poWins.v : null, poWins?.who, poWins && poWins.v > 0 ? "" : "No playoff game has been finished yet."),
      card("Longest Playoff Streak", poStreak && poStreak.v > 0 ? `${poStreak.v} season${poStreak.v === 1 ? "" : "s"}` : null, poStreak?.who, "Seasons in a row in the playoffs."),
      card("Longest Winning-Season Streak", winStreak && winStreak.v > 0 ? `${winStreak.v} season${winStreak.v === 1 ? "" : "s"}` : null, winStreak?.who, "Winning seasons in a row."),
      stretch(3), stretch(5), stretch(10),
      card("Most MVP Awards", mvps && mvps.v > 0 ? mvps.v : null, mvps?.who, mvps && mvps.v > 0 ? "" : "No MVP has been awarded yet."),
      card("Greatest Rivalry", null, null, rival ? rivalNote : "Worked out from the named rivalries."),
      card("Biggest Historical Rivalry Victory", null, null, rival ? rivalNote : "Worked out from the named rivalries."),
      card("Most Points in a Season", seasonPts ? seasonPts.v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : null, seasonPts?.who, "Regular-season points in one finished season."),
      card("Most All-Time Points", allPts ? Math.round(allPts.v).toLocaleString("en-US") : null, allPts?.who, "Regular-season points over every season."),
      highGame, blowout,
      card("Most Division Titles", divTitles && divTitles.v > 0 ? divTitles.v : null, divTitles?.who, divTitles && divTitles.v > 0 ? "Seasons finishing first in the division." : "No division has been decided yet.")];
    if (!rival) {
      // Fill the two rivalry cards from the named pairs' actual games.
      let best = null, big = null;
      for (const [x, y] of CONFIG.rivalries) {
        const tx = byIdTeam(x); if (!tx) continue;
        let wx = 0, wy = 0;
        for (const yr of at.years) for (const g of tx.seasons[yr] || []) {
          if (g.opponent !== y || g.pf === null || g.round === "Consolation") continue;
          if (g.pf > g.pa) wx++; else if (g.pf < g.pa) wy++;
          const margin = Math.abs(g.pf - g.pa);
          if (!big || margin > big.margin) big = { margin, winner: g.pf > g.pa ? x : y, loser: g.pf > g.pa ? y : x, year: yr };
        }
        if (!best || wx + wy > best.n) best = { x, y, wx, wy, n: wx + wy };
      }
      items[13] = best && best.n ? card("Greatest Rivalry", `${best.wx}-${best.wy}`, [best.x, best.y], "The named rivalry with the most games played.") : card("Greatest Rivalry", null, null, "The named rivals have not met yet.");
      items[14] = big ? card("Biggest Historical Rivalry Victory", `${big.margin.toFixed(2)} points`, [big.winner], `Over ${esc(teamName(big.loser))}, ${big.year}.`) : card("Biggest Historical Rivalry Victory", null, null, "The named rivals have not met yet.");
    }
    atNow = at;
    return recordsLook(items);
  }

  // Records, laid out like the owner's picture: four record holders as photo cards, the all-time table, then streaks
  // and dynasties. items is the list made in records(), in its order.
  function recordsLook(items) {
    const [dyn, bestSeason, titles, consecutive, winPct, wins, poWins, poStreak, winStreak, three, five, ten, mvps, rivalry, rivalWin, seasonPts, allPts, highGame, blowout, divisionTitles] = items;
    const named = (who) => (!who ? "" : who.length > 3 ? `${who.length} franchises` : who.map((i) => esc(teamName(i))).join(", "));
    const ICON = {
      trophy: '<path d="M7 4h10v5a5 5 0 0 1-10 0ZM7 6H4c0 3 1.500 4.500 3.500 4.500M17 6h3c0 3-1.500 4.500-3.500 4.500M12 14v4M8 20h8"/>',
      crown: '<path d="M4 18 3 7l5 4 4-7 4 7 5-4-1 11ZM5 21h14"/>',
      bars: '<path d="M5 20v-6M10 20V9M15 20v-8M20 20V4M3 20h19"/>',
      star: '<path d="m12 3 2.700 5.800 6.300.700-4.700 4.300 1.300 6.200L12 16.900 6.400 20l1.300-6.200L3 9.500l6.300-.700Z"/>',
      people: '<circle cx="8" cy="8" r="3"/><circle cx="16.500" cy="8.500" r="2.500"/><path d="M2.500 19c.500-3.500 2.700-5.500 5.500-5.500s5 2 5.500 5.500M14 14c2.900-.400 6 1 7 5"/>',
      target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.200"/>',
      bolt: '<path d="M13 2 5 14h6l-1 8 8-12h-6Z"/>',
      calendar: '<rect x="3.500" y="5" width="17" height="15" rx="2"/><path d="M3.500 10h17M8 3v4M16 3v4M8 14h2M12 14h2M16 14h0M8 17h2M12 17h2"/>',
      medal: '<circle cx="12" cy="15" r="5"/><path d="M8.500 3h7l-2 7M8.500 3l2 7"/>',
      laurel: '<path d="M8 20c-4-2-5-7-3-13M16 20c4-2 5-7 3-13M4 10l3 1M4 14l3.500.5M6 18l3-1M20 10l-3 1M20 14l-3.500.5M18 18l-3-1"/>',
      trend: '<path d="m3 17 6-6 4 4 8-8M15 7h6v6"/>',
      flame: '<path d="M12 21c-4 0-6.500-2.700-6.500-6.200 0-3.300 2.300-5.300 3.500-8.300 1.200 1.600 1.400 3 1.200 4.300C11.700 9 13 6 12.500 3c3.800 2.500 6 6.700 6 10.800C18.500 18.300 16 21 12 21Z"/>',
      sum: '<path d="M18 4H6l7 8-7 8h12"/>',
      rocket: '<path d="M5 15c-1.500 1-2 3.500-2 6 2.500 0 5-.500 6-2M9 15l-3-3c1.500-4.500 5.500-9 13-9 0 7.500-4.500 11.500-9 13ZM14.500 9.500h0"/><circle cx="14.500" cy="9.500" r="1.500"/>',
      hammer: '<path d="m14 6 4 4M3 21l9-9M11 5l3-3 8 8-3 3ZM9 7l8 8"/>',
      swords: '<path d="M4 4l9 9M20 4l-9 9M6 16l-2 2 2 2 2-2M18 16l2 2-2 2-2-2M8 14l2 2M16 14l-2 2"/>',
    };
    const svg = (name) => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICON[name]}</svg>`;
    const lead = (r) => (r.who && r.who.length ? byIdTeam(r.who[0]) : null);
    const hero = (label, r, tone) => {
      const team = lead(r);
      const src = team ? h.coachPhoto?.(team.id) : "";
      const helm = team && window.HELMETS?.has?.(team.id) ? `<img class="rchelm" src="${esc(window.HELMETS.src(team.id))}" alt="">` : "";
      return `<div class="rccard ${tone}"><div class="rctext"><p class="rclabel">${label}</p>` +
        `<p class="rcvalue">${svg("laurel")}<b>${r.value === null ? "\u2013" : r.value}</b>${svg("laurel")}</p>` +
        `<p class="rcwho nohelm">${r.value === null ? esc(r.extra || "Not set yet") : named(r.who)}</p>${r.when ? `<p class="rcwhen">${esc(r.when)}</p>` : ""}${helm}</div>` +
        (team && duoPic(team.id, "rcphoto") || (src ? `<img class="rcphoto" src="${esc(src)}" alt="${esc(team.owner || team.name)}">` : "")) + "</div>";
    };
    const heroes = `<div class="rccards">${hero("Most<br>Championships", titles, "gold")}${hero("Highest<br>Win Percentage", winPct, "green")}` +
      `${hero("Most<br>All-Time Wins", wins, "green")}${hero("Greatest<br>Single Season", bestSeason, "green")}</div>`;
    const row = (icon, name, r, title) => `<tr title="${esc(r.extra || "")}"><td class="rcicon">${svg(icon)}</td><td>${name}</td>` +
      `<td class="nohelm">${r.value === null ? '<span class="rcnone">Not set yet</span>' : named(r.who)}</td><td class="num">${r.value === null ? "\u2013" : r.value}</td></tr>`;
    const table = `<section class="rcpanel"><h3>All-Time Records</h3><div class="scroll"><table class="rctable"><thead><tr><th></th><th>Record</th><th>Holder</th><th class="num">Mark</th></tr></thead><tbody>` +
      row("trophy", "Most Championships", titles) + row("crown", "Most All-Time Wins", wins) + row("bars", "Best All-Time Win %", winPct) +
      row("star", "Greatest Single Season", bestSeason) + row("people", "Most Playoff Wins", poWins) + row("target", "Most Consecutive Championships", consecutive) + row("crown", "Most Division Titles", divisionTitles) +
      row("bolt", "Longest Playoff Streak", poStreak) + row("calendar", "Longest Winning-Season Streak", winStreak) + (MVP ? row("medal", "Most MVP Awards", mvps) : "") +
      row("flame", "Most Points in a Season", seasonPts) + row("sum", "Most All-Time Points", allPts) +
      row("rocket", "Highest Single-Game Score", highGame) + row("hammer", "Biggest Blowout", blowout) +
      `</tbody></table></div></section>`;
    const streak = (icon, r, art) => `<li class="${art}">${svg(icon)}<div><b>${esc(r.title.replace(" Ever", ""))}</b>` +
      `<p class="nohelm">${r.value === null ? esc(r.extra || "Not set yet.") : `${r.value} \u00b7 ${named(r.who)}`}</p></div></li>`;
    const streaks = `<section class="rcpanel"><h3>Streaks &amp; Dynasties</h3><ul class="rcstreaks">` +
      streak("laurel", dyn, "peaks") + streak("trend", three, "trees") + streak("trend", five, "trees") + streak("calendar", ten, "trees") +
      streak("swords", rivalry, "peaks") + `</ul></section>`;
    return `<div class="rc"><div class="rchead"><h2>League Record Holders</h2><span>All-Time Leaderships</span></div>${heroes}` +
      `<div class="rcgrid">${table}${streaks}</div><p class="prnote">These update on their own as seasons finish. A record that needs more history than the league has says so instead of showing a guess. Point at a record to see how it is measured.</p></div>`;
  }

  /* ---------- ranking history ---------- */

  // Ranking History, laid out like the owner's picture: latest movement bar, the table of ranks by season, a trend
  // chart for the top three and key takeaways.
  function history(at) {
    const snaps = snapshots();
    const ids = at.order.map((r) => r.id);
    const now = snaps[snaps.length - 1], prev = snaps.length > 1 ? snaps[snaps.length - 2] : null;
    const past = snaps.slice(0, -1);
    const name = (id) => esc(teamName(id));
    const move = (id) => (prev ? prev.data[id].rank - now.data[id].rank : 0);
    const arrow = (d) => (d > 0 ? `<span class="rhup">▲ +${d}</span>` : d < 0 ? `<span class="rhdown">▼ −${-d}</span>` : '<span class="rhsame">—</span>');
    const deltas = ids.map((id) => ({ id, d: move(id) }));
    const up = [...deltas].sort((a, b) => b.d - a.d)[0], down = [...deltas].sort((a, b) => a.d - b.d)[0];
    const LOGO = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20v-6h4v6ZM10 20V9h4v11ZM16 20V4h4v16ZM3 21h18"/></svg>';
    const bar = `<div class="rhbar">${LOGO}<b>Latest Movement</b>` +
      `<span class="nohelm">${up && up.d > 0 ? `<i class="rhup">▲</i> Biggest Climb: ${name(up.id)} (+${up.d})` : "No team has climbed yet"}</span>` +
      `<span class="nohelm">${down && down.d < 0 ? `<i class="rhdown">▼</i> Biggest Fall: ${name(down.id)} (−${-down.d})` : "No team has fallen yet"}</span></div>`;

    const helm = (id) => (window.HELMETS?.has?.(id) ? `<img class="rhhelm" src="${esc(window.HELMETS.src(id))}" alt="">` : "");
    const head = past.map((x) => `<th class="num">${esc(x.label)}</th>`).join("");
    const rows = [...ids].sort((a, b) => now.data[a].rank - now.data[b].rank).map((id) => {
      const r = now.data[id].rank;
      const top5 = snaps.filter((x) => x.data[id].rank <= 5).length;
      return `<tr class="${r <= 3 ? `rhtop rh${r}` : ""}"><td class="rhrank">${r}</td>` +
        `<td><button type="button" class="rhteam nohelm" data-afg="open:${id}">${helm(id)}<span>${name(id)}</span></button></td>` +
        past.map((x) => `<td class="num">${x.data[id].rank}</td>`).join("") +
        `<td class="num rhnow">${r}</td><td class="num">${prev ? arrow(move(id)) : "—"}</td><td class="num">${top5}</td></tr>`;
    }).join("");
    const table = `<section class="rhpanel rhtablepanel"><div class="scroll"><table class="rhtable"><thead><tr><th>#</th><th>Franchise</th>${head}` +
      `<th class="num">Now</th><th class="num">Change</th><th class="num">Top 5</th></tr></thead><tbody>${rows}</tbody></table></div></section>`;

    // Trend chart: rank (1 at the top) after each finished season and now, for the current top three.
    const lead = [...ids].sort((a, b) => now.data[a].rank - now.data[b].rank).slice(0, 3);
    const COLORS = ["#e3b24f", "#e8e4dc", "#5fae5f"];
    const W = 520, H = 250, L = 52, R = 34, T = 14, B = 34, n = ids.length;
    const xs = (i) => (snaps.length === 1 ? (L + W - R) / 2 : L + (i * (W - L - R)) / (snaps.length - 1));
    const ys = (rank) => T + ((rank - 1) * (H - T - B)) / Math.max(1, n - 1);
    const ticks = [1, 4, 8, 12, 16].filter((t) => t <= n);
    const grid = ticks.map((t) => `<line x1="${L}" x2="${W - R}" y1="${ys(t)}" y2="${ys(t)}"/><text x="${L - 10}" y="${ys(t) + 4}" text-anchor="end">${t}</text>`).join("") +
      snaps.map((x, i) => `<text x="${xs(i)}" y="${H - 10}" text-anchor="middle">${x.year ?? "Now"}</text>`).join("");
    const lines = lead.map((id, k) => {
      const pts = snaps.map((x, i) => [xs(i), ys(x.data[id].rank)]);
      return `<polyline points="${pts.map((p) => p.join(",")).join(" ")}" stroke="${COLORS[k]}"/>` +
        pts.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="5" fill="${COLORS[k]}"/>`).join("");
    }).join("");
    const legend = lead.map((id, k) => `<span class="nohelm"><i style="background:${COLORS[k]}"></i>${name(id)}</span>`).join("");
    const chart = `<section class="rhpanel"><h3>Ranking Trends</h3><svg class="rhchart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Rank after each season for the top three franchises">` +
      `<g class="rhgrid">${grid}</g><g class="rhlines">${lines}</g></svg><p class="rhlegend">${legend}</p></section>`;

    // Key takeaways in words.
    const topNow = lead[0], topBefore = prev ? [...ids].sort((a, b) => prev.data[a].rank - prev.data[b].rank)[0] : null;
    const notes = [];
    if (prev && topNow !== topBefore) {
      notes.push(`<b>${name(topNow)}</b> takes over the #1 ranking, moving up from #${prev.data[topNow].rank} ${esc(prev.label.toLowerCase())}.`);
      notes.push(`<b>${name(topBefore)}</b> drops to #${now.data[topBefore].rank} after holding the top spot ${prev.year ? `in ${prev.year}` : esc(prev.label.toLowerCase())}.`);
    } else notes.push(`<b>${name(topNow)}</b> holds the #1 ranking${prev ? `, as it did ${esc(prev.label.toLowerCase())}` : ""}.`);
    if (up && up.d > 0) notes.push(`<b>${name(up.id)}</b> makes the largest jump, climbing ${up.d} spot${up.d === 1 ? "" : "s"} to #${now.data[up.id].rank}.`);
    if (down && down.d < 0) notes.push(`<b>${name(down.id)}</b> falls ${-down.d} spot${down.d === -1 ? "" : "s"} to #${now.data[down.id].rank}.`);
    if (!prev) notes.push("Movement shows once a season has finished.");
    const CLIP = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 3h6v3H9ZM8 10h1M11 10h5M8 14h1M11 14h5M8 18h1M11 18h5"/></svg>';
    const takeaways = `<section class="rhpanel"><h3 class="rhtake">${CLIP}Key Takeaways</h3><ul class="rhnotes nohelm">${notes.map((x) => `<li>${x}</li>`).join("")}</ul></section>`;

    return `<div class="rh"><div class="cmphead"><div><h2>Ranking History</h2><p>How each franchise has moved in the league rankings over time.</p></div></div>` +
      `${bar}<div class="rhgridwrap">${table}<div class="rhside">${chart}${takeaways}</div></div>` +
      `<p class="prnote">Each past ranking is the same formula run on the results as they stood when that season ended, so it never changes. Change compares now with ${prev ? esc(prev.label.toLowerCase()) : "the last finished season"}. Top 5 counts how many of these rankings put the team in the top 5.</p></div>`;
  }

  /* ---------- the page ---------- */

  function page(tableHtml) {
    const teams = h.teams();
    const latest = Math.max(...teams.flatMap((t) => Object.keys(t.seasons).map(Number)));
    const at = compute(latest);
    let body;
    if (open) body = profile(open, at);
    else if (view === "compare") body = compare(at);
    else if (view === "records") body = records(at);
    else if (view === "history") body = history(at);
    else if (view === "table") body = tableHtml();
    else body = powerRankings(at);
    // The heading: the league's name, the title and the week the ranking is as of.
    const year = latest;
    const week = Math.max(0, ...teams.flatMap((t) => (t.seasons[year] || []).filter((g) => g.pf !== null).map((g) => g.week)));
    if (open) return `<header class="prtopbar pfbar"><p class="prkick"><img src="art/laurel.svg" alt="">MPFFL<img class="flip" src="art/laurel.svg" alt=""></p>` +
      `<p class="pfkick">Franchise Profile</p></header><div class="afgbody"><div class="afg pf">${body}</div></div>`;
    const title = view === "rankings" ? "Legacy Rankings" : view === "records" ? "League Records" : "League Stats";
    const line = !open && view === "records" ? "All-Time Records &amp; Historic Achievements" : week ? `Week ${week}, ${year}` : year;
    return `<header class="prtopbar"><p class="prkick"><img src="art/laurel.svg" alt="">MPFFL</p><h1>${title}</h1>` +
      `<p class="prweek${!open && view === "records" ? " long" : ""}"><span>${line}</span></p></header>` +
      `<div class="afgbody">${tabs()}<div class="afg">${body}</div></div>`;
  }

  // Shuts the list of franchises on the Compare page.
  function closeTeams() {
    document.querySelectorAll(".cmpmenu").forEach((menu) => { menu.hidden = true; });
    document.querySelectorAll(".cmpwho").forEach((button) => button.setAttribute("aria-expanded", "false"));
  }

  window.AFG = {
    page, compute, config: CONFIG,
    // Each franchise's place as of now, as { id: place }, for the league table.
    ranking() {
      const latest = Math.max(...h.teams().flatMap((t) => Object.keys(t.seasons).map(Number)));
      return Object.fromEntries(compute(latest).order.map((r) => [r.id, r.rank]));
    },
    attach(helpers) {
      h = helpers;
      const root = document.getElementById("page");
      document.addEventListener("click", (event) => { if (!event.target.closest?.(".cmpteam")) closeTeams(); });
      document.addEventListener("keydown", (event) => { if (event.key === "Escape") closeTeams(); });
      root.addEventListener("click", (event) => {
        const button = event.target.closest("button[data-afg]");
        if (!button) return;
        const [what, value, team] = button.dataset.afg.split(":");
        if (what === "who") {
          const menu = button.nextElementSibling;
          const show = menu.hidden;
          closeTeams();
          menu.hidden = !show;
          button.setAttribute("aria-expanded", String(show));
          return;
        }
        if (what === "pick") {
          const mine = value === "a" ? 0 : 1;
          if (pair[1 - mine] === team) pair[1 - mine] = pair[mine]; // picking the other side's team trades places
          pair[mine] = team;
          h.redraw();
          document.querySelector(`.cmpteam.${value} .cmpwho`)?.focus({ preventScroll: true });
          return;
        }
        if (what === "view") { view = value; open = ""; } else if (what === "open") { open = value; ptab = "overview"; awardYear = ""; recKind = "all"; } else if (what === "back") open = "";
        else if (what === "ptab") ptab = value;
        else if (what === "rec") { recKind = value; h.redraw(); return; }
        else if (what === "method") showMethod = !showMethod;
        else if (what === "meetings") { showAllMeetings = !showAllMeetings; h.redraw(); return; }
        h.redraw();
        window.scrollTo({ top: 0 });
      });
      root.addEventListener("change", (event) => {
        if (event.target.id === "afg-ay") awardYear = event.target.value;
        else return;
        h.redraw();
        document.getElementById(event.target.id)?.focus({ preventScroll: true });
      });
    },
  };
})();
