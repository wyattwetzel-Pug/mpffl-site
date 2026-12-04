/* The Home page, "League Hub", laid out like the owner's picture. The season figures and top performers are those
   of the reader's own team; someone without a team sees the league's best instead. */
(function () {
  "use strict";

  /* { season, league, esc, face, team(id), teams(), standings(), myTeam(), isAdmin(), online, espn(), transactions(), redraw() } */
  let ctx;
  let viewing = null; // whose season is in Season at a Glance: a team, "" for the league, null for the reader's own

  const esc = (v) => ctx.esc(v);
  const known = (n) => n !== null && n !== undefined;
  const name = (id) => ctx.team(id).name;
  const draw = (paths) => `<svg viewBox="0 0 24 24" aria-hidden="true">${paths}</svg>`;
  const ICONS = {
    trade: draw('<path d="M4 8h15M15 4l4 4-4 4M20 16H5M9 12l-4 4 4 4"/>'),
    claim: draw('<path d="M12 4.500v15M4.500 12h15"/>'),
    added: draw('<circle cx="12" cy="8" r="4"/><path d="M4.500 20.500c0-4.200 3.400-6.500 7.500-6.500s7.500 2.300 7.500 6.500Z"/>'),
    lineups: draw('<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M8 3v4M16 3v4M8 14h2M14 14h2M8 17h2M14 17h2"/>'),
    bars: draw('<path d="M5 20v-6h3v6ZM10.500 20V9h3v11ZM16 20V4h3v16Z"/>'),
    target: draw('<circle cx="12" cy="12" r="8.500"/><circle cx="12" cy="12" r="4"/><circle cx="12" cy="12" r=".8"/>'),
    bolt: draw('<path d="M13.500 2 5 13.500h5.500L10 22l9-12h-5.700Z"/>'),
    up: draw('<path d="M12 20V5M5.500 11.500 12 5l6.500 6.500"/>'),
    teams: draw('<circle cx="12" cy="8" r="3.500"/><path d="M6 19c0-3.600 2.600-5.500 6-5.500s6 1.900 6 5.500ZM5.500 6.500a2.700 2.700 0 0 0 0 5.400M18.500 6.500a2.700 2.700 0 0 1 0 5.400M2 18c0-2.300 1.200-3.700 3.200-4.200M22 18c0-2.300-1.200-3.700-3.200-4.200"/>'),
    cup: draw('<path d="M7 3.500h10V9a5 5 0 0 1-10 0ZM7 5H3.500v1.500C3.500 9 5 10.500 7.300 10.800M17 5h3.500v1.500c0 2.500-1.500 4-3.800 4.300M12 14v3.500M8 20.500h8M9.500 17.500h5v3h-5Z"/>'),
    pulse: draw('<path d="M2.500 12h4l2.500-7 5 14 2.500-7h5"/>'),
    ribbon: draw('<circle cx="12" cy="9" r="6"/><circle cx="12" cy="9" r="2.500"/><path d="M8.500 14 7 21.500l5-3 5 3-1.500-7.500"/>'),
    info: draw('<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.500v.500"/>'),
    bracket: draw('<path d="M3 4.500h5.500v5H3M8.500 7H13v10H8.500M3 14.500h5.500v5H3M13 12h8"/>'),
    gear: draw('<circle cx="12" cy="12" r="3.200"/><path d="M10.300 3h3.400l.5 2.500 1.700.7 2.100-1.400 2.400 2.400-1.400 2.100.7 1.700 2.500.5v3.4l-2.500.5-.7 1.700 1.400 2.100-2.400 2.400-2.1-1.400-1.7.7-.5 2.500h-3.4l-.5-2.500-1.700-.7-2.100 1.400-2.4-2.400 1.400-2.100-.7-1.700-2.500-.5v-3.4l2.500-.5.700-1.700L3.6 7.2 6 4.800l2.1 1.4 1.7-.7Z"/>'),
  };
  const LAUREL = '<img class="hlaurel" src="art/laurel.svg" alt="">';
  const head = (icon, title, link = "", small = "") => `<header>${ICONS[icon]}<h2>${title}${small ? ` <small>${small}</small>` : ""}</h2>${link}</header>`;
  const more = (href, label) => `<a href="${href}">${label} <span aria-hidden="true">→</span></a>`;
  const card = (cls, inside) => `<section class="hcard ${cls}">${inside}</section>`;

  /* ---------- the banner and its five buttons ---------- */

  // The banner art is 1349 by 219; the season is drawn over the place it holds there.
  function banner() {
    const art = `<image href="art/hub-banner.jpg" width="1349" height="219"/><text class="hseason" x="671" y="187">${ctx.season} SEASON</text>`;
    const button = (href, icon, title, text) => `<a href="${href}">${icon}<span><b>${title}</b><small>${text} <i aria-hidden="true">→</i></small></span></a>`;
    const wreath = '<span class="hwreath" aria-hidden="true"></span>';
    return `<div class="hbanner"><h1 class="sr-only">MPFFL League Hub, ${ctx.season} season</h1>` +
      `<svg class="hwide" viewBox="0 0 1349 219" aria-hidden="true">${art}</svg><svg class="hnarrow" viewBox="397 0 550 205" aria-hidden="true">${art}</svg></div>` +
      '<nav class="hbuttons" aria-label="Pages">' +
      button("#gotw", ICONS.cup, "Game of the Week", "Vote, preview, and more") +
      button("#playoffs", ICONS.bracket, "Playoffs", "Track the race") +
      button("#home", ICONS.bars, "Standings", "League leaderboard") +
      button("#draft", '<img src="art/helmets/green.png" alt="">', "Draft", "Picks, prices and prospects") +
      button("#awards", wreath, "Awards", "League honors") + "</nav>";
  }

  /* ---------- the season's games ---------- */

  const played = (team) => team.seasons[ctx.season].filter((g) => g.pf !== null);

  // "W3": the run of the same result a team is on, counting the regular season.
  function streak(team) {
    let last = "";
    let run = 0;
    for (const g of played(team)) {
      const outcome = g.pf > g.pa ? "W" : g.pf < g.pa ? "L" : "T";
      run = outcome === last ? run + 1 : 1;
      last = outcome;
    }
    return last ? last + run : "—";
  }

  const points = (n) => n.toLocaleString("en-US", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

  function standingsCard(mine) {
    const rows = ctx.standings().map((row, i) => ({ ...row, place: i + 1 }));
    // The first eight places; a reader's team further down takes the last line.
    const shown = rows.slice(0, 8);
    const own = rows.find((row) => row.team.id === mine);
    if (own && own.place > 8) shown[7] = own;
    const body = shown.map(({ team, r, place }) => `<tr${team.id === mine ? ' class="mine"' : ""}><td><b>${place}</b></td>` +
      `<th scope="row"><a href="#teams/${team.id}">${esc(team.name)}</a></th><td>${r.w}-${r.l}${r.t ? "-" + r.t : ""}</td>` +
      `<td>${points(r.pf)}</td><td>${points(r.pa)}</td><td>${streak(team)}</td></tr>`).join("");
    return card("hstandings", head("cup", "League Standings", more("#home", "View Full")) +
      '<table><thead><tr><th>#</th><th>Team</th><th>Record</th><th>PF</th><th>PA</th><th>Strk</th></tr></thead>' +
      `<tbody>${body}</tbody></table>`);
  }

  /* ---------- league activity ---------- */

  const shortDay = (at) => new Date(at).toLocaleDateString("en-US", { month: "short", day: "numeric" });
  const clock = (ms) => new Date(ms).toLocaleString("en-US", { weekday: "short", hour: "numeric", minute: "2-digit" }).replace(",", "");

  // The next NFL kickoff of the week ESPN is on, when players in that game lock.
  function lineups() {
    const data = ctx.espn();
    if (!data || data.season !== ctx.season) return { text: "", when: "" };
    const games = Object.values(data.teams).flatMap((t) => t.players).map((p) => p.game).filter(Boolean);
    const next = Math.min(...games.filter((g) => g.state === "pre").map((g) => g.start));
    if (Number.isFinite(next)) return { text: `Week ${data.week}: players lock at their kickoff`, when: clock(next) };
    return { text: games.some((g) => g.state === "in") ? `Week ${data.week} games are being played` : `No kickoffs left in Week ${data.week}`, when: "" };
  }

  function activityCard() {
    const { loaded, rows } = ctx.transactions();
    const find = (test) => rows.find(test);
    const players = (move) => [...move.players.map((p) => p.name), ...(move.extras || [])].join(", ");
    const trade = find((r) => r.type === "trade" || r.label === "Contract trade");
    const claim = find((r) => (r.type === "signing" && r.kind === "waiver") || r.label === "Claim");
    const added = find((r) => r.type === "signing" && r.kind === "free");
    const signed = (row, verb) => `${name(row.moves[0].team)} ${verb} ${players(row.moves[0])}`;
    const traded = (row) => row.moves.filter((m) => players(m)).map((m) => `${name(m.team)} get ${players(m)}`).join(" · ") ||
      row.moves.map((m) => name(m.team)).join(" and ");
    const lock = lineups();
    const nothing = loaded ? "None yet this season" : "Reading from ESPN…";
    const line = (icon, title, text, when, href) => `<li><a href="${href}"><span class="hicon">${ICONS[icon]}</span>` +
      `<span class="htext"><b>${title}</b><small>${esc(text || "—")}</small></span><time>${esc(when || "—")}</time></a></li>`;
    return card("hactivity", head("pulse", "League Activity", more("#transactions", "All Activity")) + "<ul>" +
      line("trade", "Trade Completed", trade ? traded(trade) : nothing, trade && shortDay(trade.at), "#transactions") +
      line("claim", "Waiver Claim", claim ? signed(claim, "claimed") : nothing, claim && shortDay(claim.at), "#transactions") +
      line("added", "Player Added (Free Agency)", added ? signed(added, "added") : nothing, added && shortDay(added.at), "#transactions") +
      line("lineups", "Lineups Due", lock.text, lock.when, "#my") + "</ul>");
  }

  /* ---------- season at a glance ---------- */

  // The four figures, for one team (said with the week) or the whole league (said with the team).
  function figures(teams, own) {
    const games = teams.flatMap((team) => played(team).map((g) => ({ ...g, team })));
    const best = (list, value) => list.reduce((top, item) => (!top || value(item) > value(top) ? item : top), null);
    const runs = teams.map((team) => {
      let run = 0;
      let top = { n: 0, team, from: 0, to: 0 };
      for (const g of played(team)) {
        run = g.pf > g.pa ? run + 1 : 0;
        if (run > top.n) top = { n: run, team, from: g.week - run + 1, to: g.week };
      }
      return top;
    });
    const said = (g) => (g ? (own ? `Week ${g.week}` : g.team.name) : "");
    const high = best(games, (g) => g.pf);
    const low = best(games, (g) => -g.pa);
    const long = best(runs.filter((r) => r.n), (r) => r.n);
    const wide = best(games, (g) => g.pf - g.pa);
    return [
      ["bars", high ? high.pf.toFixed(2) : "—", "Highest PF", said(high)],
      ["target", low ? low.pa.toFixed(2) : "—", "Lowest PA", said(low)],
      ["bolt", long ? `W${long.n}` : "—", "Longest Win Streak", !long ? "" : own ? `Weeks ${long.from}–${long.to}` : long.team.name],
      ["up", wide ? `${wide.pf >= wide.pa ? "+" : "−"}${Math.abs(wide.pf - wide.pa).toFixed(2)}` : "—", "Largest Point Diff", said(wide)],
    ];
  }

  // Two lines of weekly scores: a team's own and its opponents', or the league's best and average.
  function chart(own) {
    const all = ctx.teams().flatMap(played);
    const weeks = [...new Set((own ? played(own) : all).map((g) => g.week))].sort((a, b) => a - b);
    const lines = own
      ? [["Points For", weeks.map((w) => played(own).find((g) => g.week === w).pf)], ["Points Against", weeks.map((w) => played(own).find((g) => g.week === w).pa)]]
      : [["Week’s high", weeks.map((w) => Math.max(...all.filter((g) => g.week === w).map((g) => g.pf)))],
        ["League average", weeks.map((w) => { const list = all.filter((g) => g.week === w); return list.reduce((n, g) => n + g.pf, 0) / list.length; })]];
    if (!weeks.length) return '<div class="hchart"><p>The chart starts after the first games.</p></div>';
    const scores = lines.flatMap(([, list]) => list);
    const [least, most] = [Math.min(...scores) - 4, Math.max(...scores) + 4];
    const step = [10, 20, 25, 50].find((n) => (most - least) / n <= 5) || 50;
    const [low, high] = [Math.floor(least / step) * step, Math.ceil(most / step) * step];
    const x = (i) => (weeks.length === 1 ? 255 : 60 + (i * 380) / (weeks.length - 1));
    const y = (n) => 100 - ((n - low) / (high - low)) * 90;
    let grid = "";
    for (let n = low; n <= high; n += step) {
      grid += `<line x1="46" x2="452" y1="${y(n)}" y2="${y(n)}"/><text x="36" y="${y(n) + 3.500}" text-anchor="end">${n.toLocaleString("en-US")}</text>`;
    }
    const labels = weeks.map((w, i) => `<text x="${x(i)}" y="116" text-anchor="middle">W${w}</text>`).join("");
    const drawn = lines.map(([label, list], n) => `<g class="line${n}"><polyline points="${list.map((v, i) => `${x(i)},${y(v)}`).join(" ")}"/>` +
      `${list.map((v, i) => `<circle cx="${x(i)}" cy="${y(v)}" r="3"><title>${label}, Week ${weeks[i]}: ${v.toFixed(2)}</title></circle>`).join("")}</g>`).join("");
    const key = lines.map(([label], n) => `<span class="line${n}"><i></i>${label}</span>`).join("");
    return `<div class="hchart"><svg viewBox="0 0 464 120" role="img" aria-label="Weekly scores">${grid}${labels}${drawn}</svg><p>${key}</p></div>`;
  }

  function glanceCard(mine) {
    const shown = viewing === null || (viewing && !ctx.team(viewing)) ? mine : viewing;
    const own = shown ? ctx.team(shown) : null;
    const options = [["", "League"], ...ctx.teams().map((team) => [team.id, team.name]).sort((a, b) => a[1].localeCompare(b[1]))]
      .map(([id, label]) => `<option value="${id}"${id === shown ? " selected" : ""}>${esc(label)}</option>`).join("");
    const whose = `<select id="hub-team" aria-label="Whose season">${options}</select>`;
    const tiles = figures(own ? [own] : ctx.teams(), Boolean(own)).map(([icon, value, label, note]) =>
      `<div>${ICONS[icon]}<b>${value}</b><span>${label}</span><small>${esc(note) || "&nbsp;"}</small></div>`).join("");
    return card("hglance", head("bars", "Season at a Glance", whose) + `<div class="htiles">${tiles}</div>${chart(own)}`);
  }

  /* ---------- top performers ---------- */

  function performersCard(mine) {
    const data = ctx.espn();
    const own = mine ? ctx.team(mine) : null;
    const rosters = !data || data.season !== ctx.season ? [] : Object.entries(data.teams)
      .filter(([id]) => !own || id === mine).flatMap(([id, t]) => t.players.map((p) => ({ ...p, club: id })));
    // The three who have scored the most points this season, whatever their positions.
    const top = rosters.filter((x) => known(x.total)).sort((a, b) => b.total - a.total).slice(0, 3);
    const rows = [0, 1, 2].map((i) => {
      const p = top[i];
      if (!p) return '<li><span class="face" aria-hidden="true"></span><span class="hwho"><b>—</b></span><span class="hppg">— PTS</span></li>';
      const tag = `<em data-pos="${esc(p.pos)}">${esc(p.pos)}</em>`;
      return `<li>${ctx.face(p.name)}<span class="hwho"><button type="button" class="playerlink" data-player="${esc(p.name)}"` +
        `${p.sleeper ? ` data-sleeper="${esc(p.sleeper)}"` : ""}>${esc(p.name)}</button><span>${tag}${own ? "" : `<small>${esc(name(p.club))}</small>`}</span></span>` +
        `<span class="hppg"><b>${p.total.toFixed(1)}</b> PTS</span></li>`;
    }).join("");
    return card("hperformers", head("ribbon", "Top Performers", more(own ? "#my" : "#free", "View All"), own ? "(Season)" : "(League)") + `<ul>${rows}</ul>`);
  }

  /* ---------- upcoming games and league info ---------- */

  function upcomingCard(mine) {
    const teams = ctx.teams();
    const data = ctx.espn();
    // The week still being played, or the one after it once every score is in.
    const open = teams.flatMap((t) => t.seasons[ctx.season].filter((g) => g.pf === null).map((g) => g.week));
    const week = open.length ? Math.min(...open) : 0;
    const games = new Map();
    for (const team of teams) {
      const g = team.seasons[ctx.season].find((game) => game.week === week);
      if (!g || !ctx.team(g.opponent)) continue;
      const key = [team.id, g.opponent].sort().join("|");
      if (!games.has(key)) games.set(key, team.id === mine || g.opponent !== mine ? [team.id, g.opponent] : [g.opponent, team.id]);
    }
    const list = [...games.values()].sort((a, b) => b.includes(mine) - a.includes(mine)).slice(0, 3);
    const rows = list.map(([a, b]) => {
      const href = data?.week === week ? `#matchup/${a}` : "#league";
      const side = (id) => `<span><img src="${window.HELMETS.src(id)}" alt=""><b class="nohelm">${esc(name(id))}</b></span>`;
      return `<li${[a, b].includes(mine) ? ' class="mine"' : ""}><a href="${href}">${LAUREL}${side(a)}<i>VS</i>${side(b)}${LAUREL}</a></li>`;
    }).join("");
    return card("hupcoming", head("lineups", "Upcoming Games", week ? more("#league", `Week ${week}`) : "") +
      (rows ? `<ul>${rows}</ul>` : '<p class="hnone">No games are scheduled.</p>'));
  }

  function infoCard() {
    const line = (href, icon, text) => `<li><a href="${href}">${ICONS[icon]}<span>${text}</span></a></li>`;
    return card("hinfo", head("info", "League Info") + `<div><div class="hcrest">${LAUREL}<b>MPFFL</b><span>Fantasy Football League</span></div><ul>` +
      line("#home", "lineups", `${ctx.season} Season`) + line("#divisions", "teams", `${ctx.teams().length} Teams`) +
      line(ctx.isAdmin() ? "#account" : "#rules", "gear", "League Settings") + "</ul></div>");
  }

  function render() {
    const mine = ctx.team(ctx.myTeam()) ? ctx.myTeam() : "";
    return `<div class="hub">${banner()}<div class="hgrid"><div class="hrow upper">${standingsCard(mine)}${activityCard()}${glanceCard(mine)}</div>` +
      `<div class="hrow lower">${performersCard(mine)}${upcomingCard(mine)}${infoCard()}</div></div></div>`;
  }

  function attach(helpers) {
    ctx = helpers;
    document.addEventListener("change", (event) => {
      if (event.target.id !== "hub-team") return;
      viewing = event.target.value;
      ctx.redraw();
      document.getElementById("hub-team")?.focus({ preventScroll: true });
    });
  }

  window.HOME = { attach, render };
})();
