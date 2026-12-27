// Player profile popup, modeled on the profile page of the owner's other fantasy site.
// Stats, schedule, projections and draft position come live from Sleeper's free data;
// college prospects get the same popup from ESPN's free college football data.
// This season's points are the league's own, read from ESPN (distance bonuses and all). Sleeper's standard PPR and
// Half PPR are still there to compare, and are all there is for earlier seasons.
(function () {
  "use strict";

  const API = "https://api.sleeper.com";
  const TABS = [["overview", "Overview"], ["log", "Game Log"], ["matchup", "Matchup"], ["adp", "ADP"], ["career", "Career"], ["accolades", "Accolades"]];
  const SCORING = { league: "MPFFL", ppr: "PPR", half: "Half PPR" };
  const ALLOWED = { QB: "fan_pts_allow_qb", RB: "fan_pts_allow_rb", WR: "fan_pts_allow_wr", TE: "fan_pts_allow_te", K: "fan_pts_allow_k" };
  const esc = (v) => String(v).replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  let ctx; // { season, teams, find(name), face(name), photo(id) }
  let dialog;
  let state; // the player on screen
  const cache = new Map();

  function get(path) {
    if (!cache.has(path)) {
      const address = path.startsWith("https://") ? path : API + path;
      const request = fetch(address, { referrerPolicy: "no-referrer" })
        .then((r) => (r.ok ? r.json() : Promise.reject(new Error(r.status))));
      request.catch(() => cache.delete(path)); // try again next time
      cache.set(path, request);
    }
    return cache.get(path);
  }
  const player = (id, kind, season, grouping) =>
    get(`/${kind}/nfl/player/${id}?season_type=regular&season=${season}&grouping=${grouping}`);

  const num = (v) => (v === undefined || v === null ? "–" : Math.round(v).toLocaleString("en-US"));
  const per = (a, b) => (a === undefined || !b ? "–" : (a / b).toFixed(1));
  const one = (v) => (v === null || v === undefined ? "–" : Number(v).toFixed(1));
  const average = (list) => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : null);
  const ordinal = (n) => {
    const s = ["th", "st", "nd", "rd"], v = n % 100;
    return `${n}${s[(v - 20) % 10] || s[v] || s[0]}`;
  };
  // row.league is the ESPN figure, on this season's rows only.
  const points = (row) => (state.scoring === "league" && typeof row.league === "number" ? row.league
    : Number((state.scoring === "half" ? row.stats.pts_half_ppr : row.stats.pts_ppr) || 0));
  const pickLabel = (adp, teams) => {
    const round = Math.max(1, Math.ceil(adp / teams));
    const pick = Math.min(teams, Math.max(1, Math.round(adp - (round - 1) * teams)));
    return `${round}.${String(pick).padStart(2, "0")}`;
  };
  const drafted = (v) => v !== undefined && v !== null && v < 999;

  // A short, position-aware stat line for one game.
  function statLine(pos, s) {
    const n = (v) => Math.round(v || 0);
    const rush = s.rush_att ? `${n(s.rush_att)} car, ${n(s.rush_yd)} yds${s.rush_td ? `, ${n(s.rush_td)} TD` : ""}` : "";
    const rec = s.rec_tgt || s.rec ? `${n(s.rec)}/${n(s.rec_tgt)} rec, ${n(s.rec_yd)} yds${s.rec_td ? `, ${n(s.rec_td)} TD` : ""}` : "";
    if (pos === "QB") {
      const pass = `${n(s.pass_cmp)}/${n(s.pass_att)}, ${n(s.pass_yd)} yds, ${n(s.pass_td)} TD${s.pass_int ? `, ${n(s.pass_int)} INT` : ""}`;
      return [pass, rush].filter(Boolean).join(" · ");
    }
    if (pos === "K") return `${n(s.fgm)}/${n(s.fga)} FG, ${n(s.xpm)}/${n(s.xpa)} XP`;
    return [rush, rec].filter(Boolean).join(" · ") || "–";
  }

  const stat = (key, dig = num) => (s) => dig(s[key]);
  const SHORT_COLUMNS = {
    QB: [["CMP", stat("pass_cmp")], ["ATT", stat("pass_att")], ["YDS", stat("pass_yd")], ["TD", stat("pass_td")], ["INT", stat("pass_int")], ["RUSH YDS", stat("rush_yd")]],
    RB: [["CAR", stat("rush_att")], ["YDS", stat("rush_yd")], ["AVG", (s) => per(s.rush_yd, s.rush_att)], ["TD", stat("rush_td")], ["REC", stat("rec")]],
    WR: [["TGT", stat("rec_tgt")], ["REC", stat("rec")], ["YDS", stat("rec_yd")], ["AVG", (s) => per(s.rec_yd, s.rec)], ["TD", stat("rec_td")]],
    K: [["FGM", stat("fgm")], ["FGA", stat("fga")], ["XPM", stat("xpm")]],
  };
  const receiving = [["TGT", stat("rec_tgt")], ["REC", stat("rec")], ["REC YDS", stat("rec_yd")], ["AVG", (s) => per(s.rec_yd, s.rec)], ["REC TD", stat("rec_td")]];
  const rushing = [["CAR", stat("rush_att")], ["RUSH YDS", stat("rush_yd")], ["AVG", (s) => per(s.rush_yd, s.rush_att)], ["RUSH TD", stat("rush_td")]];
  const CAREER_COLUMNS = {
    QB: [["CMP", stat("pass_cmp")], ["ATT", stat("pass_att")], ["PCT", (s) => (s.pass_att ? `${(((s.pass_cmp || 0) / s.pass_att) * 100).toFixed(1)}%` : "–")],
      ["YDS", stat("pass_yd")], ["TD", stat("pass_td")], ["INT", stat("pass_int")], ["CAR", stat("rush_att")], ["RUSH YDS", stat("rush_yd")], ["RUSH TD", stat("rush_td")]],
    RB: [...rushing, ...receiving, ["FUM", stat("fum_lost")]],
    WR: [...receiving, ...rushing, ["FUM", stat("fum_lost")]],
    K: SHORT_COLUMNS.K,
  };
  SHORT_COLUMNS.TE = SHORT_COLUMNS.WR;
  CAREER_COLUMNS.TE = CAREER_COLUMNS.WR;

  const panel = (title, body, extra = "") => `<div class="pp-panel ${extra}"><h3>${title}</h3>${body}</div>`;
  const muted = (text) => `<p class="pp-muted">${text}</p>`;
  const scroll = (table) => `<div class="pp-scroll">${table}</div>`;

  /* Points week by week: a green area with a smooth line, as on the other site. */
  function chart(data) {
    if (data.length < 2) return muted("Not enough games yet to draw a chart.");
    const W = 640, H = 300, L = 44, R = 28, T = 26, B = 44;
    const top = Math.max(...data.map((d) => d.pts), 1);
    const step = top > 40 ? 10 : 5;
    const max = Math.ceil(top / step) * step;
    const first = data[0].week, last = data[data.length - 1].week;
    const x = (week) => L + ((week - first) / Math.max(1, last - first)) * (W - L - R);
    const y = (v) => T + (1 - Math.max(0, v) / max) * (H - T - B);
    const p = data.map((d) => [x(d.week), y(d.pts)]);
    const n = p.length, dx = [], m = [], t = [];
    for (let i = 0; i < n - 1; i++) { dx[i] = p[i + 1][0] - p[i][0]; m[i] = (p[i + 1][1] - p[i][1]) / dx[i]; }
    t[0] = m[0]; t[n - 1] = m[n - 2];
    for (let i = 1; i < n - 1; i++) t[i] = m[i - 1] * m[i] <= 0 ? 0 : (m[i - 1] + m[i]) / 2;
    for (let i = 0; i < n - 1; i++) {
      if (m[i] === 0) { t[i] = 0; t[i + 1] = 0; continue; }
      const a = t[i] / m[i], b = t[i + 1] / m[i], s = a * a + b * b;
      if (s > 9) { const k = 3 / Math.sqrt(s); t[i] = k * a * m[i]; t[i + 1] = k * b * m[i]; }
    }
    let line = `M${p[0][0]},${p[0][1]}`;
    for (let i = 0; i < n - 1; i++) {
      line += `C${p[i][0] + dx[i] / 3},${p[i][1] + (t[i] * dx[i]) / 3} ${p[i + 1][0] - dx[i] / 3},${p[i + 1][1] - (t[i + 1] * dx[i]) / 3} ${p[i + 1][0]},${p[i + 1][1]}`;
    }
    const base = y(0);
    const band = (W - L - R) / Math.max(1, n - 1);
    let grid = "";
    for (let v = 0; v <= max; v += step) {
      grid += `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" stroke="#d9d4c6"${v ? ' stroke-dasharray="3 5"' : ""}/>` +
        `<text x="${L - 8}" y="${y(v) + 4}" text-anchor="end" font-size="12" fill="#8b8576">${v}</text>`;
    }
    const marks = data.map((d, i) =>
      `<g class="pp-point${i === n - 1 ? " active" : ""}" data-label="Week ${d.week} · ${d.pts.toFixed(1)} pts">` +
      `<line x1="${p[i][0]}" x2="${p[i][0]}" y1="${T}" y2="${base}"/><circle cx="${p[i][0]}" cy="${p[i][1]}" r="3.5"/>` +
      `<text x="${p[i][0]}" y="${H - 16}" text-anchor="middle" font-size="13">w ${d.week}</text>` +
      `<rect x="${p[i][0] - band / 2}" y="0" width="${band}" height="${H}" fill="transparent"/></g>`).join("");
    return `<p class="pp-readout">Week ${data[n - 1].week} · ${data[n - 1].pts.toFixed(1)} pts</p>` +
      `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Fantasy points by week"><defs><linearGradient id="pp-fill" x1="0" y1="0" x2="0" y2="1">` +
      '<stop offset="0%" stop-color="#9BCB6A" stop-opacity=".75"/><stop offset="60%" stop-color="#6FB27A" stop-opacity=".35"/>' +
      `<stop offset="100%" stop-color="#55745D" stop-opacity=".04"/></linearGradient></defs>${grid}` +
      `<path d="${line}L${p[n - 1][0]},${base}L${p[0][0]},${base}Z" fill="url(#pp-fill)"/>` +
      `<path d="${line}" fill="none" stroke="#1f2a22" stroke-width="1.75"/>${marks}</svg>`;
  }

  /* Pieces worked out from the loaded data */
  function facts() {
    const d = state.data;
    const log = Object.entries(d.weekly || {}).map(([week, row]) => ({ week: Number(week), ...(row || {}) }))
      .filter((r) => r.stats && r.stats.gp).sort((a, b) => a.week - b.week)
      .map((r) => ({ ...r, league: d.espn ? d.espn.weeks[r.week] ?? 0 : undefined }));
    const team = d.info.team;
    const games = d.schedule.filter((g) => g.home === team || g.away === team).sort((a, b) => a.week - b.week);
    const upcoming = games.filter((g) => g.status !== "complete" && g.status !== "in_progress");
    const next = upcoming[0];
    const sleeper = next && d.projections && d.projections[next.week];
    const projection = sleeper && { ...sleeper, league: d.espn && d.espn.projected !== null ? d.espn.projected : undefined };
    return { log, team, games, upcoming, next, projection, ppg: average(log.map(points)) };
  }
  const opponent = (game, team) => (game.home === team ? game.away : game.home);
  const versus = (game, team) => (game.home === team ? `vs ${game.away}` : `@ ${game.home}`);

  function grade(a) {
    if (!a || a.of < 2) return ["No data", "#8b8576"];
    const share = (a.rank - 1) / (a.of - 1);
    if (share <= 0.2) return ["Great", "#55745D"];
    if (share <= 0.4) return ["Good", "#4a9d2f"];
    if (share <= 0.6) return ["Neutral", "#a87a00"];
    if (share <= 0.8) return ["Tough", "#d9660f"];
    return ["Very tough", "#d92d20"];
  }

  /* PPR points each defense gives up to a position. Rank 1 gives up the most. */
  async function defense(position) {
    const key = ALLOWED[position];
    const done = [...new Set(state.data.schedule.filter((g) => g.status === "complete").map((g) => g.week))];
    const weeks = await Promise.all(done.map((w) => get(`/stats/nfl/${ctx.season}/${w}?season_type=regular&position%5B%5D=DEF`)));
    const sums = new Map();
    for (const row of weeks.flat()) {
      const value = row.stats && row.stats[key];
      if (!row.team || value === undefined) continue;
      const current = sums.get(row.team) || { total: 0, games: 0 };
      current.total += value;
      current.games += 1;
      sums.set(row.team, current);
    }
    const ranked = [...sums].map(([team, s]) => ({ team, avg: s.total / s.games })).sort((a, b) => b.avg - a.avg);
    return new Map(ranked.map((r, i) => [r.team, { avg: r.avg, rank: i + 1, of: ranked.length }]));
  }

  function nextMatchup(f) {
    const pos = state.pos;
    if (!f.next) return panel("Next matchup", muted(f.team ? "No upcoming game found." : `${esc(state.name)} is not on a team.`));
    const opp = opponent(f.next, f.team);
    const a = state.data.defense && state.data.defense.get(opp);
    const [label, color] = grade(a);
    const recent = f.log.slice(-3).map(points);
    const text = state.data.defense
      ? (a ? `<p>${esc(opp)} gives up <b>${a.avg.toFixed(1)}</b> PPR points a game to ${esc(pos)}s, <b>${ordinal(a.rank)} most</b> of ${a.of} defenses. ` +
        `Matchup: <b style="color:${color}">${label}</b>.</p>` : muted("No points-allowed data for this matchup yet."))
      : muted("Loading matchup rating…");
    return panel("Next matchup", `<p class="pp-big">${esc(versus(f.next, f.team))} <small>week ${f.next.week}</small></p>${text}` +
      `<dl><dt>Projected (${SCORING[state.scoring]})</dt><dd>${f.projection ? one(points(f.projection)) : "–"}</dd>` +
      `<dt>Season average</dt><dd>${one(f.ppg)}</dd><dt>Last ${recent.length || 3} games</dt><dd>${one(average(recent))}</dd></dl>`);
  }

  function seasonTable(rows, columns, total) {
    const line = (r, label, extra = "") => {
      const s = r.stats;
      const fp = points(r);
      return `<tr${extra}><td class="left">${label}</td><td>${s.gp ?? "–"}</td>${columns.map(([, f]) => `<td>${f(s)}</td>`).join("")}` +
        `<td class="hl">${s.gp ? (fp / s.gp).toFixed(1) : "–"}</td><td><b>${fp.toFixed(1)}</b></td></tr>`;
    };
    const head = `<tr><th class="left">SEASON</th><th>GP</th>${columns.map(([h]) => `<th>${h}</th>`).join("")}<th>FPTS AVG</th><th>FPTS</th></tr>`;
    const body = rows.map((r) => line(r, r.season === String(ctx.season) ? `${r.season} *` : esc(r.season))).join("");
    return scroll(`<table><thead>${head}</thead><tbody>${body}${total ? line(total, "Career", ' class="total"') : ""}</tbody></table>`);
  }

  function leaguePanel() {
    const { owner, contract } = ctx.find(state.name);
    const body = window.GUEST && !window.GUEST.money.on ? "" : owner // (an added league may not use contracts)
      ? `<dl><dt>Owner</dt><dd><a href="#teams/${esc(owner.id)}" data-close>${esc(owner.name)}</a></dd>` +
        `<dt>Salary</dt><dd>$${contract.salary}</dd><dt>Last contract season</dt><dd>${contract.through}</dd></dl>`
      : muted("Not under contract in MPFFL.");
    const awards = ctx.awards(state.name);
    return panel("In MPFFL", (body || (awards.length ? "" : muted("No awards yet."))) + (awards.length ? `<ul>${awards.map((t) => `<li>🏆 ${esc(t)}</li>`).join("")}</ul>` : ""));
  }

  // What the player has won in this league, one card each.
  function accoladesPanel() {
    const won = ctx.accolades(state.name, state.id);
    if (!won.length) return panel("MPFFL accolades", muted("No MPFFL accolades yet."));
    const cards = won.map((a) => `<li><span class="pp-medal" aria-hidden="true">${a.icon}</span><div>` +
      `<h4>${esc(a.title)}</h4><p>${a.year} season${a.team ? ` · <a href="#teams/${esc(a.team.id)}" data-close>${esc(a.team.name)}</a>` : ""}</p>` +
      `<dl>${a.facts.map(([what, value]) => `<div><dt>${esc(what)}</dt><dd>${esc(value)}</dd></div>`).join("")}</dl></div></li>`).join("");
    return panel(`MPFFL accolades <small>${won.length} in all</small>`, `<ul class="pp-accolades">${cards}</ul>`);
  }

  function tabBody(f) {
    const pos = state.pos;
    const label = SCORING[state.scoring];
    if (state.tab === "accolades") return accoladesPanel();
    if (state.tab === "log") {
      const best = Math.max(...f.log.map(points), -Infinity);
      const rows = f.log.map((r) => {
        const game = f.games.find((g) => g.week === r.week);
        const opp = r.opponent ? (game && game.away === r.team ? `@ ${r.opponent}` : `vs ${r.opponent}`) : "–";
        const p = points(r);
        return `<tr><td>${r.week}</td><td>${esc(opp)}</td><td class="left">${esc(statLine(pos, r.stats))}</td>` +
          `<td class="${p === best ? "best" : ""}"><b>${p.toFixed(1)}</b></td></tr>`;
      }).join("");
      const total = f.log.reduce((sum, r) => sum + points(r), 0);
      return panel(`Game Log · ${ctx.season}`, f.log.length
        ? scroll(`<table><thead><tr><th>WK</th><th>OPP</th><th class="left">LINE</th><th>${label.toUpperCase()} PTS</th></tr></thead>` +
          `<tbody>${rows}<tr class="total"><td></td><td></td><td class="left">Total · ${f.log.length} games</td><td>${total.toFixed(1)}</td></tr></tbody></table>`)
        : muted(`No ${ctx.season} games yet.`));
    }
    if (state.tab === "matchup") {
      const rows = f.upcoming.slice(0, 5).map((g) => {
        const a = state.data.defense && state.data.defense.get(opponent(g, f.team));
        const [text, color] = grade(a);
        return `<tr><td>${g.week}</td><td>${esc(versus(g, f.team))}</td><td>${a ? `${a.avg.toFixed(1)} (${ordinal(a.rank)})` : "–"}</td>` +
          `<td style="color:${color}"><b>${text}</b></td></tr>`;
      }).join("");
      return `<div class="pp-grid">${nextMatchup(f)}${panel("Upcoming schedule", (rows
        ? scroll(`<table><thead><tr><th>WK</th><th>OPP</th><th>PTS ALLOWED TO ${esc(pos)}</th><th>MATCHUP</th></tr></thead><tbody>${rows}</tbody></table>`)
        : muted("No upcoming games.")) + muted("Points allowed are PPR fantasy points to the position this season. 1st means the friendliest defense."))}</div>`;
    }
    if (state.tab === "adp") {
      const s = (state.data.adp && state.data.adp.stats) || {};
      const rows = [["Redraft · PPR", s.adp_ppr], ["Redraft · Half PPR", s.adp_half_ppr], ["Redraft · Superflex", s.adp_2qb],
        ["Dynasty · PPR", s.adp_dynasty_ppr], ["Dynasty · Half PPR", s.adp_dynasty_half_ppr], ["Dynasty · Superflex", s.adp_dynasty_2qb]]
        .filter(([, v]) => drafted(v))
        .map(([name, v]) => `<tr><td class="left">${name}</td><td>${ctx.season}</td><td><span class="pp-adp">${pickLabel(v, 12)}</span></td><td>${v.toFixed(1)}</td></tr>`).join("");
      return panel("Average draft position", rows
        ? scroll(`<table><thead><tr><th class="left">SETTINGS</th><th>SEASON</th><th>ADP (12 TEAMS)</th><th>OVERALL PICK</th></tr></thead><tbody>${rows}</tbody></table>`) + muted("Source: Sleeper.")
        : muted(`No ADP for ${esc(state.name)}.`));
    }
    if (state.tab === "career") {
      if (!state.data.career) return panel("Career log", muted("Loading…"));
      const espn = state.data.espn;
      const rows = state.data.career.map((r) => (espn && r.season === String(ctx.season) ? { ...r, league: espn.total } : r));
      const sum = {};
      let ppr = 0, half = 0;
      for (const r of rows) {
        for (const [k, v] of Object.entries(r.stats)) if (typeof v === "number") sum[k] = (sum[k] || 0) + v;
        ppr += r.stats.pts_ppr || 0;
        half += r.stats.pts_half_ppr || 0;
      }
      const total = { stats: { ...sum, pts_ppr: ppr, pts_half_ppr: half } };
      if (state.scoring === "league") total.league = rows.reduce((all, r) => all + points(r), 0);
      const mixed = state.scoring === "league" && espn ? `MPFFL in ${ctx.season}, PPR before` : state.scoring === "league" ? "PPR" : label;
      return panel(`Career log <small>${mixed}</small>`, rows.length
        ? seasonTable(rows, CAREER_COLUMNS[pos] || [], total) + muted("* Season in progress.")
        : muted(`No career stats for ${esc(state.name)} yet.`));
    }
    const past = state.data.past;
    return `<div class="pp-grid"><div>${nextMatchup(f)}` +
      panel(`Last 3 seasons <small>${state.scoring === "league" ? "PPR" : label}</small><button type="button" data-tab="career">Full Career Log</button>`,
        past.length ? seasonTable(past, SHORT_COLUMNS[pos] || []) : muted(`No past seasons for ${esc(state.name)} yet.`)) +
      `</div><div>${panel(`Points by week · ${ctx.season} <small>${label}</small>`, chart(f.log.map((r) => ({ week: r.week, pts: points(r) }))))}` +
      `${leaguePanel()}</div></div>`;
  }

  function hero(f) {
    const info = state.data ? state.data.info : {};
    const { contract } = ctx.find(state.name);
    const team = info.team || (contract && contract.nfl);
    const sub = [team || (state.data ? "Free agent" : ""), info.age ? `Age ${info.age}` : "", info.injury_status || ""].filter(Boolean);
    const tile = (label, value, note = "") =>
      `<div class="pp-stat"><span>${value}</span><span>${label}${note ? ` · ${note}` : ""}</span></div>`;
    let tiles = "";
    if (f) {
      const s = (state.data.current && state.data.current.stats) || {};
      const rank = state.scoring === "half" ? s.pos_rank_half_ppr
        : state.scoring === "league" && state.data.espn ? state.data.espn.rank : s.pos_rank_ppr;
      const adp = state.data.adp && state.data.adp.stats && state.data.adp.stats[state.scoring === "half" ? "adp_half_ppr" : "adp_ppr"];
      tiles = tile("Season rank", rank && rank < 999 ? `${esc(state.pos)} ${rank}` : "–") +
        tile("ADP", drafted(adp) ? pickLabel(adp, 12) : "–", drafted(adp) ? String(ctx.season) : "") +
        (window.GUEST && !window.GUEST.money.on ? "" : tile("MPFFL salary", contract ? `$${contract.salary}` : "–")) +
        tile("Pts / game", one(f.ppg), f.log.length ? `${f.log.length} games` : "") +
        (f.projection ? tile("Projected", one(points(f.projection)), `week ${f.next.week}`) : "");
    }
    return `<div class="pp-hero">${ctx.face(state.name)}<div class="pp-who"><h2 id="pp-name">${esc(state.name)}</h2>` +
      `<p><span class="pp-pos ${esc(state.pos || "")}">${esc(state.pos || "")}</span><span>${sub.map(esc).join(" · ")}</span>` +
      `${info.years_exp === 0 ? '<span class="pp-rookie">Rookie</span>' : ""}</p></div>` +
      `<div class="pp-stats">${tiles}</div></div>`;
  }

  /* ---------- college prospects ---------- */

  // The same popup for rookie prospects, filled from ESPN's free college football data.
  const CFB = "https://site.web.api.espn.com/apis/common/v3/sports/football/college-football/athletes/";
  const CFB_TEAMS = "https://site.api.espn.com/apis/site/v2/sports/football/college-football/teams/";
  const COLLEGE_TABS = [["overview", "Overview"], ["log", "Game Log"], ["matchup", "Matchup"], ["career", "Career"]];
  const OFFENSE = ["passing", "rushing", "receiving"];
  // ESPN's names for the figures, in the words the NFL tables use.
  const CFB_STATS = { completions: "pass_cmp", passingAttempts: "pass_att", passingYards: "pass_yd", passingTouchdowns: "pass_td",
    interceptions: "pass_int", rushingAttempts: "rush_att", rushingYards: "rush_yd", rushingTouchdowns: "rush_td",
    receptions: "rec", receivingYards: "rec_yd", receivingTouchdowns: "rec_td", fumblesLost: "fum_lost" };
  // College figures have no targets, so receiving starts at catches.
  const catches = receiving.slice(1);
  const COLLEGE_CAREER = {
    QB: CAREER_COLUMNS.QB,
    RB: [...rushing, ...catches, ["FUM", stat("fum_lost")]],
    WR: [...catches, ...rushing],
  };
  const COLLEGE_SHORT = { QB: SHORT_COLUMNS.QB, RB: SHORT_COLUMNS.RB, WR: SHORT_COLUMNS.WR.slice(1) };
  COLLEGE_CAREER.TE = COLLEGE_CAREER.WR;
  COLLEGE_SHORT.TE = COLLEGE_SHORT.WR;

  function read(names, values, into = {}) {
    names.forEach((name, i) => {
      const key = CFB_STATS[name];
      if (key) into[key] = (into[key] || 0) + (Number(String(values[i]).replace(/,/g, "")) || 0);
    });
    return into;
  }

  // Standard fantasy scoring, the same as the NFL figures.
  function score(s) {
    const g = (key) => s[key] || 0;
    const half = g("pass_yd") * 0.04 + g("pass_td") * 4 - g("pass_int") + g("rush_yd") * 0.1 + g("rush_td") * 6 +
      g("rec") * 0.5 + g("rec_yd") * 0.1 + g("rec_td") * 6 - g("fum_lost") * 2;
    return { ...s, pts_half_ppr: half, pts_ppr: half + g("rec") * 0.5 };
  }

  // One season's games, oldest first, bowls and playoffs included.
  function collegeGames(log) {
    const out = [];
    for (const part of log.seasonTypes || []) {
      const bowl = /post/i.test(part.displayName);
      for (const category of part.categories || []) {
        if (category.type !== "event") continue;
        for (const event of category.events || []) {
          out.push({ ...(log.events || {})[event.eventId], bowl, stats: score(read(log.names, event.stats)) });
        }
      }
    }
    out.sort((a, b) => String(a.gameDate).localeCompare(String(b.gameDate)));
    // ESPN calls the early "week 0" game week 1 as well, which would put two games in one week.
    out.forEach((game, i) => {
      const next = out[i + 1];
      if (next && !game.bowl && !next.bowl && next.week === game.week) game.week -= 1;
    });
    return out;
  }

  // Season totals, newest first. Games played and lost fumbles come from the game logs.
  function collegeSeasons(stats, logs) {
    const totals = new Map();
    for (const category of (stats.categories || []).filter((c) => OFFENSE.includes(c.name))) {
      for (const row of category.statistics || []) {
        totals.set(row.season.year, read(category.names, row.stats, totals.get(row.season.year) || {}));
      }
    }
    return [...totals].sort((a, b) => b[0] - a[0]).map(([year, s]) => {
      const played = logs[year] || [];
      const fumbles = played.reduce((sum, game) => sum + (game.stats.fum_lost || 0), 0);
      return { season: String(year), stats: score({ ...s, gp: played.length || undefined, fum_lost: fumbles }) };
    });
  }

  function collegeSchedule(body, teamId) {
    return (body.events || []).map((event) => {
      const game = (event.competitions || [])[0] || {};
      const us = (game.competitors || []).find((c) => c.id === teamId);
      const them = (game.competitors || []).find((c) => c.id !== teamId);
      if (!us || !them) return null;
      return { date: new Date(event.date), timed: event.timeValid !== false, week: event.week && event.week.number,
        done: Boolean(game.status && game.status.type && game.status.type.completed), neutral: game.neutralSite,
        home: us.homeAway === "home", opponent: them.team.shortDisplayName || them.team.displayName,
        venue: game.venue && game.venue.fullName, tv: game.broadcasts?.[0]?.media?.shortName,
        won: us.winner, score: us.score?.displayValue, theirs: them.score?.displayValue };
    }).filter(Boolean);
  }

  const day = (date) => date.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
  const clock = (game) => (game.timed ? game.date.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }) : "Time to be set");
  const against = (game) => `${game.home || game.neutral ? "vs" : "@"} ${game.opponent}`;
  function collegeLine(pos, s) {
    const n = (key) => Math.round(s[key] || 0);
    const touchdowns = (key) => (s[key] ? `, ${n(key)} TD` : "");
    const rush = s.rush_att ? `${n("rush_att")} car, ${n("rush_yd")} yds${touchdowns("rush_td")}` : "";
    const rec = s.rec ? `${n("rec")} rec, ${n("rec_yd")} yds${touchdowns("rec_td")}` : "";
    if (pos === "QB") {
      const pass = `${n("pass_cmp")}/${n("pass_att")}, ${n("pass_yd")} yds, ${n("pass_td")} TD${s.pass_int ? `, ${n("pass_int")} INT` : ""}`;
      return [pass, rush].filter(Boolean).join(" · ");
    }
    return (pos === "RB" ? [rush, rec] : [rec, rush]).filter(Boolean).join(" · ") || "No touches";
  }

  const seasonAverage = () => average(state.data.log.map((game) => points(game)));

  function collegeNext() {
    const list = state.data.schedule;
    if (list === null) return panel("Next game", muted("Loading the schedule…"));
    if (list === false) return panel("Next game", muted("Could not load the schedule."));
    const next = list.find((game) => !game.done);
    if (!next) return panel("Next game", muted("No upcoming game is scheduled yet."));
    const recent = state.data.log.slice(-3).map((game) => points(game));
    return panel("Next game", `<p class="pp-big">${esc(against(next))} <small>week ${next.week}</small></p>` +
      `<p>${esc([day(next.date), clock(next), next.tv, next.venue].filter(Boolean).join(" · "))}</p>` +
      `<dl><dt>Season average</dt><dd>${one(seasonAverage())}</dd><dt>Last ${recent.length || 3} games</dt><dd>${one(average(recent))}</dd></dl>`);
  }

  function collegeLeague() {
    const { prospect } = state;
    const taken = window.DRAFT?.takenBy(prospect);
    return panel("In MPFFL", `<dl><dt>Prospect rank</dt><dd>No. ${prospect.overall} overall</dd>` +
      `<dt>At ${esc(prospect.pos)}</dt><dd>${esc(prospect.pos)} ${prospect.rank}</dd>` +
      `<dt>Rookie draft</dt><dd>${taken ? `${esc(taken.team)}, pick ${esc(taken.pick)}` : "Not drafted yet"}</dd></dl>`);
  }

  function collegeBody() {
    const { pos, data } = state;
    const label = SCORING[state.scoring];
    if (state.tab === "log") {
      const best = Math.max(...data.log.map((game) => points(game)), -Infinity);
      const rows = data.log.map((game) => {
        const p = points(game);
        const where = game.opponent ? `${game.atVs} ${game.opponent.abbreviation || game.opponent.displayName}` : "–";
        return `<tr><td>${game.bowl ? "Bowl" : game.week}</td><td>${esc(where)}</td>` +
          `<td>${esc([game.gameResult, game.score].filter(Boolean).join(" "))}</td>` +
          `<td class="left">${esc(collegeLine(pos, game.stats))}</td><td class="${p === best ? "best" : ""}"><b>${p.toFixed(1)}</b></td></tr>`;
      }).join("");
      const total = data.log.reduce((sum, game) => sum + points(game), 0);
      return panel(`Game Log · ${ctx.season}`, data.log.length
        ? scroll(`<table><thead><tr><th>WK</th><th>OPP</th><th>RESULT</th><th class="left">LINE</th><th>${label.toUpperCase()} PTS</th></tr></thead>` +
          `<tbody>${rows}<tr class="total"><td></td><td></td><td></td><td class="left">Total · ${data.log.length} games</td><td>${total.toFixed(1)}</td></tr></tbody></table>`)
        : muted(`No ${ctx.season} games yet.`));
    }
    if (state.tab === "matchup") {
      const list = data.schedule || [];
      const rows = list.map((game) => `<tr><td>${game.week}</td><td>${day(game.date)}</td><td class="left">${esc(against(game))}</td>` +
        `<td>${esc(game.done ? `${game.won ? "W" : "L"} ${Math.max(game.score, game.theirs)}-${Math.min(game.score, game.theirs)}` : [clock(game), game.tv].filter(Boolean).join(" · "))}</td></tr>`).join("");
      const empty = data.schedule === null ? "Loading the schedule…" : data.schedule === false ? "Could not load the schedule." : "No games listed.";
      return `<div class="pp-grid">${collegeNext()}${panel(`Schedule · ${ctx.season}`, rows
        ? scroll(`<table><thead><tr><th>WK</th><th>DATE</th><th class="left">OPPONENT</th><th>RESULT OR TIME</th></tr></thead><tbody>${rows}</tbody></table>`)
        : muted(empty))}</div>`;
    }
    if (state.tab === "career") {
      const sum = {};
      for (const row of data.career) {
        for (const [key, value] of Object.entries(row.stats)) if (typeof value === "number") sum[key] = (sum[key] || 0) + value;
      }
      return panel(`College career log <small>${label}</small>`, data.career.length
        ? seasonTable(data.career, COLLEGE_CAREER[pos] || [], { stats: sum }) + muted("* Season in progress. Bowl and playoff games are included.")
        : muted(`No college stats for ${esc(state.name)} yet.`));
    }
    const weeks = data.log.filter((game) => !game.bowl).map((game) => ({ week: game.week, pts: points(game) }));
    return `<div class="pp-grid"><div>${collegeNext()}` +
      panel(`Last 3 seasons <small>${label}</small><button type="button" data-tab="career">Full Career Log</button>`,
        data.career.length ? seasonTable(data.career.slice(0, 3), COLLEGE_SHORT[pos] || []) : muted(`No college stats for ${esc(state.name)} yet.`)) +
      `</div><div>${panel(`Points by week · ${ctx.season} <small>${label}</small>`, chart(weeks))}${collegeLeague()}</div></div>`;
  }

  // The player as the notebook keeps them.
  function flagged() {
    const info = state.data ? state.data.info : {};
    const { contract } = ctx.find(state.name);
    return { name: state.name, sleeper: state.id, pos: state.pos || info.position || "", nfl: info.team || (contract && contract.nfl) || "" };
  }

  function collegeHero() {
    const { prospect, data } = state;
    const bio = data ? data.bio : {};
    const sub = [prospect.school, bio.displayExperience, bio.displayHeight, bio.displayWeight, bio.displayJersey].filter(Boolean);
    const tile = (label, value, note = "") =>
      `<div class="pp-stat"><span>${value}</span><span>${label}${note ? ` · ${note}` : ""}</span></div>`;
    const now = data && data.career.find((row) => row.season === String(ctx.season));
    const tiles = tile("Prospect rank", `No. ${prospect.overall}`) + tile("Position rank", `${esc(prospect.pos)} ${prospect.rank}`) +
      (data ? tile("Pts / game", one(seasonAverage()), data.log.length ? `${data.log.length} games` : "") +
        tile("Season points", now ? points(now).toFixed(1) : "–", String(ctx.season)) : "");
    const initials = prospect.name.split(" ").slice(0, 2).map((word) => word[0]).join("");
    const picture = state.photo ? `<img src="${esc(state.photo)}" alt="" referrerpolicy="no-referrer" onerror="this.remove()">` : "";
    return `<div class="pp-hero"><span class="face" aria-hidden="true">${esc(initials)}${picture}</span>` +
      `<div class="pp-who"><h2 id="pp-name">${esc(prospect.name)}</h2><p><span class="pp-pos ${esc(prospect.pos)}">${esc(prospect.pos)}</span>` +
      `<span>${sub.map(esc).join(" · ")}</span><span class="pp-rookie">Prospect</span></p></div><div class="pp-stats college">${tiles}</div></div>`;
  }

  async function loadCollege(current) {
    const { id } = current;
    try {
      const [bio, stats] = await Promise.all([get(CFB + id), get(`${CFB}${id}/stats`)]);
      const years = new Set((stats.categories || []).filter((c) => OFFENSE.includes(c.name))
        .flatMap((c) => (c.statistics || []).map((row) => row.season.year)));
      years.add(ctx.season);
      const logs = Object.fromEntries(await Promise.all([...years].map(async (year) =>
        [year, collegeGames(await get(`${CFB}${id}/gamelog?season=${year}`))])));
      current.data = { bio: bio.athlete || {}, log: logs[ctx.season] || [], career: collegeSeasons(stats, logs), schedule: null };
    } catch {
      current.error = "Could not load college stats. Check your internet connection and try again.";
    }
    if (state !== current) return;
    draw();
    if (!current.data) return;
    const team = current.data.bio.team?.id;
    try {
      current.data.schedule = team ? collegeSchedule(await get(`${CFB_TEAMS}${team}/schedule`), team) : false;
    } catch {
      current.data.schedule = false; // the rest of the profile still works
    }
    if (state === current) draw();
  }

  // A prospect is found by name in the ranked list; ESPN's number for them is in the address of their photo.
  function openCollege(name) {
    const list = window.PROSPECTS ? window.PROSPECTS.players : [];
    const index = list.findIndex((row) => row[0] === name);
    if (index < 0) return;
    const [, pos, school] = list[index];
    const photo = window.PROSPECT_ART?.photos[name] || "";
    const id = (/\/(\d+)\.png$/.exec(photo) || [])[1];
    const rank = list.slice(0, index + 1).filter((row) => row[1] === pos).length;
    state = { name, id, pos, photo, college: true, prospect: { name, pos, school, overall: index + 1, rank }, tab: "overview", scoring: "ppr" };
    if (!id) state.error = "No college stats are matched to this name.";
    show();
    if (!state.error) loadCollege(state);
  }

  function draw() {
    const college = Boolean(state.college);
    const f = state.data && !college ? facts() : null;
    const tabs = (college ? COLLEGE_TABS : TABS).map(([key, label]) =>
      `<button type="button" role="tab" data-tab="${key}" aria-selected="${state.tab === key}">${label}</button>`).join("");
    const scoring = Object.entries(SCORING).filter(([key]) => !(college && key === "league")).map(([key, label]) =>
      `<button type="button" data-scoring="${key}" aria-pressed="${state.scoring === key}">${label}</button>`).join("");
    const body = state.error ? panel("Profile unavailable", muted(esc(state.error)))
      : !state.data ? muted("Loading…") : college ? collegeBody() : tabBody(f);
    const note = !state.data ? "" : college
      ? '<p class="pp-foot">College stats and schedule from ESPN. Fantasy points are worked out from them with standard scoring.</p>'
      : `<p class="pp-foot">${state.data.espn ? `MPFFL points for ${ctx.season} are the league’s scoring from ESPN; earlier seasons are standard PPR.`
        : state.data.espn === null ? "ESPN has no league points for this player right now, so standard scoring is shown." : "Getting the league’s points from ESPN…"} ` +
        "Stats, schedule and ADP from Sleeper.</p>";
    dialog.innerHTML = '<button type="button" class="pp-close" data-close aria-label="Close">×</button>' +
      (college ? collegeHero() + ctx.flag({ name: state.name, college: true, pos: state.prospect.pos, school: state.prospect.school })
        : hero(f) + ctx.actions(state.name, state.id) + ctx.flag(flagged())) +
      `<div class="pp-bar"><div role="tablist" aria-label="Profile sections">${tabs}</div><div>${scoring}</div></div>${body}${note}`;
  }

  async function loadCareer(current) {
    if (current.data.career || current.loadingCareer) return;
    current.loadingCareer = true;
    const years = Math.min(20, (current.data.info.years_exp || 0) + 1);
    const seasons = Array.from({ length: years }, (_, i) => ctx.season - i);
    try {
      const rows = await Promise.all(seasons.map((y) => player(current.id, "stats", y, "season")));
      current.data.career = rows.filter((r) => r && r.stats && r.stats.gp);
    } catch {
      current.data.career = [];
    }
    current.loadingCareer = false;
    if (state === current) draw();
  }

  async function load(current) {
    const { id } = current;
    const season = ctx.season;
    try {
      const [info, weekly, schedule, projections, adp, now, ...past] = await Promise.all([
        get(`/players/nfl/${id}`), player(id, "stats", season, "week"), get(`/schedule/nfl/regular/${season}`),
        player(id, "projections", season, "week"), player(id, "projections", season, "season"),
        player(id, "stats", season, "season"), ...[1, 2, 3].map((n) => player(id, "stats", season - n, "season")),
      ]);
      current.data = { info: info || {}, weekly, schedule, projections, adp, current: now, past: past.filter((r) => r && r.stats && r.stats.gp) };
      current.pos = current.pos || info.position;
    } catch {
      current.error = "Could not load player data. Check your internet connection and try again.";
    }
    if (state !== current) return;
    draw();
    if (current.data) loadLeague(current);
    if (!current.data || !ALLOWED[current.pos]) return;
    try {
      current.data.defense = await defense(current.pos);
      if (state === current) draw();
    } catch { /* the rest of the profile still works */ }
  }

  // The league's own points, from ESPN. The profile shows standard scoring until they arrive, or if they cannot be had.
  async function loadLeague(current) {
    let found = null;
    if (window.ESPN_LIVE?.season === ctx.season) {
      const team = current.data.info.team;
      const next = current.data.schedule.filter((g) => (g.home === team || g.away === team) && g.status !== "complete" && g.status !== "in_progress")
        .sort((a, b) => a.week - b.week)[0];
      try {
        found = await window.ESPN_LIVE.player(current.name, current.pos, next?.week);
      } catch { /* standard scoring stays */ }
    }
    current.data.espn = found;
    if (state === current) draw();
  }

  function open(name, id) {
    const { contract } = ctx.find(name);
    state = { name, id, pos: contract && contract.pos, tab: "overview", scoring: "league" };
    if (!/^\d+$/.test(id || "")) state.error = "No player data is matched to this name.";
    show();
    if (!state.error) load(state);
  }

  function show() {
    draw();
    if (!dialog.open) dialog.showModal();
    dialog.scrollTop = 0;
  }

  function attach(context) {
    ctx = context;
    dialog = document.createElement("dialog");
    dialog.className = "pp";
    dialog.setAttribute("aria-labelledby", "pp-name");
    document.body.append(dialog);
    dialog.addEventListener("click", (event) => {
      if (event.target === dialog || event.target.closest("[data-close]")) return dialog.close();
      const button = event.target.closest("button[data-tab], button[data-scoring]");
      if (!button) return undefined;
      if (button.dataset.tab) state.tab = button.dataset.tab;
      else state.scoring = button.dataset.scoring;
      draw();
      if (state.tab === "career" && state.data && !state.college) loadCareer(state);
      return undefined;
    });
    // Chart: show the week under the pointer.
    const point = (event) => {
      const mark = event.target.closest(".pp-point");
      if (!mark) return;
      for (const other of dialog.querySelectorAll(".pp-point")) other.classList.toggle("active", other === mark);
      dialog.querySelector(".pp-readout").textContent = mark.dataset.label;
    };
    dialog.addEventListener("mouseover", point);
    dialog.addEventListener("click", point);
    window.addEventListener("hashchange", () => dialog.open && dialog.close());
  }

  // Draws the open profile again, after something about the player has changed.
  const redraw = () => { if (dialog?.open && state) draw(); };

  window.PLAYER_PROFILE = { attach, open, openCollege, redraw };
})();
