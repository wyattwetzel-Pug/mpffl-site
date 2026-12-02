/* Awards Voting: a page for each award with its three nominees. While voting is off the nominees are worked out from the
   season's stats and keep changing with it. The commissioner opens voting (which locks the nominees as they stand),
   each team votes once for each award, and the commissioner ends it to show the totals (database/award_voting.sql). */
(function () {
  "use strict";

  const REFRESH = 60 * 1000;
  const NOMINEES = 3;

  // The awards, in the order of their tabs.
  const AWARDS = [
    ["MVP", "The top scorers on the best teams. A player has to be on a playoff team and not traded this season."],
    ["Coach of the Year", "The owner who won games and scored a lot, against opponents who scored a lot too."],
    ["Super Bowl MVP", "The best player in the Super Bowl, the title game, not traded this season. Nominees appear once the two finalists are known."],
    ["League Winner of the Year", "A player on a winning team who beat his draft position. ADP value 37.5%, production 27.5%, edge over a typical starter 17.5%, availability 7.5%, and how he plays in weeks 15 to 17, 10%. No players traded this season."],
    ["Game of the Year", "A high scoring, close game that mattered: at least one playoff team, and playoff games count the most."],
    ["Comeback Team of the Year", "The team that improved the most on last season’s record."],
  ];
  // To replace a nominee by hand: list the players’ names (or team ids for Coach and Comeback) to show for an award.
  const PICKS = {};

  /* { season, league, esc, face, avatar, team(id), teams(), record(team, season), find(name), espn(), signedIn(), isAdmin(),
       online, redraw() } */
  let ctx;
  let remote = null; // what the database said: { status, nominees, mine, voted, counts, ballots }
  let missing = false; // the database step has not been run
  let tab = AWARDS[0][0];
  let ask = null; // { award, key }: a vote waiting to be confirmed
  let sure = ""; // the change of status waiting to be confirmed
  let said = null; // the result of the last action: { text, bad }
  let busy = false;
  let checked = 0;
  const STRETCH = [15, 16, 17]; // the weeks that count toward the League Winner's finish
  let stretch = {}; // { week: { player name: points } } for the weeks of the stretch that have been played

  const esc = (v) => ctx.esc(v);
  const known = (n) => n !== null && n !== undefined;
  const name = (id) => ctx.team(id).name;
  const points = (n) => n.toLocaleString("en-US", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const status = () => remote?.status || "off";

  /* ---------- working out the nominees ---------- */

  const regular = (team, season) => (team.seasons[season] || []).filter((g) => !g.round && g.pf !== null && g.week <= ctx.league.regularWeeks);
  const recordText = (r) => `${r.w}-${r.l}${r.t ? "-" + r.t : ""}`;

  // Every rostered player with their ESPN season figures.
  function everyPlayer() {
    const data = ctx.espn();
    if (!data || data.season !== ctx.season) return [];
    return Object.entries(data.teams).flatMap(([club, t]) => t.players.map((p) => ({ ...p, club })));
  }

  // The same plain form of a name that tools/preseason_adp.py uses.
  const plain = (n) => n.toLowerCase().replace(/-/g, " ").replace(/[^a-z ]/g, "").trim().replace(/\s+(jr|sr|ii|iii|iv|v)$/, "");
  // A player traded once the season had started can't win a player award (trades made before it don't count).
  const SEASON_START = new Date(2026, 8, 9).getTime(); // the day of the first NFL game
  function traded() {
    return new Set(ctx.trades().filter((row) => (row.type === "trade" || row.label === "Contract trade") && row.at >= SEASON_START)
      .flatMap((row) => row.moves.flatMap((move) => move.players.map((p) => plain(p.name || "")))));
  }
  const eligible = () => { const out = traded(); return everyPlayer().filter((p) => !out.has(plain(p.name))); };

  const player = (p, facts) => ({ key: p.sleeper ? `s${p.sleeper}` : p.name, name: p.name, sub: `${p.pos} · ${p.nfl} · ${name(p.club)}`, facts, kind: "player", sleeper: p.sleeper || "", team: p.club });
  const team = (id, facts) => ({ key: id, name: name(id), sub: ctx.team(id).division, facts, kind: "team", team: id });

  // Teams in the playoff places as things stand.
  const inPlayoffs = () => new Set(ctx.playoffs().map((t) => t.id));
  const pct = (id) => ctx.record(ctx.team(id), ctx.season).pct;

  // The top scorers on the best teams: only players on playoff teams, and a better team counts for more.
  function mvp() {
    const set = inPlayoffs();
    return eligible().filter((p) => known(p.total) && set.has(p.club))
      .map((p) => ({ p, score: p.total * (0.5 + pct(p.club)) })).sort((a, b) => b.score - a.score).slice(0, NOMINEES)
      .map(({ p }) => player(p, [`${points(p.total)} points, ${points(p.average || 0)} per game`, `${name(p.club)} is ${recordText(ctx.record(ctx.team(p.club), ctx.season))}`]));
  }

  // Wins, points scored and points allowed all count: each is rated against the rest of the league.
  function coach() {
    const rows = ctx.teams().map((t) => ({ t, r: ctx.record(t, ctx.season) })).filter(({ r }) => r.w + r.l + r.t > 0);
    const scale = (get) => { const v = rows.map(get); const lo = Math.min(...v), hi = Math.max(...v); return (x) => (hi === lo ? 0 : (x - lo) / (hi - lo)); };
    const wins = scale(({ r }) => r.pct), scored = scale(({ r }) => r.pf), allowed = scale(({ r }) => r.pa);
    return rows.map((x) => ({ ...x, score: wins(x.r.pct) + scored(x.r.pf) + allowed(x.r.pa) })).sort((a, b) => b.score - a.score).slice(0, NOMINEES)
      .map(({ t, r }) => team(t.id, [`${recordText(r)} record`, `${points(r.pf)} scored, ${points(r.pa)} allowed`]));
  }

  // The two teams in the title game, once the bracket has set it.
  function finalists() {
    const games = ctx.teams().map((t) => ({ t, g: (t.seasons[ctx.season] || []).find((x) => x.round === "Title") })).filter(({ g }) => g);
    return games.length ? { ids: games.map(({ t }) => t.id), week: games[0].g.week } : null;
  }

  function superBowl() {
    const set = finalists();
    if (!set) return [];
    const data = ctx.espn();
    const starters = eligible().filter((p) => set.ids.includes(p.club) && p.slot !== "Bench" && p.slot !== "IR");
    // Once the title game is being played, the points scored in it count; until then the season's.
    const live = data?.week === set.week && starters.some((p) => known(p.points) && p.points > 0);
    const score = (p) => (live ? p.points || 0 : p.total || 0);
    return starters.sort((a, b) => score(b) - score(a)).slice(0, NOMINEES)
      .map((p) => player(p, [live ? `${points(p.points || 0)} points in the Super Bowl` : `${points(p.total || 0)} points this season`]));
  }

  // Where the player stood among players at his position in the preseason superflex draft rankings (not ranked = after the list).
  function preseason(p) {
    const data = window.PRESEASON;
    if (!data) return null;
    const found = data.players[plain(p.name)];
    return found && found[0] === p.pos ? found[1] : (data.ranked[p.pos] || 0) + 1;
  }
  // The typical starter at each position: the player at this place in the ranking (teams x starting spots, superflex counted).
  const STARTER = { QB: 24, RB: 32, WR: 32, TE: 16 };

  /* The league winner is rated on five things, each from 0 to 1 against the other players on playoff teams:
     ADP value 37.5% (how far above his draft position he finished), fantasy production 27.5% (points and position rank),
     positional advantage 17.5% (points a game above the typical starter), availability 7.5% (games played) and the
     finish 10% (his points a game in weeks 15 to 17, above the typical starter). Until one of those weeks has been
     played there is nothing to rate, so the other four are scaled up to fill the whole score. */
  function leagueWinner() {
    const taken = new Set(mvp().map((n) => n.name));
    const set = inPlayoffs();
    const all = everyPlayer().filter((p) => STARTER[p.pos] && known(p.rank) && p.average > 0);
    const top = Math.max(1, ...all.map((p) => (p.total || 0) / p.average)); // the most games anyone has played
    const typical = {};
    for (const pos of Object.keys(STARTER)) typical[pos] = all.find((p) => p.pos === pos && p.rank === STARTER[pos])?.average
      ?? Math.min(...all.filter((p) => p.pos === pos).map((p) => p.average));
    const played = STRETCH.filter((week) => stretch[week]);
    const finish = (p) => { // his average over the weeks of the stretch he has points for
      const scores = played.map((week) => stretch[week][p.name]).filter(known);
      return scores.length ? scores.reduce((a, b) => a + b, 0) / scores.length : null;
    };
    const out = traded();
    const pool = all.filter((p) => set.has(p.club) && !out.has(plain(p.name)) && !taken.has(p.name) && p.slot !== "IR" && preseason(p) !== null)
      .map((p) => ({ p, before: preseason(p), edge: p.average - typical[p.pos], games: Math.min(1, ((p.total || 0) / p.average) / top), late: finish(p) }))
      .map((x) => ({ ...x, jump: Math.max(0, x.before - x.p.rank), made: (x.p.total || 0) * (1 - Math.min(x.p.rank, STARTER[x.p.pos]) / (STARTER[x.p.pos] + 1)) }))
      .filter((x) => x.jump > 0);
    const scale = (get) => { const v = pool.map(get).filter(known); const hi = Math.max(...v, 1e-9); const lo = Math.min(...v); return (x) => (hi === lo ? 0 : (x - lo) / (hi - lo)); };
    const value = scale((x) => x.jump), made = scale((x) => x.made), edge = scale((x) => x.edge);
    const end = scale((x) => (known(x.late) ? x.late - typical[x.p.pos] : null));
    const counted = played.length && pool.some((x) => known(x.late));
    return pool.map((x) => ({ ...x, score: (0.375 * value(x.jump) + 0.275 * made(x.made) + 0.175 * edge(x.edge) + 0.075 * x.games
        + (counted ? 0.1 * (known(x.late) ? end(x.late - typical[x.p.pos]) : 0) : 0)) / (counted ? 1 : 0.9) }))
      .sort((a, b) => b.score - a.score).slice(0, NOMINEES)
      .map(({ p, before, jump, late }) => player(p, [`${p.pos}${before} in the preseason, ${p.pos}${p.rank} now (up ${jump})`,
        `${points(p.total || 0)} points, ${points(p.average)} per game`, ...(known(late) ? [`${points(late)} per game in weeks 15 to 17`] : [])]));
  }

  // High scoring, close games that matter: at least one team is in the playoffs, and a playoff game counts the most.
  function gameOfTheYear() {
    const set = inPlayoffs();
    const games = ctx.teams().flatMap((t) => (t.seasons[ctx.season] || []).filter((g) => g.pf !== null && g.pf > g.pa && ctx.team(g.opponent))
      .map((g) => ({ winner: t.id, loser: g.opponent, week: g.week, round: g.round, pf: g.pf, pa: g.pa, margin: g.pf - g.pa, total: g.pf + g.pa })))
      .filter((g) => set.has(g.winner) || set.has(g.loser));
    if (!games.length) return [];
    const most = Math.max(...games.map((g) => g.total));
    const rate = (g) => (1 - Math.min(g.margin, 30) / 30) + g.total / most + 0.7 * (g.round || (set.has(g.winner) && set.has(g.loser)) ? 1 : 0.5);
    return games.sort((a, b) => rate(b) - rate(a)).slice(0, NOMINEES)
      .map((g) => ({ key: `w${g.week}|${g.winner}|${g.loser}`, name: `${name(g.winner)} over ${name(g.loser)}`, sub: g.round ? `${g.round}, week ${g.week}` : `Week ${g.week}`,
        facts: [`${g.pf.toFixed(2)}–${g.pa.toFixed(2)}`, `Won by ${g.margin.toFixed(2)} points`], kind: "game", teams: [g.winner, g.loser] }));
  }

  function comeback() {
    return ctx.teams().map((t) => ({ t, now: ctx.record(t, ctx.season), before: ctx.record(t, ctx.season - 1) }))
      .filter(({ now, before }) => now.w + now.l + now.t > 0 && before.w + before.l + before.t > 0)
      .sort((a, b) => (b.now.pct - b.before.pct) - (a.now.pct - a.before.pct) || b.now.pct - a.now.pct).slice(0, NOMINEES)
      .map(({ t, now, before }) => team(t.id, [`${recordText(now)} this season`, `${recordText(before)} last season`]));
  }

  const MAKERS = { MVP: mvp, "Coach of the Year": coach, "Super Bowl MVP": superBowl, "League Winner of the Year": leagueWinner,
    "Game of the Year": gameOfTheYear, "Comeback Team of the Year": comeback };

  // A hand-picked list (PICKS) takes the place of the automatic one.
  function chosen(award) {
    const picks = PICKS[award];
    if (!picks?.length) return MAKERS[award]();
    if (["Coach of the Year", "Comeback Team of the Year"].includes(award)) {
      return picks.filter((id) => ctx.team(id)).map((id) => team(id, [`${recordText(ctx.record(ctx.team(id), ctx.season))} record`]));
    }
    const all = eligible();
    return picks.map((n) => all.find((p) => p.name === n)).filter(Boolean).map((p) => player(p, [`${points(p.total || 0)} points this season`]));
  }

  // Once voting has opened the nominees are the ones the database kept; before that, the latest worked out.
  const nomineesOf = (award) => (status() === "off" ? chosen(award) : remote?.nominees?.[award] || []);
  const live = () => Object.fromEntries(AWARDS.map(([award]) => [award, chosen(award)]));

  /* ---------- the database ---------- */

  // The points each player scored in the weeks of the stretch that have been played, from ESPN.
  async function loadStretch() {
    const now = ctx.espn()?.week;
    if (!window.ESPN_LIVE?.weekly || !now) return false;
    let changed = false;
    for (const week of STRETCH.filter((w) => w <= now)) {
      try {
        const found = await window.ESPN_LIVE.weekly(week, week < now);
        if (JSON.stringify(found) !== JSON.stringify(stretch[week])) { stretch[week] = found; changed = true; }
      } catch { /* the weeks already read stay */ }
    }
    return changed;
  }

  async function load() {
    if (await loadStretch() && status() === "off") ctx.redraw();
    if (!ctx?.online) return;
    checked = Date.now();
    try {
      const next = await window.ACCOUNT.rpc("award_view", { p_season: ctx.season });
      missing = false;
      if (JSON.stringify(next) === JSON.stringify(remote)) return;
      remote = next;
      ctx.redraw();
    } catch (error) {
      if (/could not find the function|does not exist/i.test(error.message)) missing = true;
    }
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
    ask = null;
    sure = "";
    await load();
    busy = false;
    ctx.redraw();
  }

  /* ---------- the page ---------- */

  const POOL_BALL = '<svg viewBox="0 0 40 40" aria-hidden="true"><path d="M12 6h16v9a8 8 0 0 1-16 0ZM12 9H6v2a7 7 0 0 0 7 7M28 9h6v2a7 7 0 0 1-7 7M20 23v7M14 34h12M16 30h8v4h-8Z" fill="none" stroke="#f5f1ea" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';

  function pictures(n) {
    if (n.kind === "player") return ctx.face(n.name);
    if (n.kind === "game") return n.teams.map((id) => ctx.avatar(ctx.team(id))).join("");
    return ctx.team(n.team) ? ctx.avatar(ctx.team(n.team)) : "";
  }

  function statusText() {
    if (!ctx.online) return "Voting happens on the league website. These are the nominees as they stand.";
    if (missing) return "Voting is not set up yet. These are the nominees as they stand.";
    if (status() === "off") return "Voting has not opened yet. These nominees update by themselves as the season goes on.";
    if (status() === "open") return "Voting is open. Each team gets one vote for each award, and a vote can’t be changed.";
    return "Voting is over. The totals are shown.";
  }

  function nomineeCard(award, n, total) {
    const mine = remote?.mine?.[award];
    // Totals show once voting is over, and to the commissioner while it is open; never while voting is off.
    const seen = status() === "done" || (status() === "open" && ctx.isAdmin());
    const count = seen ? remote?.counts?.[award]?.[n.key] || 0 : undefined;
    const open = status() === "open" && ctx.online && !missing;
    const canVote = open && window.ACCOUNT.team() && !mine;
    const picked = mine === n.key;
    const asking = ask?.award === award && ask.key === n.key;
    let action = "";
    if (picked) action = '<p class="avpicked">✓ Your team’s vote</p>';
    else if (canVote && asking) {
      action = `<p class="avsure">Vote for <b>${esc(n.name)}</b>? It can’t be changed.</p><div class="avbuttons">` +
        `<button type="button" class="primary" data-av="yes"${busy ? " disabled" : ""}>Yes, vote</button><button type="button" data-av="no">Cancel</button></div>`;
    } else if (canVote) action = `<button type="button" class="avvote" data-av="ask" data-award="${esc(award)}" data-key="${esc(n.key)}">Vote</button>`;
    const bar = known(count) ? `<div class="avtotal"><b>${count}</b> ${count === 1 ? "vote" : "votes"}<span><i style="width:${total ? Math.round((count / total) * 100) : 0}%"></i></span></div>` : "";
    return `<article class="avcard${picked ? " picked" : ""}"><div class="avpics">${pictures(n)}</div><h3>${esc(n.name)}</h3>` +
      `<p class="avsub">${esc(n.sub || "")}</p><ul class="avfacts">${(n.facts || []).map((f) => `<li>${esc(f)}</li>`).join("")}</ul>${bar}${action}</article>`;
  }

  function adminPanel() {
    if (!ctx.isAdmin() || !ctx.online) return "";
    if (missing) return '<div class="avadmin"><p>Run the awards voting database step (database/award_voting.sql) to set voting up.</p></div>';
    const state = status();
    const go = (to, label, primary) => `<button type="button"${primary ? ' class="primary"' : ""} data-av="set" data-to="${to}"${busy ? " disabled" : ""}>${label}</button>`;
    let buttons;
    if (sure) {
      const words = sure === "open" ? "Open voting for all the awards? The nominees shown now are locked." : sure === "done" ? "End voting and show everyone the totals?" : "Turn voting off? Votes are kept, but nobody can vote.";
      buttons = `<p>${words}</p><div class="avbuttons">${go(sure, "Yes", true)}<button type="button" data-av="never">Cancel</button></div>`;
    } else {
      buttons = `<div class="avbuttons">${state === "off" ? `<button type="button" class="primary" data-av="confirm" data-to="open">Open voting</button>` : ""}` +
        `${state === "open" ? '<button type="button" class="primary" data-av="confirm" data-to="done">End voting, show results</button><button type="button" data-av="confirm" data-to="off">Turn voting off</button>' : ""}` +
        `${state === "done" ? '<button type="button" data-av="confirm" data-to="open">Open voting again</button><button type="button" data-av="confirm" data-to="off">Turn voting off</button>' : ""}</div>`;
    }
    return `<div class="avadmin"><h3>Admin: voting is ${state === "off" ? "off" : state === "open" ? "open" : "over"}</h3>${buttons}</div>`;
  }

  // Who has and has not voted for the award, for the commissioner.
  function ballots(award) {
    if (!ctx.isAdmin() || !remote || status() === "off") return "";
    const mine = (remote.ballots || []).filter((b) => b.award === award);
    const voted = new Set(mine.map((b) => b.team));
    const waiting = ctx.teams().filter((t) => !voted.has(t.id)).map((t) => t.name);
    return `<section class="avballots"><h3>Who voted <span class="tag">Admin</span></h3><p><b>${mine.length} voted:</b> ` +
      `${mine.map((b) => `${esc(name(b.team))} (${esc((nomineesOf(award).find((n) => n.key === b.nominee) || { name: b.nominee }).name)})`).join(", ") || "nobody"}</p>` +
      `<p><b>${waiting.length} not yet:</b> ${esc(waiting.join(", ")) || "nobody"}</p></section>`;
  }

  function render() {
    const [, about] = AWARDS.find(([award]) => award === tab) || AWARDS[0];
    const list = nomineesOf(tab);
    const total = list.reduce((n, x) => n + (remote?.counts?.[tab]?.[x.key] || 0), 0);
    const tabs = AWARDS.map(([award]) => `<button type="button" data-av-tab="${esc(award)}" aria-pressed="${award === tab}">${esc(award)}</button>`).join("");
    const cards = list.length ? list.map((n) => nomineeCard(tab, n, total)).join("")
      : `<p class="sub avnone">${tab === "Super Bowl MVP" ? "The nominees appear once the two teams in the Super Bowl are set." : "There are no nominees yet. They appear as the season goes on."}</p>`;
    const message = said ? `<p class="notice${said.bad ? " bad" : ""}" role="status">${esc(said.text)}</p>` : "";
    const me = window.ACCOUNT?.signedIn?.() ? window.ACCOUNT.team() : "";
    const helper = status() === "open" && ctx.online && !missing
      ? (!window.ACCOUNT.signedIn() ? '<p class="note"><a href="#account">Sign in</a> to vote.</p>' : !me ? '<p class="note">Your account needs a team before it can vote.</p>' : "")
      : "";
    const counted = remote?.voted?.[tab] ? `<p class="note">${remote.voted[tab]} of ${ctx.teams().length} teams have voted for this award.</p>` : "";
    return `<div class="freeagents votingpage"><div class="livehead poolhead"><div><p class="eyebrow">League</p><h1>Awards Voting</h1>` +
      `<p class="sub">${ctx.season} season. ${esc(statusText())}</p></div></div><div class="poolview"><div class="toggle positions">${tabs}</div>` +
      `<section class="card"><div class="poolcardhead nofind"><span class="poolball">${POOL_BALL}</span><div><h2>${esc(tab)}</h2><p class="note">${esc(about)}</p></div></div>` +
      `${adminPanel()}${message}<div class="avgrid">${cards}</div>${helper}${counted}${ballots(tab)}</section></div></div>`;
  }

  function attach(helpers) {
    ctx = helpers;
    document.addEventListener("click", (event) => {
      const t = event.target;
      const tabButton = t.closest("button[data-av-tab]");
      if (tabButton) {
        tab = tabButton.dataset.avTab;
        ask = null;
        said = null;
        ctx.redraw();
        document.querySelector(`button[data-av-tab="${CSS.escape(tab)}"]`)?.focus({ preventScroll: true });
        return;
      }
      const act = t.closest("button[data-av]");
      if (!act || !t.closest(".votingpage")) return;
      const what = act.dataset.av;
      if (what === "ask") { ask = { award: act.dataset.award, key: act.dataset.key }; said = null; ctx.redraw(); }
      else if (what === "no") { ask = null; ctx.redraw(); }
      else if (what === "yes" && ask) send("award_vote", { p_season: ctx.season, p_award: ask.award, p_nominee: ask.key }, "Your vote is in.");
      else if (what === "confirm") { sure = act.dataset.to; said = null; ctx.redraw(); }
      else if (what === "never") { sure = ""; ctx.redraw(); }
      else if (what === "set") {
        const to = act.dataset.to;
        // Opening voting for the first time keeps the nominees showing now.
        send("award_set", { p_season: ctx.season, p_status: to, p_nominees: to === "open" && status() === "off" ? live() : null },
          to === "open" ? "Voting is open." : to === "done" ? "Voting is over. The totals are shown." : "Voting is off.");
      }
    });
    window.addEventListener("hashchange", () => { ask = null; sure = ""; said = null; if (location.hash.startsWith("#voting")) load(); });
    if (!ctx.online) return;
    setInterval(() => { if (document.visibilityState === "visible") load(); }, REFRESH);
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && Date.now() - checked > 30 * 1000) load(); });
  }

  window.AWARD_VOTING = { attach, render, load };
})();
