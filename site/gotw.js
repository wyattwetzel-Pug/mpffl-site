/* Game of the Week: the page that shows it, each team's one vote on who wins, everyone's record of right and
   wrong picks, and the commissioner's list of who picked whom. Votes are kept online (database/gotw.sql), which
   also decides who may vote and when. The game counts like any other in the standings. */
(function () {
  "use strict";

  const REFRESH = 60 * 1000;

  /* { season, league, esc, face, badge, team(id), teams(), seed(id), espn(), signedIn(), isAdmin(), online,
       roster(id), updated(), changed(), redraw() } */
  let ctx;
  let net = null; // what the database last said: { skew, seasons: { season: weeks } }
  let seen = "";
  let problem = ""; // why the votes could not be read: "missing" when the database step has not been run
  let picked = 0; // the week chosen from the menu, or 0 for the newest
  let ask = ""; // the team marked as this person's pick, before it is cast
  let sure = false; // Cast Vote was pressed once, so pressing it again casts it
  let bench = false; // the whole bench is shown
  let resetting = 0; // the week the commissioner is being asked about clearing
  let said = null; // the result of the last action: { text, bad }
  let busy = false;
  let tab = "overview"; // the part of the page being shown: overview, rosters, tracker or preview
  let entry = null; // a change to a team's own vote waiting for the commissioner to confirm it: { week, team, pick }
  let entered = null; // the result of the commissioner's last entry: { text, bad }

  const esc = (v) => ctx.esc(v);
  const name = (id) => ctx.team(id)?.name || id;
  const now = () => Date.now() + (net?.skew || 0);
  const points = (n) => n.toLocaleString("en-US", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const when = (ms) => new Date(ms).toLocaleString("en-US", { weekday: "long", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short" });
  const weekInfo = (week, season = ctx.season) => net?.seasons[season]?.find((w) => w.week === week);

  /* ---------- picking the game ---------- */

  // The games of a week, as pairs of teams. In the playoffs, consolation games are passed over.
  function matchups(week) {
    const found = new Map();
    for (const team of ctx.teams()) {
      const game = team.seasons[ctx.season].find((g) => g.week === week);
      if (!game || !ctx.team(game.opponent)) continue;
      const ids = [team.id, game.opponent].sort();
      found.set(ids.join("|"), { ids, consolation: game.round === "Consolation" });
    }
    const all = [...found.values()];
    const real = all.filter((m) => !m.consolation);
    return (real.length ? real : all).map((m) => m.ids);
  }

  /* What a team has done going into a week: this season's regular season games before it,
     or for Week 1 all of last season's. */
  function basis(id, week) {
    const last = week === 1;
    const season = last ? ctx.season - 1 : ctx.season;
    const r = { w: 0, l: 0, t: 0, pf: 0, pa: 0, streak: "", run: 0, season };
    for (const g of ctx.team(id).seasons[season] || []) {
      if (g.round || g.pf === null || g.week > ctx.league.regularWeeks || (!last && g.week >= week)) continue;
      r.pf += g.pf;
      r.pa += g.pa;
      const outcome = g.pf > g.pa ? "W" : g.pf < g.pa ? "L" : "T";
      r[outcome.toLowerCase()]++;
      r.run = outcome === r.streak ? r.run + 1 : 1;
      r.streak = outcome;
    }
    return r;
  }

  const better = (r) => r.w + r.t / 2;
  // The two teams of a game, the one with the better record (then more points) first.
  const ordered = (ids, week) => [...ids].sort((x, y) => {
    const [a, b] = [basis(x, week), basis(y, week)];
    return better(b) - better(a) || b.pf - a.pf;
  });
  const recordText = (r) => `${r.w}-${r.l}${r.t ? "-" + r.t : ""}`;

  /* The automatic choice: the game whose two teams have the most wins and the most points put together. Each is
     measured from the week's lowest (0) to its highest (1), so wins and points count the same. A level score goes
     to the game with more points. */
  function ranked(week) {
    const games = matchups(week).map((ids) => {
      const [a, b] = ids.map((id) => basis(id, week));
      return { ids: ordered(ids, week), wins: better(a) + better(b), pf: a.pf + b.pf };
    });
    if (!games.length) return [];
    const scale = (key) => {
      const values = games.map((g) => g[key]);
      const [low, high] = [Math.min(...values), Math.max(...values)];
      return (g) => (high - low > 1e-9 ? (g[key] - low) / (high - low) : 0);
    };
    const [wins, pf] = [scale("wins"), scale("pf")];
    for (const g of games) g.score = wins(g) + pf(g);
    return games.sort((a, b) => (Math.abs(b.score - a.score) > 1e-9 ? b.score - a.score : 0) || b.pf - a.pf ||
      name(a.ids[0]).localeCompare(name(b.ids[0])));
  }
  const automatic = (week) => ranked(week)[0] || null;

  // The Other Big Game: the best game that is not the game of the week (the one being voted on, once a team has voted).
  function otherGame(week, ids) {
    const same = (a) => a.every((id) => ids.includes(id));
    return ranked(week).find((g) => !same(g.ids)) || null;
  }

  // The choice is only made once every earlier game has a final score.
  const settledBefore = (week) => week === 1 ||
    ctx.teams().every((t) => t.seasons[ctx.season].every((g) => g.week >= week || g.pf !== null));

  // The final score of a week's game between two teams, or null while it is not decided.
  function result(season, week, a, b) {
    const game = ctx.team(a)?.seasons[season]?.find((g) => g.week === week && g.opponent === b);
    if (!game || game.pf === null) return null;
    return { scores: { [a]: game.pf, [b]: game.pa }, winner: game.pf > game.pa ? a : game.pf < game.pa ? b : "" };
  }

  /* ---------- records of picks ---------- */

  // How many winners a team has picked right and wrong. A tied game counts as neither.
  function tally(id, season) {
    const r = { right: 0, wrong: 0 };
    for (const [year, weeks] of Object.entries(net?.seasons || {})) {
      if (season && Number(year) !== season) continue;
      for (const w of weeks) {
        const vote = w.a && w.votes.find((v) => v.team === id);
        const end = vote && result(Number(year), w.week, w.a, w.b);
        if (!end?.winner) continue;
        if (vote.pick === end.winner) r.right++;
        else r.wrong++;
      }
    }
    return r;
  }
  // "3-1", or blank for a team with no decided picks.
  function record(id, season) {
    if (!ctx) return "";
    const r = tally(id, season);
    return r.right + r.wrong ? `${r.right}-${r.wrong}` : "";
  }

  /* ---------- the database ---------- */

  async function load() {
    if (!ctx?.online) return;
    const seasons = [];
    for (let s = (ctx.league.legacy?.through || ctx.season - 1) + 1; s <= ctx.season; s++) seasons.push(s);
    try {
      const views = await Promise.all(seasons.map((s) => window.ACCOUNT.rpc("gotw_view", { p_season: s })));
      net = { skew: views.length ? views[views.length - 1].now - Date.now() : 0, seasons: Object.fromEntries(seasons.map((s, i) => [s, views[i].weeks])) };
      problem = "";
    } catch (error) {
      problem = /could not find the function|does not exist/i.test(error.message) ? "missing" : error.message;
    }
    // Redraw when the votes change, or when voting opens or closes.
    const state = JSON.stringify([net?.seasons, problem, (net?.seasons[ctx.season] || []).map((w) => [w.opens <= now(), w.kickoff <= now()])]);
    if (state === seen) return;
    seen = state;
    ctx.changed();
  }

  async function send(fn, details, done) {
    if (busy) return;
    busy = true;
    said = null;
    ctx.redraw();
    try {
      await window.ACCOUNT.rpc(fn, details);
      said = { text: done };
    } catch (error) {
      said = { text: error.message, bad: true };
    }
    ask = "";
    sure = false;
    resetting = 0;
    seen = "";
    await load();
    busy = false;
    ctx.redraw();
  }

  /* ---------- the page ---------- */

  // The weeks that can be looked at: those whose voting has opened.
  function weeks() {
    const online = net?.seasons[ctx.season];
    if (online?.length) {
      const opened = online.filter((w) => w.opens <= now()).map((w) => w.week);
      if (opened.length) return opened;
    }
    // Without the votes (such as on this computer), go as far as the week ESPN is on.
    const data = ctx.espn();
    const played = Math.max(0, ...ctx.teams().flatMap((t) => t.seasons[ctx.season].filter((g) => g.pf !== null).map((g) => g.week)));
    const latest = data?.season === ctx.season ? data.week : played + 1;
    return Array.from({ length: Math.max(1, Math.min(17, latest)) }, (_, i) => i + 1);
  }

  const button = (act, label, primary, extra = "") => `<button type="button" class="${primary ? "primary" : ""}" data-gotw="${act}"${extra}${busy ? " disabled" : ""}>${label}</button>`;

  // Who picked whom, for the commissioner.
  function whoPicked(info, ids, end) {
    const marked = (id) => `${esc(name(id))}${info.votes.some((v) => v.team === id && v.entered) ? " (entered by commissioner)" : ""}`;
    const line = (label, list) => `<li><b>${label} (${list.length}):</b> ${list.length ? list.map(marked).join(", ") : "nobody"}</li>`;
    const sides = ids.map((id) => line(`Picked ${esc(name(id))}${end?.winner === id ? " ✓" : ""}`, info.votes.filter((v) => v.pick === id).map((v) => v.team)));
    const missing = ctx.teams().map((t) => t.id).filter((id) => !info.votes.some((v) => v.team === id));
    return `<ul class="gotwlist">${sides.join("")}${line(info.kickoff <= now() ? "Did not vote" : "Not voted yet", missing)}</ul>`;
  }

  const known = (n) => n !== null && n !== undefined;
  const laurel = '<img class="glaurel" src="art/laurel.svg" alt="">';
  // Each manager's photo in the banner's top corners, the first team's on the left (none when no photo is on file).
  const coach = (id, i) => {
    const duo = ctx.coCoaches?.(id) || [];
    if (duo.length > 1) return `<a class="gcoach duo${i ? " gright" : ""}" href="#teams/${id}">${duo.map(([who, src]) => `<img src="${esc(src)}" alt="${esc(who)}">`).join("")}</a>`;
    const src = ctx.coachPhoto?.(id); return src ? `<a class="gcoach${i ? " gright" : ""}" href="#teams/${id}"><img src="${esc(src)}" alt="${esc(ctx.team(id).owner || "")}"></a>` : "";
  };
  const ordinal = (n) => n + (["th", "st", "nd", "rd"][n % 100 > 10 && n % 100 < 14 ? 0 : n % 10] || "th");
  // A playoff seed for the seven who would be in, and a place in the standings for everyone else.
  const seedText = (id) => {
    const n = ctx.seed(id);
    return !n ? "" : n <= 7 ? `#${n} Seed` : `${ordinal(n)} Place`;
  };
  const shortRecord = (r) => `${r.w} – ${r.l}${r.t ? " – " + r.t : ""}`;

  /* The picture at the top. Its names, records, seeds and week are drawn over the places they hold in the art,
     whose own size is 1498 by 234. Phones show the title and each team's plate as separate pieces. */
  function banner(week, list, ids, current, other = false) {
    if (!other) return plates(week, list, ids, current);
    const art = `<image href="art/${other ? "gotw-banner-other" : "gotw-banner"}.jpg" width="1498" height="234"/>`;
    // The Other Big Game's title is drawn over the art, where the Game of the Week's own is.
    const title = other ? '<text class="gother" x="706" y="99" textLength="568" lengthAdjust="spacingAndGlyphs">OTHER BIG GAME</text>' : "";
    // Long names are set smaller so that they stay inside their half of the plate.
    const size = (text, room) => Math.min(38, Math.floor(room / (text.length * 0.54)));
    // A team's round picture, on the side of its name nearest the VS. Its initial shows when it has no picture.
    const circle = (id, at) => {
      const photo = ctx.coachPhoto?.(id) || ctx.team(id)?.photo;
      return `<circle class="gface" cx="${at}" cy="189" r="28"/><text class="ginitial" x="${at}" y="199">${esc([...name(id)][0])}</text>` +
        (photo ? `<image class="gphoto" href="${esc(photo)}" x="${at - 26}" y="163" width="52" height="52" preserveAspectRatio="xMidYMin slice"/>` : "");
    };
    // "at" is where the name starts on the left plate and where it ends on the right one.
    const plate = (id, at, end, face, pill) => {
      if (!id) return "";
      const side = end ? " gend" : "";
      const seed = current ? seedText(id).toUpperCase() : "";
      return `<text class="gname${side}" x="${at}" y="183" style="font-size:${size(name(id), 125)}px">${esc(name(id))}</text>` +
        `<text class="grecord${side}" x="${end ? at - 2 : at + 2}" y="212">${shortRecord(basis(id, week))}</text>` + circle(id, face) +
        (seed ? `<rect class="gpill" x="${pill - 46}" y="176" width="92" height="29" rx="14.5"/><text class="gseed" x="${pill}" y="196">${seed}</text>` : "");
    };
    const left = plate(ids?.[0], 456, false, 616, 336);
    const right = plate(ids?.[1], 970, true, 810, 1098);
    const options = [...list].reverse().map((w) => `<option value="${w}"${w === week ? " selected" : ""}>WEEK ${w}</option>`).join("");
    const heading = other ? "Other Big Game" : "Game of the Week";
    const label = ids ? `${heading}, Week ${week}: ${ids.map(name).join(" against ")}` : `${heading}, Week ${week}`;
    const piece = (box, inside, cls) => `<svg class="${cls}" viewBox="${box}" aria-hidden="true">${art}${inside}</svg>`;
    return `<div class="gbanner"><h1 class="sr-only">${esc(label)}</h1>${piece("0 0 1498 234", title + left + right, "gwide")}` +
      `<div class="gtitle">${piece("396 0 620 142", title, "gphone")}<select id="gotw-week" aria-label="Week">${options}</select></div>` +
      `${piece("246 140 420 90", left, "gphone")}${piece("756 140 420 90", right, "gphone")}</div>`;
  }

  /* The Game of the Week's top: the mountains, the title, the week and a plate for each team with its seed, name,
     record and helmet, the helmets facing each other across the VS. */
  function plates(week, list, ids, current) {
    const options = [...list].reverse().map((w) => `<option value="${w}"${w === week ? " selected" : ""}>WEEK ${w}</option>`).join("");
    const label = ids ? `Game of the Week, Week ${week}: ${ids.map(name).join(" against ")}` : `Game of the Week, Week ${week}`;
    const plate = (id, i) => {
      const seed = current ? seedText(id).toUpperCase() : "";
      return `<a class="gplate${i ? " gright" : ""}" href="#teams/${id}">` +
        `<span class="gpn nohelm">${seed ? `<span class="gseedchip">${seed}</span>` : ""}<b>${esc(name(id))}</b><span>${shortRecord(basis(id, week))}</span></span>${helmet(id, i)}</a>`;
    };
    return `<div class="gbanner gtop"><h1 class="sr-only">${esc(label)}</h1>${ids ? coach(ids[0], 0) + coach(ids[1], 1) : ""}<div class="gtitles"><p class="gkick">${laurel}<span>MPFFL</span></p>` +
      `<p class="gbig" aria-hidden="true">Game of the Week</p><div class="gweek"><i></i><select id="gotw-week" aria-label="Week">${options}</select><i></i></div></div>` +
      (ids ? `<div class="gplates">${plate(ids[0], 0)}<span class="gvs">VS</span>${plate(ids[1], 1)}</div>` : "") + "</div>";
  }
  // A team's helmet; the second team's is turned to face the first.
  const helmet = (id, i) => `<img class="ghelm${i ? " gturn" : ""}" src="${window.HELMETS.src(id, false, i === 1)}" alt="">`;

  // "BUF @ MIA" or "ARI vs SF".
  function gameText(p) {
    if (!p.game) return "Bye";
    const nfl = p.nfl === "FA" ? "" : p.nfl;
    return p.game.opp.startsWith("@") ? `${nfl} @ ${p.game.opp.slice(1)}` : `${nfl} vs ${p.game.opp.replace(/^vs\.?\s*/i, "")}`;
  }
  const played = (p) => Boolean(p.game) && p.game.state !== "pre";

  function playerRow(slot, p) {
    const label = slot === "Bench" ? "BN" : slot;
    const tag = `<span class="gpos" data-slot="${esc(label)}">${esc(label)}</span>`;
    if (!p) return `<li>${tag}<span class="face"></span><span class="gwho"><em>Empty</em></span><b class="gnum">—</b></li>`;
    const photo = p.pos === "D/ST" ? `<span class="face">${ctx.badge(p.nfl)}</span>` : ctx.face(p.name);
    const number = played(p) && known(p.points) ? `<b class="gnum scored">${p.points.toFixed(1)}</b>`
      : `<b class="gnum">${known(p.proj) && p.game ? p.proj.toFixed(1) : "—"}</b>`;
    return `<li>${tag}${photo}<span class="gwho"><button type="button" class="playerlink" data-player="${esc(p.name)}"` +
      `${p.sleeper ? ` data-sleeper="${esc(p.sleeper)}"` : ""}>${esc(p.name)}</button>` +
      `${p.injury ? `<i class="injury">${esc(p.injury)}</i>` : ""}<small>${esc(gameText(p))}</small></span>${number}</li>`;
  }

  function rosterCard(id, week, data, match, end, current, side = 0, full = true, opponent = "") {
    const espn = match?.sides.find((s) => s.team === id);
    const started = match?.sides.some((s) => s.score > 0);
    const pill = end ? `Final ${end.scores[id].toFixed(2)}` : !espn ? ""
      : started ? `Score ${espn.score.toFixed(1)}` : known(espn.proj) ? `Proj ${espn.proj.toFixed(1)}` : "";
    const seed = current ? seedText(id) : "";
    const head = `<header><a class="gmark" href="#teams/${id}">${laurel}${helmet(id, side)}</a><div><h2 class="nohelm${name(id).length > 14 ? " long" : ""}"><a href="#teams/${id}">${esc(name(id))}</a></h2>` +
      `<p>${shortRecord(basis(id, week))}${seed ? `<span>|</span><em>${seed}</em>` : ""}</p></div>${pill ? `<b class="gproj">${pill}</b>` : ""}</header>`;
    if (!match) {
      const note = end ? "ESPN only gives the lineups of the week being played, so this week’s are no longer here."
        : `The lineups appear here when ESPN moves to Week ${week}.`;
      return `<section class="groster">${head}<p class="gnone">${note}</p></section>`;
    }
    const roster = ctx.roster(id);
    const scored = roster.starters.some(({ p }) => p && played(p));
    const reserves = [...roster.bench].sort((a, b) => (a.slot === "IR") - (b.slot === "IR") || (b.proj || 0) - (a.proj || 0));
    const shown = bench ? reserves : reserves.slice(0, 5);
    const more = reserves.length > 5
      ? `<button type="button" class="gmore" data-gotw="bench">${bench ? "Show less" : `Show full bench (${reserves.length - 5} more)`}</button>` : "";
    if (!full) {
      return `<section class="groster gshort">${head}<div class="ghead"><h3>STARTERS</h3><span>${scored ? "PTS / PROJ" : "PROJ"}</span></div>` +
        `<ul>${roster.starters.map(({ slot, p }) => playerRow(slot, p)).join("")}</ul>${cardFigures(id, opponent, week, match, end)}</section>`;
    }
    return `<section class="groster">${head}<div class="ghead"><h3>STARTERS</h3><span>${scored ? "PTS / PROJ" : "PROJ"}</span></div>` +
      `<ul>${roster.starters.map(({ slot, p }) => playerRow(slot, p)).join("")}</ul><div class="ghead"><h3>BENCH</h3></div>` +
      `<ul class="gbench">${shown.map((p) => playerRow(p.slot, p)).join("")}</ul>${more}</section>`;
  }

  const closing = (ms) => new Date(ms).toLocaleString("en-US", { weekday: "short", hour: "numeric", minute: "2-digit" }).replace(",", "");

  // What the voting buttons show: which team is marked, whether it can be changed, and the big button.
  function ballot(week, ids, end) {
    const closed = (label, caption = []) => ({ label, caption });
    if (!ctx.online) return closed("Vote on the league website");
    if (problem === "missing") return closed("Voting is not set up yet", ctx.isAdmin() ? ["Run the database step (database/gotw.sql)"] : []);
    if (!net) return closed(problem ? "The votes could not be read" : "Checking the votes…", problem ? [problem] : []);
    const info = weekInfo(week);
    if (!info) return closed("No voting for this week");
    const me = ctx.signedIn();
    const mine = info.votes.find((v) => v.team === me);
    const count = `${info.voted} of ${ctx.teams().length} teams ${info.voted === 1 ? "has" : "have"} voted`;
    if (info.kickoff <= now()) {
      const counts = ids.map((id) => info.votes.filter((v) => v.pick === id).length);
      const label = !mine ? "Voting is closed" : !end ? "Your pick is in" : !end.winner ? "A tie: no change" : mine.pick === end.winner ? "✓ You picked right" : "✗ You picked wrong";
      return { label, selected: mine?.pick, counts, caption: mine ? ["Voting is closed", count] : [count] };
    }
    const closes = `Voting closes ${closing(info.kickoff)}`;
    if (!window.ACCOUNT.signedIn()) return { label: "Sign in to vote", link: "#account", caption: ["You get 1 vote", closes], count };
    if (!me) return { label: "Your account needs a team", caption: ["Ask the commissioner", closes], count };
    if (mine) return { label: "✓ Vote cast", selected: mine.pick, caption: [mine.entered ? "Entered by the commissioner" : "A vote can’t be changed", closes], count };
    const marked = ids.includes(ask) ? ask : "";
    return {
      open: true, selected: marked, enabled: Boolean(marked) && !busy, count,
      label: busy ? "One moment…" : sure && marked ? `✓ Confirm ${name(marked)}` : "✓ Cast vote",
      caption: sure && marked ? ["Press again to confirm", "It can’t be changed"] : ["You get 1 vote", closes],
    };
  }

  function voteBox(week, ids, end) {
    const b = ballot(week, ids, end);
    const picks = ids.map((id, i) => {
      const on = b.selected === id;
      const extra = b.counts ? `<small>${b.counts[i]} ${b.counts[i] === 1 ? "pick" : "picks"}${end?.winner === id ? " · Winner" : ""}</small>` : "";
      return `<button type="button" role="radio" class="gpick" data-gotw="mark" data-pick="${id}" aria-checked="${on}"${b.open ? "" : " disabled"}>` +
        `${helmet(id, i)}<b class="nohelm">${esc(name(id))}</b><i aria-hidden="true"></i>${extra}</button>`;
    }).join("");
    const big = !b.open && !b.link && b.counts ? "" : b.link ? `<a class="gcast" href="${b.link}">${b.label}</a>`
      : `<button type="button" class="gcast" data-gotw="cast"${b.enabled ? "" : " disabled"}>${esc(b.label)}</button>`;
    const people = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="8" cy="8" r="3"/><circle cx="17" cy="9" r="2.5"/><path d="M2 20c0-3.5 2.7-6 6-6s6 2.5 6 6zM14.5 20c0-2 .8-3.6 2.3-4.6 2.7-1 5.2 1 5.2 4.6z"/></svg>';
    return `<section class="gvote"><h2>${laurel}<span>Vote for the winner</span>${laurel}</h2><div class="gpicks" role="radiogroup" aria-label="Your pick">${picks}</div>${big}` +
      (big && b.caption.length ? `<p class="gcaption">${b.caption.map((t) => `<span>${esc(t)}</span>`).join("<i>|</i>")}</p>` : "") +
      (big && b.count ? `<p class="gcount">${people}<span>${b.count}</span></p>` : "") +
      (said ? `<p class="notice${said.bad ? " bad" : ""}" role="status">${esc(said.text)}</p>` : "") + "</section>";
  }

  /* The score of the game, in the middle of the page: 0.00 until it starts, then ESPN's live score, then the final. */
  function tracker(week, ids, match, end) {
    const sides = ids.map((id) => match?.sides.find((s) => s.team === id));
    const rosters = ids.map((id) => (match && !end ? ctx.roster(id) : null));
    const players = rosters.map((r) => (r?.starters || []).map((s) => s.p).filter((p) => p?.game));
    const started = Boolean(match) && (match.decided || sides.some((s) => s.score > 0) || players.flat().some(played));
    const final = Boolean(end || match?.decided);
    const scores = end ? ids.map((id) => end.scores[id]) : match ? sides.map((s) => s.score) : null;
    const [state, kind] = final ? ["Final", "final"] : started ? ["Live", "live"] : ["Not started", "soon"];
    const gap = scores ? Math.abs(scores[0] - scores[1]) : 0;
    const ahead = scores && ids[scores[0] >= scores[1] ? 0 : 1];
    let line = `The score shows here when Week ${week} starts.`;
    if (scores && final) line = gap < .005 ? "The game ended in a tie." : `${esc(name(ahead))} won by ${gap.toFixed(2)}`;
    else if (scores && started) line = gap < .005 ? "All tied up" : `${esc(name(ahead))} leads by ${gap.toFixed(2)}`;
    else if (match) line = "The score moves once the first starter kicks off.";
    const odds = !final && sides.every((s) => s && known(s.win)) ? Math.round(sides[0].win * 100) : null;
    const side = (id, i) => {
      const proj = !final && known(sides[i]?.proj) ? `<small>Proj ${sides[i].proj.toFixed(1)}</small>` : "";
      const now = players[i].filter((p) => p.game.state === "in").length;
      const left = players[i].filter((p) => p.game.state === "pre").length;
      const lead = scores && (started || final) && gap >= .005 && ahead === id;
      return `<div class="gsc-side${lead ? " gsc-ahead" : ""}"><img src="${window.HELMETS.src(id, match?.sides.indexOf(sides[i]) === 1, i === 1)}" alt=""><div><a class="gsc-name" href="#teams/${id}">${esc(name(id))}</a>` +
        `<b>${scores ? scores[i].toFixed(2) : "—"}</b>${proj}` +
        (!final && (now || left) ? `<small class="gsc-left">${now ? `<em>${now} playing</em> · ` : ""}${left} yet to play</small>` : "") + "</div></div>";
    };
    return `<section class="gscore"><header><h2>${laurel}<span>Score Tracker</span>${laurel}</h2><p class="gsc-rule"><span class="gsc-state ${kind}">${state}</span></p></header>` +
      `<div class="gsc-teams">${side(ids[0], 0)}<span class="gsc-vs">VS</span>${side(ids[1], 1)}</div>` +
      (odds === null ? "" : `<p class="gsc-rule gsc-key"><span>Chance to win</span></p><div class="gsc-odds"><span>${odds}%</span><i aria-hidden="true"><u style="width:${odds}%"></u></i><span>${100 - odds}%</span></div>`) +
      `<p class="gsc-line nohelm">${line}</p></section>`;
  }

  function preview(week, ids, match, end) {
    const [a, b] = ids.map((id) => basis(id, week));
    const games = (r) => r.w + r.l + r.t;
    const margin = (r) => (games(r) ? `${r.pf >= r.pa ? "+" : "−"}${Math.abs((r.pf - r.pa) / games(r)).toFixed(1)}` : "—");
    const total = (r) => Math.round(r.pf).toLocaleString("en-US");
    const proj = ids.map((id) => {
      const s = match?.sides.find((side) => side.team === id);
      return end ? end.scores[id].toFixed(2) : s && known(s.proj) ? s.proj.toFixed(1) : "—";
    });
    const rows = [[proj[0], end ? "Final Score" : "Projected Points", proj[1]], [total(a), "Total Points", total(b)],
      [margin(a), "Point Differential", margin(b)], [a.streak ? a.streak + a.run : "—", "Streak", b.streak ? b.streak + b.run : "—"]];
    return `<section class="gpreview"><h2>Matchup Preview</h2><table><tbody>${rows.map(([x, label, y]) =>
      `<tr><td>${x}</td><th scope="row">${label}</th><td>${y}</td></tr>`).join("")}</tbody></table></section>`;
  }

  // Both teams' weekly scores as two lines.
  function trend(week, ids) {
    const season = week === 1 ? ctx.season - 1 : ctx.season;
    const lines = ids.map((id) => (ctx.team(id).seasons[season] || []).filter((g) => g.pf !== null && (week === 1 || g.week < week)));
    const weeks = [...new Set(lines.flat().map((g) => g.week))].sort((a, b) => a - b);
    if (!weeks.length) return "";
    const scores = lines.flat().map((g) => g.pf);
    const [least, most] = [Math.min(...scores) - 4, Math.max(...scores) + 4];
    const step = [10, 20, 25, 50].find((n) => (most - least) / n <= 5) || 50;
    const [low, high] = [Math.floor(least / step) * step, Math.ceil(most / step) * step];
    const x = (i) => (weeks.length === 1 ? 233 : 52 + (i * 364) / (weeks.length - 1));
    const y = (n) => 142 - ((n - low) / (high - low)) * 98;
    let grid = "";
    for (let n = low; n <= high; n += step) {
      grid += `<line class="grid" x1="40" x2="428" y1="${y(n)}" y2="${y(n)}"/><text class="axis" x="32" y="${y(n) + 3.5}" text-anchor="end">${n}</text>`;
    }
    const labels = weeks.map((w, i) => `<text class="axis" x="${x(i)}" y="162" text-anchor="middle">W${w}</text>`).join("");
    const draw = lines.map((games, n) => {
      const spots = games.map((g) => [x(weeks.indexOf(g.week)), y(g.pf), g]);
      return `<g class="line${n}"><polyline points="${spots.map(([a, b]) => `${a},${b}`).join(" ")}"/>${spots.map(([a, b, g]) =>
        `<circle cx="${a}" cy="${b}" r="3.6"><title>${esc(name(ids[n]))}, Week ${g.week}: ${g.pf.toFixed(2)}</title></circle>`).join("")}</g>`;
    }).join("");
    const key = ids.map((id, n) => `<span class="line${n}"><i></i>${esc(name(id))}</span>`).join("");
    return `<section class="gtrend"><h2>Season Trend</h2><svg viewBox="0 0 438 170" role="img" aria-label="Weekly scores of both teams">${grid}${labels}${draw}</svg>` +
      `<p>${key}</p></section>`;
  }

  const TABS = [["overview", "Overview"], ["rosters", "Rosters"], ["tracker", "Score Tracker"], ["preview", "Matchup Preview"]];
  const tabBar = (live) => `<nav class="gtabs" role="tablist" aria-label="Game of the Week">${TABS.map(([id, label]) =>
    `<button type="button" role="tab" class="${tab === id ? "on" : ""}" aria-selected="${tab === id}" data-gotw="tab" data-tab="${id}">${label}` +
    `${id === "tracker" && live ? '<span class="glive">Live</span>' : ""}</button>`).join("")}</nav>`;

  /* ---------- the figures under each lineup, and the matchup notes ---------- */

  // Every game these two have played before this week, oldest first, from the first team's side.
  function meetings(a, b, week) {
    return Object.entries(ctx.team(a).seasons)
      .flatMap(([year, games]) => games.filter((g) => g.opponent === b && g.pf !== null && (Number(year) < ctx.season || g.week < week))
        .map((g) => ({ ...g, season: Number(year) })))
      .filter((g) => g.season <= ctx.season)
      .sort((x, y) => x.season - y.season || x.week - y.week);
  }
  const perGame = (r) => (r.w + r.l + r.t ? r.pf / (r.w + r.l + r.t) : null);

  function cardFigures(id, other, week, match, end) {
    const side = match?.sides.find((s) => s.team === id);
    const proj = side && known(side.proj) ? side.proj.toFixed(1) : "—";
    const average = perGame(basis(id, week));
    const past = meetings(id, other, week);
    const count = (test) => past.filter(test).length;
    const ties = count((g) => g.pf === g.pa);
    const record = `${count((g) => g.pf > g.pa)} – ${count((g) => g.pf < g.pa)}${ties ? ` – ${ties}` : ""}`;
    const figure = (label, value) => `<span>${label}: <b>${value}</b></span>`;
    return `<p class="gfigs">${figure(end ? "Final" : "Proj. Total", end ? end.scores[id].toFixed(1) : proj)}` +
      `${figure("Season Avg", average === null ? "—" : average.toFixed(1))}${figure("Record vs Opp", record)}</p>`;
  }

  // One line on how a team has been playing.
  function formNote(id, week) {
    const r = basis(id, week);
    const average = perGame(r);
    if (average === null) return "no games played yet.";
    if (r.run >= 2) return `${r.run}-game ${{ W: "win", L: "losing", T: "tie" }[r.streak]} streak, averaging ${average.toFixed(1)} PPG.`;
    const recent = (ctx.team(id).seasons[r.season] || [])
      .filter((g) => !g.round && g.pf !== null && g.week <= ctx.league.regularWeeks && (r.season !== ctx.season || g.week < week))
      .sort((x, y) => x.week - y.week).slice(-4);
    const won = recent.filter((g) => g.pf > g.pa).length;
    const lost = recent.filter((g) => g.pf < g.pa).length;
    const place = 1 + ctx.teams().filter((t) => (perGame(basis(t.id, week)) || 0) > average).length;
    return `${won}-${lost} over the last ${recent.length}, and ${ordinal(place)} in PPG (${average.toFixed(1)}).`;
  }

  function notes(week, ids, current) {
    const [a, b] = ids;
    const past = meetings(a, b, week);
    const last = past[past.length - 1];
    let met = "these teams have never played before.";
    if (last) {
      const when = `Week ${last.week}${last.season === ctx.season ? "" : `, ${last.season}`}`;
      met = last.pf === last.pa ? `a ${last.pf.toFixed(1)} tie in ${when}.`
        : `${esc(name(last.pf > last.pa ? a : b))} won ${Math.max(last.pf, last.pa).toFixed(1)} – ${Math.min(last.pf, last.pa).toFixed(1)} in ${when}.`;
    }
    const round = ctx.team(a).seasons[ctx.season].find((g) => g.week === week)?.round;
    let stakes = "";
    if (round === "Title") stakes = "Championship game: the winner takes the title.";
    else if (round && round !== "Consolation") stakes = "Playoff game: the winner moves on, and the loser is out of the title race.";
    else if (current && ids.every((id) => seedText(id))) stakes = `In the standings: ${ids.map((id) => `${esc(name(id))} ${seedText(id)}`).join(", ")}.`;
    const line = (label, text) => `<li><b>${label}:</b> ${text}</li>`;
    return `<section class="gnotes"><h2><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 4H5v17h14V4h-3M8 2.5h8V6H8zM8 11h8M8 14.5h8M8 18h5"/></svg>Matchup Notes</h2><ul>` +
      ids.map((id) => line(esc(name(id)), formNote(id, week))).join("") +
      line(past.length > 1 ? "Last meeting" : "First meeting", met) + (stakes ? `<li>${stakes}</li>` : "") + "</ul></section>";
  }

  // The page for the game of the week, or with other = true for the Other Big Game: the same page for the next best
  // game, with no voting.
  function render(other = false) {
    const list = weeks();
    const week = list.includes(picked) ? picked : list[list.length - 1];
    const info = weekInfo(week);
    const auto = settledBefore(week) ? automatic(week) : null;
    // Once a team has voted, that game stays the game of the week.
    const stored = info?.a && ctx.team(info.a) && ctx.team(info.b) ? ordered([info.a, info.b], week) : null;
    const gotw = stored || auto?.ids;
    const second = other && gotw ? otherGame(week, gotw) : null;
    const ids = other ? second?.ids : gotw;
    const data = ctx.espn();
    // Seeds are today's, so they go with the week being played or coming up.
    const current = data?.season === ctx.season && week >= data.week;
    if (!ids) {
      const wait = settledBefore(week) ? `Week ${week} has no ${other ? "second big game" : "game"} set yet.`
        : `Waiting for the final scores of Week ${week - 1}. The game is chosen as soon as they are in.`;
      return `<div class="gotw">${banner(week, list, null, false, other)}<div class="gbelow"><section class="gextra"><p>${wait}</p></section></div></div>`;
    }
    const playing = data?.season === ctx.season && data.week === week;
    const match = playing ? data.matchups.find((m) => m.sides.length === 2 && m.sides.every((s) => ids.includes(s.team))) : null;
    const end = result(ctx.season, week, ids[0], ids[1]);
    const wins = ids.reduce((n, id) => n + better(basis(id, week)), 0);
    const total = ids.reduce((n, id) => n + basis(id, week).pf, 0);
    const chosenByRule = auto && ids.every((id) => auto.ids.includes(id));
    const span = week === 1 ? `in ${ctx.season - 1}` : `going into Week ${week}`;
    const why = other ? `Chosen automatically as the second-best mix of wins and points, after the game of the week: ${wins} wins and ${points(total)} points between them ${span}. There is no voting on this game. `
      : chosenByRule ? `Chosen automatically as the game with the best mix of wins and points: ${wins} wins and ${points(total)} points between them ${span}. ` : "";
    let admin = "";
    if (!other && ctx.isAdmin() && info) {
      if (auto && !chosenByRule) {
        admin += `<div class="notice bad"><p>The automatic pick is now ${esc(name(auto.ids[0]))} vs ${esc(name(auto.ids[1]))}, but the votes are about this game ` +
          `(first vote: ${esc(name(info.setBy))}). Clearing removes this week’s votes, and teams vote again.</p>` +
          (resetting === week ? `<div class="gotwbuttons">${button("reset-yes", "Yes, clear the votes", true)}${button("reset-no", "Keep them")}</div>`
            : `<div class="gotwbuttons">${button("reset", "Clear this week’s votes")}</div>`) + "</div>";
      }
      admin += `<h2>Who picked whom <span class="tag">Admin</span></h2>${whoPicked(info, ids, end)}`;
    }
    const stamp = match ? ` <span data-stamp>${esc(ctx.updated())}</span>` : "";
    const about = '<section class="gvote"><h2>The 2nd biggest game</h2><p class="gabout">The runner-up to the game of the week, on the same mix of wins and points. There is no voting on this one.</p></section>';
    const playersNow = match && !end ? ids.flatMap((id) => ctx.roster(id).starters.map((x) => x.p).filter((p) => p?.game)) : [];
    const live = Boolean(match) && !end && !match.decided && (match.sides.some((x) => x.score > 0) || playersNow.some(played));
    const part = {
      overview: `<div class="gcols gover">${rosterCard(ids[0], week, data, match, end, current, 0, false, ids[1])}${rosterCard(ids[1], week, data, match, end, current, 1, false, ids[0])}` +
        `<div class="gmiddle gside">${other ? about : voteBox(week, ids, end)}</div>${notes(week, ids, current)}</div>`,
      rosters: `<div class="gcols gwo">${rosterCard(ids[0], week, data, match, end, current)}${rosterCard(ids[1], week, data, match, end, current, 1)}</div>`,
      tracker: `<div class="gcols gone"><div class="gmiddle">${tracker(week, ids, match, end)}</div></div>`,
      preview: `<div class="gcols gone"><div class="gmiddle">${preview(week, ids, match, end)}${trend(week, ids)}</div></div>`,
    }[TABS.some(([id]) => id === tab) ? tab : "overview"];
    return `<div class="gotw">${banner(week, list, ids, current, other)}${tabBar(live)}${part}` +
      `<div class="gbelow">${admin ? `<section class="gextra">${admin}</section>` : ""}` +
      `<p class="gwhy">${why}It counts like any other game in the standings.${other ? "" : " Each team’s record of right and wrong picks is on its Stats tab."}${stamp}</p></div></div>`;
  }

  /* ---------- the commissioner's entries and results, on the Account page ---------- */

  // The two teams of a week: the game already being voted on, or else the automatic pick once it can be made.
  function gameOf(week) {
    const info = weekInfo(week);
    if (info?.a && ctx.team(info.a) && ctx.team(info.b)) return ordered([info.a, info.b], week);
    return settledBefore(week) ? automatic(week)?.ids || null : null;
  }

  // A menu for each team, to vote for it while the week is open.
  function entryList(info) {
    const ids = gameOf(info.week);
    const title = `<h3>Vote for a team: Week ${info.week}</h3>`;
    if (!ids) return `<div class="gotwenter">${title}<p class="note">The game is chosen once the final scores of Week ${info.week - 1} are in.</p></div>`;
    const me = ctx.signedIn();
    const rows = ctx.teams().sort((a, b) => a.name.localeCompare(b.name)).map(({ id }) => {
      const vote = info.votes.find((v) => v.team === id);
      const waiting = entry?.week === info.week && entry.team === id;
      const shown = waiting ? entry.pick : vote?.pick || "";
      const note = !vote ? "" : id === me ? "Your vote, locked" : vote.entered ? "Entered by commissioner" : "Their own vote";
      const options = [["", "Not voted"], ...ids.map((pick) => [pick, `${name(pick)} wins`])]
        .map(([value, label]) => `<option value="${value}"${shown === value ? " selected" : ""}>${esc(label)}</option>`).join("");
      // A vote a team cast itself is only changed after asking once more.
      const confirm = waiting ? `<div class="gotwconfirm"><span>${entry.pick ? `Change ${esc(name(id))}’s own vote to ${esc(name(entry.pick))}?` : `Remove ${esc(name(id))}’s own vote?`}</span>` +
        `<div class="gotwbuttons">${button("entry-yes", entry.pick ? "Yes, change it" : "Yes, remove it", true)}${button("entry-no", "Keep it")}</div></div>` : "";
      return `<li><label for="gotw-for-${id}"><b>${esc(name(id))}</b><small>${note}</small></label>` +
        `<select class="yearpick" id="gotw-for-${id}" data-gotwfor="${id}" data-week="${info.week}"${busy || (id === me && vote) ? " disabled" : ""}>${options}</select>${confirm}</li>`;
    }).join("");
    const message = entered ? `<p class="notice${entered.bad ? " bad" : ""}" role="status">${esc(entered.text)}</p>` : "";
    return `<div class="gotwenter">${title}<p class="note">${esc(name(ids[0]))} vs ${esc(name(ids[1]))}. Open until ${esc(when(info.kickoff))}. ` +
      `Each choice saves right away, and the team can’t change a vote you enter for it.</p>${message}<ul>${rows}</ul></div>`;
  }

  async function enter({ week, team, pick }) {
    const ids = gameOf(week);
    if (busy || !ids) return;
    busy = true;
    entry = null;
    entered = null;
    try {
      await window.ACCOUNT.rpc("gotw_admin_vote", { p_season: ctx.season, p_week: week, p_team: team, p_a: ids[0], p_b: ids[1], p_pick: pick });
      entered = { text: pick ? `Saved: ${name(team)} picked ${name(pick)}.` : `Removed ${name(team)}’s vote.` };
    } catch (error) {
      entered = { text: /could not find the function/i.test(error.message) ? "Not saved. Run the Game of the Week database step again (database/gotw.sql)." : `Not saved. ${error.message}`, bad: true };
    }
    seen = "";
    await load();
    busy = false;
    ctx.redraw();
    document.getElementById(`gotw-for-${team}`)?.focus({ preventScroll: true });
  }

  // A team's menu was changed.
  function choose(menu) {
    const choice = { week: Number(menu.dataset.week), team: menu.dataset.gotwfor, pick: menu.value };
    const vote = weekInfo(choice.week)?.votes.find((v) => v.team === choice.team);
    if ((vote?.pick || "") === choice.pick) entry = null;
    else if (vote && !vote.entered) entry = choice;
    else { enter(choice); return; }
    entered = null;
    ctx.redraw();
    document.getElementById(menu.id)?.focus({ preventScroll: true });
  }

  function adminCard() {
    if (!ctx?.online || !ctx.isAdmin()) return "";
    const card = (inside) => `<section class="card account gotwadmin"><h2>Game of the Week votes</h2>${inside}</section>`;
    if (problem === "missing") return card('<p class="note">Run the Game of the Week database step (database/gotw.sql) to start voting.</p>');
    if (!net) return card(`<p class="note">${problem ? `The votes could not be read. ${esc(problem)}` : "Checking the votes…"}</p>`);
    const open = (net.seasons[ctx.season] || []).filter((w) => w.opens <= now() && w.kickoff > now());
    const entries = open.map(entryList).join("") ||
      '<p class="note">You can vote for teams while a week’s voting is open: from Tuesday morning until the week’s first kickoff.</p>';
    const list = (net.seasons[ctx.season] || []).filter((w) => w.a || (w.opens <= now() && w.kickoff > now())).reverse();
    const blocks = list.map((info) => {
      if (!info.a) return `<div class="gotwweek"><h3>Week ${info.week}</h3><p class="note">Voting is open. No team has voted yet.</p></div>`;
      const ids = [info.a, info.b];
      const end = result(ctx.season, info.week, info.a, info.b);
      const state = end ? (end.winner ? `Final: ${esc(name(end.winner))} won ${ids.map((id) => end.scores[id]).sort((x, y) => y - x).map((n) => n.toFixed(2)).join("–")}.` : "Final: a tie.")
        : info.kickoff > now() ? `Voting is open until ${esc(when(info.kickoff))}.` : "Voting is closed. Waiting for the final score.";
      return `<div class="gotwweek"><h3>Week ${info.week}: ${esc(name(info.a))} vs ${esc(name(info.b))}</h3><p class="note">${state}</p>${whoPicked(info, ids, end)}</div>`;
    }).join("");
    const records = ctx.teams().map((t) => ({ t, r: tally(t.id, ctx.season) })).filter(({ r }) => r.right + r.wrong)
      .sort((a, b) => b.r.right - a.r.right || a.r.wrong - b.r.wrong || a.t.name.localeCompare(b.t.name));
    const table = records.length ? `<h3>${ctx.season} pick records</h3><div class="scroll"><table><thead><tr><th>Team</th><th class="num">Right</th><th class="num">Wrong</th></tr></thead><tbody>` +
      `${records.map(({ t, r }) => `<tr><td class="player">${esc(t.name)}</td><td class="num">${r.right}</td><td class="num">${r.wrong}</td></tr>`).join("")}</tbody></table></div>` : "";
    return card(`${entries}<h3>Results</h3>${blocks || '<p class="note">No votes yet.</p>'}${table}`);
  }

  /* ---------- pressing things ---------- */

  function press(el) {
    const act = el.dataset.gotw;
    if (act === "entry-yes") { if (entry) enter(entry); return; }
    if (act === "entry-no") { entry = null; ctx.redraw(); return; }
    const list = weeks();
    const week = list.includes(picked) ? picked : list[list.length - 1];
    let back = `[data-gotw="${act}"]`; // where the keyboard goes after the redraw
    if (act === "mark") { ask = el.dataset.pick; sure = false; said = null; back += `[data-pick="${ask}"]`; }
    else if (act === "tab") { tab = el.dataset.tab; back += `[data-tab="${tab}"]`; }
    else if (act === "bench") bench = !bench;
    else if (act === "reset") { resetting = week; back = '[data-gotw="reset-no"]'; }
    else if (act === "reset-no") { resetting = 0; back = '[data-gotw="reset"]'; }
    else if (act === "reset-yes") {
      send("gotw_reset", { p_season: ctx.season, p_week: week }, "This week’s votes are cleared.");
      return;
    } else if (act === "cast") {
      const info = weekInfo(week);
      const ids = info?.a ? [info.a, info.b] : automatic(week)?.ids;
      if (!ids?.includes(ask)) return;
      if (sure) {
        send("gotw_vote", { p_season: ctx.season, p_week: week, p_a: ids[0], p_b: ids[1], p_pick: ask }, "Your vote is in.");
        return;
      }
      sure = true;
    }
    ctx.redraw();
    document.querySelector(`.gotw ${back}`)?.focus({ preventScroll: true });
  }

  function attach(context) {
    ctx = context;
    document.addEventListener("click", (event) => {
      const el = event.target.closest("button[data-gotw]");
      if (el) press(el);
    });
    document.addEventListener("change", (event) => {
      if (event.target.dataset.gotwfor) { choose(event.target); return; }
      if (event.target.id !== "gotw-week") return;
      picked = Number(event.target.value);
      ask = "";
      sure = false;
      said = null;
      resetting = 0;
      ctx.redraw();
      document.getElementById("gotw-week")?.focus({ preventScroll: true });
    });
    // A choice or message belongs to the visit it was made on.
    window.addEventListener("hashchange", () => {
      ask = "";
      sure = false;
      bench = false;
      said = null;
      resetting = 0;
      entry = null;
      entered = null;
      if (!/^#(gotw|biggame)/.test(location.hash)) { picked = 0; tab = "overview"; }
      if (/^#(gotw|account)/.test(location.hash)) load();
    });
    if (!ctx.online) return;
    setInterval(() => { if (document.visibilityState === "visible") load(); }, REFRESH);
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") load(); });
  }

  window.GOTW = { attach, load, gameOf: (week) => (ctx ? gameOf(week) : null), render: () => render(false), renderOther: () => render(true), record, adminCard };
})();
