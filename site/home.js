/* The Home page, "League Hub", laid out like the owner's picture: the mountain header, four buttons, the top of the
   standings beside the reader's next matchup, and a strip of league updates. */
(function () {
  "use strict";

  /* { season, esc, team(id), teams(), standings(), myTeam(), espn(), transactions() } */
  let ctx;

  const esc = (v) => ctx.esc(v);
  const name = (id) => ctx.team(id).name;
  const draw = (paths) => `<svg viewBox="0 0 24 24" aria-hidden="true">${paths}</svg>`;
  const ICONS = {
    helmet: draw('<path d="M13.500 17.500H11l-1 2H6.500L5 16.500C3.500 14.800 3 13 3 11c0-4.400 3.900-7.500 8.800-7.500 4.500 0 8 2.600 8.700 6.300l-8.300 1.400 1.300 6.300ZM13 15h8M13.800 19.500H19c1.200 0 2-.8 2-2V13l-.8-2.700M17.300 15v4.500"/><circle cx="8.500" cy="12.500" r="1.500"/>'),
    bars: draw('<path d="M4 20.500v-6h3.500v6ZM10.300 20.500v-11h3.500v11ZM16.600 20.500v-17h3.500v17Z"/>'),
    cup: draw('<path d="M7 3.500h10V9a5 5 0 0 1-10 0ZM7 5H3.500v1.500C3.500 9 5 10.500 7.300 10.800M17 5h3.500v1.500c0 2.500-1.500 4-3.800 4.300M12 14v3.500M8 20.500h8M9.500 17.500h5v3h-5Z"/>'),
    swap: draw('<path d="M4 8h16M16 4l4 4-4 4M20 16H4M8 12l-4 4 4 4"/>'),
    plus: draw('<path d="M12 4v16M4 12h16"/>'),
    calendar: draw('<rect x="3.500" y="5" width="17" height="15.500" rx="2"/><path d="M3.500 10h17M8 3v4M16 3v4M7.500 13.500h1M11.500 13.500h1M15.500 13.500h1M7.500 17h1M11.500 17h1M15.500 17h1"/>'),
    bell: draw('<path d="M6 16.500V11a6 6 0 0 1 12 0v5.500l1.800 2H4.200ZM10 21h4M12 5V3.500"/>'),
  };
  const arrow = '<i aria-hidden="true">→</i>';

  // An added league's admin can turn pages off; nothing here leads to one of those.
  const off = (href) => Boolean(window.GUEST?.isOff(href.slice(1).split("/")[0]));

  /* ---------- the header and its four buttons ---------- */

  // The header art is 1329 by 322; the season is written into the space left for it.
  function header() {
    // MPFFL is part of the picture; a league someone added has its own name written over it.
    const G = window.GUEST;
    const size = G && Math.min(38, 800 / [...G.name].length);
    const own = G ? `<defs><filter id="hub-soft" x="-20%" y="-60%" width="140%" height="220%"><feGaussianBlur stdDeviation="7"/></filter></defs><rect x="586" y="131" width="156" height="38" rx="8" fill="#0b2519" filter="url(#hub-soft)"/><text x="664" y="${149 + size * 0.34}" style="font: italic 600 ${size}px var(--serif); letter-spacing: 1px; fill: #f0e4cf">${esc(G.name)}</text>` : "";
    const art = `<image href="art/hub-header.jpg" width="1329" height="322"/>${own}<text x="664" y="268" textLength="197" lengthAdjust="spacing">${ctx.season} SEASON</text>`;
    const button = (href, icon, title) => (off(href) ? "" : `<a href="${href}">${ICONS[icon]}<span>${title} ${arrow}</span></a>`);
    return `<div class="hbanner"><h1 class="sr-only">MPFFL League Hub, ${ctx.season} season</h1>` +
      `<svg class="hwide" viewBox="0 0 1329 322" aria-hidden="true">${art}</svg><svg class="hnarrow" viewBox="364 0 600 300" aria-hidden="true">${art}</svg></div>` +
      '<nav class="hbuttons" aria-label="Pages">' + button("#my", "helmet", "My Team") + button("#home", "bars", "Standings") +
      button("#bracket", "cup", "Playoffs") + button("#transactions", "swap", "Transactions") + "</nav>";
  }

  /* ---------- current standings ---------- */

  const points = (n) => n.toLocaleString("en-US", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const head = (icon, title, link) => `<header>${ICONS[icon]}<h2>${title}</h2>${link}</header>`;

  // The first four places; a reader's team further down takes the last line.
  function standingsCard(mine) {
    const rows = ctx.standings().map((row, i) => ({ ...row, place: i + 1 }));
    const shown = rows.slice(0, 4);
    const own = rows.find((row) => row.team.id === mine);
    if (own && own.place > 4) shown[3] = own;
    const body = shown.map(({ team, r, place }) => `<tr${team.id === mine ? ' class="mine"' : ""}><td>${place}</td>` +
      `<th scope="row" class="nohelm"><a href="#teams/${team.id}">${esc(team.name)}</a></th><td>${r.w} - ${r.l}${r.t ? " - " + r.t : ""}</td><td>${points(r.pf)}</td></tr>`).join("");
    return `<section class="hcard hstandings">${head("cup", "Current Standings", `<a href="#home/full">View Full ${arrow}</a>`)}` +
      `<table><thead><tr><th>#</th><th>Team</th><th>Record</th><th>PF</th></tr></thead><tbody>${body}</tbody></table></section>`;
  }

  /* ---------- next matchup ---------- */

  // The reader's first game without a final score; someone without a team, or whose season is over, sees the
  // highest placed team that still has one.
  function nextGame(mine) {
    const order = [mine, ...ctx.standings().map((row) => row.team.id)].filter(Boolean);
    for (const id of order) {
      const game = ctx.team(id).seasons[ctx.season].find((g) => g.pf === null && ctx.team(g.opponent));
      if (game) return { id, game };
    }
    return null;
  }

  function matchupCard(mine) {
    const next = nextGame(mine);
    if (!next) return `<section class="hcard hnext">${head("calendar", "Next Matchup", "")}<p class="hnone">No games are scheduled.</p></section>`;
    const { id, game } = next;
    const live = ctx.espn()?.season === ctx.season && ctx.espn().week === game.week;
    const href = live ? `#matchup/${id}` : "#league";
    // The helmets face each other.
    const side = (team, right) => `<span><img src="${window.HELMETS.src(team, false, right)}" alt=""><b class="nohelm">${esc(name(team))}</b></span>`;
    return `<section class="hcard hnext">${head("calendar", "Next Matchup", `<a href="#league">Week ${game.week}</a>`)}` +
      `<a class="hversus" href="${href}">${side(id, false)}<i>VS</i>${side(game.opponent, true)}</a></section>`;
  }

  /* ---------- league updates ---------- */

  const clock = (ms) => new Date(ms).toLocaleString("en-US", { weekday: "short", hour: "numeric", minute: "2-digit" }).replace(",", "");

  // The next NFL kickoff of the week ESPN is on, when players in that game lock.
  function lineups() {
    const data = ctx.espn();
    if (!data || data.season !== ctx.season) return "—";
    const games = Object.values(data.teams).flatMap((t) => t.players).map((p) => p.game).filter(Boolean);
    const next = Math.min(...games.filter((g) => g.state === "pre").map((g) => g.start));
    if (Number.isFinite(next)) return clock(next);
    return games.some((g) => g.state === "in") ? "Games are being played" : `No kickoffs left in Week ${data.week}`;
  }

  function updates() {
    const { loaded, rows } = ctx.transactions();
    const players = (move) => [...move.players.map((p) => p.name), ...(move.extras || [])].join(", ");
    const trade = rows.find((r) => r.type === "trade" || r.label === "Contract trade");
    const pickup = rows.find((r) => (r.type === "signing" && (r.kind === "waiver" || r.kind === "free")) || r.label === "Claim");
    const nothing = loaded ? "None yet this season" : "Reading from ESPN…";
    const got = trade && trade.moves.find((m) => players(m));
    // "Dalt and Pep got Jaylen Wright from Cero Fears": who got whom, and from which team.
    const from = got ? trade.moves.filter((m) => m !== got).map((m) => name(m.team)).join(" and ") : "";
    const traded = !trade ? nothing : got ? `${name(got.team)} got ${players(got)}${from ? ` from ${from}` : ""}`
      : `${trade.moves.map((m) => name(m.team)).join(" and ")} traded`;
    const added = pickup ? `${name(pickup.moves[0].team)} added ${players(pickup.moves[0])}` : nothing;
    const item = (href, icon, title, text) => `<a href="${href}">${ICONS[icon]}<span><b>${title}</b><small>${esc(text)}</small></span></a>`;
    return `<section class="hupdates"><h2>${ICONS.bell}League Updates</h2>` +
      (off("#transactions") ? "" : item("#transactions", "swap", "Trade Completed", traded) +
        item("#transactions", "plus", pickup?.kind === "free" ? "Free Agent Added" : "Waiver Claim", added)) +
      item("#my", "calendar", "Lineups Due", lineups()) + "</section>";
  }

  function render() {
    const mine = ctx.team(ctx.myTeam()) ? ctx.myTeam() : "";
    return `<div class="hub">${header()}<div class="hgrid"><div class="hrow">${standingsCard(mine)}${matchupCard(mine)}</div>${updates()}</div></div>`;
  }

  function attach(helpers) {
    ctx = helpers;
  }

  window.HOME = { attach, render };
})();
