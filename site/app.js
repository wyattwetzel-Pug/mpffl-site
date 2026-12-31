(function () {
  "use strict";

  const L = window.LEAGUE;
  const CURRENT_SEASON = L.season; // the season being played; the Playoffs page can look back at others
  const E = window.ENGINE;
  // Set only when these pages are showing a league someone added (league.html); MPFFL never has it. See site/leagues/world.js.
  const G = window.GUEST || null;
  const SPOTS = G ? G.playoffTeams : 7; // playoff teams
  const BYES = G ? G.byes : 1; // of those, the ones that sit out the first round
  const WILD = Math.max(0, SPOTS - L.divisions.length); // places for teams that did not win a division
  const seasons = [L.season, L.season - 1];
  const page = document.getElementById("page");
  const movesHost = document.getElementById("moves-page");
  const auctionHost = document.getElementById("auction-page");
  let shownSeason = L.season;
  let records = window.MOVES || { revision: 0, moves: [] };
  // "owner" keeps a team's real name; "name" is whichever the page being drawn shows (nameTeams).
  for (const t of L.teams) t.owner = G?.owners[t.id] || t.name;
  let built = E.build(L, records.moves);
  let teams = built.state.teams; // team data with recorded moves applied
  let editable = false; // true when "Start MPFFL" is running and can save
  // True in the copy published on the web (tools/publish.py sets it): visitors can look, and nothing is saved.
  const ONLINE = Boolean(window.MPFFL_ONLINE);
  const allTeams = () => L.teams.map((t) => teams[t.id]);

  // There are no logins yet, so "My Team" is a choice remembered in this browser.
  const DEFAULT_TEAM = G ? G.team || L.teams[0].id : "wyatt";
  const MY_TEAM_KEY = G ? `league-site.${G.id}.myTeam` : "mpffl.myTeam";
  let myTeam = DEFAULT_TEAM;
  // Only this team may choose its toppers and holdovers. Online it is the team the signed-in account was
  // given (none when signed out). On this computer it is the "Your team" choice, which anyone here can change.
  const signedIn = () => (ONLINE ? window.ACCOUNT.team() : myTeam);
  // Whose choices this person may make: their own team's, or any team's with the online Admin switch on.
  const canManage = (teamId) => teamId === signedIn() || (ONLINE && window.ACCOUNT.isAdmin());
  // The website's admin. Online it is the commissioner's account.
  const ADMIN = "wyatt";
  const isAdmin = () => (ONLINE ? window.ACCOUNT.isAdmin() : signedIn() === ADMIN);
  try {
    const saved = localStorage.getItem(MY_TEAM_KEY);
    if (saved && Object.hasOwn(teams, saved)) myTeam = saved;
  } catch { /* storage is blocked, so use the default */ }

  const esc = (v) => String(v).replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const money = (n) => (n < 0 ? "-$" : "$") + Math.abs(n);
  // The same amount for a column of figures: a fixed width, so the dollar signs sit in a straight line.
  // "long" is for a column whose figures reach four digits.
  const amount = (n, long) => `<span class="usd${long ? " long" : ""}">${n < 0 ? "<i>-</i>" : ""}$${Math.abs(n)}</span>`;
  const link = (id) => `<a href="#teams/${id}">${esc(teams[id].name)}</a>`;
  const tone = (division) => `style="--tone: ${G ? G.tones[division] : `var(--${esc(division)})`}"`;

  // A photo of a team's owner: the coach photo from League > Coaches (the first coach of a team with two) once it has
  // come in, otherwise the older team photo.
  const ownerPhoto = (team) => (COACHES[team.id] ? COACHES[team.id][0][1] : COACHED.includes(team.id) && team.photoFull ? team.photoFull : team.photo || "");
  // The owner's photo in a small circle; the team's initial shows until a photo is added.
  const avatar = (team) => `<span class="face team-face" aria-hidden="true">${esc([...team.name][0])}` +
    (ownerPhoto(team) ? `<img src="${esc(ownerPhoto(team))}" alt="" onerror="this.remove()">` : "") + "</span>";

  function table(headings, rows) {
    const head = headings.map(([text, numeric, extra]) =>
      `<th class="${numeric ? "num" : ""}${extra ? " extra" : ""}">${text}</th>`).join("");
    return `<div class="scroll"><table><thead><tr>${head}</tr></thead><tbody>${rows.join("")}</tbody></table></div>`;
  }

  /* Regular season record from the weekly scores. */
  function record(team, season) {
    const r = { w: 0, l: 0, t: 0, pf: 0, pa: 0, beat: {} };
    for (const g of team.seasons[season]) {
      if (g.round || g.week > L.regularWeeks || g.pf === null) continue;
      r.pf += g.pf;
      r.pa += g.pa;
      if (g.pf > g.pa) {
        r.w++;
        r.beat[g.opponent] = (r.beat[g.opponent] || 0) + 1;
      } else if (g.pf < g.pa) r.l++;
      else r.t++;
    }
    r.pct = (r.w + r.t / 2) / Math.max(1, r.w + r.l + r.t);
    return r;
  }

  const recordText = (r) => `${r.w}-${r.l}${r.t ? "-" + r.t : ""}`;

  // Regular season record against the other teams in the same division.
  function divisionRecord(team, season) {
    const games = team.seasons[season].filter((g) => teams[g.opponent]?.division === team.division);
    return record({ seasons: { [season]: games } }, season);
  }

  /* Tie-breakers after the record. 2026: head-to-head, then points scored. Every other season (2027 on, and 2025)
     puts the record within the division between the two. */
  const divisionBreaksTies = (season) => !G && (Number(season) || L.season) !== 2026; // a copy of this season has a word for a name
  const tieRule = (season) => (G?.pointsBreakTies ? "points scored" : `head-to-head, then ${divisionBreaksTies(season) ? "division record, then " : ""}points scored ` +
    "(with three or more tied, head-to-head counts only if one team beat, or lost to, all the others)");

  /* Orders teams with the same record. Head-to-head settles it for a team that beat all the others, or lost to all
     of them; otherwise the next tie-breaker picks the first team. Whoever is left starts again at head-to-head. */
  function breakTie(rows, season) {
    if (rows.length < 2) return rows;
    if (G?.pointsBreakTies) return rows.sort((a, b) => b.r.pf - a.r.pf);
    const net = (a, b) => (a.r.beat[b.team.id] || 0) - (b.r.beat[a.team.id] || 0);
    const without = (row) => breakTie(rows.filter((o) => o !== row), season);
    const swept = (sign) => rows.find((row) => rows.every((o) => o === row || sign * net(row, o) > 0));
    const best = swept(1);
    if (best) return [best, ...without(best)];
    const worst = swept(-1);
    if (worst) return [...without(worst), worst];
    if (divisionBreaksTies(season)) {
      const top = Math.max(...rows.map((row) => row.divisional));
      const leaders = rows.filter((row) => row.divisional === top);
      if (leaders.length < rows.length) {
        const first = breakTie(leaders, season)[0];
        return [first, ...without(first)];
      }
    }
    const first = rows.reduce((a, b) => (b.r.pf > a.r.pf ? b : a));
    return [first, ...without(first)];
  }

  /* The teams in the list, best first. Only teams of the list are compared in a tie. */
  function standings(list, season) {
    const rows = list.map((team) => ({ team, r: record(team, season),
      divisional: divisionBreaksTies(season) ? divisionRecord(team, season).pct : 0 }));
    rows.sort((a, b) => b.r.pct - a.r.pct);
    return [...new Set(rows.map((row) => row.r.pct))].flatMap((pct) => breakTie(rows.filter((row) => row.r.pct === pct), season));
  }

  const lastWeek = (season) => Math.max(0, ...allTeams().flatMap((t) =>
    t.seasons[season].filter((g) => g.pf !== null && !g.round).map((g) => g.week)));

  // Declared holdovers are money spent in the season being auctioned.
  const holdovers = (teamId) => window.AUCTION.holdovers(teamId);
  /* What a team is paying players in a season: its contracts, the contracts signed at the coming auction and its
     other holdovers. Cut charges are separate, so a player cut and then won back is paid for twice. */
  function onBooks(team, year) {
    const next = L.season + 1;
    const signed = year >= next ? window.AUCTION.signings(team.id).filter((s) => s.through >= year) : [];
    const gone = year >= next ? window.AUCTION.replaced() : new Set();
    const players = team.players.filter((p) => p.through >= year && !gone.has(window.AUCTION_ENGINE.keyOf(p)))
      .map((p) => (p.pay ? { ...p, salary: p.pay[year] } : p)); // an added league can have raises, or count part of a salary
    const held = year === next ? holdovers(team.id).filter((k) => !signed.some((s) => s.key === k.key)) : [];
    return { players, signed, held };
  }
  function committed(team, year) {
    const { players, signed, held } = onBooks(team, year);
    const sum = (list, field) => list.reduce((total, item) => total + item[field], 0);
    return sum(players, "salary") + sum(signed, "salary") + sum(held, "price") +
      team.dead.reduce((total, d) => total + (d.charges[year] || 0), 0);
  }
  const capFor = (team, year) => E.capFor(built.state, team, year);

  const regularDone = (season) => allTeams()
    .every((t) => { const r = record(t, season); return r.w + r.l + r.t >= L.regularWeeks; });
  /* The playoff teams: the 4 division winners, then the 3 best of the rest. Each tie is broken among the teams
     going for the same thing: a division title among that division, then seeds among winners or among the others. */
  function playoffSeeds(season) {
    /* 2026 only follows ESPN (from 2027 the league's own rules decide): once the regular season is over (in the real results, and in the copy asked about), the seeds
       are the ones ESPN gives, with its own tie-breakers. */
    // (A copy of the season, such as "asof" or "sim", is named by a word; a number is a real season and must be this one.)
    if (espn && (G || L.season === 2026) && espn.season === L.season && (typeof season === "string" || season === L.season) && regularDone(season) && regularDone(L.season)) {
      const given = allTeams().filter((t) => espn.teams[t.id]?.seed > 0).sort((a, b) => espn.teams[a.id].seed - espn.teams[b.id].seed)
        .slice(0, SPOTS);
      if (given.length === SPOTS && given.every((t, i) => espn.teams[t.id].seed === i + 1)) return given;
    }
    const order = (list) => standings(list, season).map((row) => row.team);
    const winners = order(L.divisions.map((d) => order(allTeams().filter((t) => t.division === d))[0]));
    if (winners.length > SPOTS) return winners.slice(0, SPOTS);
    return [...winners, ...order(allTeams().filter((t) => !winners.includes(t))).slice(0, WILD)];
  }

  /* Each team's letter: "*" clinched its division and the bye, "Z" clinched its division, "Y" clinched a playoff
     place (a wild card, as things stand), "E" eliminated, or none. Something is clinched only when no result of the
     games left could take it away, with a tied record counted against the team; a team is eliminated only when no
     result could get it in, with a tie counted for it. Once the regular season is over the standings settle it all.
     rows: every team with its record, best first; seeds: the playoff teams, first seed first. */
  function clinchLetters(rows, season, done, seeds) {
    if (done) {
      return Object.fromEntries(rows.map(({ team }) => [team.id, !seeds.includes(team) ? "E" : seeds.indexOf(team) < BYES ? "*"
        : seeds.indexOf(team) < L.divisions.length ? "Z" : "Y"]));
    }
    const wins = (r) => r.w + r.t / 2;
    const left = (r) => Math.max(0, L.regularWeeks - r.w - r.l - r.t);
    const games = rows.flatMap(({ team }) => team.seasons[season]
      .filter((g) => !g.round && g.week <= L.regularWeeks && g.pf === null && team.id < g.opponent)
      .map((g) => [team.id, g.opponent]));
    // Three places go to teams that did not win a division: in each division one of those ahead is its winner.
    const placesTaken = (ahead) => L.divisions
      .reduce((sum, d) => sum + Math.max(0, ahead.filter((o) => o.team.division === d).length - 1), 0);

    /* Whether any result of the games that matter passes the test. "decide" names the winner of a game whose
       result is plain, or nothing for one that must be tried both ways. Null if there are too many to try. */
    function some(decide, test) {
      const total = new Map(rows.map((o) => [o.team.id, wins(o.r)]));
      const open = [];
      for (const [a, b] of games) {
        const winner = decide(a, b);
        if (winner) total.set(winner, total.get(winner) + 1);
        else open.push([a, b]);
      }
      if (open.length > 16) return null;
      for (let result = 0; result < 2 ** open.length; result++) {
        const final = new Map(total);
        open.forEach((game, i) => { const winner = game[(result >> i) & 1]; final.set(winner, final.get(winner) + 1); });
        if (test(final)) return true;
      }
      return false;
    }

    // Could the team still be left out, even counting every tie against it? It loses out in the worst case.
    function couldMiss(row) {
      const me = row.team.id;
      const floor = wins(row.r);
      const catching = rows.filter((o) => o !== row && wins(o.r) + left(o.r) >= floor);
      const could = new Set(catching.map((o) => o.team.id));
      return some((a, b) => (a === me ? b : b === me ? a : could.has(a) && could.has(b) ? "" : could.has(a) ? a : b), (final) => {
        const ahead = catching.filter((o) => final.get(o.team.id) >= floor);
        return ahead.some((o) => o.team.division === row.team.division) && placesTaken(ahead) >= WILD;
      }) !== false;
    }
    // Could the team still get in, counting every tie for it? It wins out in the best case.
    function couldMakeIt(row) {
      const me = row.team.id;
      const ceiling = wins(row.r) + left(row.r);
      const passing = rows.filter((o) => o !== row && wins(o.r) + left(o.r) > ceiling);
      const could = new Set(passing.map((o) => o.team.id));
      const already = new Set(passing.filter((o) => wins(o.r) > ceiling).map((o) => o.team.id));
      // A win does no harm to a team already past it, or to one that can never get past.
      const decide = (a, b) => (a === me || b === me ? me : already.has(a) ? a : already.has(b) ? b
        : !could.has(a) ? a : !could.has(b) ? b : "");
      return some(decide, (final) => {
        const ahead = passing.filter((o) => final.get(o.team.id) > ceiling);
        return !ahead.some((o) => o.team.division === row.team.division) || placesTaken(ahead) < WILD;
      }) !== false;
    }
    // Nobody in the list can even tie the team.
    const clear = (row, others) => others.every((o) => o === row || wins(o.r) + left(o.r) < wins(row.r));

    return Object.fromEntries(rows.map((row) => [row.team.id, !couldMakeIt(row) ? "E" : BYES && clear(row, rows) ? "*"
      : clear(row, rows.filter((o) => o.team.division === row.team.division)) ? "Z" : !couldMiss(row) ? "Y" : ""]));
  }

  // The letters for a season, kept until a result changes.
  let lettered = { key: "", letters: {} };
  function seasonLetters(season) {
    const rows = standings(allTeams(), season);
    const key = JSON.stringify([season, rows.map(({ team, r }) => [team.id, r.w, r.l, r.t, r.pf])]);
    if (key !== lettered.key) {
      lettered = { key, letters: clinchLetters(rows, season, regularDone(season), playoffSeeds(season)) };
    }
    return lettered.letters;
  }
  const LETTERS = { "*": "Clinched division and bye", Z: "Clinched division", Y: "Clinched wild card", E: "Eliminated" };

  // The Playoff Picture: the seven seeds, then everyone else as still in the hunt or eliminated.
  function playoffPicture(season) {
    const all = standings(allTeams(), season);
    const seeds = playoffSeeds(season);
    const letters = seasonLetters(season);
    const entry = (row, seed) => ({ id: row.team.id, name: row.team.name, w: row.r.w, l: row.r.l, t: row.r.t, seed });
    const inside = seeds.map((team, i) => ({
      ...entry(all.find((row) => row.team === team), i + 1), clinched: ["*", "Z", "Y"].includes(letters[team.id]),
    }));
    const last = inside[inside.length - 1]; // the final place, which games back are counted from
    const chasing = standings(allTeams().filter((t) => !seeds.includes(t)), season).map((row) => ({ row, out: letters[row.team.id] === "E" }))
      .sort((a, b) => a.out - b.out)
      .map(({ row, out }, i) => ({ ...entry(row, inside.length + i + 1), out, gb: Math.max(0, (last.w - row.r.w + row.r.l - last.l) / 2) }));
    return {
      season, week: lastWeek(season) + 1, final: regularDone(season), byes: BYES, seeds: inside,
      hunt: chasing.filter((t) => !t.out), out: chasing.filter((t) => t.out),
    };
  }

  /* ---------- the Playoffs page in the left bar (bracket.js) ---------- */

  const PLAYOFF_WEEKS = G ? G.roundWeeks.length : 3;
  const lastPlayoffWeek = () => L.regularWeeks + PLAYOFF_WEEKS;
  // The three rounds shown are 1 wild card, 2 conference championship and 3 Super Bowl. A league with only two rounds starts at 2.
  const ROUND_ONE = 4 - Math.min(3, PLAYOFF_WEEKS);
  const weekOf = (round) => L.regularWeeks + PLAYOFF_WEEKS - 3 + round;
  // The wild card games by seed, in the order drawn: 4 v 5, 3 v 6, 2 v 7 in MPFFL.
  const PAIRS = Array.from({ length: Math.max(0, Math.floor((SPOTS - BYES) / 2)) }, (_, i) => i).reverse().map((i) => [BYES + 1 + i, SPOTS - i]);
  /* An added league's two semifinals. The games really on its schedule come first; before that, its bracket stays as drawn
     (1 plays the winner of 4 and 5) with the places still open left empty. */
  function guestSemis(final, seeds, byId, winners, game) {
    const team = (t) => t && teams[t.id];
    const found = [];
    for (const t of final ? allTeams() : []) {
      const g = t.seasons[L.season].find((x) => x.round === "Round 2");
      if (g && t.id < g.opponent) found.push([t, teams[g.opponent]]);
    }
    const place = (t) => seeds.findIndex((s) => s.id === t.id);
    const show = (t) => (byId ? byId[t.id] : t);
    if (found.length === 2) {
      return found.map((pair) => pair.sort((a, b) => place(a) - place(b))).sort((a, b) => place(a[0]) - place(b[0])).map(([a, b]) => game(2, show(a), show(b)));
    }
    const won = (seed) => { // whoever stands in for a seed after the first round
      if (seed <= BYES || !PAIRS.length) return seeds[seed - 1];
      return winners[PAIRS.findIndex((pair) => pair.includes(seed))];
    };
    return [[1, 4], [2, 3]].map((pair) => pair.map((s) => team(won(s)))).map(([a, b]) => game(2, a && show(a), b && show(b)));
  }

  // The week being played or coming up; one past the championship once that has its score.
  const nextWeek = () => Math.min(lastPlayoffWeek() + 1,
    Math.max(0, ...allTeams().flatMap((t) => t.seasons[L.season].filter((g) => g.pf !== null).map((g) => g.week))) + 1);

  // Runs "work" on this season as it stood going into a week: a copy in which later games have no scores.
  function asOf(week, work) {
    const key = "asof";
    for (const t of allTeams()) t.seasons[key] = t.seasons[L.season].map((g) => (g.week < week ? { ...g } : { ...g, pf: null, pa: null }));
    try { return work(key); } finally { for (const t of allTeams()) delete t.seasons[key]; }
  }

  const SIMULATIONS = 4000;
  let lastOdds = { key: "", rows: [] };

  /* Each team's chances, found by playing the games left many times over. A team's score in a game is drawn
     around its average so far (pulled toward the league's while there are few games). The week being played
     uses ESPN's chance of winning. The same results always give the same numbers. */
  function playoffOdds(week, letters) {
    const live = week === nextWeek() && espn && espn.season === L.season && espn.week === week ? espn.matchups : [];
    const chance = {};
    for (const m of live) for (const s of m.sides) if (!m.decided && typeof s.win === "number") chance[s.team] = s.win;
    const played = allTeams().map((t) => t.seasons[L.season].filter((g) => g.week < week && g.pf !== null));
    const key = JSON.stringify([week, played.map((games) => games.map((g) => g.pf)), chance]);
    if (lastOdds.key === key) return lastOdds.rows;

    const all = played.flat().map((g) => g.pf);
    const mean = all.length ? all.reduce((a, b) => a + b, 0) / all.length : 115;
    const spread = Math.max(18, Math.sqrt(all.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(1, all.length)) || 0);
    const strength = Object.fromEntries(allTeams().map((t, i) =>
      [t.id, (played[i].reduce((a, g) => a + g.pf, 0) + 3 * mean) / (played[i].length + 3)]));

    let seed = 2026;
    const random = () => {
      seed = (seed + 0x6D2B79F5) | 0;
      let x = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
      return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
    };
    const score = (id) => strength[id] + spread * Math.sqrt(-2 * Math.log(random() || 1e-9)) * Math.cos(2 * Math.PI * random());

    const sim = "sim";
    for (const t of allTeams()) {
      t.seasons[sim] = t.seasons[L.season].filter((g) => !g.round && g.week <= L.regularWeeks)
        .map((g) => (g.week < week ? { ...g } : { ...g, pf: null, pa: null }));
    }
    const open = [];
    for (const t of allTeams()) {
      for (const g of t.seasons[sim]) {
        if (g.week >= week && t.id < g.opponent) open.push([g, teams[g.opponent].seasons[sim].find((x) => x.week === g.week), t.id, g.opponent]);
      }
    }
    const counts = Object.fromEntries(allTeams().map((t) => [t.id, { playoffs: 0, division: 0, bye: 0, title: 0 }]));
    // A playoff game already played keeps its result.
    const winner = (a, b) => {
      const real = a.seasons[L.season].find((g) => g.round && g.round !== "Consolation" && g.opponent === b.id && g.week < week && g.pf !== null);
      if (real) return real.pf >= real.pa ? a : b;
      return score(a.id) >= score(b.id) ? a : b;
    };
    try {
      for (let run = 0; run < SIMULATIONS; run++) {
        for (const [mine, theirs, a, b] of open) {
          let [x, y] = [score(a), score(b)];
          if (mine.week === week && a in chance) {
            const wins = random() < chance[a];
            if (wins !== x > y) [x, y] = [y, x];
          }
          mine.pf = theirs.pa = x;
          mine.pa = theirs.pf = y;
        }
        const seeds = playoffSeeds(sim);
        seeds.forEach((t, i) => { counts[t.id].playoffs++; if (i < L.divisions.length) counts[t.id].division++; });
        for (const t of seeds.slice(0, BYES)) counts[t.id].bye++;
        // Reseeded each round: the best seed left always plays the worst.
        const rank = (list) => list.sort((a, b) => seeds.indexOf(a) - seeds.indexOf(b));
        let left = [...seeds];
        for (let rest = BYES; left.length > 1; rest = 0) {
          const next = left.slice(0, rest);
          for (let i = rest, j = left.length - 1; i < j; i++, j--) next.push(winner(left[i], left[j]));
          left = rank(next);
        }
        if (left[0]) counts[left[0].id].title++;
      }
    } finally {
      for (const t of allTeams()) delete t.seasons[sim];
    }
    const rows = asOf(week, (season) => standings(allTeams(), season).map(({ team, r }) => {
      const share = Object.fromEntries(Object.entries(counts[team.id]).map(([name, n]) => [name, n / SIMULATIONS]));
      // What is certain is shown as certain.
      if (letters[team.id] === "E") Object.assign(share, { playoffs: 0, division: 0, bye: 0, title: 0 });
      if (["*", "Z", "Y"].includes(letters[team.id])) share.playoffs = 1;
      if (["*", "Z"].includes(letters[team.id])) share.division = 1;
      if (letters[team.id] === "*") share.bye = 1;
      return { id: team.id, name: team.name, w: r.w, l: r.l, t: r.t, ...share };
    })).sort((a, b) => b.playoffs - a.playoffs || b.title - a.title);
    lastOdds = { key, rows };
    return rows;
  }

  const STATUS = { "*": "Clinched bye", Z: "Clinched division", Y: "Clinched spot", E: "Eliminated" };


  /* A finished season, read from the games played: who made the playoffs, who had a bye and every game of each round.
     (A season before this one can have a different number of teams and byes, and a game is kept on one side only.) */
  function pastPlayoffs(season) {
    const rank = standings(allTeams(), season).map((row) => row.team);
    const rounds = ["Round 1", "Round 2", "Title"].map((name) => {
      const found = new Map();
      for (const t of allTeams()) {
        for (const g of t.seasons[season]) {
          if (g.round !== name || g.pf === null) continue;
          const key = [t.id, g.opponent].sort().join("|");
          if (!found.has(key)) found.set(key, { a: t, b: teams[g.opponent], pf: g.pf, pa: g.pa });
        }
      }
      return [...found.values()];
    });
    const inRound = (n) => new Set(rounds[n].flatMap((g) => [g.a, g.b]));
    const first = inRound(0);
    const order = (list) => list.sort((x, y) => rank.indexOf(x) - rank.indexOf(y));
    const byes = order([...inRound(1)].filter((t) => !first.has(t)));
    return { rank, rounds, byes, seeds: [...byes, ...order([...first])] };
  }
  const hasPlayoffs = (year) => allTeams().some((t) => t.seasons[year]?.some((g) => g.round === "Title" && g.pf !== null));
  // The seasons the Playoffs page can show, newest first.
  const playoffYears = () => Object.keys(L.teams[0].seasons).map(Number).filter((y) => y === CURRENT_SEASON || hasPlayoffs(y)).sort((a, b) => b - a);
  // Runs "work" with another season as the one on show.
  function inSeason(year, work) {
    const was = L.season;
    L.season = year;
    try { return work(); } finally { L.season = was; }
  }
  // One game of a finished playoff, the better seed first.
  function pastGame(pp, g) {
    const swap = pp.seeds.indexOf(g.a) > pp.seeds.indexOf(g.b);
    return { teams: swap ? [g.b, g.a] : [g.a, g.b], scores: swap ? [g.pa, g.pf] : [g.pf, g.pa] };
  }

  function pastBracketData(season) {
    const pp = pastPlayoffs(season);
    const rows = standings(allTeams(), season);
    const mark = (t) => {
      const row = rows.find((o) => o.team === t);
      return { id: t.id, name: t.name, w: row.r.w, l: row.r.l, t: row.r.t, pf: row.r.pf, division: t.division, seed: pp.seeds.indexOf(t) + 1, clinched: false };
    };
    const made = new Map(allTeams().map((t) => [t, mark(t)]));
    const make = (g) => {
      const { teams: pair, scores } = pastGame(pp, g);
      const sides = pair.map((t) => made.get(t));
      return { teams: sides, scores, winner: sides[scores[0] >= scores[1] ? 0 : 1] };
    };
    const wild = pp.rounds[0].map(make).sort((a, b) => b.teams[0].seed - a.teams[0].seed);
    const semis = pp.rounds[1].map(make).sort((a, b) => a.teams[0].seed - b.teams[0].seed);
    const final = make(pp.rounds[2][0]);
    // The first round game whose winner plays in each semifinal sits beside it.
    const feeds = (semi) => wild.find((g) => semi.teams.includes(g.winner));
    const wildCard = semis.map(feeds).filter(Boolean);
    const lastRound = new Map();
    pp.rounds.forEach((games, n) => games.forEach((g) => [g.a, g.b].forEach((t) => lastRound.set(t, n))));
    const status = (t) => {
      if (!lastRound.has(t)) return "Missed playoffs";
      if (final.winner.id === t.id) return "Champion";
      return ["Lost in Wild Card", "Lost in Conf. Champ.", "Runner-up"][lastRound.get(t)];
    };
    const inside = pp.seeds.map((t) => made.get(t));
    const last = inside[inside.length - 1];
    const missed = pp.rank.filter((t) => !pp.seeds.includes(t)).map((t, i) => {
      const m = made.get(t);
      return { ...m, seed: inside.length + i + 1, gb: Math.max(0, (last.w - m.w + m.l - last.l) / 2) };
    });
    const table = [...inside.map((m) => ({ ...m, gb: 0 })), ...missed].map((t) => ({ ...t, status: status(teams[t.id]) }));
    return {
      season, week: lastPlayoffWeek() + 1, weeks: [], lastWeek: lastPlayoffWeek(), done: true, past: true,
      seeds: inside, byeCount: pp.byes.length, inCount: inside.length, hunt: [], out: missed, table, tieRule: tieRule(season),
      wildCard, semis, final, runs: 0, espn: false,
      odds: () => {
        const winners = new Set(L.divisions.map((d) => pp.rank.find((t) => t.division === d)));
        return table.map((t) => ({ ...t, playoffs: lastRound.has(teams[t.id]) ? 1 : 0, division: winners.has(teams[t.id]) ? 1 : 0,
          bye: pp.byes.includes(teams[t.id]) ? 1 : 0, title: final.winner.id === t.id ? 1 : 0 }));
      },
    };
  }

  // One round of a finished playoff for the Games tab.
  function pastRound(round) {
    const season = L.season;
    const reg = L.regularWeeks;
    const pp = pastPlayoffs(season);
    const entry = (t) => {
      const r = record(t, season);
      const scores = t.seasons[season].filter((g) => g.round !== "Consolation" && g.pf !== null && g.week < reg + round).map((g) => g.pf);
      const average = (list) => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : null);
      return { id: t.id, name: t.name, seed: pp.seeds.indexOf(t) + 1, w: r.w, l: r.l, t: r.t,
        ppg: average(scores), recent: average(scores.slice(-3)), high: scores.length ? Math.max(...scores) : null };
    };
    const games = (pp.rounds[round - 1] || []).map((g) => pastGame(pp, g))
      .sort((a, b) => (round === 1 ? b.teams[0].seed - a.teams[0].seed : a.teams[0].seed - b.teams[0].seed));
    return {
      round, week: reg + round, lastRegular: reg, projected: false, past: true,
      byes: round === 1 ? pp.byes.map(entry) : [],
      games: games.map(({ teams: pair, scores }) => ({ sides: pair.map(entry), final: scores, live: null, proj: null })),
    };
  }

  // Everything the bracket page shows, as of a week (0 or a week not offered: the latest).
  function bracketData(asked) {
    if (L.season !== CURRENT_SEASON) return pastBracketData(L.season);
    const latest = nextWeek();
    const weeks = Array.from({ length: latest }, (_, i) => i + 1).slice(latest > 1 ? 1 : 0);
    const week = weeks.includes(asked) ? asked : latest;
    return asOf(week, (season) => {
      const picture = playoffPicture(season);
      const letters = { ...seasonLetters(season) };
      const rows = standings(allTeams(), season);
      const seeds = picture.seeds;
      const byId = Object.fromEntries(seeds.map((t) => [t.id, t]));
      // A playoff game of the bracket: its two teams, their scores once played before the week shown, and the winner.
      const game = (round, a, b) => {
        const name = ["Round 1", "Round 2", "Title"][round - 1];
        const found = a && b && teams[a.id].seasons[season].find((g) => g.round === name && g.opponent === b.id && g.pf !== null);
        const winner = found ? (found.pf >= found.pa ? a : b) : null;
        return { teams: [a, b], scores: found ? [found.pf, found.pa] : null, winner };
      };
      // Wild card, in the order drawn: 4 v 5, 3 v 6, 2 v 7.
      const wildCard = PAIRS.map(([a, b]) => game(1, seeds[a - 1], seeds[b - 1]));
      const first = picture.final ? wildCard.map((g) => g.winner) : [];
      // Reseeding: once the wild card games are over, the semifinal pairs are known.
      const left = first.every(Boolean) && first.length ? first.sort((a, b) => a.seed - b.seed) : [];
      const semis = G ? guestSemis(picture.final, seeds, byId, first, game) : [game(2, byId[seeds[0].id], left[2]), game(2, left[0], left[1])];
      const through = semis.map((g) => g.winner).sort((a, b) => (a?.seed || 99) - (b?.seed || 99));
      const final = game(3, semis[0].winner || undefined, semis[1].winner || undefined);
      if (!final.winner && through.every(Boolean)) final.teams = [semis[0].winner, semis[1].winner];

      const place = new Map([...picture.seeds, ...picture.hunt, ...picture.out].map((t) => [t.id, t]));
      const table = [...place.values()].map((t) => {
        const row = rows.find((o) => o.team.id === t.id);
        const mark = letters[t.id];
        return { ...t, pf: row.r.pf, division: row.team.division,
          status: STATUS[mark] || (picture.final ? "In" : byId[t.id] ? "In position" : "In the hunt") };
      });
      return {
        season: L.season, week, weeks, lastWeek: lastPlayoffWeek(), done: picture.final,
        byeCount: BYES, inCount: SPOTS, seeds, hunt: picture.hunt, out: picture.out, table, tieRule: tieRule(L.season), wildCard, semis, final,
        runs: SIMULATIONS, espn: week === latest && espn?.week === week,
        odds: () => playoffOdds(week, letters),
      };
    });
  }

  /* One playoff round for the Games tab: 1 wild card, 2 conference championship, 3 Super Bowl. A team is filled in once
     it is known to be in that game. Until the regular season is over, this week's unfinished games count as ESPN expects
     them to end (points so far plus its projection for the players still to play). */
  function playoffRound(round) {
    if (L.season !== CURRENT_SEASON) return pastRound(round);
    const reg = L.regularWeeks;
    const live = espn && espn.season === L.season ? espn.matchups || [] : [];
    const now = Object.fromEntries(live.flatMap((m) => m.sides).map((s) => [s.team, s]));
    const ending = (id) => now[id]?.proj ?? (now[id]?.score || null);
    const key = "round";
    for (const t of allTeams()) {
      t.seasons[key] = t.seasons[L.season].map((g) =>
        g.pf === null && !g.round && g.week <= reg && g.week === espn?.week && ending(t.id) !== null && ending(g.opponent) !== null
          ? { ...g, pf: ending(t.id), pa: ending(g.opponent) } : { ...g });
    }
    try {
      const seeds = playoffSeeds(key);
      const done = regularDone(L.season);
      const seed = (team) => seeds.indexOf(team) + 1;
      const result = (a, b, n) => a && b && a.seasons[L.season]
        .find((g) => g.round === ["Round 1", "Round 2", "Title"][n - 1] && g.opponent === b.id && g.pf !== null);
      const winner = ([a, b], n) => { const g = result(a, b, n); return g ? (g.pf >= g.pa ? a : b) : null; };
      const first = PAIRS.map(([a, b]) => [seeds[a - 1], seeds[b - 1]]);
      // Reseeded: once the wild card games are over, #1 plays the lowest seed left.
      const through = done ? first.map((pair) => winner(pair, 1)) : [];
      const left = through.length && through.every(Boolean) ? through.sort((a, b) => seed(a) - seed(b)) : null;
      const semis = G ? guestSemis(done, seeds, null, through, (n, a, b) => [a || null, b || null]) : left ? [[seeds[0], left[2]], [left[0], left[1]]] : [[null, null], [null, null]];
      const champs = semis.map((pair) => winner(pair, 2));
      const pairs = round === 1 ? first : round === 2 ? semis : [champs.every(Boolean) ? champs : [null, null]];

      const entry = (team) => {
        if (!team) return null;
        const r = record(team, key);
        const scores = team.seasons[key].filter((g) => g.round !== "Consolation" && g.pf !== null).map((g) => g.pf);
        const average = (list) => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : null);
        return { id: team.id, name: team.name, seed: seed(team), w: r.w, l: r.l, t: r.t,
          ppg: average(scores), recent: average(scores.slice(-3)), high: scores.length ? Math.max(...scores) : null };
      };
      const games = pairs.map(([a, b]) => {
        const played = result(a, b, round);
        const going = !played && espn?.week === weekOf(round) && a && b && now[a.id] && now[b.id];
        const both = (name) => [now[a.id][name], now[b.id][name]];
        return {
          sides: [entry(a), entry(b)],
          // ESPN has this week's games, so the full matchup (both lineups) can be opened.
          link: !!(a && b && espn?.season === L.season && espn.week === weekOf(round) && now[a.id] && now[b.id]),
          past: played ? weekOf(round) : 0, // a finished game opens with that week's lineups
          final: played ? [played.pf, played.pa] : null,
          live: going && (now[a.id].score || now[b.id].score) ? both("score") : null,
          proj: going && now[a.id].proj !== null && now[b.id].proj !== null ? both("proj") : null,
        };
      });
      return { round, week: weekOf(round), lastRegular: reg, projected: round === ROUND_ONE && !done, bye: round === 1 && !G ? entry(seeds[0]) : null,
        ...(G ? { byes: round === ROUND_ONE ? seeds.slice(0, BYES).map(entry) : [] } : {}), games };
    } finally {
      for (const t of allTeams()) delete t.seasons[key];
    }
  }

  // The playoff round being played or coming up. A finished season's Games tab opens at its first round.
  const thisRound = () => (L.season !== CURRENT_SEASON ? 1 : Math.min(3, Math.max(1, nextWeek() - L.regularWeeks) + ROUND_ONE - 1));

  /* A season's honors for a team, worked out from the scores and the awards given. "—" until decided.
     Seasons the sheet covers use the sheet instead. */
  function seasonHonors(teamId, season) {
    const team = teams[teamId];
    const done = regularDone(season);
    const league = allTeams();
    const playoffGames = (t) => t.seasons[season].filter((g) => g.round && g.round !== "Consolation");
    // Once ESPN has set the bracket it says who is in; the top seed has a bye in the first round.
    const bracket = league.some((t) => playoffGames(t).length);
    const first = done ? playoffSeeds(season)[0].id : "";
    const mine = playoffGames(team);
    const played = mine.filter((g) => g.pf !== null);
    const titleSet = league.some((t) => playoffGames(t).some((g) => g.round === "Title"));
    const titleGame = mine.find((g) => g.round === "Title");
    const titleOver = league.some((t) => playoffGames(t).some((g) => g.round === "Title" && g.pf !== null));
    const most = done ? Math.max(...league.map((t) => record(t, season).pf)) : 0;
    const awarded = (title) => {
      const rows = awardRows().filter((a) => a.title === title && Number(a.row.Year) === season);
      return rows.length ? rows.filter((a) => OWNER_COLUMNS.some((c) => a.row[c] && namesTeam(a.row[c], team))).length : "—";
    };
    const [bpoty, coty] = [awarded("MVP"), awarded("Coach of the Year")];
    return {
      highScorer: done ? Number(record(team, season).pf === most) : "—",
      oneSeed: done ? Number(first === teamId) : "—",
      // The four division winners are the top four seeds.
      divisionTitles: done && G && !G.divided ? 0 : done ? Number(playoffSeeds(season).slice(0, L.divisions.length).includes(team)) : "—",
      playoffs: !done ? "—"
        : Number(bracket ? mine.length > 0 || first === teamId : playoffSeeds(season).includes(team)),
      playoffRecord: played.length ? `${played.filter((g) => g.pf > g.pa).length}-${played.filter((g) => g.pf < g.pa).length}` : "",
      titleGames: titleSet ? Number(Boolean(titleGame)) : "—",
      titles: titleOver ? Number(Boolean(titleGame) && titleGame.pf > titleGame.pa) : "—",
      bpoty, coty,
      awards: bpoty === "—" && coty === "—" ? "—" : (Number(bpoty) || 0) + (Number(coty) || 0),
    };
  }

  /* BUK Tokens for the next auction. Each team that misses the playoffs earns one when the regular
     season ends; trades recorded on the site then move them. */
  function bukTokens(teamId) {
    const season = L.season;
    const done = regularDone(season);
    const playoffs = playoffSeeds(season);
    const earned = done && !playoffs.some((t) => t.id === teamId) ? 1 : 0;
    const traded = records.moves.filter((m) => m.type === "trade" && m.season === season && !built.problems[m.id])
      .reduce((sum, m) => {
        const mine = m.sides.findIndex((s) => s.team === teamId);
        return mine < 0 ? sum : sum + (m.sides[1 - mine].buk || 0) - (m.sides[mine].buk || 0);
      }, 0);
    return { done, earned, traded, held: done ? Math.max(0, earned + traded) : 0 };
  }

  // A team's players on 1-year deals, from this season's ESPN roster.
  function oneYearPlayers(teamId) {
    const roster = espn && espn.season === L.season ? espn.teams[teamId]?.players || [] : [];
    const contracts = allTeams().flatMap((t) => t.players.filter((p) => p.through >= L.season));
    const players = window.BUK.oneYear(roster, contracts, window.PAST?.auctions?.[L.season]?.players || []);
    return window.TEAM_MOVES.oneYear(teamId, players); // drops and claims entered online
  }

  // Who won each division in a season once its regular season is over (the four division winners are the top four seeds).
  const divisionWinners = (season) => (regularDone(season) && (!G || G.divided) ? playoffSeeds(season).slice(0, L.divisions.length).map((t) => t.id) : []);

  function champion(season) {
    return allTeams().find((t) => t.seasons[season].some((g) => g.round === "Title" && g.pf > g.pa));
  }

  const CROWN = '<svg class="crown" viewBox="0 0 24 18" role="img" aria-label="League leader">' +
    '<path d="M2 4l5 4 5-7 5 7 5-4-2 10H4ZM4 15h16v2H4Z"/></svg>';
  const points = (n) => n.toLocaleString("en-US", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

  // The Full Standings card can show another season, all seasons together, or playoff games instead.
  let full = { follows: 0, season: 0, kind: "regular" }; // season: a year or "all"; follows: the page's season when set

  // A team's record over several seasons, in regular season or playoff games (consolation games do not count).
  function combined(team, years, kind, divisionOnly) {
    const r = { w: 0, l: 0, t: 0, pf: 0, pa: 0 };
    for (const season of years) {
      for (const g of team.seasons[season] || []) {
        if (g.pf === null || (kind === "playoffs" ? !g.round || g.round === "Consolation" : g.round || g.week > L.regularWeeks)) continue;
        if (divisionOnly && teams[g.opponent]?.division !== team.division) continue;
        r[g.pf > g.pa ? "w" : g.pf < g.pa ? "l" : "t"]++;
        r.pf += g.pf;
        r.pa += g.pa;
      }
    }
    r.played = r.w + r.l + r.t;
    r.pct = r.played ? (r.w + r.t / 2) / r.played : 0;
    return r;
  }

  // A season's regular standings keep their tie-breakers; anything else goes by win share, wins, then points.
  function fullRows(season, kind) {
    const years = season === "all" ? seasons : [season];
    const order = season !== "all" && kind === "regular" ? standings(allTeams(), season).map((row) => row.team) : null;
    const rows = allTeams().map((team) => ({ team, r: combined(team, years, kind), d: combined(team, years, kind, true) }));
    return rows.sort(order ? (a, b) => order.indexOf(a.team) - order.indexOf(b.team)
      : (a, b) => b.r.pct - a.r.pct || b.r.w - a.r.w || b.r.pf - a.r.pf);
  }

  function home() {
    const champ = champion(shownSeason);
    const league = standings(allTeams(), shownSeason);
    const current = shownSeason === L.season;
    // League leader: whoever tops the full standings, with ties broken as the standings break them.
    const leader = league[0];
    // The winner of the season before the one shown has a gold name.
    const holder = seasons.includes(shownSeason - 1) ? champion(shownSeason - 1) : undefined;
    // This season's teams carry their clinch letters.
    const letters = current ? seasonLetters(L.season) : {};
    // The letter goes before the team's helmet. A team without one keeps the room, so helmets line up.
    const letter = (id) => {
      const mark = letters[id];
      return `<span class="lead${mark ? "" : " none"}"${mark ? ` title="${LETTERS[mark]}"` : ""}><span class="clinch${mark === "*" ? " star" : ""}">${mark || "Z"}</span>` +
        `${mark ? `<span class="sr-only"> ${LETTERS[mark]} </span>` : ""}</span>`;
    };
    // A team's logo beside its name (its helmet until it has sent one).
    const named = (id) => `<a href="#teams/${id}"${teams[id].name.length > 15 ? ' class="long"' : ""}><img class="stlogo" src="${window.HELMETS.logo(id)}" alt="">` +
      `<span>${esc(teams[id].name)}</span></a>`;
    // "crowned" has the crown; "lettered" shows the clinch letter.
    const name = (team, crowned, lettered) => {
      const defending = holder && team.id === holder.id;
      return `<td class="team nohelm"${defending ? ' title="Defending champion"' : ""}><div class="playercell">${lettered ? letter(team.id) : ""}${named(team.id)}` +
        `${crowned ? CROWN : ""}${defending ? '<span class="sr-only"> (defending champion)</span>' : ""}</div></td>`;
    };
    const style = (team) => {
      const names = [team.id === signedIn() ? "mine" : "", holder && team.id === holder.id ? "champion" : ""].filter(Boolean).join(" ");
      return names ? ` class="${names}"` : "";
    };

    const spaced = (record) => recordText(record).replace(/-/g, " - ");
    const cards = L.divisions.map((division) => {
      const list = allTeams().filter((t) => t.division === division);
      const rows = standings(list, shownSeason).map(({ team, r }, i) => {
        const within = combined(team, [shownSeason], "regular", true);
        return `<tr${style(team)}><td>${i + 1}</td>${name(team, team === leader.team, false)}<td>${spaced(r)}</td>` +
          `<td>${within.played ? spaced(within) : "—"}</td><td>${points(r.pf)}</td><td>${points(r.pa)}</td></tr>`;
      });
      return `<section class="card division" data-division="${esc(division)}"><h2>${esc(G ? G.divisionTitle(division) : `${division} Division`)}</h2>` +
        `<div class="scroll"><table class="standings"><thead><tr><th>#</th><th>Team</th><th>W-L</th><th>Div</th><th>PF</th><th>PA</th></tr></thead>` +
        `<tbody>${rows.join("")}</tbody></table></div></section>`;
    });

    // The full table starts on the season the page shows.
    if (full.follows !== shownSeason) full = { follows: shownSeason, season: shownSeason, kind: "regular" };
    const regular = full.kind === "regular";
    const lettered = full.season === L.season && current && regular;
    const everyone = fullRows(full.season, full.kind).map(({ team, r, d }, i) => {
      const value = (text) => (r.played ? text : "—");
      return `<tr${style(team)}><td>${i + 1}</td>${name(team, i === 0 && r.played > 0, lettered)}` +
        `<td class="wide"><span class="divname" ${tone(team.division)}><i class="dot"></i>${esc(team.division)}</span></td>` +
        `<td>${value(recordText(r))}</td><td class="wide">${d.played ? recordText(d) : "—"}</td>` +
        `<td class="wide">${value(`${Math.round(r.pct * 100)}%`)}</td><td>${value(points(r.pf))}</td><td>${value(points(r.pa))}</td></tr>`;
    });
    const years = [...seasons].sort((a, b) => b - a)
      .map((y) => `<option value="${y}"${full.season === y ? " selected" : ""}>${y} Season</option>`).join("");
    const kinds = [["regular", "Regular Season"], ["playoffs", "Playoffs"]]
      .map(([value, label]) => `<option value="${value}"${full.kind === value ? " selected" : ""}>${label}</option>`).join("");
    const order = !regular ? "Playoff games only (no consolation games): by win share, then wins, then points scored."
      : full.season === "all" ? "Every season’s regular season together: by win share, then wins, then points scored."
      : `All teams by record, then ${tieRule(full.season)}. Regular season only.`;
    const table = '<section class="card fulltable" id="full-standings"><div class="cardhead"><h2>Full Standings</h2><div class="filters">' +
      `<button type="button" data-full="all" aria-pressed="${full.season === "all"}">All Time</button>` +
      `<select class="yearpick${full.season === "all" ? "" : " on"}" id="full-season" aria-label="Full standings season">` +
      `<option value=""${full.season === "all" ? " selected" : ""} disabled>By Season</option>${years}</select>` +
      `<select class="yearpick" id="full-kind" aria-label="Which games to count">${kinds}</select></div></div>` +
      '<div class="scroll"><table class="standings full"><thead><tr>' +
      '<th>#</th><th>Team</th><th class="wide">Division</th><th>W-L</th><th class="wide">Division record</th><th class="wide">Win %</th>' +
      `<th>For</th><th>Against</th></tr></thead><tbody>${everyone.join("")}</tbody></table></div>` +
      `<p class="note">${order}</p>` +
      (lettered ? `<p class="note clinchkey">${Object.entries(LETTERS).map(([mark, meaning]) =>
        `<span><span class="clinch${mark === "*" ? " star" : ""}">${mark}</span> ${meaning}</span>`).join("")}</p>` : "") + "</section>";

    const note = champ
      ? `${shownSeason} champion <em>${link(champ.id)}</em>`
      : `Regular season through <em>Week ${lastWeek(shownSeason)}</em>`;
    // #home shows the four divisions, #home/full the whole league.
    const wholeLeague = location.hash === "#home/full";
    const view = (href, label, on) => `<a href="${href}"${on ? ' aria-current="true"' : ""}>${label}</a>`;
    return '<div class="standpage"><header class="standhero"><div class="standtitle"><h1><small>League</small> Standings</h1>' +
      `<p class="nohelm">${note}</p></div></header>` +
      '<nav class="standtabs" aria-label="Standings views">' +
      view("#home", "Division Standings", !wholeLeague) + view("#home/full", "Full Standings", wholeLeague) +
      (current ? view("#playoffs", "Playoff Picture", false) : "") + "</nav>" +
      `<div class="divisions"${wholeLeague ? " hidden" : ""}>${cards.join("")}</div>` +
      `<div class="wholeleague"${wholeLeague ? "" : " hidden"}>${table}</div></div>`;
  }

  // NFL logos load from Sleeper's image server. If one cannot load (no internet), a circle in the team's two colours shows.
  const NFL_COLORS = {
    ARI: "#97233f #ffb612", ATL: "#a71930 #101820", BAL: "#241773 #9e7c0c", BUF: "#00338d #c60c30",
    CAR: "#0085ca #101820", CHI: "#0b162a #c83803", CIN: "#fb4f14 #101820", CLE: "#311d00 #ff3c00",
    DAL: "#003594 #869397", DEN: "#fb4f14 #002244", DET: "#0076b6 #b0b7bc", GB: "#203731 #ffb612",
    HOU: "#03202f #a71930", IND: "#002c5f #a2aaad", JAX: "#006778 #d7a22a", KC: "#e31837 #ffb81c",
    LAC: "#0080c6 #ffc20e", LAR: "#003594 #ffa300", LV: "#101820 #a5acaf", MIA: "#008e97 #fc4c02",
    MIN: "#4f2683 #ffc62f", NE: "#002244 #c60c30", NO: "#101820 #d3bc8d", NYG: "#0b2265 #a71930",
    NYJ: "#125740 #ffffff", PHI: "#004c54 #a5acaf", PIT: "#101820 #ffb612", SEA: "#002244 #69be28",
    SF: "#aa0000 #b3995d", TB: "#d50a0a #34302b", TEN: "#0c2340 #4b92db", WAS: "#5a1414 #ffb612",
  };
  const badge = (nfl) => {
    const known = Object.hasOwn(NFL_COLORS, nfl);
    const [a, b] = (known ? NFL_COLORS[nfl] : "#8a857a #c9c4b8").split(" ");
    const logo = known ? `<img src="https://sleepercdn.com/images/team_logos/nfl/${nfl.toLowerCase()}.png" alt="" ` +
      `referrerpolicy="no-referrer" onerror="this.parentNode.classList.add('fallback');this.remove()">` : "";
    return `<span class="nfl${known ? "" : " fallback"}" style="--a:${a};--b:${b}" aria-hidden="true">${logo}</span>`;
  };
  // Player photos also come from Sleeper. The initials show if a photo cannot load.
  const sleeperIds = { ...L.photos, ...Object.fromEntries(L.teams.flatMap((t) => t.players.map((p) => [p.name, p.sleeper]))) };
  const face = (name) => {
    const id = sleeperIds[name];
    const initials = name.split(" ").slice(0, 2).map((word) => word[0]).join("");
    const photo = /^\d+$/.test(id || "") ? `<img src="https://sleepercdn.com/content/nfl/players/thumb/${id}.jpg" alt="" ` +
      'referrerpolicy="no-referrer" onerror="this.remove()">' : "";
    return `<span class="face" aria-hidden="true">${esc(initials)}${photo}</span>`;
  };
  // A player's photo and name; clicking either opens the player popup.
  const playerName = (name, extra = "") =>
    `<button type="button" class="playerlink" data-player="${esc(name)}">${face(name)}<span><span class="pname">${esc(name)}</span>${extra}</span></button>`;
  const TERMS = !G || G.money.terms; // an added league may use salaries without contract years
  // In the order shown. A team page opens on the first one.
  const TEAM_TABS = [["lineup", "Lineup"], ["matchup", "Matchup"], ["contracts", "Contracts"], ["finances", "Finances"], ["accolades", "Trophy Case"],
    ["stats", "Team Analytics"], ["history", "History"], ["goats", "Hall of Fame"], ["hofstats", "HOF Stats"], ["kits", "Kits"]]
    .filter(([key]) => !G || (G.tabOn(key) && (G.money.on || !["contracts", "finances"].includes(key))))
    .map(([key, label]) => [key, key === "contracts" && !TERMS ? "Salaries" : label]);
  const POSITIONS = ["QB", "RB", "WR", "TE", "K"];
  const posOrder = (p) => (POSITIONS.includes(p.pos) ? POSITIONS.indexOf(p.pos) : 99);
  const sorted = (players) => [...players].sort((a, b) => posOrder(a) - posOrder(b) || b.salary - a.salary);
  const position = (pos) => `<span class="pos pos-${esc(pos)}">${esc(pos)}</span>`;
  const card = (title, body, extra = "") => `<section class="card ${extra}"><h2>${title}</h2>${body}</section>`;

  /* Is a contract worth it? A player's place at his position in a season (the middle of his place by total points
     and by points a game) is matched to the salary at the same place: the 5th best receiver is worth what the 5th
     highest paid receiver gets. The salaries are that season's auction prices and the contracts held in it.
     This season's points come from ESPN; a finished season's are saved in past.js (tools/past_auctions.py).
     The color slides from green (worth it) through yellow to red (paid far more than he is producing). */
  // Names the league sheet spells differently from ESPN.
  const ESPN_NAMES = { "saquan barkley": "saquon barkley", "baker mayfeild": "baker mayfield", "justin feilds": "justin fields",
    "tetairoa mcmilian": "tetairoa mcmillan", "kenyan sadiq": "kenyon sadiq", "chigoziem okonkwo": "chig okonkwo" };
  const plainName = (n) => {
    const plain = n.toLowerCase().replace(/-/g, " ").replace(/[^a-z ]/g, "").trim().replace(/\s+(jr|sr|ii|iii|iv|v)$/, "");
    return ESPN_NAMES[plain] || plain;
  };
  function seasonProduction(season) {
    if (season !== L.season) return (window.PAST?.seasons?.[season] || []).map((p) => ({ name: p.name, pos: p.pos, total: p.points, average: p.average }));
    if (!espn || espn.season !== season) return [];
    return [...Object.values(espn.teams).flatMap((t) => t.players), ...(espn.free || [])];
  }
  function contractValues(season) {
    const played = seasonProduction(season);
    if (!played.some((p) => p.total > 0)) return () => null;
    const paid = new Map((window.PAST?.auctions?.[season]?.players || []).map((p) => [plainName(p.name), { pos: p.pos, salary: p.bid }]));
    for (const p of allTeams().flatMap((t) => playersIn(t, season))) if (p.through >= season) paid.set(plainName(p.name), { pos: p.pos, salary: p.salary });
    const prices = {};
    for (const { pos, salary } of paid.values()) (prices[pos] ||= []).push(salary);
    for (const list of Object.values(prices)) list.sort((a, b) => b - a);
    const found = new Map(played.map((p) => [plainName(p.name), p]));
    const place = (me, key) => 1 + played.filter((p) => p.pos === me.pos && (p[key] || 0) > (me[key] || 0)).length;
    return (contract) => {
      const me = found.get(plainName(contract.name));
      if (!me || me.pos !== contract.pos) return null;
      if (G && (prices[me.pos] || []).length < L.teams.length) return null; // too few salaries typed in to compare with
      const scored = me.total > 0;
      const rank = scored ? Math.round((place(me, "total") + place(me, "average")) / 2) : 0;
      const worth = (scored && prices[me.pos]?.[rank - 1]) || 1;
      // How much of the salary is not being earned; small salaries are judged against $25 so a cheap miss is no disaster.
      const short = Math.min(1, Math.max(0, contract.salary - worth) / Math.max(contract.salary, L.cap / 20) / 0.6);
      const mix = (a, b, t) => Math.round(a + (b - a) * t);
      const [from, to, t] = short < 0.5 ? [[105, 45, 77], [48, 92, 72], short * 2] : [[48, 92, 72], [6, 78, 77], short * 2 - 1];
      return {
        color: `hsl(${mix(from[0], to[0], t)} ${mix(from[1], to[1], t)}% ${mix(from[2], to[2], t)}%)`,
        note: scored ? `Paid ${money(contract.salary)}, producing like the number ${rank} ${me.pos}, a place worth about ${money(worth)}`
          : `Paid ${money(contract.salary)}, no points ${season === L.season ? "yet this season" : `in ${season}`}`,
      };
    };
  }

  // For a past season, NFL team, age and bye come from Sleeper (the sheet only has current ones).
  function contractsTable(players, season = L.season) {
    const current = season === L.season;
    const judge = contractValues(season);
    const salary = (p) => {
      const v = judge(p);
      return v ? `<span class="value" style="--pay: ${v.color}" title="${esc(v.note)}">${amount(p.salary)}<span class="sr-only">. ${esc(v.note)}</span></span>` : amount(p.salary);
    };
    const rows = sorted(players).map((p) => {
      const info = current ? p : p.y2025 || {};
      return `<tr><td>${position(p.pos)}</td><td class="player">` +
        playerName(p.name, (p.through === season && TERMS ? ' <span class="tag">Expiring</span>' : "") + (p.tag ? ` <span class="tag">${esc(p.tag)}</span>` : "")) +
        `</td><td class="extra">${info.nfl ? badge(info.nfl) + esc(info.nfl) : "—"}</td>${G ? "" : `<td class="num extra">${info.age ?? "—"}</td>`}` +
        `<td class="num">${salary(p)}</td>${TERMS ? `<td class="num">${p.through}</td>` : ""}${G ? "" : `<td class="num extra">${info.bye ?? "—"}</td>`}</tr>`;
    });
    const key = players.some((p) => judge(p)) ? '<p class="valuekey"><span>Worth it</span><i aria-hidden="true"></i><span>Overpaid</span>' +
      `<small>Salary color compares ${current ? "this season’s" : season} points with what that production costs in our league.</small></p>` : "";
    return rows.length
      ? table([["Pos"], ["Player"], ["NFL", 0, 1], ...(G ? [] : [["Age", 1, 1]]), ["Salary", 1], ...(TERMS ? [["Last year", 1]] : []), ...(G ? [] : [["Bye", 1, 1]])], rows) + key
      : `<p class="sub">No contracts recorded for ${season}.${G && isAdmin() ? ' <a href="#branding/settings/players">Add them on the Branding page</a>.' : ""}</p>`;
  }

  // Contracts signed in the first season (2025) run through 2026 (two-year deals, since removed) or 2027.
  const FIRST_SEASON = 2025;
  function playersIn(team, season) {
    if (season === L.season) return team.players;
    if (G || season !== FIRST_SEASON) return [];
    // team2025 is set for players who have changed MPFFL teams since then.
    return L.teams.flatMap((t) => t.players.filter((p) =>
      (p.through === FIRST_SEASON + 1 || p.through === FIRST_SEASON + 2) && (p.team2025 || t.id) === team.id));
  }

  const ROUND_NAMES = { "Round 1": "Wild Card", "Round 2": "Conference Championship", Title: "Super Bowl", Consolation: "Consolation" };
  // The schedules' Wk column has room for initials only; the full name shows on hover and to screen readers.
  const ROUND_SHORT = { "Round 1": "WC", "Round 2": "CC", Title: "SB", Consolation: "CON" };
  const weekCell = (g) => !g.round ? esc(g.week) : !ROUND_SHORT[g.round] ? esc(ROUND_NAMES[g.round])
    : `<abbr title="${ROUND_NAMES[g.round]}">${ROUND_SHORT[g.round]}</abbr>`;

  function schedule(team, season) {
    const next = team.seasons[season].find((g) => g.pf === null);
    const rows = team.seasons[season].map((g) => {
      const played = g.pf !== null;
      const outcome = !played ? (g === next ? '<span class="tag">Next</span>' : "")
        : g.pf > g.pa ? '<span class="win">W</span>' : g.pf < g.pa ? '<span class="loss">L</span>' : "T";
      return `<tr><td>${weekCell(g)}</td><td class="player">${link(g.opponent)}</td>` +
        `<td class="num">${played ? `${g.pf.toFixed(2)} – ${g.pa.toFixed(2)}` : "Upcoming"}</td><td class="num">${outcome}</td></tr>`;
    });
    return table([["Wk"], ["Opponent"], ["Score", 1], ["", 1]], rows);
  }

  // A past season's card also shows that season's record.
  const scheduleCard = (team, year) => card(`${year} Schedule` +
    (year === L.season ? "" : ` <span class="tag">${recordText(record(team, year))}</span>`), schedule(team, year), "schedule");

  // The Matchup tab's schedule: the same games, with the coming one picked out.
  function matchupSchedule(team) {
    const next = team.seasons[L.season].find((g) => g.pf === null);
    const rows = team.seasons[L.season].map((g) => {
      const played = g.pf !== null;
      const outcome = !played ? "" : g.pf > g.pa ? '<span class="win">W</span>' : g.pf < g.pa ? '<span class="loss">L</span>' : "<span>T</span>";
      return `<tr${g === next ? ' class="next"' : ""}><td>${weekCell(g)}</td><td class="player">${link(g.opponent)}</td>` +
        `<td class="num">${played ? `${g.pf.toFixed(2)} – ${g.pa.toFixed(2)}` : "Upcoming"}</td><td class="num">${outcome}</td></tr>`;
    }).join("");
    const calendar = '<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M5 7h22v21H5ZM5 13h22M10 4v6M22 4v6M10 18h2M15 18h2M20 18h2M10 23h2M15 23h2"/></svg>';
    return `<section class="card mu-schedule"><header>${calendar}<h2>${L.season} Schedule</h2></header>` +
      `<table><thead><tr><th>Wk</th><th>Opponent</th><th class="num">Score</th><th></th></tr></thead><tbody>${rows}</tbody></table></section>`;
  }

  /* ---------- trophy case ---------- */

  const OWNER_COLUMNS = ["Team", "Coach", "Owner", "Winner"];
  // The order of one season's banners; other awards follow.
  const AWARD_ORDER = ["Champion", "League Winner of the Year", "MVP", "Super Bowl MVP", "Coach of the Year"];
  const STAT_LABELS = { Preseason: "Preseason rank", "End of season": "End of season rank", Loser: "Beat" };
  const SPELLING = { "Travis Eitienne": "Travis Etienne" }; // as typed in the sheet

  const gives = (title) => !G || G.gives(title); // an added league can turn awards off
  const listedRows = () => L.awards.flatMap((award) => award.rows.map((values) =>
    ({ title: award.title, row: Object.fromEntries(award.columns.map((c, i) => [c, values[i]])) })));
  // The awards in the sheet, plus a champion and a Super Bowl MVP for any later season whose Super Bowl has been played.
  function awardRows() {
    const rows = listedRows();
    const has = (title, season) => rows.some((a) => a.title === title && Number(a.row.Year) === season);
    for (const season of seasons) {
      const winner = champion(season);
      if (!winner) continue;
      if (!has("Champion", season)) {
        const r = record(winner, season);
        rows.push({ title: "Champion", row: { Year: String(season), Team: winner.owner, Record: recordText(r),
          "Points Scored": String(Math.round(r.pf)), "Points Against": String(Math.round(r.pa)) } });
      }
      // The Super Bowl MVP is not voted on: it is the champion's starter who scored the most points in the Super Bowl.
      const mvp = !has("Super Bowl MVP", season) && superBowlMvp(winner, season);
      if (mvp) rows.push({ title: "Super Bowl MVP", row: { Year: String(season), Player: mvp.name, "Fantasy Points": mvp.title.toFixed(1), Owner: winner.owner } });
    }
    // The league's vote, once it is over for an award.
    const voted = window.AWARD_VOTING?.winners(L.season) || [];
    const listed = new Set(rows.filter((a) => Number(a.row.Year) === L.season).map((a) => a.title));
    for (const { award, nominee } of voted) {
      if (!listed.has(award)) rows.push({ title: award, row: votedRow(award, nominee) });
    }
    for (const { title, row } of rows) if (title === "Game of the Year") row.Game = namedRound(row);
    return rows.filter(({ title }) => gives(title));
  }
  // A Game of the Year's "Week 16, 115.09–114.23" with the round in place of the week when it was a playoff game.
  function namedRound(row) {
    const week = Number(/^Week (\d+)/.exec(row.Game || "")?.[1]);
    const winner = week && allTeams().find((t) => namesTeam(row.Winner, t));
    const round = winner && (winner.seasons[row.Year] || []).find((g) => g.week === week && g.round && g.round !== "Consolation")?.round;
    return round ? row.Game.replace(/^Week \d+/, ROUND_NAMES[round] || round) : row.Game;
  }
  // A winner of the vote, set out the way the sheet sets out that award. The figures are the nominee's.
  function votedRow(award, n) {
    const Year = String(L.season);
    const owner = (id) => teams[id]?.owner || "";
    const figure = (label) => n.stats?.find(([, name]) => name === label)?.[0] || "";
    const record = (label) => figure(label).replace(/ – /g, "-");
    if (award === "MVP") return { Year, Player: n.name, "Points Scored": figure("Points"), Team: owner(n.team) };
    if (award === "Coach of the Year") return { Year, Coach: owner(n.team), Record: record("Record") };
    if (award === "League Winner of the Year") return { Year, Player: n.name, Preseason: figure("Preseason"), "End of season": figure("Rank Now"), Owner: owner(n.team) };
    if (award === "Comeback Team of the Year") return { Year, Team: owner(n.team), "This Season": record("This Season"), "Last Season": record("Last Season") };
    const [week] = n.key.split("|"); // Game of the Year: "w6|winner|loser"
    const [winner, loser] = n.teams;
    return { Year, Winner: owner(winner), Game: `Week ${week.slice(1)}, ${n.stats[0][0]}–${n.stats[1][0]}`, Loser: owner(loser) };
  }
  // The champion's starter with the most points in the title game, from the Hall of Fame figures (which keep each
  // player's title game points for the season they cover).
  function superBowlMvp(team, season) {
    const hall = window.HALL;
    if (!hall || hall.season !== season) return null;
    return (hall.now?.[team.id] || []).filter((p) => p.title > 0).sort((a, b) => b.title - a.title)[0] || null;
  }
  const namesTeam = (value, team) => value === team.owner || String(value).startsWith(team.owner + " ");

  // A team's awards are those that name it as team, coach, owner or winner, which includes awards won by its players.
  const awardsWon = (team) => awardRows().filter(({ row }) => OWNER_COLUMNS.some((c) => row[c] && namesTeam(row[c], team)));

  const awardPlayer = (name) => `<button type="button" class="playerlink" data-player="${esc(SPELLING[name] || name)}" ` +
    `data-sleeper="${esc(sleeperIds[name] || "")}">${esc(SPELLING[name] || name)}</button>`;
  // Action photos with the background cut away, which stand out of the top of the banner, listed left to right.
  // Keyed by the sheet's spelling.
  const ACTION_PHOTOS = G ? {} : {
    "Travis Eitienne": ["photos/awards/travis-etienne.png"],
    "Jaxon Smith-Njigba": ["photos/awards/jaxon-smith-njigba-1.png", "photos/awards/jaxon-smith-njigba-black.png",
      "photos/awards/jaxon-smith-njigba-home.png"],
    "Jonathan Taylor": ["photos/awards/jonathan-taylor-2.png", "photos/awards/jonathan-taylor-3.png",
      "photos/awards/jonathan-taylor.png"],
    "Derrick Henry": ["photos/awards/derrick-henry-buuls-white.png", "photos/awards/derrick-henry-buuls-navy.png",
      "photos/awards/derrick-henry-buuls-black.png"],
  };
  // The Trophy Case: one block per season, each award a tile with a picture over a bar naming it.
  const TILE_ORDER = ["Champion", "Super Bowl MVP", "MVP", "League Winner of the Year", "Coach of the Year", "Game of the Year",
    "Comeback Team of the Year", "All Pro"];
  const TILE_ICONS = {
    Champion: '<path d="M8 4h8v5a4 4 0 0 1-8 0ZM8 6H4.5a3.5 3.5 0 0 0 3.8 4M16 6h3.5a3.5 3.5 0 0 1-3.8 4M12 13v4M8.5 20h7M10 17h4v3h-4Z"/>',
    "Super Bowl MVP": '<path d="M4 20 20 4M7 7c3-3 9-4 13-3 1 4 0 10-3 13s-9 4-13 3c-1-4 0-10 3-13ZM10 11l3 3M12 9l3 3M8 13l3 3"/>',
    MVP: '<circle cx="14.5" cy="4.5" r="2"/><path d="m8 9 4-2 3 3 3 1M12 7l-2 6 4 3v5M10 13l-3 3-4-1M15 10l-1 4"/>',
    "League Winner of the Year": '<path d="M3 8l4.5 4L12 5l4.5 7L21 8l-2 11H5Z"/>',
    "Coach of the Year": '<path d="M4 15a5 5 0 0 0 9 2l7-7-3-3-7 1a5 5 0 0 0-6 7ZM14 6l4 4"/><circle cx="8" cy="15" r="1.6"/>',
    "Game of the Year": '<path d="m12 3 2.7 5.6 6.1.8-4.5 4.2 1.1 6.1L12 16.8l-5.4 2.9 1.1-6.1-4.5-4.2 6.1-.8Z"/>',
    "Comeback Team of the Year": '<path d="M4 17l6-6 4 4 6-7M14 8h6v6"/>',
    "All Pro": '<path d="M8 3h8l-2 6h-4ZM12 21a6 6 0 1 0 0-12 6 6 0 0 0 0 12Z"/><path d="m12 12 1 2 2 .3-1.5 1.4.4 2.1-1.9-1-1.9 1 .4-2.1L9 14.3l2-.3Z"/>',
  };
  const TILE_TITLES = { Champion: "League Champions", "League Winner of the Year": "League Winner", "Comeback Team of the Year": "Comeback Team" };

  // Award winners in their MPFFL team's jersey, by player and the team they won it with.
  const TROPHY_PHOTOS = {
    "Jason Myers|robby": "photos/trophy/jason-myers-robby.webp",
    "Puka Nacua|robby": "photos/trophy/puka-nacua-robby.webp",
    "Josh Allen|ludda": "photos/trophy/josh-allen-ludda.webp",
    "Trey McBride|will-t": "photos/trophy/trey-mcbride-will-t.webp",
    "Drake Maye|dalton": "photos/trophy/drake-maye-dalton.webp",
    "Bijan Robinson|ludda": "photos/trophy/bijan-robinson-ludda.webp",
    "Jaxon Smith-Njigba|wyatt": "photos/trophy/jaxon-smith-njigba-wyatt.webp",
    "Kyle Pitts Sr.|dalton": "photos/trophy/kyle-pitts-dalton.webp",
    "Ka'imi Fairbairn|diego": "photos/trophy/kaimi-fairbairn-diego.webp",
    "Jonathan Taylor|will-t": "photos/trophy/jonathan-taylor-will-t.webp",
    "Derrick Henry|ludda": "photos/trophy/derrick-henry-ludda.webp",
  };
  // A small round face for the Awards page: the player in the team's jersey if there is a photo, otherwise the headshot.
  const jerseyFace = (name, teamId) => {
    const jersey = TROPHY_PHOTOS[`${SPELLING[name] || name}|${teamId}`];
    if (!jersey) return null;
    const initials = name.split(" ").slice(0, 2).map((word) => word[0]).join("");
    return `<span class="face jerseyface" aria-hidden="true">${esc(initials)}<img src="${jersey}" alt=""></span>`;
  };
  // A player's picture: in the team's jersey if there is one, else the headshot (no helmet, in the NFL jersey), else the
  // first action photo.
  function playerPicture(name, sleeper, teamId) {
    const jersey = TROPHY_PHOTOS[`${SPELLING[name] || name}|${teamId}`];
    if (jersey) return `<img class="jersey" src="${jersey}" alt="">`;
    const id = sleeper || sleeperIds[name] || "";
    if (/^\d+$/.test(id)) return `<img class="head" src="https://sleepercdn.com/content/nfl/players/${id}.jpg" alt="" referrerpolicy="no-referrer" onerror="this.remove()">`;
    const action = ACTION_PHOTOS[name]?.[0];
    return action ? `<img class="action" src="${action}" alt="">` : "";
  }
  // A team with two coaches shows both faces side by side (the first coach on the left).
  const duoPhotos = (team) => (COACHES[team.id]?.length > 1 ? `<span class="duopic">${COACHES[team.id].map(([who, src]) => `<img src="${esc(src)}" alt="${esc(who)}">`).join("")}</span>` : "");
  // The gray of each coach's photo down its left and right sides, top to bottom. A trophy card shows the photo whole and
  // carries this gray on to its edges. Read it again if a photo is replaced.
  const COACH_GRAY = {
    wyatt: ["#6f625c,#6e615b,#70635d,#6f625c,#70635d,#6f625c,#6e615b,#6d6058,#6d6058,#6d6058,#6d6058", "#6e6159,#70635d,#6f615b,#70635e,#71645b,#70635b,#6d6058,#6b5f5b,#6b5f5b,#6b5f5b,#6b5f5b"],
    trey: ["#6d5d5c,#6f6059,#6f6059,#6d5e57,#6f605b,#6e6159,#6e5f5a,#6e5f5a,#6e5f5a,#6e5f5a,#6e5f5a", "#675a54,#665b55,#6c5d58,#6a5c59,#6c5d5a,#6d5e56,#6a5c59,#6a5c59,#6a5c59,#6a5c59,#6a5c59"],
    adrian: ["#6b5c59,#6d5e59,#6d5e59,#70615c,#726360,#746564,#736362,#6f605d,#70615c,#72615e,#72615e", "#675a54,#685b55,#695c56,#665857,#695c56,#695b58,#6b5c57,#685b55,#685b55,#685b55,#685b55"],
    marco: ["#584e4c,#564c4a,#544e4a,#534e4a,#5a5150,#5a504f,#584e4c,#584e4c,#584e4c,#584e4c,#584e4c", "#4d4846,#4e4945,#4e4945,#504b48,#4e4946,#4f4a47,#514a48,#544b49,#544b49,#544b49,#544b49"],
    "will-t": ["#6f605b,#6f605b,#6f605b,#72615a,#72605c,#72605c,#72605c,#70615c,#6a5b56,#685954,#675853", "#685954,#6a5b56,#695a55,#6a5b56,#6c5d58,#685952,#6a5b55,#685952,#685952,#685952,#685952"],
    diego: ["#675b55,#665d57,#695e5c,#6a5f5b,#695e5c,#6a5f5d,#665c59,#685c58,#685c58,#685c58,#685c58", "#605654,#615652,#635854,#635854,#635856,#635856,#635856,#5f564f,#5f564f,#5f564f,#5f564f"],
    dalton: ["#5e585a,#5e5a5b,#5c5a5b,#625e5f,#646061,#635f60,#615d5e,#625e5f,#625e5f,#625e5f,#625e5f", "#5b5557,#5a5657,#5c5859,#615d5e,#5f5b5c,#5f5b5c,#5e5a5b,#5f5b5c,#5f5b5c,#5f5b5c,#5f5b5c"],
    ludda: ["#554c49,#5d544d,#665d54,#6c635c,#6c635a,#6b625b,#665f57,#69605b,#69625b,#69625b,#69625b", "#524b45,#574e46,#5a534c,#615852,#625a50,#605750,#5e554d,#635950,#635950,#635950,#635950"],
    xavier: ["#524a4a,#524a48,#524a48,#514947,#524a48,#504846,#514947,#514947,#514947,#514947,#514947", "#524a49,#514948,#504846,#524a48,#534b49,#534b49,#534b49,#534b49,#534b49,#534b49,#534b49"],
    "zane-x-charlie": ["#5b514f,#625856,#695f5d,#6e6561,#716663,#736862,#716765,#756a68,#756a66,#756a66,#756a66", "#5d5351,#645b56,#69605b,#6d6361,#726666,#766b65,#776c66,#756a67,#756a67,#756a67,#756a67"],
    dylan: ["#6b605c,#716662,#716861,#776c68,#776c68,#776c68,#786e6a,#726763,#716861,#716861,#716861", "#615a54,#645b54,#6a5f5b,#695e5a,#6b625b,#6b625b,#6b625b,#6b605c,#6b605c,#6b605c,#6b605c"],
    qasim: ["#7c7271,#7f7775,#817775,#867c7b,#8a807f,#8c8281,#8a807f,#8c8281,#8c8281,#8c8281,#8c8281", "#675f5d,#6b6663,#716a67,#767070,#787371,#777171,#797472,#7c7676,#7c7676,#7c7676,#7c7676"],
    "rob-t": ["#69615e,#6c635e,#6e6663,#776d68,#786f68,#797069,#766d68,#776d6b,#746967,#746967,#746967", "#625b55,#655e58,#6b625d,#6d645f,#6f6862,#6f6862,#6c635e,#6b625d,#6a635d,#6a635d,#6a635d"],
    leif: ["#645955,#665c53,#6c6259,#71675e,#756860,#756860,#766961,#74675f,#73665e,#73665e,#73665e", "#5c534e,#605551,#665c53,#6b6158,#6b6158,#6c6259,#6b6158,#6a6057,#695f56,#695f56,#695f56"],
  };
  const coachGray = (id) => {
    const [left, right] = COACH_GRAY[id] || ["#665b56,#665b56", "#665b56,#665b56"];
    return `background: linear-gradient(${left}) left / 51% 100% no-repeat, linear-gradient(${right}) right / 51% 100% no-repeat`;
  };
  const coachPicture = (team) => duoPhotos(team) || (ownerPhoto(team) ? `<img class="coach" style="${coachGray(team.id)}" src="${esc(ownerPhoto(team))}" alt="">` : "");
  const tilePlayer = (name, sleeper = "") => `<button type="button" class="playerlink nohelm" data-player="${esc(SPELLING[name] || name)}" ` +
    `data-sleeper="${esc(sleeper || sleeperIds[name] || "")}">${esc(SPELLING[name] || name)}</button>`;

  // One season's awards for a team, as tiles: { kind, season, html }.
  let mvpPoints = 0;
  function trophyTiles(team) {
    mvpPoints = 0;
    const tiles = awardsWon(team).map(({ title, row }) => {
      const season = Number(row.Year);
      let picture = coachPicture(team), name = esc(row.Coach || row.Team || row.Winner || team.owner), note = "";
      if (title === "Champion") {
        name = esc(teamName(team.id) || team.name);
        note = row.Record ? `${esc(row.Record)} record` : "";
      } else if (row.Player) {
        picture = playerPicture(row.Player, "", team.id) || picture;
        name = tilePlayer(row.Player);
        const points = row["Fantasy Points"] || row["Points Scored"];
        if (title === "MVP" && points) mvpPoints = Math.max(mvpPoints, Number(points));
        note = points ? `${esc(points)} Points` : row.Preseason ? `Preseason #${esc(row.Preseason)} → #${esc(row["End of season"])}` : "";
      } else if (title === "Game of the Year") {
        note = `${esc(row.Game || "")}${row.Loser ? ` · beat ${esc(row.Loser)}` : ""}`;
      } else if (title === "Coach of the Year" && row.Record) note = `${esc(row.Record)} record`;
      return { title, season, picture, name, note };
    });
    for (const s of seasons) {
      allProOf(s).forEach((squad, which) => squad.forEach(([pos, p]) => {
        if (p && p.team === team.id) tiles.push({ title: "All Pro", season: s, picture: playerPicture(p.name, p.sleeper, team.id),
          name: tilePlayer(p.name, p.sleeper), note: `${pos} · ${ORDINALS[which]} Team`, label: `All-Pro ${ORDINALS[which]} Team` });
      }));
    }
    return tiles;
  }

  function accolades(team) {
    const year = trophyYear;
    const all = trophyTiles(team);
    const tiles = all.filter((t) => year === "all" || t.season === year)
      .sort((a, b) => b.season - a.season || TILE_ORDER.indexOf(a.title) - TILE_ORDER.indexOf(b.title));
    const laurel = (side) => `<img class="tclaurel ${side}" src="art/laurel.svg" alt="">`;
    const cards = tiles.map((t) => `<li class="tccard"><p class="tcyear">${t.season}</p>` +
      `<h4>${laurel("left")}<span>${esc(t.label || TILE_TITLES[t.title] || t.title)}</span>${laurel("right")}</h4>` +
      `<div class="tcpic">${t.picture}</div><div class="tcname"><p class="nohelm">${t.name}</p>${t.note ? `<small>${t.note}</small>` : ""}</div></li>`).join("");
    const waiting = year === L.season;
    const empty = `<div class="tcempty"><b>${waiting ? "Still to be won" : "No awards yet"}</b>` +
      `<span>${waiting ? `${year} awards come after the season` : `Nothing for ${esc(teamName(team.id) || team.name)} or its players so far`}</span></div>`;
    // The bottom bar covers every season, whichever one is picked.
    const played = seasons.map((s) => record(team, s)).filter((r) => r.w + r.l + (r.t || 0) > 0);
    const pct = (r) => (r.w + (r.t || 0) / 2) / (r.w + r.l + (r.t || 0));
    const best = played.sort((a, b) => pct(b) - pct(a) || b.w - a.w)[0];
    const stat = (icon, value, label) => `<div><svg viewBox="0 0 24 24" aria-hidden="true">${icon}</svg><b>${value}</b><span>${label}</span></div>`;
    const bar = `<div class="tcsummary">` +
      stat(TILE_ICONS.Champion, all.filter((t) => t.title === "Champion").length, "Championships") +
      stat('<path d="M4 18 3 7l5 4 4-7 4 7 5-4-1 11ZM5 21h14"/>', [...seasons].filter((s) => divisionWinners(s).includes(team.id)).length, "Division Titles") +
      stat(TILE_ICONS["Game of the Year"], all.filter((t) => t.title !== "All Pro").length, "Major Awards") +
      stat('<path d="M4 20h16M6 20v-6h3v6M10.5 20V9h3v11M15 20V5h3v15"/>', mvpPoints ? mvpPoints.toFixed(1) : "—", "League-High Points") +
      stat(TILE_ICONS["League Winner of the Year"], best ? recordText(best) : "—", "Best Record") +
      `<p class="tclegacy">${laurel("left")}<span>A Legacy<br>Built to Last</span>${laurel("right")}</p></div>`;
    const years = [["all", "All Years"], ...[...seasons].sort((a, b) => b - a).map((s) => [s, String(s)])]
      .map(([value, label]) => `<button type="button" data-trophy-year="${value}" aria-pressed="${value === year}">${label}</button>`).join("");
    return `<div class="tcase"><div class="tcbody"><nav class="tcyears" aria-label="Seasons">${years}</nav>` +
      `${cards ? `<ul class="tccards">${cards}</ul>` : empty}</div>${bar}</div>`;
  }

  // The rookie draft picks a team holds and, beside them, its cuts: two cards on its Finances tab.
  // Who holds which cuts is settled once the season is over, so those places are blank until then.
  function pickCard(team) {
    const rows = Object.entries(built.state.picks).map(([year, list]) => {
      const mine = list.filter((p) => p.holder === team.id).sort((a, b) => a.round - b.round);
      const text = mine.map((p) => {
        const round = p.round === 1 ? "1st" : "2nd";
        return p.from === team.id ? round : `${round} (from ${link(p.from)})`;
      }).join(", ");
      return `<tr><td><b>${year}</b></td><td>${text || "None"}</td></tr>`;
    });
    const part = (key) => !G || G.money[key]; // an added league can leave some of these out
    const cuts = (G ? [] : ["Conditional", "Unconditional"]).map((name) => `<tr><td><b>${name}</b></td><td class="num">—</td></tr>`);
    const tokens = bukTokens(team.id);
    cuts.push(`<tr><td><b>BUK Token</b></td><td class="num">${tokens.done ? tokens.held : "—"}</td></tr>`);
    if (!part("picks") && !part("tokens")) return "";
    return `<div class="finpair">` + (!part("picks") ? "" : `<section class="card money fin-picks"><h2><img src="${window.HELMETS.src(team.id)}" alt="">Rookie Draft Picks</h2>` +
      `${table([["Year"], ["Picks held"]], rows)}</section>`) +
      (!part("tokens") ? "" : `<section class="card money fin-cuts"><h2>${G ? "Tokens" : "Cuts &amp; Tokens"}</h2>${table([["Type"], ["Held", 1]], cuts)}` +
      `<p class="note">Updated after the ${L.season} season.</p></section>`) + "</div>";
  }

  // The year chosen on a team's Contracts tab; it starts over on another team.
  let chosen = { team: "", year: L.season };

  // Earlier seasons whose auction results say which team bought whom, newest first.
  const auctionYears = () => Object.keys(window.PAST?.auctions || {}).map(Number)
    .filter((y) => y < L.season && !window.PAST.auctions[y].everyone).sort((a, b) => b - a);

  // A team's roster as it left an earlier season's auction: by position, dearest first.
  function auctionRoster(team, year, picker) {
    const players = window.PAST.auctions[year].players.filter((p) => p.team === team.id)
      .sort((a, b) => POSITIONS.indexOf(a.pos) - POSITIONS.indexOf(b.pos) || b.bid - a.bid || a.pick - b.pick);
    const rows = players.map((p) => `<tr><td>${position(p.pos)}</td><td class="player">` +
      `<button type="button" class="playerlink" data-player="${esc(p.name)}" data-sleeper="${esc(p.sleeper)}"><span class="face" aria-hidden="true">` +
      `${esc(p.name.split(" ").slice(0, 2).map((word) => word[0]).join(""))}` +
      (/^\d+$/.test(p.sleeper) ? `<img src="https://sleepercdn.com/content/nfl/players/thumb/${p.sleeper}.jpg" alt="" referrerpolicy="no-referrer" onerror="this.remove()">` : "") +
      `</span><span><span class="pname">${esc(p.name)}</span></span></button></td>` +
      `<td class="extra">${p.nfl ? badge(p.nfl) + esc(p.nfl) : "—"}</td><td class="num">${amount(p.bid)}</td><td class="num extra">#${p.pick}</td></tr>`);
    const total = players.reduce((sum, p) => sum + p.bid, 0);
    return `<section class="card contracts"><div class="cardhead"><h2>${year} Lineup</h2>${picker}</div>` +
      table([["Pos"], ["Player"], ["NFL", 0, 1], ["Price", 1], ["Pick", 1, 1]], rows) +
      `<p class="note">The roster as bought at the ${year} auction: ${players.length} players for ${money(total)}. ` +
      "It does not show who started each week, or later trades, drops and pickups.</p></section>";
  }

  function teamTab(team, tab) {
    if (chosen.team !== team.id) chosen = { team: team.id, year: L.season };
    if (tab === "lineup") {
      const years = [L.season, ...auctionYears()];
      const shown = years.includes(chosen.year) ? chosen.year : L.season;
      const picker = years.length > 1 ? `<select class="yearpick" id="team-year" aria-label="Lineup year">${years
        .map((y) => `<option value="${y}"${y === shown ? " selected" : ""}>${y} Season</option>`).join("")}</select>` : "";
      if (shown !== L.season) {
        return `<div class="teamcolumns withlineup past"><div class="roster">${auctionRoster(team, shown, picker)}</div>` +
          `${scheduleCard(team, shown)}</div>`;
      }
      const { lineup, bench } = window.LINEUP.render(team, picker);
      return `<div class="teamcolumns withlineup"><div class="roster">${lineup}</div>${scheduleCard(team, L.season)}<div class="benchslot">${bench}</div></div>`;
    }
    if (tab === "matchup") {
      return `<div class="mu-page"><div class="mu-main">${window.LINEUP.versus(team)}</div>` +
        `<aside class="mu-side">${matchupSchedule(team)}${window.LINEUP.insights(team)}</aside></div>`;
    }
    if (tab === "finances") return window.FINANCES.render(team);
    if (tab === "stats") return window.ANALYTICS.team(team);
    if (tab === "history") return window.STATS.career(team) + window.HISTORY.render(team);
    if (tab === "goats") return window.GOATS.render(team);
    if (tab === "hofstats") return window.HOFSTATS.render(team, espn?.teams[team.id]?.players || [], face, allProPicks(),
      [...Object.values(espn?.teams || {}).flatMap((t) => t.players), ...(espn?.free || [])]);
    if (tab === "accolades") return accolades(team);
    if (tab === "kits") return window.KITS.render(team, allTeams(), esc, kitSeason());
    const year = chosen.year;
    const current = year === L.season;
    const players = playersIn(team, year);
    const total = players.reduce((sum, p) => sum + p.salary, 0);
    const dead = !current ? [] : team.dead.map((d) =>
      `<tr><td>${position(d.pos)}</td><td class="player">${playerName(d.player)}</td><td>${esc(E.CUT_LABELS[d.how])}</td><td>` +
      Object.entries(d.charges).map(([y, amount]) => `${y}: ${money(amount)}`).join(", ") + "</td></tr>");
    // Contracts signed at the coming auction, each its own line, even for a player whose old contract was cut.
    const signed = !current ? [] : window.AUCTION.signings(team.id).sort((a, b) => b.salary - a.salary).map((p) =>
      `<tr><td>${position(p.pos)}</td><td class="player">${playerName(p.name)}</td><td class="num">${amount(p.salary)}</td>` +
      `<td class="num">${p.through}</td></tr>`);
    const options = (G ? [L.season] : [...seasons]).sort((a, b) => b - a) // an added league's contracts start with this season
      .map((y) => `<option value="${y}"${y === year ? " selected" : ""}>${y} Season</option>`).join("");
    const picker = `<select class="yearpick" id="team-year" aria-label="Contract year">${options}</select>`;
    const note = current ? "" : `<p class="note">Showing the two- and three-year contracts signed in ${year} (${players.length}, ${money(total)}), ` +
      "under their 2025 team where known, otherwise the team that holds them now. Contracts since cut are not in the sheet. " +
      `NFL team, age and bye are from Sleeper's ${year} data.</p>`;
    return `<div class="teamcolumns withlineup withcontracts"><div class="roster">` +
      `<section class="card contracts"><div class="cardhead"><div><h2>${TERMS ? "Contracts" : "Salaries"}</h2><p>All players on ${team.id === signedIn() ? "your" : "this"} roster and their contract details.</p></div>${picker}</div>${contractsTable(players, year)}${note}</section>` +
      (signed.length ? card(`Signed at the ${L.season + 1} auction`, table([["Pos"], ["Player"], ["Salary", 1], ["Last year", 1]], signed)) : "") +
      (dead.length ? card("Cut players still on the books", table([["Pos"], ["Player"], ["Cut"], ["Charges"]], dead)) : "") +
      `</div>${scheduleCard(team, year)}</div>`;
  }

  // The line under a team's name: its team name if one has been given, or else its division.
  function subtitle(team) {
    return teamName(team.id) || (G ? G.divisionTitle(team.division) : `${team.division} Division`);
  }

  // A coach photo with the person's name under it.
  const coach = (who, src) => `<figure class="coach"><img class="fullphoto" src="${esc(src)}" alt="${esc(who)}"><figcaption class="nohelm">${esc(who)}</figcaption></figure>`;
  // Teams with co-owners: each owner's coach photo, shown side by side at the top of the team's page.
  const COACHES = {
    robby: [["Robby", "photos/robby-full.jpg"], ["Noah", "photos/noah-full.jpg"]],
    "griff-x-lucca": [["Griff", "photos/griff-full.jpg"], ["Lucca", "photos/lucca-full.jpg"]],
  };
  // Teams whose coach photo has come in (League > Coaches). The others show an empty spot until theirs does.
  const COACHED = G ? G.coached : ["wyatt", "trey", "adrian", "marco", "will-t", "diego", "dalton", "ludda", "xavier", "robby", "zane-x-charlie",
    "dylan", "qasim", "rob-t", "griff-x-lucca", "leif"];

  // League > Coaches: every team's logo with its coach photos under it and each person's name under their photo.
  function coachesPage() {
    const club = (t) => teamName(t.id) || t.owner;
    const mountain = '<svg viewBox="0 0 100 40" preserveAspectRatio="none" aria-hidden="true"><path d="M0 40 22 18l10 8 18-20 16 14 10-6 24 26z"/></svg>';
    // All-time regular season records (the same count as the Most Career Wins record), with each team's wins over every opponent.
    const career = (t) => Object.keys(t.seasons).map(Number).reduce((sum, year) => {
      const r = record(t, year);
      for (const [opp, n] of Object.entries(r.beat)) sum.beat[opp] = (sum.beat[opp] || 0) + n;
      return { w: sum.w + r.w, l: sum.l + r.l, pf: sum.pf + r.pf, beat: sum.beat };
    }, { w: 0, l: 0, pf: 0, beat: {} });
    const records = Object.fromEntries(allTeams().map((t) => [t.id, career(t)]));
    // Wins by one group of teams over another, for head to head tiebreaks.
    const beats = (mine, theirs) => mine.reduce((n, a) => n + theirs.reduce((m, b) => m + (records[a.id].beat[b.id] || 0), 0), 0);
    // Teams: most wins first. A tie goes to head to head: first wins over every team in the division tied with them
    // (so a three-way tie works), then wins over each other, then most points scored.
    const tiedWith = (t) => allTeams().filter((x) => x.id !== t.id && x.division === t.division && records[x.id].w === records[t.id].w);
    const best = (a, b) => records[b.id].w - records[a.id].w || beats([b], tiedWith(b)) - beats([a], tiedWith(a)) ||
      beats([b], [a]) - beats([a], [b]) || records[b.id].pf - records[a.id].pf || club(a).localeCompare(club(b));
    // Divisions, top to bottom: most wins by their teams first; a tie goes to the head to head record between the two divisions,
    // then most points scored.
    const members = (d) => allTeams().filter((t) => t.division === d);
    const total = (d, key) => members(d).reduce((n, t) => n + records[t.id][key], 0);
    const divisions = [...L.divisions].sort((a, b) => total(b, "w") - total(a, "w") ||
      beats(members(b), members(a)) - beats(members(a), members(b)) || total(b, "pf") - total(a, "pf"));
    const card = (t) => {
      const people = COACHES[t.id] || [[t.owner, COACHED.includes(t.id) ? t.photoFull : ""]];
      const photos = people.map(([who, src]) => src
        ? `<figure><img src="${esc(src)}" alt="${esc(who)}" loading="lazy"><figcaption class="nohelm">${esc(who)}</figcaption></figure>`
        : `<figure class="tbd">${mountain}<span>TBD</span></figure>`).join("");
      return `<a class="coachcard${people.length > 1 ? " pair" : ""}" href="#teams/${t.id}" ${tone(t.division)}>` +
        `<img class="coachlogo" src="${esc(window.HELMETS.logo(t.id))}" alt=""><p class="coachteam nohelm">${esc(club(t))}</p><div class="coachphotos">${photos}</div></a>`;
    };
    // One row per division.
    const cards = divisions.map((d) => `<section class="coachdiv" ${tone(d)}><h2 class="nohelm">${esc(G ? G.divisionTitle(d) : `${d} Division`)}</h2>` +
      `<div class="coachrow">${members(d).sort(best).map(card).join("")}</div></section>`).join("");
    return `<header class="coachtop"><p class="coachkick"><img src="art/laurel.svg" alt="">MPFFL</p><h1>Coaches</h1>` +
      `<p class="coachsub">The coaches of every MPFFL team</p></header><div class="coachgrid">${cards}</div>`;
  }


  // "mine" is the My Team page: the same layout, with a menu for choosing which team is yours.
  function teamPage(team, wanted, mine = false) {
    const now = L.season;
    const first = TEAM_TABS[0][0];
    // Old addresses: the Roster tab became Lineup, and picks moved onto Finances.
    const asked = { roster: "lineup", picks: "finances" }[wanted] || wanted;
    const tab = TEAM_TABS.some(([key]) => key === asked) ? asked : first;
    const base = mine ? "#my" : `#teams/${team.id}`;
    const tabs = TEAM_TABS.map(([key, label]) =>
      `<a href="${base}${key === first ? "" : "/" + key}"${key === tab ? ' aria-current="page"' : ""}>${label}</a>`).join("");
    const choices = allTeams().sort((a, b) => a.name.localeCompare(b.name))
      .map((t) => `<option value="${t.id}"${t.id === team.id ? " selected" : ""}>${esc(t.name)}</option>`).join("");
    // An account with a team opens on it; only visitors and this computer pick one from the menu.
    const owner = mine && !(ONLINE && window.ACCOUNT.team()) ? `<label class="myteam">Your team <select class="yearpick" id="my-team">${choices}</select></label>` : "";
    return `<div class="teamhero" ${tone(team.division)}>` +
      (COACHES[team.id] ? `<div class="fullslot${COACHES[team.id].length > 1 ? " pair" : ""}">${COACHES[team.id].map(([who, src]) => coach(who, src)).join("")}</div>`
        : team.photoFull ? `<div class="fullslot">${coach(team.owner || team.name, team.photoFull)}</div>`
        : team.photo ? `<div class="crest portrait"><img src="${esc(team.photo)}" alt="${esc(team.name)}"></div>`
        : '<div class="crest"><svg viewBox="0 0 64 52" aria-hidden="true"><path d="M8 14l13 12 11-19 11 19 13-12-6 27H14ZM14 45h36v5H14Z"/>' +
          '<circle cx="8" cy="11" r="4"/><circle cx="32" cy="5" r="4"/><circle cx="56" cy="11" r="4"/></svg></div>') +
      `<div class="who${mine ? " hasbook" : ""}">${heading(team, mine)}</div>` +
      `</div><div class="tabs teamtabs">${tabs}${owner}</div>${teamTab(team, tab)}`;
  }

  /* The big line of a team's page: its helmet and team name, with the owner's name under it. A team with no team name
     yet keeps the owner's name big, with its division under it. */
  function heading(team, mine) {
    const club = teamName(team.id);
    const book = mine ? notebookButton() : "";
    const helmet = window.HELMETS.has(team.id) ? `<img class="helm big" data-helm="${team.id}" src="${window.HELMETS.now(team.id)}" alt="${esc(team.name)} helmet">` : "";
    if (!club) return `<h1${team.name.length > 9 ? ' class="long"' : ""}>${esc(team.name)}${book}</h1><p>${helmet}${esc(subtitle(team))}</p>`;
    // The big line shows the team's logo; a team without one shows its helmet.
    const mark = window.HELMETS.hasLogo(team.id) ? `<img class="tlogo" src="${window.HELMETS.logo(team.id)}" alt="${esc(club)} logo">` : helmet;
    return `<h1 class="teamline nohelm${club.length > 16 ? " long" : ""}">${mark}<span>${esc(club)}</span>${book}</h1>${COACHES[team.id] || team.photoFull ? "" : `<p class="nohelm">${esc(team.name)}</p>`}`; // a coach photo has the name under it
  }

  // The notebook icon beside the name on My Team, with how many players are flagged.
  function notebookButton() {
    const n = window.NOTEBOOK.count();
    return `<a class="notebookbtn" href="#notebook" title="Notebook" aria-label="Notebook, ${n} flagged ${n === 1 ? "player" : "players"}">` +
      '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 3v18M12 8h4M12 12h4M12 16h3"/></svg>' +
      `${n ? `<b>${n}</b>` : ""}</a>`;
  }


  /* ---------- awards page ---------- */

  let awardYear = 0; // the Awards page has its own year menu; it opens on the newest season with a champion
  // The six cards under the champion, in order. Any other award is added once it has a winner.
  const AWARD_CARDS = ["MVP", "Coach of the Year", "Super Bowl MVP", "League Winner of the Year", "Game of the Year", "Runner Up", "The 8/9 Classic",
    "Comeback Team of the Year"].filter((title) => !G || title !== "The 8/9 Classic"); // (that game is MPFFL's own)
  const OPEN_AWARDS = 0; // boxes held for awards that have not been chosen yet
  // Not boxes on Award Winners any more: the runner up is a figure on the champion's banner. Award History still lists them.
  const NOT_BOXED = ["Runner Up", "The 8/9 Classic"];
  // Awards that need explaining, and the first season of those that did not exist from the start.
  // The 8/9 Classic was one Week 15 game in 2026, and is a 3-game series in Weeks 15–17 from 2027.
  const AWARD_NOTES = { "Super Bowl MVP": "The champion’s starter who scores the most points in the Super Bowl", "The 8/9 Classic": "Winner of the 8/9 Classic between the 8th and 9th pick teams (Week 15 in 2026, a 3-game series in Weeks 15–17 from 2027)" };
  const AWARD_STARTS = { "The 8/9 Classic": 2026 };
  const noWinner = (title, year) => (year < AWARD_STARTS[title] ? "No game played" : "Not yet awarded");
  const AWARD_VIEWS = [
    ["", "Award Winners", '<path d="M10 5h12v8a6 6 0 0 1-12 0ZM10 8H5c0 5 2 7 6 7M22 8h5c0 5-2 7-6 7M16 19v6M10 27h12"/>'],
    ["history", "Award History", '<circle cx="16" cy="16" r="12"/><path d="M16 9v7l5 3"/>'],
    ["records", "Records", '<path d="M7 27v-8M16 27V12M25 27V5"/>'],
  ];
  const lined = (paths) => `<svg viewBox="0 0 32 32" aria-hidden="true">${paths}</svg>`;
  const AWARD_ICONS = {
    "MVP": lined('<path d="M10 5h12v8a6 6 0 0 1-12 0ZM10 8H5c0 5 2 7 6 7M22 8h5c0 5-2 7-6 7M16 19v6M10 27h12"/>'),
    "Coach of the Year": lined('<path d="M16 4l10 4v8c0 6-4 10-10 12-6-2-10-6-10-12V8ZM16 11v10M11 16h10"/>'),
    Champion: lined('<path d="M5 22C3 12 12 3 27 5c2 15-7 24-17 22ZM11 21l10-10M13 15l4 4M17 11l4 4"/>'),
    "Super Bowl MVP": lined('<path d="M16 4l3.600 7.800 8.400 1-6.200 5.800 1.700 8.400L16 22.800 8.500 27l1.700-8.400L4 12.800l8.400-1Z"/>'),
    "League Winner of the Year": lined('<path d="M5 11l5.5 5L16 7l5.5 9 5.5-5-3 13H8ZM8 28h16"/>'),
    "Game of the Year": lined('<path d="M10 10h12c4 0 7 5 7 11 0 5-4 5-6 2l-2-3H11l-2 3c-2 3-6 3-6-2 0-6 3-11 7-11ZM11 13v5M8.500 15.500h5"/><circle cx="21" cy="14" r="1"/><circle cx="23.500" cy="17" r="1"/>'),
    "Runner Up": '<i class="laurelicon" aria-hidden="true"></i>',
    "The 8/9 Classic": lined('<path d="M7 25C5 15 13 5 25 7c2 10-6 20-18 18ZM12.500 19.500l7-7M13.500 15.500l3 3M16.500 12.500l3 3"/>'),
    "Comeback Team of the Year": lined('<path d="M4 24l8-9 5 4L28 8M20 8h8v8"/>'),
    shield: lined('<path d="M16 4l10 4v8c0 6-4 10-10 12-6-2-10-6-10-12V8Z"/>'),
    flame: lined('<path d="M16 28c-5 0-9-3.500-9-8.500 0-4 3-6.500 5-9 1.500-2 2-4 2-6.500 4 2.500 6.500 6 6 10 1.500-.500 2.500-2 3-3.500 1.500 2.500 2 5.500 2 9C25 24.500 21 28 16 28Z"/>'),
    slide: lined('<path d="M4 8l8 9 5-4 11 11M20 24h8v-8"/>'),
    other: lined('<circle cx="16" cy="12" r="8"/><path d="M11 18.500L9 28l7-4 7 4-2-9.500"/>'),
  };
  const NOBODY = '<span class="awardface nobody" aria-hidden="true"><svg viewBox="0 0 64 64">' +
    '<circle cx="32" cy="25" r="12"/><path d="M9 64c1-16 10-23 23-23s22 7 23 23Z"/></svg></span>';

  const ownerNamed = (value) => allTeams().find((t) => namesTeam(value, t));
  const ownerLink = (value) => {
    const team = ownerNamed(value);
    return team ? `<a href="#teams/${team.id}">${esc(team.name === team.owner ? value : team.name)}</a>` : esc(value);
  };
  const teamFace = (value) => {
    const team = ownerNamed(value);
    return `<span class="awardface">${team ? avatar(team) : ""}</span>`;
  };

  // The runner up is whoever lost the Super Bowl, so it comes from the scores.
  function runnerUp(year) {
    for (const team of allTeams()) {
      const game = (team.seasons[year] || []).find((g) => g.round === "Title" && g.pf !== null && g.pf < g.pa);
      if (game) return { team, game };
    }
    return null;
  }

  // What the facts beside a winner's name say. A fact marked { under } goes on its own line.
  function awardDetail(row) {
    if (row.Preseason) return [`Rank ${esc(row.Preseason)} → ${esc(row["End of season"])}`, row.Owner ? ownerLink(row.Owner) : ""];
    if (row.Loser) {
      const [week, ...score] = String(row.Game || "").split(", ");
      const plain = /^Week /.test(week); // a playoff round's name is long, so it goes on its own line
      return [`Beat ${ownerLink(row.Loser)}${week && plain ? ` · ${esc(week)}` : ""}`, week && !plain ? { under: esc(week) } : "",
        score.length ? { under: esc(score.join(", ").replace("–", " – ")) } : ""];
    }
    // The column that names the winner is already the card's heading.
    const named = row.Player ? "Player" : OWNER_COLUMNS.find((c) => row[c]);
    return Object.entries(row).filter(([c, v]) => v && c !== "Year" && c !== named)
      .map(([c, v]) => OWNER_COLUMNS.includes(c) ? ownerLink(v) : c === "Points Scored" ? `${esc(v)} points`
        : c === "Fantasy Points" ? `${esc(v)} points` : c === "Record" ? `${esc(v)} record` : `${esc(c)}: ${esc(v)}`);
  }

  // Everyone who won an award in a season: their picture, name and facts.
  function winners(title, year) {
    const rows = awardRows().filter((a) => a.title === title && Number(a.row.Year) === year);
    if (!rows.length && title === "Runner Up") {
      const found = runnerUp(year);
      if (!found) return [];
      const { team, game } = found;
      return [{ picture: teamFace(team.owner), name: link(team.id), plain: team.name,
        facts: [`Lost the Super Bowl ${game.pf.toFixed(2)}–${game.pa.toFixed(2)}`] }];
    }
    return rows.map(({ row }) => {
      if (row.Player) {
        const team = ownerNamed(row.Team || row.Owner || row.Coach || "");
        return { picture: `<span class="awardface">${(team && jerseyFace(row.Player, team.id)) || face(row.Player)}</span>`, name: awardPlayer(row.Player),
          plain: SPELLING[row.Player] || row.Player, facts: awardDetail(row) };
      }
      const who = row.Team || row.Coach || row.Winner || row.Owner || "";
      return { picture: teamFace(who), name: ownerLink(who), plain: who, facts: awardDetail(row) };
    });
  }

  const awardTitles = (year) => [...AWARD_CARDS.filter(gives), ...L.awards.map((a) => a.title)
    .filter((t) => t !== "Champion" && !AWARD_CARDS.includes(t) && (year === undefined || winners(t, year).length || (year === L.season && Object.hasOwn(newAwards(), t))))];
  // Awards an added league's admin made up, which show this season before anyone has won them: { name: requirements }.
  const newAwards = () => (G || window.BRAND)?.madeUp?.() || {};

  // The colour of the stripe under each card's title, by the award or the picture on the card.
  const AWARD_TONES = { "MVP": "#4a8bd8", "Coach of the Year": "#1f6b3a", "Super Bowl MVP": "#6a3d9c", "League Winner of the Year": "#6a3d9c",
    "Game of the Year": "#c8962e", "Comeback Team of the Year": "#7a5a2e", "Runner Up": "#8c8c8c", "The 8/9 Classic": "#a5552a",
    shield: "#4a8bd8", flame: "#c4572b", slide: "#8e2b2b" };
  // kind picks the picture and colour.
  // How an award's name is written on the page (the sheet and the votes keep "Runner Up" and "All Pro").
  const shownTitle = (title) => String(title).replace(/^Runner Up$/, "Runner-up").replace(/^All Pro\b/, "All-Pro");
  const awardTile = (title, body, kind = title) => `<section class="awardcard" style="--tone: ${AWARD_TONES[kind] || "#c8962e"}">` +
    `<header><span class="awardicon">${AWARD_ICONS[kind] || AWARD_ICONS.other}</span><h2>${esc(shownTitle(title))}</h2></header>${body}</section>`;
  function awardEntry(picture, name, season, facts = []) {
    const beside = facts.filter((f) => f && !f.under).map((f) => `<em class="fact">${f}</em>`).join('<i class="sep">|</i>');
    const under = facts.filter((f) => f?.under).map((f) => `<p>${f.under}</p>`).join("");
    return `<div class="awardwinner">${picture}<div><b>${name}</b><span>${esc(season)}</span>${beside ? `<p>${beside}</p>` : ""}${under}</div></div>`;
  }

  const grouped = (v) => (/^\d{4,}$/.test(v) ? Number(v).toLocaleString("en-US") : v);
  function championBanner(year) {
    const row = awardRows().find((a) => a.title === "Champion" && Number(a.row.Year) === year)?.row;
    const team = row && ownerNamed(row.Team);
    // The runner up (who lost the Super Bowl) comes from the scores, and follows Points Against.
    const second = row ? runnerUp(year) : null;
    const stats = row ? [["Record", "Record"], ["Points Scored", "Points For"], ["Points Against", "Points Against"]]
      .filter(([column]) => row[column])
      .map(([column, label]) => `<div><dt>${label}</dt><dd>${esc(grouped(row[column]))}</dd></div>`).join("") +
      (second ? `<div><dt>Runner-up</dt><dd>${link(second.team.id)}</dd></div>` : "") : "";
    // The champion's photo sits in the gold ring; their initial shows if there is no photo.
    const shot = team ? `<span class="champshot">${esc(team.name[0])}${duoPhotos(team) || (ownerPhoto(team) ? `<img src="${esc(ownerPhoto(team))}" alt="" onerror="this.remove()">` : "")}</span>`
      : '<span class="champshot">?</span>';
    return `<section class="champbox"><span class="champcup" aria-hidden="true"></span>${shot}<p class="kicker">League Champion</p>` +
      `<h2>${row ? ownerLink(row.Team) : "Not Yet Awarded"}</h2><p class="year">${year} Season</p>${stats ? `<dl>${stats}</dl>` : ""}</section>`;
  }

  // The Awards page's seasons. An added league has this season, and any before it that has a winner (its admin can add them for
  // any year on the Branding page). Those past seasons show only the awards that were won.
  const awardSeasons = () => (G ? [L.season, ...new Set(awardRows().map((a) => Number(a.row.Year)).filter((y) => y > 0 && y < L.season).sort((a, b) => b - a))] : seasons);
  const short = (text) => (text ? esc(text.length > 90 ? `${text.slice(0, 88).trim()}…` : text) : "");
  const wonOnly = (year) => Boolean(G) && year < L.season;

  function awardWinners() {
    const past = wonOnly(awardYear);
    const cards = awardTitles(awardYear).filter((title) => !NOT_BOXED.includes(title) && (!past || winners(title, awardYear).length)).map((title) => {
      const found = winners(title, awardYear);
      return awardTile(title, found.length
        ? found.map((w) => awardEntry(w.picture, w.name, `${awardYear} Season`, w.facts)).join("")
        : awardEntry(NOBODY, noWinner(title, awardYear), `${awardYear} Season`,
          [awardYear < AWARD_STARTS[title] ? "" : AWARD_NOTES[title] || short(newAwards()[title])]), title);
    });
    const open = Array(OPEN_AWARDS).fill(awardTile("New Award", awardEntry(NOBODY, "Coming soon", `${awardYear} Season`)));
    if (past) return `${winners("Champion", awardYear).length ? championBanner(awardYear) : ""}<div class="awardgrid">${cards.join("")}</div>`;
    return `${championBanner(awardYear)}<div class="awardgrid">${[...cards, ...open].join("")}</div>${allProSections(awardYear)}`;
  }

  const ORDINALS = ["1st", "2nd"]; // the All Pro teams
  // Seasons with no All Pro vote: the teams are the best at each position by that season's points, from past.js.
  const ALL_PRO_BY_RANK = [2025];
  function rankedAllPro(year) {
    const pool = ALL_PRO_BY_RANK.includes(year) && window.PAST?.seasons?.[year];
    if (!pool) return null;
    const plain = (name) => name.replace(/ (Sr\.|Jr\.|II|III|IV)$/, "");
    const owners = new Map(Object.entries(window.HALL?.past?.[year] || {}).flatMap(([team, players]) => players.map((p) => [plain(p.name), team])));
    return [0, 1].map((which) => [["QB", 1], ["RB", 1], ["WR", 1], ["TE", 1], ["K", 1]].flatMap(([pos, picks]) =>
      pool.filter((p) => p.pos === pos).sort((a, b) => b.points - a.points).slice(which * picks, (which + 1) * picks)
        .map((p, i) => [pos, { name: p.name, team: owners.get(plain(p.name)), rank: `${pos}${which * picks + i + 1}`,
          sleeper: sleeperIds[p.name] || window.PLAYERS?.find((x) => x[1] === pos && plain(x[0]) === plain(p.name))?.[3] || "" }])));
  }

  // A season's two All Pro teams, or none in a league that doesn't have them.
  const allProOf = (year) => (gives("All Pro") ? rankedAllPro(year) || window.AWARD_VOTING.allProTeams(year) : []);

  // Looks up a player's All Pro picks, as { year, team: 1 or 2 }.
  function allProPicks() {
    const plain = (name) => name.toLowerCase().replace(/ (sr\.?|jr\.?|ii|iii|iv)$/, "");
    const picks = new Map();
    for (const year of seasons) {
      allProOf(year).forEach((squad, which) => {
        for (const [, p] of squad) if (p) picks.set(plain(p.name), [...(picks.get(plain(p.name)) || []), { year, team: which + 1 }]);
      });
    }
    return (name) => picks.get(plain(name)) || [];
  }

  // The All Pro 1st Team under the awards, and the 2nd under that. They fill in when Awards Voting is over.
  function allProSections(year) {
    return allProOf(year).map((team, which) => {
      const spots = team.map(([pos, p]) => {
        if (!p) return `<li><i>${pos}</i>${NOBODY}<b>Not yet awarded</b></li>`;
        const photo = /^\d+$/.test(p.sleeper) ? `<img src="https://sleepercdn.com/content/nfl/players/thumb/${p.sleeper}.jpg" alt="" referrerpolicy="no-referrer" onerror="this.remove()">` : "";
        const owner = allTeams().find((t) => t.id === p.team);
        const initials = esc(p.name.split(" ").slice(0, 2).map((word) => word[0]).join(""));
        return `<li><i>${pos}</i><span class="awardface">${jerseyFace(p.name, p.team) || `<span class="face" aria-hidden="true">${initials}${photo}</span>`}</span>` +
          `<b><button type="button" class="playerlink nohelm" data-player="${esc(p.name)}" data-sleeper="${esc(p.sleeper)}">${esc(p.name)}</button></b>` +
          `${owner ? `<em>${link(owner.id)}</em>` : ""}${p.rank ? "" : `<small>${esc(p.stats[0][0])} points</small>`}</li>`;
      }).join("");
      return awardTile(`All-Pro ${ORDINALS[which]} Team`, `<ol class="allprolist">${spots}</ol>`, which ? "shield" : "Super Bowl MVP")
        .replace('class="awardcard"', 'class="awardcard allproteam"');
    }).join("");
  }

  // Every season side by side, newest first.
  function awardHistory() {
    const titles = ["Champion", ...awardTitles()];
    const shown = awardSeasons();
    const rows = titles.map((title) => `<tr><th scope="row"><span class="awardicon">` +
      `${AWARD_ICONS[title] || AWARD_ICONS.other}</span>${esc(shownTitle(title))}</th>` +
      shown.map((year) => {
        const found = winners(title, year);
        return `<td>${found.length ? found.map((w) => `<div class="pastwinner">${w.picture}${w.name}</div>`).join("") : `<span class="none">${wonOnly(year) ? "—" : noWinner(title, year)}</span>`}</td>`;
      }).join("") + "</tr>");
    const wide = shown.length > 2; // too many seasons for a narrow screen: the table slides sideways
    return `<section class="card awardhistory"${wide ? ` style="overflow-x: auto"` : ""}><table${wide ? ` style="min-width: ${120 + shown.length * 130}px"` : ""}><thead><tr><th scope="col"${wide ? ` style="width: min(240px, 32vw)"` : ""}>Award</th>` +
      `${shown.map((y) => `<th scope="col">${y} Season</th>`).join("")}</tr></thead><tbody>${rows.join("")}</tbody></table></section>`;
  }

  // The Records tab's menu. "All Records" shows every box; each other choice shows its own, in this order.
  const RECORD_GROUPS = [
    ["all", "All Records"],
    ["scoring", "Scoring", ["Highest Score", "Lowest Score", "Highest Playoff Score", "Most Points in a Season",
      "Fewest Points in a Season", "Most Career Points", "Most Weekly High Scores", "Most Weekly Low Scores",
      "Most 150-Point Games", "Most Games Under 100", "Lowest Playoff Score", "Most Playoff Points",
      "Longest 100-Point Streak"]],
    ["games", "Single Games", ["Biggest Win", "Closest Win", "Highest Scoring Game", "Lowest Scoring Game",
      "Most Points in a Loss", "Fewest Points in a Win", "Closest Playoff Win"]],
    ["wins", "Wins & Streaks", ["Most Career Wins", "Best Season Record", "Worst Season Record", "Longest Win Streak",
      "Longest Losing Streak", "Most Close Wins",
      "Best Start to a Season", "Most Career Losses", "Most Close Losses"]],
    ["defense", "Defense & Margins", ["Most Points Against", "Fewest Points Against", "Best Point Differential",
      "Worst Point Differential", "Most 50-Point Wins", "Most 50-Point Losses", "Most Career Points Against"]],
  ];
  let recordGroup = "all";
  let recordTeam = ""; // a team id shows that team's own marks; empty shows the league records

  // League records, worked out from every weekly score on file.
  function leagueRecords() {
    const games = allTeams().flatMap((team) => Object.entries(team.seasons).flatMap(([year, list]) =>
      list.filter((g) => g.pf !== null).map((g) => ({ ...g, team, year: Number(year) }))));
    const lines = allTeams().flatMap((team) => Object.keys(team.seasons).map(Number)
      .map((year) => ({ team, year, ...record(team, year) })).filter((r) => r.w + r.l + r.t));
    const when = (g) => `${g.year} ${g.round ? ROUND_NAMES[g.round] : `Week ${g.week}`}`;
    // The leader of a list, with anyone level with it counted. With a team chosen it is that team's best,
    // and "held" says whether it is also the league record.
    const top = (list, score, mark = score) => {
      const sorted = [...list].sort((a, b) => score(b) - score(a));
      const own = recordTeam ? sorted.filter((x) => x.team.id === recordTeam) : sorted;
      if (!own.length) return null;
      const level = (x) => Math.abs(mark(x) - mark(own[0])) < 1e-9;
      return { first: own[0], level: own.filter(level).length - 1, held: Boolean(recordTeam) && level(sorted[0]) };
    };
    const wins = games.filter((g) => g.pf > g.pa);
    const share = (r) => (r.w + r.t / 2) / (r.w + r.l + r.t);
    // A season still being played cannot hold the best record yet.
    const full = lines.filter((r) => r.w + r.l + r.t >= L.regularWeeks);
    const score = (g) => `${g.pf.toFixed(2)}–${g.pa.toFixed(2)} vs ${link(g.opponent)}`;
    const soFar = (r) => (r.w + r.l + r.t < L.regularWeeks ? `${r.year} Season so far` : `${r.year} Season`);
    const losses = games.filter((g) => g.pf < g.pa);
    // Runs of regular season games that all pass a test (a win, a loss, a score), one season at a time.
    const streaks = (test) => lines.flatMap(({ team, year }) => {
      const played = team.seasons[year].filter((g) => g.pf !== null && !g.round && g.week <= L.regularWeeks)
        .sort((a, b) => a.week - b.week);
      const runs = [];
      let run = null;
      for (const g of played) {
        if (test(g)) {
          if (!run) runs.push(run = { team, year, n: 0, from: g.week });
          run.n += 1;
          run.to = g.week;
        } else run = null;
      }
      if (run && played.length < L.regularWeeks) run.going = true;
      return runs;
    });
    // Between runs of the same length, the earlier one set the mark.
    const won = (g) => g.pf > g.pa;
    const lost = (g) => g.pf < g.pa;
    const longest = (test, only = () => true) => top(streaks(test).filter(only), (r) => r.n * 1e6 - r.year * 100 - r.from, (r) => r.n);
    const span = (r) => `${r.year} Weeks ${r.from}–${r.to}`;
    const some = (n, one, more = `${one}s`) => `${n} ${n === 1 ? one : more}`; // "1 win", "2 wins"
    const inARow = (r, ...what) => [`${some(r.n, ...what)} in a row`, ...(r.going ? ["Still going"] : [])];
    // Career marks add every season together. Points through the sheet's last season are its own totals,
    // so they match each team's Stats tab.
    const careers = allTeams().map((team) => {
      const mine = lines.filter((r) => r.team === team);
      const old = L.legacy?.teams[team.id];
      const sum = (list, key) => list.reduce((total, r) => total + r[key], 0);
      const points = (key) => (old ? old[key] + sum(mine.filter((r) => r.year > L.legacy.through), key) : sum(mine, key));
      const count = (test) => games.filter((g) => g.team === team && test(g)).length;
      return { team, w: sum(mine, "w"), l: sum(mine, "l"), t: sum(mine, "t"), pf: points("pf"), pa: points("pa"),
        big: count((g) => g.pf >= 150), small: count((g) => g.pf < 100),
        blowouts: count((g) => g.pf - g.pa >= 50), squeakers: count((g) => g.pf > g.pa && g.pf - g.pa < 5),
        blownOut: count((g) => g.pa - g.pf >= 50), heartbreaks: count((g) => g.pa > g.pf && g.pa - g.pf < 5),
        playoffPoints: games.filter((g) => g.team === team && g.round && g.round !== "Consolation")
          .reduce((total, g) => total + g.pf, 0) };
    });
    // The top and bottom score of each finished regular season week, counted for the teams that had them.
    const weekly = {};
    for (const g of games) {
      if (!g.round && g.week <= L.regularWeeks) (weekly[`${g.year}-${g.week}`] ||= []).push(g);
    }
    const marks = (team, pick) => Object.values(weekly).filter((week) => week.length === L.teams.length &&
      week.some((g) => g.team === team && g.pf === pick(...week.map((x) => x.pf)))).length;
    for (const r of careers) {
      r.highs = marks(r.team, Math.max);
      r.lows = marks(r.team, Math.min);
    }
    const margin = (r) => r.pf - r.pa;
    const signed = (n) => `${n < 0 ? "\u2212" : "+"}${Math.abs(n).toFixed(2)}`;
    const allTime = () => "All Time";
    const playoffGames = games.filter((g) => g.round && g.round !== "Consolation");
    const items = [
      ["Super Bowl MVP", "Highest Score", top(games, (g) => g.pf), (g) => [`${g.pf.toFixed(2)} points`], when],
      ["other", "Lowest Score", top(games, (g) => -g.pf), (g) => [`${g.pf.toFixed(2)} points`], when],
      ["MVP", "Biggest Win", top(wins, (g) => g.pf - g.pa), (g) => [`By ${(g.pf - g.pa).toFixed(2)}`, score(g)], when],
      ["Game of the Year", "Closest Win", top(wins, (g) => g.pa - g.pf), (g) => [`By ${(g.pf - g.pa).toFixed(2)}`, score(g)], when],
      ["League Winner of the Year", "Most Points in a Season", top(lines, (r) => r.pf), (r) => [`${r.pf.toFixed(2)} points`, "Regular season"], soFar],
      ["Runner Up", "Best Season Record", top(full, (r) => share(r) * 1e7 + r.pf / 100), (r) => [recordText(r), "Regular season"], soFar],
      ["The 8/9 Classic", "Highest Scoring Game", top(wins, (g) => g.pf + g.pa), (g) => [`${(g.pf + g.pa).toFixed(2)} combined`, score(g)], when],
      ["Runner Up", "Most Points in a Loss", top(losses, (g) => g.pf), (g) => [`${g.pf.toFixed(2)} points`, score(g)], when],
      ["Coach of the Year", "Fewest Points in a Win", top(wins, (g) => -g.pf), (g) => [`${g.pf.toFixed(2)} points`, score(g)], when],
      ["flame", "Longest Win Streak", longest(won), (r) => inARow(r, "win"), span],
      ["slide", "Longest Losing Streak", longest(lost), (r) => inARow(r, "loss", "losses"), span],
      ["other", "Fewest Points in a Season", top(full, (r) => -r.pf), (r) => [`${r.pf.toFixed(2)} points`, "Regular season"], soFar],
      ["MVP", "Most Career Wins", top(careers, (r) => r.w * 1000 - r.l, (r) => r.w), (r) => [some(r.w, "win"), `${recordText(r)} regular season`], allTime],
      ["League Winner of the Year", "Most Career Points", top(careers, (r) => r.pf), (r) => [`${r.pf.toFixed(2)} points`, "Regular season"], allTime],
      ["Super Bowl MVP", "Most 150-Point Games", top(careers, (r) => r.big), (r) => [some(r.big, "game"), "Includes playoffs"], allTime],
      ["The 8/9 Classic", "Highest Playoff Score", top(playoffGames, (g) => g.pf), (g) => [`${g.pf.toFixed(2)} points`, score(g)], when],
      ["shield", "Most Points Against", top(lines, (r) => r.pa), (r) => [`${r.pa.toFixed(2)} points against`, "Regular season"], soFar],
      ["slide", "Worst Season Record", top(full, (r) => -share(r) * 1e7 - r.pf / 100, share), (r) => [recordText(r), "Regular season"], soFar],
      ["The 8/9 Classic", "Lowest Scoring Game", top(wins, (g) => -g.pf - g.pa), (g) => [`${(g.pf + g.pa).toFixed(2)} combined`, score(g)], when],
      ["flame", "Most Weekly High Scores", top(careers, (r) => r.highs), (r) => [some(r.highs, "week"), "Regular season"], allTime],
      ["slide", "Most Weekly Low Scores", top(careers, (r) => r.lows), (r) => [some(r.lows, "week"), "Regular season"], allTime],
      ["Comeback Team of the Year", "Best Point Differential", top(full, margin), (r) => [signed(margin(r)), "Regular season"], soFar],
      ["other", "Worst Point Differential", top(full, (r) => -margin(r)), (r) => [signed(margin(r)), "Regular season"], soFar],
      ["shield", "Fewest Points Against", top(full, (r) => -r.pa), (r) => [`${r.pa.toFixed(2)} points against`, "Regular season"], soFar],
      ["slide", "Most Games Under 100", top(careers, (r) => r.small), (r) => [some(r.small, "game"), "Includes playoffs"], allTime],
      ["other", "Lowest Playoff Score", top(playoffGames, (g) => -g.pf), (g) => [`${g.pf.toFixed(2)} points`, score(g)], when],
      ["Game of the Year", "Closest Playoff Win", top(playoffGames.filter((g) => g.pf > g.pa), (g) => g.pa - g.pf), (g) => [`By ${(g.pf - g.pa).toFixed(2)}`, score(g)], when],
      ["MVP", "Most 50-Point Wins", top(careers, (r) => r.blowouts), (r) => [`${some(r.blowouts, "win")} by 50 or more`, "Includes playoffs"], allTime],
      ["Coach of the Year", "Most Close Wins", top(careers, (r) => r.squeakers), (r) => [`${some(r.squeakers, "win")} by under 5`, "Includes playoffs"], allTime],
      ["shield", "Most Career Points Against", top(careers, (r) => r.pa), (r) => [`${r.pa.toFixed(2)} points against`, "Regular season"], allTime],
      ["League Winner of the Year", "Most Playoff Points", top(careers, (r) => r.playoffPoints), (r) => [`${r.playoffPoints.toFixed(2)} points`, "Playoff games"], allTime],
      ["flame", "Longest 100-Point Streak", longest((g) => g.pf >= 100), (r) => inARow(r, "game of 100 or more", "games of 100 or more"), span],
      ["Comeback Team of the Year", "Best Start to a Season", longest(won, (r) => r.from === 1),
        (r) => [`${r.n}-0 to open the season`, ...(r.going ? ["Still going"] : [])], span],
      ["slide", "Most Career Losses", top(careers, (r) => r.l * 1000 - r.w, (r) => r.l), (r) => [some(r.l, "loss", "losses"), `${recordText(r)} regular season`], allTime],
      ["Coach of the Year", "Most Close Losses", top(careers, (r) => r.heartbreaks), (r) => [`${some(r.heartbreaks, "loss", "losses")} by under 5`, "Includes playoffs"], allTime],
      ["other", "Most 50-Point Losses", top(careers, (r) => r.blownOut), (r) => [`${some(r.blownOut, "loss", "losses")} by 50 or more`, "Includes playoffs"], allTime],
    ];
    const wanted = RECORD_GROUPS.find(([key]) => key === recordGroup)?.[2];
    const shown = wanted ? wanted.map((name) => items.find((item) => item[1] === name)).filter(Boolean) : items;
    return `<div class="awardgrid">${shown.map(([icon, title, best, facts, season]) => {
      const tile = (body) => awardTile(title, body, icon);
      if (!best) {
        const team = allTeams().find((t) => t.id === recordTeam);
        return tile(team ? awardEntry(teamFace(team.owner), link(team.id), "None yet") : awardEntry(NOBODY, "No games yet", "All time"));
      }
      const entry = best.first;
      const held = best.held ? ['<strong class="recordheld">League record</strong>'] : [];
      // Level marks belong to other holders in the league view, and to the same team in a team's view.
      const more = !best.level ? [] : [recordTeam ? `${best.level + 1} times` : `Tied with ${best.level} more`];
      return tile(awardEntry(teamFace(entry.team.owner), link(entry.team.id), season(entry), [...held, ...facts(entry), ...more]));
    }).join("")}</div><p class="divnote">From the weekly scores. Single-game records include the playoffs; season records, career marks, weekly marks and streaks are regular season only. Playoff points and the counts of 150-point games, games under 100, 50-point results and close results include the playoffs. Streaks count within one season. Best and worst records and differentials, and the fewest-points marks, count finished seasons.</p>`;
  }

  function awardsPage(wanted) {
    const view = AWARD_VIEWS.some(([key]) => key === wanted) ? wanted : "";
    awardYear ||= seasons.find((s) => awardRows().some((a) => a.title === "Champion" && Number(a.row.Year) === s)) || L.season;
    const listed = awardSeasons();
    const years = listed.map((s) => `<option value="${s}"${s === awardYear ? " selected" : ""}>${s} Season</option>`).join("");
    const tabs = AWARD_VIEWS.map(([key, label, icon]) =>
      `<a href="#awards${key ? "/" + key : ""}"${key === view ? ' aria-current="page"' : ""}>${lined(icon)}<span>${label}</span></a>`).join("");
    const groups = RECORD_GROUPS.map(([key, label]) =>
      `<option value="${key}"${key === recordGroup ? " selected" : ""}>${label}</option>`).join("");
    const teamChoices = [["", "All Teams"], ...[...allTeams()].sort((a, b) => a.name.localeCompare(b.name)).map((t) => [t.id, t.name])]
      .map(([id, name]) => `<option value="${id}"${id === recordTeam ? " selected" : ""}>${esc(name)}</option>`).join("");
    // The menu on the left picks the season on Award Winners; Records has menus for the kind and the team.
    const picker = view === "records" ? `<div class="recordpicks"><select class="yearpick" id="record-group" aria-label="Kind of record">${groups}</select>` +
        `<select class="yearpick" id="record-team" aria-label="Team">${teamChoices}</select></div>`
      : view ? "" : `<select class="yearpick" id="award-year" aria-label="Award season">${years}</select>`;
    // The same banner the Draft pages wear: the title, a line of facts and the tabs in the pill on the right.
    const facts = view === "history" ? [listed.length > 1 ? `${listed[listed.length - 1]}\u2013${listed[0]} Seasons` : `${listed[0]} Season`, `${allTeams().length} Teams`]
      : view === "records" ? ["All Time", `${allTeams().length} Teams`] : [`${awardYear} Season`, `${allTeams().length} Teams`];
    const header = window.AUCTION?.art?.banner
      ? window.AUCTION.art.banner(facts, `<div class="toggle subtabs">${tabs}</div>`, "", "Awards")
      : `<div class="awardtabs">${tabs}</div>`;
    return `<div class="awards"><div class="awpage">${header}${picker ? `<div class="awardbar">${picker}</div>` : ""}` +
      `<div class="awbody">${view === "history" ? awardHistory() : view === "records" ? leagueRecords() : awardWinners()}</div></div></div>`;
  }


  // The Analytics page is drawn by analytics.js.
  const analyticsPage = (wanted) => window.ANALYTICS.render(wanted);

  let draftYear; // the Draft page's year menu; starts on the next rookie draft

  const DRAFT_TABS = [["room", "Draft Room"], ["picks", "Picks & Prices"], ["prospects", "Prospects"]];

  // The Draft Room and Prospects are drawn into their own element by draft-page.js once the page is in place.
  function draftPage(wanted) {
    const tab = DRAFT_TABS.some(([key]) => key === wanted) ? wanted : "room";
    // The Draft Room has its own heading, with the clock, and places the tabs under it.
    if (tab === "room") return '<div id="draft-room"></div>';
    const top = window.AUCTION?.art?.banner;
    const head = top ? top([`${L.season + 1} Season`, "Rookie Draft"], draftTabs(tab, true), "", "Draft") + startLine("draft") : `<h1>Draft</h1>${startLine("draft")}${draftTabs(tab)}`;
    return `${head}${tab === "picks" ? draftPicks() : `<div id="draft-${tab}"></div>`}`;
  }

  // When the coming auction or draft starts, once the commissioner has set it online.
  const startLine = (kind) => {
    const text = window.ACCOUNT.startText(kind);
    return text ? `<p class="starts">${esc(text)}</p>` : "";
  };

  // Each tab has a small drawing in front of its name.
  const DRAFT_ICONS = {
    room: '<path d="m12 3 9 4.500-9 4.500-9-4.500Z"/><path d="m3 12 9 4.500 9-4.500M3 16.500 12 21l9-4.500"/>',
    picks: '<path d="M3.500 12.500V4.500a1 1 0 0 1 1-1h8l8 8-8.500 8.500Z"/><circle cx="8" cy="8" r="1.300"/>',
    prospects: '<circle cx="9" cy="8" r="3.500"/><path d="M2.500 20c.500-4 3-6 6.500-6s6 2 6.500 6Z"/><circle cx="17" cy="9" r="2.800"/><path d="M17 14c2.600 0 4.200 1.700 4.500 5"/>',
  };
  const draftTabs = (tab, pill) => `<div class="${pill ? "toggle subtabs" : "drtabs"}">${DRAFT_TABS.map(([key, label]) =>
    `<a href="#draft${key === "room" ? "" : "/" + key}"${key === tab ? ' aria-current="page"' : ""}>` +
    `<svg viewBox="0 0 24 24" aria-hidden="true">${DRAFT_ICONS[key]}</svg><span>${label}</span></a>`).join("")}</div>`;

  function draftPicks() {
    const A = window.AUCTION_ENGINE;
    const draftYears = Object.keys(built.state.picks).sort();
    if (!draftYears.includes(draftYear)) draftYear = draftYears[0];
    const picks = built.state.picks[draftYear];
    const held = (team, round) => picks.filter((p) => p.holder === team.id && p.round === round)
      .sort((a, b) => (b.from === team.id) - (a.from === team.id))
      .map((p) => (p.from === team.id ? '<span class="tag">own</span>' : `<span class="tag">from ${link(p.from)}</span>`)).join(" ") || "—";
    const rows = allTeams().sort((a, b) => a.name.localeCompare(b.name)).map((t) =>
      `<tr><td><div class="playercell">${avatar(t)}${link(t.id)}</div></td><td>${held(t, 1)}</td><td>${held(t, 2)}</td>` +
      `<td class="num"><b>${picks.filter((p) => p.holder === t.id).length}</b></td></tr>`);
    // Rounds have one pick per team, so the price chart is split the same way.
    const perRound = L.teams.length;
    const prices = (G && !(G.money.on && G.money.holdovers) ? [] : [1, 2]).map((round) => {
      const body = Array.from({ length: perRound }, (_, i) => {
        const pick = (round - 1) * perRound + i + 1;
        return `<tr><td><b>${pick}</b></td>${POSITIONS.map((pos) => `<td class="num">${amount(A.rookiePrice(pos, pick))}</td>`).join("")}</tr>`;
      });
      return card(`Round ${round} holdover prices`, table([["Pick"], ...POSITIONS.map((pos) => [pos, 1])], body), "draftcard");
    }).join("");
    const options = draftYears.map((y) => `<option value="${y}"${y === draftYear ? " selected" : ""}>${y} Draft</option>`).join("");
    const how = '<ul class="facts-list"><li>The slow draft starts 2 weeks before the auction, with 12 hours per pick.</li>' +
      "<li>Round 2 goes in the same order as round 1.</li>" +
      "<li>Picks 1–7 come from the consolation bracket: its winner picks 1st.</li><li>The two teams in neither bracket play the 8/9 Classic: the winner picks 8th and the loser 9th. In 2026 it was one game in Week 15; from 2027 it is a 3-game series in Weeks 15–17, best of 3.</li>" +
      "<li>Playoff teams pick 10th to 16th, and the champion picks last.</li><li>Rookies get no topper. Any not held over go to the auction.</li></ul>" +
      '<p><a href="#rules">Read the full rules</a></p>';
    return '<p class="sub">Who holds each rookie pick, and what it costs to hold a rookie over.</p>' +
      `<select class="yearpick" id="draft-year" aria-label="Draft year">${options}</select>` +
      `<div class="teamcolumns"><div class="roster">${card(`${draftYear} picks by team`,
        table([["Team"], ["1st round"], ["2nd round"], ["Picks", 1]], rows), "draftcard")}</div>` +
      `<div>${card("How the draft works", how, "draftcard")}</div></div><div class="grid">${prices}</div>`;
  }

  /* The season menu in the left bar. On Standings it picks the season to show. The Auction and Draft
     pages start on the one coming up; earlier auctions show if the site has their lists. */
  const seasonPicker = document.getElementById("season");
  const UPCOMING = L.season + 1;
  const EVENTS = { auction: "auction", draft: "rookie draft" };
  let eventYear = UPCOMING;
  let trophyYear = "all"; // the Trophy Case shows all time or one season
  let eventPage = ""; // the page eventYear was chosen on
  let seasonChoices = "";
  function seasonMenu(current) {
    const event = Object.hasOwn(EVENTS, current);
    if (current !== eventPage) {
      eventPage = current;
      eventYear = UPCOMING; // arriving on a page starts on the year coming up
    }
    const kind = current === "draft" ? "Rookie Draft" : current === "auction" ? "Auction Draft" : "Season";
    const choices = (event ? [UPCOMING, ...seasons] : seasons).map((s) => `<option value="${s}">${s} ${kind}</option>`).join("");
    if (choices !== seasonChoices) seasonPicker.innerHTML = seasonChoices = choices;
    // Only Standings and the auction and draft pages show another season, so only they show the menu (top right).
    seasonPicker.hidden = !(event || current === "home");
    seasonPicker.value = String(event ? eventYear : current === "home" ? shownSeason : L.season);
  }
  const noRecord = (current) => `<h1>${current === "auction" ? "Auction" : "Draft"}</h1><p class="sub">${eventYear} season</p>` +
    card(`No ${eventYear} ${EVENTS[current]} on record`,
      `<p>This site has no results from the ${eventYear} ${EVENTS[current]}. ` +
      `Choose ${UPCOMING} ${current === "draft" ? "Rookie" : "Auction"} Draft in the season menu at the top right to go back to the one coming up.</p>`);
  seasonPicker.addEventListener("change", () => {
    if (Object.hasOwn(EVENTS, eventPage)) eventYear = Number(seasonPicker.value);
    else {
      shownSeason = Number(seasonPicker.value);
      // Choosing a season from any other page opens that season's Standings.
      if (eventPage !== "home") {
        location.hash = "#home";
        return;
      }
    }
    render();
  });

  // The left bar's two groups open and shut. On narrow screens the whole bar slides in from the menu button.
  const sidebar = document.getElementById("sidebar");
  const menuButton = document.getElementById("menu-button");
  const scrim = document.getElementById("scrim");
  const moreButton = document.getElementById("appbar-more"); // "More" on the phone bar along the bottom
  function showMenu(open) {
    document.body.classList.toggle("menu-open", open);
    menuButton.setAttribute("aria-expanded", String(open));
    moreButton?.setAttribute("aria-expanded", String(open));
    scrim.hidden = !open;
  }
  function openGroup(button, open) {
    button.setAttribute("aria-expanded", String(open));
    document.getElementById(button.getAttribute("aria-controls")).hidden = !open;
  }
  menuButton.addEventListener("click", () => showMenu(!document.body.classList.contains("menu-open")));
  moreButton?.addEventListener("click", () => showMenu(true));
  scrim.addEventListener("click", () => showMenu(false));
  sidebar.addEventListener("click", (event) => {
    const group = event.target.closest(".group > button");
    if (group) openGroup(group, group.getAttribute("aria-expanded") !== "true");
    else if (event.target.closest("a")) showMenu(false);
  });
  // Pressing Escape closes the menu.
  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    if (document.body.classList.contains("menu-open")) {
      showMenu(false);
      (menuButton.offsetParent ? menuButton : moreButton || menuButton).focus();
    }
  });
  window.addEventListener("hashchange", () => { showMenu(false); });
  // Pages named in the bar whose content is still to come.
  const comingSoon = (title) => `<h1>${title}</h1><p class="sub">Coming soon.</p>`;

  // Team names the commissioner has given, without the city. Every other team goes by its owner's name.
  const TEAM_NAMES = { wyatt: "Pug", robby: "Bukkak Boys", ludda: "Buuls", trey: "Birky Bags", marco: "Swift", xavier: "X-Men", adrian: "Strib Club",
    diego: "Cero Fears", dalton: "Dalt and Pep", "will-t": "Aiken Win", "griff-x-lucca": "LG Monarchs", dylan: "Dyl", qasim: "Qasanova", "rob-t": "Robweilers" };
  // Names for 2027: each arrives with the team's new look, once its 2026 is over (seasonOver below).
  const NEW_NAMES = { wyatt: "West District", "zane-x-charlie": "Elite", adrian: "Dick N Delly" };
  const teamName = (id) => (G ? G.names[id] : NEW_NAMES[id] && seasonOver(id) ? NEW_NAMES[id] : TEAM_NAMES[id]);
  // The name a team goes by: the one given, or else its owner's. ESPN's names carry the city, so they are not shown.
  const clubName = (team) => teamName(team.id) || team.owner;
  // A team's own page (My Team and #teams/<id>) calls it by its owner; everywhere else a given team name is used.
  function nameTeams() {
    const [page, id] = location.hash.slice(1).split("/");
    const profile = !page || page === "my" || (page === "teams" && Object.hasOwn(teams, id || ""));
    for (const t of [...L.teams, ...allTeams()]) t.name = profile ? t.owner : clubName(t);
    window.HELMETS.renamed(allTeams());
  }
  /* A team keeps its old look as long as its 2026 does: until a playoff loss, the championship game ending,
     or the regular season closing without a playoff spot. ESPN gives a playoff score only once the game is final. */
  // The season the Kits tab opens on: this one until its championship game is final, then the next.
  function kitSeason() {
    const done = allTeams().some((t) => (t.seasons[L.season] || []).some((g) => g.round === "Title" && g.pf !== null));
    return done ? L.season + 1 : L.season;
  }
  function seasonOver(id) {
    if (G || L.season > 2026) return true;
    const games = (t) => (t.seasons[2026] || []).filter((g) => g.round && g.round !== "Consolation" && g.pf !== null);
    if (allTeams().some((t) => games(t).some((g) => g.round === "Title"))) return true;
    if (games(teams[id]).some((g) => g.pf < g.pa)) return true;
    return regularDone(2026) && !playoffSeeds(2026).some((t) => t.id === id);
  }
  function render() {
    window.HELMETS.rebrands?.(seasonOver); // ?. : a browser may still hold the older helmets.js for a few minutes
    nameTeams();
    drawPage();
    applySorts?.();
    window.BRAND?.menu();
  }
  function drawPage() {
    let [name, id, tab] = location.hash.slice(1).split("/");
    const branding = name === "branding" && Boolean(G || window.BRAND); // the Branding page is laid out like Account
    if (branding) name = "account";
    if (name === "biggame") name = "gotw"; // the Other Big Game tab is gone; the Game of the Week page is all that is left
    // "cap" and "picks" were separate pages once; old links to them still work.
    const old = name === "cap" || name === "picks";
    // Team pages (#teams/<id>) open from the standings; a team address with no real team shows the standings.
    const known = name === "teams" && Object.hasOwn(teams, id || "");
    const current = old ? "analytics" : name === "teams" ? (known ? "teams" : "home")
      : ["home", "start", "stats", "notebook", "biggame", "voting", "free", "transactions", "divisions", "playoffs", "bracket", "gotw", "league", "matchup", "analytics", "awards", "moves", "auction", "draft", "rules", "account", "coaches", "news"].includes(name) ? name : "my";
    const teamShown = current === "my" ? myTeam : known ? id : "";
    seasonMenu(current);
    const past = Object.hasOwn(EVENTS, current) && eventYear !== UPCOMING;
    document.body.dataset.page = teamShown ? "team" : current;
    document.body.classList.toggle("mine", current === "my");
    document.body.classList.toggle("branding", branding); // drawn a little smaller than the other pages (polish.css)
    document.body.classList.toggle("freewide", current === "free" || current === "transactions" || current === "notebook");
    // The Auction page sets its own wide layout when it draws; every other page turns it off.
    if (current !== "auction" || past) document.body.classList.remove("auctionwide");
    // The Draft Room uses the whole width for its three columns.
    document.body.classList.toggle("draftroom", current === "draft" && !past && !["picks", "prospects"].includes(id));
    const off = (G || window.BRAND)?.isOff(current); // turned off on the Branding page
    page.hidden = !off && (current === "moves" || (current === "auction" && !past));
    movesHost.hidden = Boolean(G) || current !== "moves"; // the moves editor is MPFFL's own
    auctionHost.hidden = current !== "auction" || past || Boolean(off);
    if (past) {
      page.innerHTML = current === "auction" && window.PAST_AUCTION.has(eventYear)
        ? window.PAST_AUCTION.render(eventYear) : noRecord(current);
    }
    else if (off) page.innerHTML = (G || window.BRAND).offPage(current);
    else if (current === "moves") window.MOVES_PAGE.open(editable);
    else if (current === "auction") window.AUCTION.open();
    else if (current === "my") page.innerHTML = teamPage(teams[myTeam], id, true); // here the tab follows "my/"
    else if (current === "teams") page.innerHTML = teamPage(teams[teamShown], tab);
    else if (current === "analytics") page.innerHTML = analyticsPage(old ? name : id);
    else if (current === "awards") page.innerHTML = awardsPage(id);
    else if (current === "league") page.innerHTML = window.LINEUP.league();
    else if (current === "matchup") page.innerHTML = window.LINEUP.boxscore(id, tab);
    else if (current === "draft") {
      page.innerHTML = draftPage(id);
      for (const part of ["room", "prospects"]) {
        const element = document.getElementById(`draft-${part}`);
        if (element) window.DRAFT.open(element, part);
      }
    }
    else if (current === "rules") page.innerHTML = G ? G.rules() : window.BRAND?.rules() || window.RULES;
    else if (current === "account") page.innerHTML = branding ? (window.BRAND ? window.BRAND.page() : window.ACCOUNT.branding()) : window.ACCOUNT.render();
    else if (current === "divisions") page.innerHTML = window.STATS.divisions();
    else if (current === "coaches") page.innerHTML = coachesPage();
    else if (current === "news") page.innerHTML = window.NEWS.render();
    else if (current === "stats") page.innerHTML = window.STATS.everyone(signedIn());
    else if (current === "notebook") page.innerHTML = window.NOTEBOOK.render();
    else if (current === "bracket") page.innerHTML = window.BRACKET.render();
    else if (current === "playoffs") page.innerHTML = window.PLAYOFFS.render(playoffPicture(L.season), esc);
    else if (current === "gotw") page.innerHTML = window.GOTW.render();
    else if (current === "start") page.innerHTML = window.HOME.render();
    else if (current === "biggame") page.innerHTML = window.GOTW.renderOther();
    else if (current === "voting") page.innerHTML = window.AWARD_VOTING.render();
    else if (current === "free") page.innerHTML = window.FREE_AGENCY.render(id);
    else if (current === "transactions") page.innerHTML = window.TRANSACTIONS_PAGE.render();
    else page.innerHTML = home();
    // A team's page counts as Standings, and one matchup as Matchups.
    const marked = current === "teams" || current === "playoffs" ? "home" : current === "matchup" ? "league" : current === "notebook" ? "my" : branding ? "branding" : current;
    for (const a of document.querySelectorAll("#sidebar nav a, .appbar a")) {
      if ((a.dataset.page || "account") === marked) a.setAttribute("aria-current", "page");
      else a.removeAttribute("aria-current");
    }
    // The group holding the page being looked at is open.
    const group = sidebar.querySelector(".subitems [aria-current]")?.closest(".subitems");
    if (group) openGroup(sidebar.querySelector(`[aria-controls="${group.id}"]`), true);
    document.title = (teamShown ? teams[teamShown].name + " · " : "") + (G ? G.name : "MPFFL");
  }

  page.addEventListener("change", (event) => {
    const { id, value, dataset } = event.target;
    if (dataset.rookieKeep) { // a drafted rookie's holdover chosen on a Finances tab
      const rookie = window.DRAFT.drafted(dataset.team).find((p) => p.key === dataset.rookieKeep);
      if (rookie) window.AUCTION.declareRookie(dataset.team, rookie, value);
      document.getElementById(id)?.focus();
      return;
    }
    if (dataset.buk) { // a BUK Token used (or taken back) on a Finances tab
      const player = oneYearPlayers(dataset.team).find((p) => window.AUCTION_ENGINE.keyOf(p) === dataset.buk);
      if (player) window.AUCTION.declareBuk(dataset.team, player, value, bukTokens(dataset.team).held);
      document.getElementById(id)?.focus();
      return;
    }
    if (dataset.keep) { // a topper or holdover chosen on a Finances tab
      window.AUCTION.declare(dataset.team, dataset.keep, value);
      document.getElementById(id)?.focus();
      return;
    }
    if (id === "award-year") awardYear = Number(value);
    else if (id === "record-group") recordGroup = value;
    else if (id === "record-team") recordTeam = value;
    else if (id === "draft-year") draftYear = value;
    else if (id === "team-year") chosen.year = Number(value);
    else if (id === "fin-year") window.FINANCES.pick(Number(value));
    else if (id === "full-season") full.season = Number(value);
    else if (id === "full-kind") full.kind = value;
    else if (id === "trophy-year") trophyYear = value === "all" ? value : Number(value);
    else if (id === "my-team") {
      myTeam = value;
      try { localStorage.setItem(MY_TEAM_KEY, value); } catch { /* the choice lasts until reload */ }
    }
    else return;
    render();
    document.getElementById(id).focus();
  });
  page.addEventListener("click", (event) => {
    if (event.target.closest("button[data-resave]")) window.AUCTION.retry();
  });
  // The Trophy Case's list of seasons.
  page.addEventListener("click", (event) => {
    const button = event.target.closest("button[data-trophy-year]");
    if (!button) return;
    trophyYear = button.dataset.trophyYear === "all" ? "all" : Number(button.dataset.trophyYear);
    render();
    page.querySelector(`button[data-trophy-year="${button.dataset.trophyYear}"]`)?.focus();
  });
  // The Standings page's tabs move down the page; All Time puts every season into the full table.
  page.addEventListener("click", (event) => {
    if (!event.target.closest("button[data-full]")) return;
    full.season = "all";
    render();
    page.querySelector("button[data-full]")?.focus({ preventScroll: true });
  });
  /* Standings tables: click a column heading to sort by it, again to flip the order. The choice stays while the page redraws. */
  const sorts = {}; // table number on the page -> { col, dir }
  const cellValue = (cell, col) => {
    const text = cell.textContent.replace(/\s+/g, " ").trim();
    if (col === "text") return text.toLowerCase();
    const rec = text.match(/^(\d+)-(\d+)(?:-(\d+))?$/);
    if (rec) { const [w, l, t] = [+rec[1], +rec[2], +(rec[3] || 0)]; return w + l + t ? (w + t / 2) / (w + l + t) : -1; }
    const n = parseFloat(text.replace(/[^\d.-]/g, ""));
    return Number.isNaN(n) ? -1 : n;
  };
  function applySorts() {
    page.querySelectorAll("table.standings").forEach((table, n) => {
      const heads = [...table.tHead.rows[0].cells];
      heads.forEach((th, i) => {
        const on = sorts[n]?.col === i;
        th.classList.toggle("sortable", true);
        th.setAttribute("aria-sort", on ? (sorts[n].dir > 0 ? "ascending" : "descending") : "none");
        th.dataset.arrow = on ? (sorts[n].dir > 0 ? "▲" : "▼") : "";
      });
      const sort = sorts[n];
      if (!sort) return;
      const kind = heads[sort.col].textContent.trim() === "Team" || heads[sort.col].textContent.trim() === "Division" ? "text" : "number";
      const body = table.tBodies[0];
      const rows = [...body.rows].map((row, i) => ({ row, i, v: cellValue(row.cells[sort.col], kind) }));
      rows.sort((a, b) => (a.v < b.v ? -1 : a.v > b.v ? 1 : 0) * sort.dir || a.i - b.i);
      rows.forEach(({ row }) => body.appendChild(row));
    });
  }
  page.addEventListener("click", (event) => {
    const th = event.target.closest("table.standings thead th");
    if (!th) return;
    const table = th.closest("table");
    const n = [...page.querySelectorAll("table.standings")].indexOf(table);
    const col = th.cellIndex;
    const label = th.textContent.trim();
    const first = label === "Team" || label === "Division" ? 1 : label === "#" ? 1 : -1; // numbers start with the biggest
    sorts[n] = sorts[n]?.col === col ? { col, dir: -sorts[n].dir } : { col, dir: first };
    applySorts();
  });
  // Clicking anywhere on a team's row in the standings opens that team.
  page.addEventListener("click", (event) => {
    const row = event.target.closest(".standings tbody tr");
    if (row && !event.target.closest("a, button") && !String(window.getSelection())) location.hash = row.querySelector("a").hash;
  });
  window.addEventListener("hashchange", () => {
    // Leaving a team for another page puts its year back to this season.
    const [name, id] = location.hash.slice(1).split("/");
    const viewing = !name || name === "my" ? myTeam : name === "teams" ? id : "";
    if (viewing !== chosen.team) chosen = { team: "", year: L.season };
    trophyYear = "all";
    // Online, a co-owner may have changed the team's choices since they were last read.
    if (ONLINE && /\/(finances|contracts)$/.test(location.hash)) window.AUCTION.load();
    render();
    window.scrollTo(0, 0);
  });
  // The published records, then the moves teams have entered online.
  let published = records;
  function rebuild() {
    records = { ...published, moves: [...published.moves, ...(window.TEAM_MOVES?.counted(published.moves) || [])] };
    built = E.build(L, records.moves);
    teams = built.state.teams;
  }
  function useRecords(next) {
    published = next;
    rebuild();
  }

  // The sheet spells a few names differently from Sleeper, so match on the Sleeper number too.
  function findPlayer(name) {
    const id = sleeperIds[name];
    for (const team of allTeams()) {
      const contract = team.players.find((p) => p.name === name || (id && p.sleeper === id));
      if (contract) return { owner: team, contract };
    }
    return {};
  }
  // Everything a player has won in this league, for the Accolades tab of their profile, newest season first.
  // Each is { year, icon, title, team, facts: [[what, value]] }.
  function playerAccolades(name, sleeper) {
    const plain = (n) => String(SPELLING[n] || n).replace(/ (Sr\.|Jr\.|II|III|IV)$/, "").toLowerCase();
    const same = (n) => plain(n) === plain(name) || (/^\d+$/.test(sleeper || "") && sleeperIds[n] === sleeper);
    const won = [];

    // The Hall of Fame (goats.js).
    for (const [team, list] of Object.entries(window.GOATS.inductees)) {
      for (const p of list.filter((x) => same(x.name))) {
        won.push({ year: Number(/\d{4}/.exec(p.about)?.[0]) || L.season, icon: "🏛️", title: "Hall of Fame", team,
          facts: [["Way in", p.path === "champion" ? "Champion Path" : "Legendary Season"], ...p.stats] });
      }
    }

    // The league's player awards, from the sheet.
    for (const { title, row } of awardRows().filter((a) => a.row.Player && same(a.row.Player))) {
      const facts = [];
      if (row["Points Scored"]) facts.push(["Season points", row["Points Scored"]]);
      if (row["Fantasy Points"]) facts.push(["Points in the Super Bowl", row["Fantasy Points"]]);
      if (row.Preseason) facts.push(["Rank before the season", row.Preseason], ["Rank at the end", row["End of season"]]);
      const team = [row.Owner, row.Team].map((value) => value && allTeams().find((t) => namesTeam(value, t))).find(Boolean)?.id;
      won.push({ year: Number(row.Year), icon: "🏆", title, team, facts });
    }

    // On the champion's roster, with playoff points to show for it.
    for (const { row } of awardRows().filter((a) => a.title === "Champion")) {
      const year = Number(row.Year);
      const team = allTeams().find((t) => namesTeam(row.Team, t))?.id;
      const roster = window.HALL?.past?.[year]?.[team] || (window.HALL?.season === year ? window.HALL.now?.[team] : null);
      const p = roster?.find((x) => same(x.name));
      if (p && p.post > 0) {
        won.push({ year, icon: "💍", title: "League Champion", team,
          facts: [["Regular season points", Number(p.reg).toFixed(1)], ["Playoff points", Number(p.post).toFixed(1)], ["Champion’s record", row.Record]] });
      }
    }

    // All Pro, by position rank or by the league's vote.
    for (const year of seasons) {
      allProOf(year).forEach((squad, which) => {
        for (const [pos, p] of squad) {
          if (!p || !same(p.name)) continue;
          won.push({ year, icon: "⭐", title: `All-Pro ${ORDINALS[which]} Team`, team: p.team,
            facts: [["Position", pos], ...(p.rank ? [["Position rank", p.rank], ["Picked by", "Season points"]]
              : [["Season points", p.stats[0][0]], ["Picked by", "League vote"]])] });
        }
      });
    }

    return won.sort((a, b) => b.year - a.year).map((a) => ({ ...a, team: allTeams().find((t) => t.id === a.team) }));
  }

  window.PLAYER_PROFILE.attach({
    accolades: playerAccolades,
    season: L.season,
    face,
    find: findPlayer,
    actions: (name, sleeper) => window.TEAM_MOVES.profile(name, sleeper), // Drop, Cut or Claim
    flag: (spec) => window.NOTEBOOK.flagRow(spec), // the Flag button
    awards: (name) => L.awards.flatMap((award) => award.rows
      .filter((row) => row.some((value, i) => value && award.columns[i] === "Player" && sleeperIds[value] === sleeperIds[name]))
      .map((row) => `${row[0]} ${award.title}`)),
  });
  document.addEventListener("click", (event) => {
    const button = event.target.closest("button[data-player]");
    if (button) window.PLAYER_PROFILE.open(button.dataset.player, sleeperIds[button.dataset.player] || button.dataset.sleeper);
    const prospect = event.target.closest("button[data-college]");
    if (prospect) window.PLAYER_PROFILE.openCollege(prospect.dataset.college);
  });

  // ESPN supplies this season's schedules (and so the standings), lineups and matchups:
  // the saved copy first, then live while the local server runs.
  let espn = window.ESPN || null;
  let espnLive = false;
  // Which teams are the visitors this week: the helmet beside a team's name follows it.
  function showVisitors(data) {
    const away = data && data.season === L.season ? data.matchups.filter((m) => m.sides.length === 2).map((m) => m.sides[1].team) : [];
    window.HELMETS.setAway(away);
  }
  showVisitors(espn);
  // Lets photos and player popups work for players who are not under contract.
  function learnPlayers() {
    for (const team of Object.values(espn ? espn.teams : {})) {
      for (const p of team.players) if (p.sleeper && !sleeperIds[p.name]) sleeperIds[p.name] = p.sleeper;
    }
  }
  const schedulesIn = (data) => (data && data.season === L.season
    ? L.teams.map((t) => data.teams[t.id]?.schedule) : []);
  // The sheet's schedule stays in place for any team ESPN has not sent a full one for.
  function useSchedules() {
    schedulesIn(espn).forEach((games, i) => {
      if (games && games.length >= L.regularWeeks) L.teams[i].seasons[L.season] = games;
    });
    rebuild();
    // "2026-11-25" reads as "Nov 25, 2026", the way the rest of the site writes dates.
    const day = new Date(`${L.updated}T12:00:00`);
    const asOf = isNaN(day) ? L.updated : day.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
    document.getElementById("footer").textContent = G ? G.footer : (schedulesIn(espn)[0]
      ? `${L.season} standings, schedules and lineups come from ESPN. Contracts, picks and ${L.season - 1} results come from ` +
        `the league sheet as of ${asOf}, plus recorded moves.`
      : `Data from the league sheet as of ${asOf}, plus recorded moves.`);
  }
  // The pages that show this week's ESPN data.
  const lineupShown = () => !page.hidden && Boolean(page.querySelector(".lineup, .matchup, .mp-page, .boxscore, .freeagents, .gotw, .hub, .votingpage, .mu-page"));
  const showsSchedules = () => !page.hidden && ["home", "team", "playoffs", "bracket", "gotw", "biggame", "start", "voting"].includes(document.body.dataset.page);
  const content = (data) => JSON.stringify(data && [data.week, data.teams, data.matchups, data.free]);
  function refreshEspn() {
    if (!location.protocol.startsWith("http")) return;
    const update = (data, live) => {
      const scores = JSON.stringify(schedulesIn(data)) !== JSON.stringify(schedulesIn(espn));
      const lineups = live !== espnLive || content(data) !== content(espn);
      espn = data;
      espnLive = live;
      showVisitors(data);
      learnPlayers();
      if (scores) useSchedules();
      const stale = (scores && showsSchedules()) || (lineups && lineupShown());
      // Redrawing would close an open menu, so leave the page alone while one is selected.
      const typing = document.activeElement?.id === "free-search" || document.activeElement?.type === "datetime-local" ||
        Boolean(document.activeElement?.matches(".teammoves input, .teammoves select")); // a redraw would disturb it
      if (stale && !typing && document.activeElement?.tagName !== "SELECT") render();
      else window.LINEUP.stamp(page);
    };
    // Online the browser reads ESPN itself; on this computer the local server does.
    const read = ONLINE ? window.ESPN_LIVE.latest(espn, { free: location.hash.startsWith("#free") })
      : fetch("/api/espn").then((r) => (r.ok ? r.json() : Promise.reject()));
    read.then((data) => update(data, !data.stale)).catch(() => update(espn, false));
  }
  learnPlayers();
  useSchedules();
  window.BRACKET.attach({ esc, signedIn, data: bracketData, games: playoffRound, thisRound, redraw: render, years: playoffYears, current: () => CURRENT_SEASON, inSeason });
  window.LINEUP.attach({
    gameOf: (week) => window.GOTW.gameOf(week),
    league: L, esc, money, amount, avatar, link, badge, face, table,
    team: (id) => teams[id], signedIn, oneYearPlayers,
    // Where a team stands in its division this season.
    place: (id) => standings(allTeams().filter((t) => t.division === teams[id].division), L.season)
      .findIndex((row) => row.team.id === id) + 1,
    espn: () => ({ data: espn, live: espnLive }),
    // Where a team stands in the whole league this season (1 = best record).
    leagueRank: (id) => standings(allTeams(), L.season).findIndex((row) => row.team.id === id) + 1,
    redraw: render,
  });
  // Checked every minute while the site is being looked at; online, ESPN is asked at most every two.
  setInterval(() => { if (document.visibilityState === "visible" && !page.hidden) refreshEspn(); }, 60000);
  if (ONLINE) window.addEventListener("hashchange", refreshEspn); // such as opening Free Agency
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") refreshEspn(); });

  window.FREE_AGENCY.attach({ esc, espn: () => ({ data: espn, live: espnLive }), find: findPlayer, team: (id) => teams[id], link, redraw: render });

  window.TRANSACTIONS_PAGE.attach({
    esc, money, teams: allTeams, team: (id) => teams[id], redraw: render,
    moves: () => records.moves.filter((m) => !built.problems[m.id]),
    // A contract player's position and NFL team, from the sheet.
    player: (name) => {
      const known = L.teams.flatMap((t) => t.players).find((p) => p.name === name);
      return { name, pos: known?.pos || "", nfl: known?.nfl || "", sleeper: sleeperIds[name] || "" };
    },
    // Teams' own forms and buttons, online.
    panel: () => window.TEAM_MOVES.panel(), undo: (id) => window.TEAM_MOVES.undo(id),
    // What a recorded cut still costs, by season.
    cutCharges: (move) => teams[move.team].dead.find((d) => d.player === move.player && d.season === move.season)?.charges || {},
    extras: (move, side) => E.extras(L, move, side),
  });

  window.TEAM_MOVES.attach({
    season: L.season, league: L, esc, money, teams: allTeams, team: (id) => teams[id], state: () => built.state,
    moves: () => records.moves.filter((m) => !built.problems[m.id]), problems: () => built.problems,
    signedIn, canManage, isAdmin, oneYear: oneYearPlayers, signed: (id) => window.AUCTION.signings(id),
    // Everyone in the player list, for claims.
    allPlayers: () => (window.PLAYERS || []).map(([name, pos, nfl, sleeper]) => ({ name, pos, nfl, sleeper })),
    missedPlayoffs: (id) => regularDone(L.season) && !playoffSeeds(L.season).some((t) => t.id === id),
    auctionStart: () => window.ACCOUNT.startTime("auction"),
    changed: () => {
      rebuild();
      if (!page.hidden && !document.getElementById("draft-room") && !document.activeElement?.matches(".teammoves input, .teammoves select")) render();
      if (!auctionHost.hidden) window.AUCTION.load();
      window.PLAYER_PROFILE.redraw();
    },
    redraw: () => { if (!page.hidden) render(); }, redrawProfile: () => window.PLAYER_PROFILE.redraw(),
  });

  window.NOTEBOOK.attach({
    esc, position, find: findPlayer, online: ONLINE, signedIn: () => window.ACCOUNT.signedIn(), user: () => window.ACCOUNT.user(),
    redraw: () => { if (!page.hidden && (location.hash.startsWith("#notebook") || document.body.dataset.page === "team")) render(); },
    profile: () => window.PLAYER_PROFILE.redraw(),
  });
  window.AWARD_VOTING.attach({
    // The coach's photo from League > Coaches (the first coach of a team with two), and every coach of a team with more than one.
    coachPhoto: (id) => (COACHES[id] ? COACHES[id][0][1] : COACHED.includes(id) ? teams[id].photoFull : ""),
    coCoaches: (id) => COACHES[id] || [],
    season: L.season, league: L, esc, face, avatar, team: (id) => teams[id], teams: allTeams, record, find: findPlayer, online: ONLINE, roundNames: ROUND_NAMES,
    espn: () => espn, isAdmin, nflColors: NFL_COLORS, photoId: (name) => sleeperIds[name], playoffs: () => playoffSeeds(L.season), trades: () => window.TRANSACTIONS_PAGE.latest().rows, redraw: () => { if (!page.hidden && ["voting", "awards", "team"].includes(document.body.dataset.page)) render(); },
  });
  window.HOME.attach({
    season: L.season, league: L, esc, face, team: (id) => teams[id], teams: allTeams, standings: () => standings(allTeams(), L.season),
    myTeam: signedIn, isAdmin, online: ONLINE, espn: () => espn, transactions: () => window.TRANSACTIONS_PAGE.latest(), redraw: render,
  });

  window.PAST_AUCTION.attach({ esc, money, position, teams: allTeams, teamName: (id) => teams[id].name, redraw: render });

  window.STATS.attach({
    league: L, esc, table, avatar, teams: allTeams, redraw: render, isAdmin, honors: seasonHonors, divisionWinners,
    // The coach's photo as on League > Coaches (the first coach of a team with two), or "" while it has not come in.
    coachPhoto: (id) => (COACHES[id] ? COACHES[id][0][1] : COACHED.includes(id) ? teams[id].photoFull : ""),
    // Every coach of a team with more than one, as [name, photo] pairs (empty for the rest).
    coCoaches: (id) => COACHES[id] || [],
    changed: () => { if (!page.hidden && page.querySelector(".legacy")) render(); },
    link: (id, tab) => `<a href="#teams/${id}/${tab}">${esc(teams[id].name)}</a>`,
    // How many times a team has won an award, in all or in one season ("—" if not given that season yet).
    awardCount: (id, title, season) => {
      const rows = awardRows().filter((a) => a.title === title && (season === "all" || Number(a.row.Year) === season));
      if (!rows.length && season !== "all") return "—";
      return rows.filter((a) => OWNER_COLUMNS.some((c) => a.row[c] && namesTeam(a.row[c], teams[id]))).length;
    },
    picks: (id, season) => window.GOTW.record(id, season), // Game of the Week picks made on this site
    // The All Pro teams shown on the Awards page for a season, as [{ team: id, which: 1 or 2 }] (for the AFG ranking).
    allPro: (year) => allProOf(year)
      .flatMap((squad, which) => squad.filter(([, p]) => p?.team).map(([, p]) => ({ team: p.team, which: which + 1 }))),
  });

  window.HISTORY.attach({ league: L, esc, clubName, divisionWinners });

  window.FINANCES.attach({
    league: L, esc, money, amount, table, position, playerName, capFor, holdovers, pickCard, bukTokens, oneYearPlayers, canManage, onBooks,
    redraw: render,
    auction: window.AUCTION, teamName: (id) => teams[id].name, signedIn,
    drafted: (teamId) => window.DRAFT.drafted(teamId),
    moves: () => records.moves.filter((m) => !built.problems[m.id]),
    describe: (move) => E.describe(L, move),
  });

  window.AUCTION.attach({
    host: auctionHost, season: L.season + 1, state: () => built.state, capFor: E.capFor, esc, money, amount, position, avatar,
    // The Draft Room redraws itself, so that whatever is being typed there stays put.
    changed: () => { if (page.hidden) return; if (document.getElementById("draft-room")) window.DRAFT.redraw(); else render(); },
    signedIn, canManage, isAdmin,
    tokens: (teamId) => bukTokens(teamId).held,
    oneYearPlayers,
    rankings: () => espn?.rankings || {}, badge, slots: () => espn?.slots,
    starts: () => startLine("auction"),
    drafted: (teamId) => window.DRAFT.drafted(teamId),
  });

  window.DRAFT.attach({
    year: L.season + 1, state: () => built.state, signedIn, isAdmin, canManage, esc, money, avatar, position, price: window.AUCTION_ENGINE.rookiePrice,
    // Online, new picks change which rookie holdovers can be read.
    picked: () => { if (ONLINE) window.AUCTION.load(); },
    tabs: () => draftTabs("room", !!window.AUCTION?.art?.banner),
    starts: () => startLine("draft"),
    standingsWorstFirst: () => standings(allTeams(), L.season).map((row) => row.team.id).reverse(),
    // Only team pages show anything from the draft besides the Draft Room itself.
    changed: () => { if (!page.hidden && document.body.dataset.page === "team") render(); },
    dropped: (key) => window.AUCTION.dropRookie(key),
  });

  window.MOVES_PAGE.attach({
    league: L,
    host: movesHost,
    get: () => ({ state: built.state, problems: built.problems, records }),
    saved: useRecords,
  });
  // Sign-ins (online only). A change of account changes whose choices can be made and what is read.
  const accountLink = document.getElementById("account-link");
  const showAccount = () => {
    accountLink.hidden = !window.ACCOUNT.on;
    const text = !window.ACCOUNT.signedIn() ? "Sign in" : window.ACCOUNT.isAdmin() ? "Admin on" : "Account";
    accountLink.querySelector("span").textContent = text;
    // A signed-in owner's circle shows their team's photo.
    const mine = teams[window.ACCOUNT.team()];
    const photo = mine ? ownerPhoto(mine) : "";
    const picture = accountLink.querySelector("img");
    if (photo) picture.setAttribute("src", photo);
    picture.toggleAttribute("hidden", !photo);
    accountLink.querySelector("svg").toggleAttribute("hidden", Boolean(photo));
  };
  function accountChanged() {
    const mine = window.ACCOUNT.team();
    if (mine && Object.hasOwn(teams, mine)) myTeam = mine;
    showAccount();
    window.AUCTION.load();
    window.DRAFT.load();
    window.TEAM_MOVES.load();
    window.GOTW.load();
    window.NOTEBOOK.switchOwner();
    window.AWARD_VOTING.load();
    render();
  }
  // Helmets teams chose to wear (Account > Helmet): the pages that show helmets are drawn again when one changes.
  window.HELMETS.attach({
    esc, teams: allTeams, team: (id) => teams[id],
    changed: () => { if (!page.hidden && !typingTime() && !page.querySelector(":is(input, select, textarea):focus")) render(); },
    redraw: () => { if (location.hash.startsWith("#account")) render(); },
  });
  // A date-and-time box loses a half-typed value if the page is redrawn under it.
  const typingTime = () => document.activeElement?.type === "datetime-local";
  window.ACCOUNT.attach({
    season: L.season + 1, esc, teams: allTeams, changed: accountChanged, coaches: (id) => COACHES[id],
    // Who won an award this season, as text safe to put on a page ("" until someone has). For an added league's Branding page.
    awardWinners: (title) => (title === "All Pro" ? window.AWARD_VOTING.allProTeams(L.season).flat().flatMap(([, p]) => (p ? [esc(p.name)] : []))
      : winners(title, L.season).map((w) => w.name.replace(/<[^>]*>/g, ""))).join(", "),
    // Redraws the Account page only, so a form being filled in elsewhere is left alone.
    redraw: () => { if (location.hash.startsWith("#account") && !typingTime()) render(); },
    // The start times arrived or changed: redraw the pages that show them.
    dated: () => { if (/^#(auction|draft|account)/.test(location.hash) && !typingTime()) render(); },
  });
  window.ANALYTICS.attach({
    league: L, esc, link, record, committed, capFor, teams: allTeams, picks: () => built.state.picks,
    redraw: () => { if (/^#analytics|\/stats$/.test(location.hash)) render(); }, // the Analytics page, or a team's Team Analytics tab
  });
  // The News page redraws itself when posts arrive, unless a box on it is being typed in.
  window.NEWS.attach({
    esc,
    redraw: (force) => {
      if (page.hidden || !location.hash.startsWith("#news")) return;
      if (!force && page.querySelector(":is(input, select, textarea):focus")) return;
      const typed = document.activeElement?.id; // keep the cursor in the box it was in
      render();
      if (typed) document.getElementById(typed)?.focus({ preventScroll: true });
    },
  });
  window.GOTW.attach({
    season: L.season, league: L, esc, face, badge, team: (id) => teams[id], teams: allTeams, online: ONLINE, signedIn, isAdmin,
    // The manager's photo for each team panel (empty when none is on file), and every coach of a team with more than one.
    coachPhoto: (id) => (COACHES[id] ? COACHES[id][0][1] : COACHED.includes(id) ? teams[id].photoFull : ""),
    coCoaches: (id) => COACHES[id] || [],
    espn: () => espn, roster: (id) => window.LINEUP.roster(id), updated: () => window.LINEUP.updated(),
    // A team's place in today's playoff order.
    seed: (id) => {
      const picture = playoffPicture(L.season);
      return [...picture.seeds, ...picture.hunt, ...picture.out].find((t) => t.id === id)?.seed;
    },
    // The votes arrived or changed: redraw the pages that show them.
    changed: () => {
      if (page.hidden || typingTime() || document.activeElement?.tagName === "SELECT" || !page.querySelector(".gotw, .legacy, .gotwadmin, .mp-page")) return;
      const across = page.querySelector(".legacy .scroll")?.scrollLeft; // a phone's sideways place in the table
      render();
      if (across) page.querySelector(".legacy .scroll").scrollLeft = across;
    },
    redraw: () => { if (!page.hidden) render(); },
  });
  showAccount();
  // A signed-in owner starts on their own team.
  if (ONLINE && Object.hasOwn(teams, window.ACCOUNT.team())) myTeam = window.ACCOUNT.team();
  render();
  refreshEspn();
  window.AUCTION.load(); // for holdovers on team pages
  window.HELMETS.watch(allTeams()); // helmets beside team names
  window.DRAFT.load(); // for drafted rookies on team pages
  window.TEAM_MOVES.load(); // moves entered online
  window.GOTW.load(); // Game of the Week votes
  window.HELMETS.load(); // helmets owners have picked
  window.NOTEBOOK.switchOwner(); // flagged players
  window.AWARD_VOTING.load(); // the awards voting
  // What the Branding page (brand.js) may change here: a team's name, coach and coach photo.
  if (!G) window.MPFFL_APP = {
    redraw: render,
    rebuild: () => { rebuild(); render(); },
    roster: (id) => teams[id].players, // with recorded trades and cuts
    coachPhoto: (id) => (COACHES[id] ? COACHES[id][0][1] : COACHED.includes(id) ? teams[id].photoFull : ""),
    awardWinners: (title) => (title === "All Pro" ? window.AWARD_VOTING.allProTeams(L.season).flat().flatMap(([, p]) => (p ? [esc(p.name)] : []))
      : winners(title, L.season).map((w) => w.name.replace(/<[^>]*>/g, ""))).join(", "),
    names: () => ({ ...TEAM_NAMES, ...Object.fromEntries(Object.keys(NEW_NAMES).filter(seasonOver).map((id) => [id, NEW_NAMES[id]])) }),
    team(id, { name, coach, photo }) {
      if (name) { TEAM_NAMES[id] = name; delete NEW_NAMES[id]; }
      if ((!coach && !photo) || (!photo && COACHES[id]?.length > 1)) return; // a team with two coaches keeps both until a photo is added
      const now = COACHES[id]?.[0];
      COACHES[id] = [[coach || now?.[0] || teams[id].owner, photo || now?.[1] || teams[id].photoFull || ""]];
      if (!COACHED.includes(id) && COACHES[id][0][1]) COACHED.push(id);
    },
  };
  if (!ONLINE && location.protocol.startsWith("http")) {
    fetch("/api/moves").then((r) => (r.ok ? r.json() : Promise.reject())).then((latest) => {
      useRecords(latest);
      editable = true;
      render();
    }).catch(() => {});
  }
})();
