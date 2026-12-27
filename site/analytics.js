/* The Analytics page, laid out like the owner's picture: a banner with a season menu, a row of tabs, then panels.
   Overview has five figures, the salary trend, insights, the salary spread, team spending, all-time leaders and a
   year-by-year list. The other tabs go deeper: Financials, Team Analysis, Historical Trends, Player Analytics,
   Draft Analytics and Advanced Metrics.

   Where the money comes from: 2025 was the league's first auction, so a team's 2025 spend is what it bid there.
   From 2026 on it is what the team has on its books for that season (contracts, cut charges and holdovers), the same
   figure as the Salary Cap table. Seasons not played yet count only as "committed". Trades are the ones on the
   Transactions page, which start in 2026. Points are regular season points from the weekly scores. */
(function () {
  "use strict";

  let h; // helpers handed over by app.js
  let year = "all"; // the season menu: "all" or a season
  const NO_MONEY = Boolean(window.GUEST && !window.GUEST.money.on); // an added league that doesn't use salaries
  let leaders = NO_MONEY ? "wins" : "spend"; // the All-Time Leaders tab
  let fullTable = false; // Team Spending & Value shows every team
  let tradeLog = false; // the Trade Hindsight log shows every trade

  const TABS = [["", "Overview"], ["financials", "Financials"], ["teams", "Team Analysis"], ["trends", "Historical Trends"],
    ["players", "Player Analytics"], ["draft", "Draft Analytics"], ["advanced", "Advanced Metrics"], ["tradeHindsight", "Trade Hindsight"]]
    .filter(([key]) => !NO_MONEY || !["financials", "players"].includes(key));
  // Old addresses: the Salary Cap and Draft Picks tabs live on in Financials and Draft Analytics.
  const OLD = { cap: "financials", picks: "draft" };
  const POSITIONS = ["QB", "RB", "WR", "TE", "K"];
  const FIRST_AUCTION = window.GUEST ? window.LEAGUE.season - 1 : 2025; // (an added league's salaries start with this season)

  const ICONS = {
    trophy: '<path d="M7 4h10v5a5 5 0 0 1-10 0ZM7 6H4c0 3 1.500 4.500 3.500 4.500M17 6h3c0 3-1.500 4.500-3.500 4.500M12 14v4M8 20h8"/>',
    coins: '<ellipse cx="12" cy="6" rx="7" ry="2.500"/><path d="M5 6v4c0 1.400 3.100 2.500 7 2.500s7-1.100 7-2.500V6M5 10v4c0 1.400 3.100 2.500 7 2.500s7-1.100 7-2.500v-4M5 14v4c0 1.400 3.100 2.500 7 2.500s7-1.100 7-2.500v-4"/>',
    swap: '<path d="M4 8h15l-4-4M20 16H5l4 4"/>',
    person: '<circle cx="12" cy="8" r="4"/><path d="M4 21c.800-4.500 4-6.500 8-6.500s7.200 2 8 6.500"/>',
    bars: '<path d="M5 20v-6M10 20V9M15 20v-8M20 20V4M3 20h19"/>',
    trend: '<path d="m3 17 6-6 4 4 8-8M15 7h6v6"/>',
    bulb: '<path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.500 10.900c.600.500 1 1.200 1 2.100h5c0-.900.400-1.600 1-2.100A6 6 0 0 0 12 3Z"/>',
    pie: '<path d="M12 3a9 9 0 1 0 9 9h-9Z"/><path d="M15 3.500A9 9 0 0 1 20.500 9H15Z"/>',
    target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.200"/>',
    calendar: '<rect x="3.500" y="5" width="17" height="15" rx="2"/><path d="M3.500 10h17M8 3v4M16 3v4"/>',
    bag: '<rect x="4" y="7" width="16" height="13" rx="2"/><path d="M9 7V5a3 3 0 0 1 6 0v2M4 12h16"/>',
    down: '<path d="M12 5v14M6 13l6 6 6-6"/>',
    shield: '<path d="M12 3 4.500 6v6c0 4.500 3.200 7.700 7.500 9 4.300-1.300 7.500-4.500 7.500-9V6Z"/>',
    flame: '<path d="M12 21c-4 0-6.500-2.700-6.500-6.200 0-3.600 3-5.800 4-9.300 2.500 1.500 3.200 4 3 6 1-.500 2-1.700 2.200-3 1.800 1.600 3.800 3.800 3.800 6.300C18.500 18.300 16 21 12 21Z"/>',
  };
  const icon = (name) => `<svg class="anicon" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]}</svg>`;

  /* ---------- numbers ---------- */

  const teams = () => h.teams();
  const cash = (n) => `${n < 0 ? "-" : ""}$${Math.round(Math.abs(n)).toLocaleString("en-US")}`;
  const one = (n) => (Math.round(n * 10) / 10).toFixed(1);
  const pct = (n) => `${one(Math.abs(n))}%`;
  const sum = (list) => list.reduce((total, n) => total + n, 0);
  const mean = (list) => (list.length ? sum(list) / list.length : 0);
  const spread = (list) => Math.sqrt(mean(list.map((n) => (n - mean(list)) ** 2)));

  // Seasons with at least one game played, oldest first.
  const played = () => Object.keys(h.league.teams[0] ? teams()[0].seasons : {}).map(Number)
    .filter((y) => teams().some((t) => t.seasons[y].some((g) => g.pf !== null))).sort((a, b) => a - b);
  const latest = () => played()[played().length - 1] || h.league.season;
  // The seasons the menu covers: one, or all of them.
  const chosen = () => (year === "all" ? played() : [Number(year)]);
  const label = () => (year === "all" ? `${played()[0]}–${latest()}` : String(year));

  const auction = (y) => window.PAST?.auctions?.[y]?.players || [];
  // What a team spent in a season (see the note at the top).
  function payroll(team, y) {
    if (y <= FIRST_AUCTION) return sum(auction(y).filter((p) => p.team === team.id).map((p) => p.bid || 0));
    return h.committed(team, y);
  }
  // The years with money on the books: every season played, then the next two (committed only).
  const moneyYears = () => [...played(), latest() + 1, latest() + 2];

  // Trades from the Transactions page, by season (a trade made before March counts for the season before).
  const seasonOf = (at) => { const d = new Date(at); return d.getMonth() < 2 ? d.getFullYear() - 1 : d.getFullYear(); };
  const trades = () => (window.TRANSACTIONS?.entries || []).filter((e) => e.kind === "trade");
  const tradesIn = (y) => trades().filter((e) => seasonOf(e.at) === y);
  const tracked = (y) => y >= Math.min(...trades().map((e) => seasonOf(e.at)), Infinity);
  const tradeCount = (teamId, list = trades()) => list.filter((e) => e.sides.some((s) => s.team === teamId)).length;

  // Regular season games already played, with the team and season on each.
  const games = (y) => teams().flatMap((team) => (team.seasons[y] || [])
    .filter((g) => g.pf !== null && !g.round && g.week <= h.league.regularWeeks).map((g) => ({ ...g, team, year: y })));

  function teamLine(team, years) {
    const lines = years.map((y) => h.record(team, y));
    const spend = sum(years.map((y) => payroll(team, y)));
    const w = sum(lines.map((r) => r.w)), l = sum(lines.map((r) => r.l)), t = sum(lines.map((r) => r.t));
    return { team, spend, avg: spend / Math.max(1, years.length), w, l, t, pf: sum(lines.map((r) => r.pf)), pa: sum(lines.map((r) => r.pa)),
      pct: (w + t / 2) / Math.max(1, w + l + t), trades: sum(years.map((y) => tradeCount(team.id, tradesIn(y)))) };
  }
  const record = (r) => `${r.w}-${r.l}${r.t ? `-${r.t}` : ""}`;

  // Every player who has been on a team: auction lists, rosters, ESPN rosters and trades or pickups.
  function uniquePlayers(years) {
    const seen = new Set();
    const add = (name) => name && seen.add(name.toLowerCase().replace(/[^a-z]/g, ""));
    for (const y of years) auction(y).forEach((p) => add(p.name));
    if (years.includes(latest())) {
      teams().forEach((t) => t.players.forEach((p) => add(p.name)));
      Object.values(window.ESPN?.teams || {}).forEach((t) => t.players.forEach((p) => add(p.name)));
    }
    (window.TRANSACTIONS?.entries || []).filter((e) => years.includes(seasonOf(e.at)))
      .forEach((e) => e.sides.forEach((s) => s.got.forEach((p) => add(p.name))));
    return seen.size;
  }

  /* ---------- pieces ---------- */

  const panel = (name, title, body, extra = "") => `<section class="anpanel${extra}"><h2>${icon(name)}<span>${title}</span></h2>${body}</section>`;
  const tile = (name, title, figure, note) => `<div class="antile"><p class="antiletop">${icon(name)}<span>${title}</span></p>` +
    `<strong>${figure}</strong><small>${note}</small></div>`;
  const signed = (n, good = n <= 0) => `<span class="${good ? "anup" : "andown"}">${n > 0 ? "+" : n < 0 ? "−" : ""}${pct(n)}</span>`;
  const table = (heads, rows, cls = "") => `<div class="anscroll"><table class="antable${cls}"><thead><tr>${heads.map(([text, num]) =>
    `<th${num ? ' class="num"' : ""}>${text}</th>`).join("")}</tr></thead><tbody>${rows.join("")}</tbody></table></div>`;
  const teamCell = (team) => `<td class="anteam">${h.link(team.id)}</td>`;
  const empty = (text) => `<p class="annote">${text}</p>`;

  // Bars with a dashed line for the cap. "values" are [label, amount, faded?].
  function barChart(values, line, money = true) {
    const top = Math.max(line || 0, ...values.map(([, n]) => n)) * 1.12 || 1;
    const step = top > 400 ? 100 : top > 120 ? 50 : top > 40 ? 10 : 5;
    const ticks = [];
    for (let n = 0; n <= top; n += step) ticks.push(n);
    const W = 440, H = 250, left = 50, bottom = 214, inner = W - left - 10;
    const y = (n) => bottom - (n / top) * (bottom - 14);
    const gap = inner / values.length;
    const bars = values.map(([name, n, faded], i) => {
      const x = left + gap * i + gap * .2, w = gap * .6;
      return `<rect class="anbar${faded ? " faded" : ""}" x="${x}" y="${y(n)}" width="${w}" height="${bottom - y(n)}" rx="2"/>` +
        (values.length > 8 ? "" : `<text class="anbarval" x="${x + w / 2}" y="${y(n) - 8}">${money ? cash(n) : one(n)}</text>`) +
        `<text class="anbarname" x="${x + w / 2}" y="${bottom + 20}">${name}</text>`;
    }).join("");
    const grid = ticks.map((n) => `<text class="antick" x="${left - 10}" y="${y(n) + 4}">${money ? cash(n) : n}</text>` +
      `<line class="angrid" x1="${left}" x2="${W - 10}" y1="${y(n)}" y2="${y(n)}"/>`).join("");
    const cap = line ? `<line class="ancap" x1="${left}" x2="${W - 10}" y1="${y(line)}" y2="${y(line)}"/>` : "";
    return `<svg class="anchart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Bar chart">${grid}${bars}${cap}</svg>`;
  }

  // Horizontal bars, for lists of teams or positions. "rows" are [label html, amount, text].
  function hbars(rows) {
    const top = Math.max(1, ...rows.map(([, n]) => n));
    return `<div class="anhbars">${rows.map(([name, n, text]) => `<div class="anhbar"><span class="anhname">${name}</span>` +
      `<span class="anhtrack"><i style="width:${Math.max(1.5, (n / top) * 100)}%"></i></span><b>${text}</b></div>`).join("")}</div>`;
  }

  function header() {
    const options = [["all", "All Seasons"], ...[...played()].reverse().map((y) => [String(y), `${y} Season`])]
      .map(([v, text]) => `<option value="${v}"${v === String(year) ? " selected" : ""}>${text}</option>`).join("");
    return `<header class="antop"><img class="anlaurel" src="art/laurel.svg" alt=""><div><p class="ankick">League</p><h1>Analytics</h1>` +
      `<p class="ansub">In-depth statistics, trends, and insights across the entire MPFFL.</p></div>` +
      `<select class="anyear" id="an-year" aria-label="Season">${options}</select></header>`;
  }
  const tabs = (tab) => `<nav class="antabs" aria-label="Analytics sections">${TABS.map(([key, name]) =>
    `<a href="#analytics${key ? `/${key}` : ""}"${key === tab ? ' aria-current="page"' : ""}>${name}</a>`).join("")}</nav>`;

  /* ---------- Overview ---------- */

  function overview() {
    const L = h.league, years = chosen(), n = teams().length;
    const spend = sum(teams().map((t) => sum(years.map((y) => payroll(t, y)))));
    const capTotal = L.cap * n * years.length;
    const vsCap = (spend - capTotal) / capTotal * 100;
    const tradeList = trades().filter((e) => years.includes(seasonOf(e.at)));
    const now = years[years.length - 1];
    const values = teams().map((t) => payroll(t, now));
    const tiles = `<div class="antiles">` +
      tile("trophy", "League Cap", cash(L.cap), "Per Team") +
      tile("coins", "Total Spend", cash(spend), `${pct(vsCap)} ${vsCap > 0 ? "over" : "under"} cap`) +
      (years.some(tracked) ? tile("swap", "Total Trades", tradeList.length, `${one(tradeList.length / n)} per team`)
        : tile("swap", "Total Trades", "\u2013", "Not tracked yet")) +
      tile("person", "Unique Players", uniquePlayers(years), `Since ${years[0]}`) +
      tile("bars", "Avg. Team Value", cash(mean(values)), `± ${cash(spread(values))} (std dev)`) + "</div>";

    const trend = moneyYears().map((y) => [y > latest() ? `${y}*` : String(y), mean(teams().map((t) => payroll(t, y))), y > latest()]);
    const trendPanel = panel("trend", "League Salary Trend", barChart(trend, L.cap) +
      `<p class="anlegend"><i class="answatch"></i>Avg. Team Salary<i class="answatch faded"></i>Committed<i class="answatch cap"></i>Salary Cap</p>` +
      `<p class="annote">* Not played yet: only the contracts already signed.</p>`);

    const upper = `<div class="anrow an3">${trendPanel}${panel("bulb", "League Insights", insights())}${panel("bars", `Salary Distribution (${now})`, distribution(now))}</div>`;
    const lower = `<div class="anrow an3 anlow">${panel("bag", "Team Spending &amp; Value", spendingTable(years))}` +
      `${panel("trophy", "All-Time Leaders", leaderBoard())}${panel("calendar", "League Activity", activity())}</div>`;
    return tiles + upper + lower;
  }

  function insights() {
    const years = played(), first = years[0], last = years[years.length - 1];
    const avg = (y) => mean(teams().map((t) => payroll(t, y)));
    const items = [];
    if (years.length > 1 && avg(first)) {
      const change = (avg(last) - avg(first)) / avg(first) * 100;
      items.push(["trend", `Spending is ${change < 0 ? "down" : "up"} ${pct(change)} since ${first}`,
        `Teams are averaging ${cash(avg(last))} in ${last} vs. ${cash(avg(first))} in ${first}.`]);
    }
    const lines = teams().map((t) => teamLine(t, years)).sort((a, b) => b.spend - a.spend);
    const big = lines[0];
    if (big && (big.spend || !window.GUEST)) {
      const ofCap = big.spend / (h.league.cap * years.length) * 100;
      items.push(["trophy", `${h.esc(big.team.name)} has the highest total spend`,
        `${cash(big.spend)} across ${years.length} season${years.length === 1 ? "" : "s"} (${pct(ofCap)} of cap).`]);
    }
    if (years.length > 1 && spread(teams().map((t) => payroll(t, first)))) {
      const sd = (y) => spread(teams().map((t) => payroll(t, y)));
      const change = (sd(last) - sd(first)) / sd(first) * 100;
      items.push(["pie", `The league is getting ${change < 0 ? "more" : "less"} balanced`,
        `Salary standard deviation is ${change < 0 ? "down" : "up"} ${pct(change)} since ${first}.`]);
    }
    const busiest = [...lines].sort((a, b) => b.trades - a.trades)[0];
    const recent = tradesIn(last).length;
    if (recent) items.push(["target", `${recent} trades in ${last}`, `${h.esc(busiest.team.name)} made the most, with ${busiest.trades}.`]);
    const value = lines.filter((r) => r.spend).sort((a, b) => b.pf / b.spend - a.pf / a.spend)[0];
    if (value && items.length < 5) items.push(["flame", `${h.esc(value.team.name)} gets the most for its money`,
      `${(value.pf / value.spend).toFixed(2)} points for every $1 spent.`]);
    return `<ul class="aninsights">${items.map(([name, title, text]) =>
      `<li>${icon(name)}<div><strong class="nohelm">${title}</strong><p class="nohelm">${text}</p></div></li>`).join("")}</ul>`;
  }

  const FIFTH = Math.max(1, Math.round(window.LEAGUE.cap / 5)); // $100 with MPFFL's cap
  const BANDS = [[`$${FIFTH * 4}+`, FIFTH * 4, Infinity, "#a5533f"], ...[["#c9a24a", 3], ["#9fb58a", 2], ["#4f9a63", 1], ["#b7dcb9", 0]]
    .map(([color, n]) => [`$${FIFTH * n} – $${FIFTH * (n + 1) - 1}`, FIFTH * n, FIFTH * (n + 1), color])];
  function distribution(y) {
    const values = teams().map((t) => payroll(t, y));
    const counts = BANDS.map(([, low, high]) => values.filter((n) => n >= low && n < high).length);
    const total = values.length || 1;
    let at = 0;
    const r = 15.9155, arcs = BANDS.map(([, , , color], i) => {
      const part = (counts[i] / total) * 100;
      const arc = part ? `<circle r="${r}" cx="21" cy="21" fill="none" stroke="${color}" stroke-width="6.5" ` +
        `stroke-dasharray="${part} ${100 - part}" stroke-dashoffset="${25 - at}"/>` : "";
      at += part;
      return arc;
    }).join("");
    const key = BANDS.map(([name, , , color], i) => `<li><i style="background:${color}"></i><b>${name}</b>` +
      `<span>${counts[i]} team${counts[i] === 1 ? "" : "s"} (${Math.round((counts[i] / total) * 100)}%)</span></li>`).join("");
    return `<div class="andonut"><div class="andonutring"><svg viewBox="0 0 42 42" aria-hidden="true">${arcs}</svg>` +
      `<div><strong>${cash(mean(values))}</strong><span>League Avg.</span></div></div><ul>${key}</ul></div>`;
  }

  function spendingTable(years) {
    const lines = teams().map((t) => teamLine(t, years)).sort((a, b) => b.spend - a.spend);
    const shown = fullTable ? lines : lines.slice(0, 5);
    const rows = shown.map((r) => {
      const vs = (r.avg - h.league.cap) / h.league.cap * 100;
      return `<tr>${teamCell(r.team)}<td class="num">${cash(r.spend)}</td><td class="num">${cash(r.avg)}</td>` +
        `<td class="num">${signed(vs)}</td><td class="num">${r.spend ? (r.pf / r.spend).toFixed(2) : "–"}</td></tr>`;
    });
    const more = `<button type="button" class="anmore" data-an="full">${fullTable ? "Show top 5" : `Show full league (${lines.length} teams)`}` +
      `${icon("down")}</button>`;
    return table([["Team"], ["Total Spend", 1], ["Avg. Spend", 1], ["Vs. Cap", 1], ["ROI*", 1]], rows, " tight") + more +
      `<p class="annote center">*ROI = regular season points per $1 spent. Vs. Cap is the average season against the ${cash(h.league.cap)} cap.</p>`;
  }

  const LEADERS = [["spend", "Spending"], ["wins", "Wins"], ["points", "Points"], ["trades", "Trades"]];
  function leaderBoard() {
    const lines = teams().map((t) => teamLine(t, played()));
    const pick = { spend: [(r) => r.spend, (r) => cash(r.spend)], wins: [(r) => r.w + r.pct, (r) => record(r)],
      points: [(r) => r.pf, (r) => r.pf.toFixed(1)], trades: [(r) => r.trades, (r) => String(r.trades)] }[leaders];
    const top = lines.sort((a, b) => pick[0](b) - pick[0](a)).slice(0, 5);
    const buttons = LEADERS.map(([key, name]) => `<button type="button" data-an="leaders" data-key="${key}" aria-pressed="${key === leaders}">${name}</button>`).join("");
    return `<div class="anpills">${buttons}</div><ol class="anleaders">${top.map((r, i) =>
      `<li><span class="anrank">${i + 1}</span><span class="anteam">${h.link(r.team.id)}</span><b>${pick[1](r)}</b></li>`).join("")}</ol>` +
      `<p class="annote center">All time, ${played()[0]}–${latest()}. Wins and points are regular season.</p>`;
  }

  function activity() {
    const rows = [...played()].reverse().map((y) => {
      const values = teams().map((t) => payroll(t, y));
      const count = tradesIn(y).length;
      const top = games(y).sort((a, b) => b.pf - a.pf)[0];
      const facts = [tracked(y) ? `${count} trade${count === 1 ? "" : "s"}` : "Trades not tracked", `${cash(mean(values))} avg spend`,
        `${values.filter((n) => n > FIFTH * 3).length} teams > $${FIFTH * 3}`];
      return `<li><strong>${y}</strong><p>${facts.join(" · ")}</p>` +
        (top ? `<p class="nohelm">High score: ${top.pf.toFixed(2)} by ${h.esc(top.team.name)}</p>` : "") + "</li>";
    });
    return `<ol class="antimeline">${rows.join("")}</ol>`;
  }

  /* ---------- Financials ---------- */

  function financials() {
    const L = h.league, next = L.season + 1;
    const last = Math.max(next, ...teams().flatMap((t) => t.players.map((p) => p.through)));
    const years = [];
    for (let y = L.season; y <= last; y++) years.push(y);
    const lines = teams().map((t) => ({ t, room: h.capFor(t, next) - payroll(t, next) })).sort((a, b) => a.room - b.room);
    const rows = lines.map(({ t, room }) => `<tr>${teamCell(t)}${years.map((y) => {
      const n = payroll(t, y), over = y > L.season && n > h.capFor(t, y);
      return `<td class="num${over ? " andown" : ""}">${cash(n)}</td>`;
    }).join("")}<td class="num ${room < 0 ? "andown" : "anup"}">${cash(room)}</td></tr>`);
    const capTable = panel("coins", "Salary Cap by Season", table([["Team"], ...years.map((y) => [y, 1]), [`${next} Room`, 1]], rows) +
      `<p class="annote">Contracts, cut-player charges and declared holdovers, against a ${cash(L.cap)} cap adjusted for traded cap money. ` +
      `Starting with ${next}, teams must be at or under the cap before the auction.</p>`, " wide");

    const y = year === "all" ? latest() : Number(year);
    const byPos = POSITIONS.map((pos) => [pos, y <= FIRST_AUCTION
      ? sum(auction(y).filter((p) => p.pos === pos).map((p) => p.bid || 0))
      : sum(teams().flatMap((t) => t.players.filter((p) => p.pos === pos && p.through >= y).map((p) => p.pay?.[y] ?? p.salary)))]);
    const all = sum(byPos.map(([, n]) => n)) || 1;
    const posPanel = panel("pie", `Spending by Position (${y})`, hbars(byPos.map(([pos, n]) => [pos, n, `${cash(n)} · ${Math.round(n / all * 100)}%`])) +
      `<p class="annote">${y <= FIRST_AUCTION ? `${y} auction bids.` : `Contracts on the books for ${y}.`}</p>`);
    const roomPanel = panel("shield", `${next} Cap Room`, hbars([...lines].reverse().map(({ t, room }) =>
      [`<span class="anteam">${h.link(t.id)}</span>`, Math.max(0, room), cash(room)])));
    const yearly = moneyYears().map((y2) => [y2 > latest() ? `${y2}*` : String(y2), sum(teams().map((t) => payroll(t, y2))), y2 > latest()]);
    const totalPanel = panel("trend", "League Payroll by Season", barChart(yearly, L.cap * teams().length) +
      `<p class="anlegend"><i class="answatch"></i>Total Payroll<i class="answatch faded"></i>Committed<i class="answatch cap"></i>League Cap (${cash(L.cap * teams().length)})</p>`);
    return `${capTable}<div class="anrow an3">${totalPanel}${posPanel}${roomPanel}</div>`;
  }

  /* ---------- Team Analysis ---------- */

  function teamAnalysis() {
    const years = chosen();
    const lines = teams().map((t) => teamLine(t, years)).sort((a, b) => b.pct - a.pct || b.pf - a.pf);
    const rows = lines.map((r) => `<tr>${teamCell(r.team)}<td class="num">${record(r)}</td><td class="num">${(r.pct * 100).toFixed(1)}%</td>` +
      `<td class="num">${r.pf.toFixed(1)}</td><td class="num">${r.pa.toFixed(1)}</td>` +
      `<td class="num"><span class="${r.pf >= r.pa ? "anup" : "andown"}">${r.pf >= r.pa ? "+" : "−"}${Math.abs(r.pf - r.pa).toFixed(1)}</span></td>` +
      `<td class="num">${cash(r.spend)}</td><td class="num">${r.spend ? (r.pf / r.spend).toFixed(2) : "–"}</td>` +
      `<td class="num">${r.w ? cash(r.spend / r.w) : "–"}</td><td class="num">${r.trades}</td></tr>`);
    const main = panel("bars", `Team Breakdown (${label()})`, table([["Team"], ["Record", 1], ["Win %", 1], ["Points For", 1], ["Points Against", 1],
      ["Diff", 1], ["Spend", 1], ["Pts per $1", 1], ["$ per Win", 1], ["Trades", 1]], rows) +
      `<p class="annote">Regular season. Spend is what the team paid in the season${years.length > 1 ? "s" : ""} shown.</p>`, " wide");
    const value = [...lines].filter((r) => r.spend).sort((a, b) => b.pf / b.spend - a.pf / a.spend);
    const valuePanel = panel("flame", "Most Points per $1", hbars(value.slice(0, 8).map((r) =>
      [`<span class="anteam">${h.link(r.team.id)}</span>`, r.pf / r.spend, (r.pf / r.spend).toFixed(2)])));
    const winPanel = panel("trophy", "Cheapest Wins", hbars([...lines].filter((r) => r.w).sort((a, b) => a.spend / a.w - b.spend / b.w).slice(0, 8)
      .map((r) => [`<span class="anteam">${h.link(r.team.id)}</span>`, 1 / (r.spend / r.w), `${cash(r.spend / r.w)} per win`])));
    const scorePanel = panel("target", "Points For", hbars([...lines].sort((a, b) => b.pf - a.pf).slice(0, 8)
      .map((r) => [`<span class="anteam">${h.link(r.team.id)}</span>`, r.pf, r.pf.toFixed(1)])));
    return `${main}<div class="anrow an3">${valuePanel}${winPanel}${scorePanel}</div>`;
  }

  /* ---------- Historical Trends ---------- */

  function trends() {
    const rows = played().map((y) => {
      const list = games(y);
      const scores = list.map((g) => g.pf);
      const high = [...list].sort((a, b) => b.pf - a.pf)[0], low = [...list].sort((a, b) => a.pf - b.pf)[0];
      const wins = list.filter((g) => g.pf > g.pa);
      return { y, avg: mean(scores), high, low, close: wins.filter((g) => g.pf - g.pa < 5).length,
        blowouts: wins.filter((g) => g.pf - g.pa >= 50).length, margin: mean(wins.map((g) => g.pf - g.pa)),
        spend: mean(teams().map((t) => payroll(t, y))), trades: tracked(y) ? String(tradesIn(y).length) : "–", weeks: new Set(list.map((g) => g.week)).size };
    });
    const body = rows.map((r) => `<tr><td><strong>${r.y}</strong></td><td class="num">${r.weeks}</td><td class="num">${r.avg.toFixed(2)}</td>` +
      `<td class="num nohelm">${r.high ? `${r.high.pf.toFixed(2)} <small>${h.esc(r.high.team.name)}</small>` : "–"}</td>` +
      `<td class="num nohelm">${r.low ? `${r.low.pf.toFixed(2)} <small>${h.esc(r.low.team.name)}</small>` : "–"}</td>` +
      `<td class="num">${r.margin.toFixed(1)}</td><td class="num">${r.close}</td><td class="num">${r.blowouts}</td>` +
      `<td class="num">${cash(r.spend)}</td><td class="num">${r.trades}</td></tr>`);
    const main = panel("calendar", "Season by Season", table([["Season"], ["Weeks", 1], ["Avg. Score", 1], ["High Score", 1], ["Low Score", 1],
      ["Avg. Margin", 1], ["Close Wins", 1], ["50-Pt Wins", 1], ["Avg. Spend", 1], ["Trades", 1]], body) +
      `<p class="annote">Regular season games played so far. Close wins are by under 5 points.</p>`, " wide");
    const scorePanel = panel("trend", "Average Weekly Score", barChart(rows.map((r) => [String(r.y), r.avg]), 0, false));
    // Each week's average score in the newest season, to see the season's shape.
    const now = latest(), weeks = {};
    games(now).forEach((g) => (weeks[g.week] ||= []).push(g.pf));
    const weekPanel = panel("bars", `${now} Week by Week`, barChart(Object.entries(weeks).sort((a, b) => a[0] - b[0])
      .map(([w, list]) => [`W${w}`, mean(list)]), 0, false) + `<p class="annote">Average score across the league each week.</p>`);
    const spendPanel = panel("coins", "Average Team Spend", barChart(moneyYears().map((y) => [y > latest() ? `${y}*` : String(y),
      mean(teams().map((t) => payroll(t, y))), y > latest()]), h.league.cap));
    return `${main}<div class="anrow an3">${scorePanel}${weekPanel}${spendPanel}</div>`;
  }

  /* ---------- Player Analytics ---------- */

  // A season's players with what they cost and what they scored.
  function pricedPlayers(y) {
    const key = (name) => name.toLowerCase().replace(/[^a-z]/g, "");
    if (y <= FIRST_AUCTION) {
      const points = new Map((window.PAST?.seasons?.[y] || []).map((p) => [key(p.name), p.points]));
      return auction(y).filter((p) => p.bid).map((p) => ({ name: p.name, pos: p.pos, team: p.team, salary: p.bid, points: points.get(key(p.name)) ?? null }));
    }
    const espn = new Map(Object.values(window.ESPN?.teams || {}).flatMap((t) => t.players.map((p) => [p.sleeper || key(p.name), p.total])));
    return teams().flatMap((t) => t.players.filter((p) => p.through >= y && p.salary > 0).map((p) => ({ name: p.name, pos: p.pos, team: t.id,
      salary: p.salary, points: y === h.league.season ? espn.get(p.sleeper) ?? espn.get(key(p.name)) ?? null : null })));
  }

  function playerRows(list) {
    return list.map((p) => `<tr><td class="nohelm"><strong>${h.esc(p.name)}</strong> <small>${p.pos}</small></td><td class="anteam">${h.link(p.team)}</td>` +
      `<td class="num">${cash(p.salary)}</td><td class="num">${p.points === null ? "–" : p.points.toFixed(1)}</td>` +
      `<td class="num">${p.points === null ? "–" : (p.points / p.salary).toFixed(2)}</td></tr>`);
  }

  function playerAnalytics() {
    const y = year === "all" ? latest() : Number(year);
    const list = pricedPlayers(y);
    if (!list.length) return panel("person", "Player Analytics", empty(`No player prices for ${y}.`), " wide");
    const heads = [["Player"], ["Team"], ["Salary", 1], ["Points", 1], ["Pts per $1", 1]];
    const paid = [...list].sort((a, b) => b.salary - a.salary).slice(0, 10);
    const scored = list.filter((p) => p.points !== null && p.points >= 50);
    const value = [...scored].sort((a, b) => b.points / b.salary - a.points / a.salary).slice(0, 10);
    const busts = [...scored].filter((p) => p.salary >= 20).sort((a, b) => a.points / a.salary - b.points / b.salary).slice(0, 10);
    const pos = POSITIONS.map((p) => {
      const group = list.filter((x) => x.pos === p);
      const withPoints = group.filter((x) => x.points !== null);
      return `<tr><td><strong>${p}</strong></td><td class="num">${group.length}</td><td class="num">${cash(mean(group.map((x) => x.salary)))}</td>` +
        `<td class="num">${cash(Math.max(0, ...group.map((x) => x.salary)))}</td><td class="num">${withPoints.length ? mean(withPoints.map((x) => x.points)).toFixed(1) : "–"}</td>` +
        `<td class="num">${cash(sum(group.map((x) => x.salary)))}</td></tr>`;
    });
    const source = y <= FIRST_AUCTION ? `${y} auction prices and ${y} season points.` : `${y} contracts and ${y} ESPN points so far.`;
    return `<div class="anrow an2">${panel("coins", `Highest Paid (${y})`, table(heads, playerRows(paid)))}` +
      `${panel("flame", `Best Value (${y})`, table(heads, playerRows(value)) + empty("Players with 50 or more points, most points per $1."))}</div>` +
      `<div class="anrow an2">${panel("pie", `By Position (${y})`, table([["Pos"], ["Players", 1], ["Avg. Salary", 1], ["Top Salary", 1], ["Avg. Points", 1], ["Total", 1]], pos))}` +
      `${panel("target", `Least for the Money (${y})`, busts.length ? table(heads, playerRows(busts)) + empty("Players paid $20 or more, fewest points per $1.") : empty("Not enough points yet."))}</div>` +
      empty(source);
  }

  /* ---------- Draft Analytics ---------- */

  function draftAnalytics() {
    const years = Object.keys(window.PAST?.auctions || {}).map(Number).sort((a, b) => b - a);
    const y = year === "all" ? years[0] : Number(year);
    const list = auction(y).filter((p) => p.bid);
    const top = [...list].sort((a, b) => b.bid - a.bid).slice(0, 10);
    const topRows = top.map((p, i) => `<tr><td class="num">${i + 1}</td><td class="nohelm"><strong>${h.esc(p.name)}</strong> <small>${p.pos}</small></td>` +
      `<td class="anteam">${h.link(p.team)}</td><td class="num">${cash(p.bid)}</td></tr>`);
    const pos = POSITIONS.map((p) => {
      const group = list.filter((x) => x.pos === p);
      return [p, mean(group.map((x) => x.bid)), `${cash(mean(group.map((x) => x.bid)))} avg · ${group.length} bought`];
    });
    const byTeam = teams().map((t) => [t, sum(list.filter((p) => p.team === t.id).map((p) => p.bid))]).sort((a, b) => b[1] - a[1]);
    const auctionPanels = list.length ? `<div class="anrow an3 anlow">${panel("trophy", `Top Auction Prices (${y})`, table([["#", 1], ["Player"], ["Team"], ["Price", 1]], topRows, " tight"))}` +
      `${panel("pie", `Average Price by Position (${y})`, hbars(pos))}` +
      `${panel("coins", `Auction Spend by Team (${y})`, hbars(byTeam.map(([t, n]) => [`<span class="anteam">${h.link(t.id)}</span>`, n, cash(n)])))}</div>`
      : panel("trophy", "Auction", empty(`No auction list for ${y}.`), " wide");
    // Rookie draft picks: who holds each team's picks.
    const picks = h.picks();
    const pickPanels = Object.entries(picks).map(([py, list2]) => {
      const rows = [...teams()].sort((a, b) => a.name.localeCompare(b.name)).map((t) => {
        const cell = (round) => {
          const p = list2.find((x) => x.from === t.id && x.round === round);
          return !p ? "–" : p.holder === t.id ? '<span class="anown">Own</span>' : `→ ${h.link(p.holder)}`;
        };
        return `<tr>${teamCell(t)}<td>${cell(1)}</td><td>${cell(2)}</td></tr>`;
      });
      const traded = list2.filter((p) => p.from !== p.holder).length;
      return panel("swap", `${py} Rookie Draft Picks <span class="anbadge">${traded} traded</span>`, table([["Original Team"], ["1st Round"], ["2nd Round"]], rows));
    });
    return auctionPanels + `<div class="anrow an2">${pickPanels.join("")}</div>`;
  }

  /* ---------- Advanced Metrics ---------- */

  function advanced() {
    const years = chosen();
    const lines = teams().map((team) => {
      let apW = 0, apL = 0, apT = 0;
      const scores = [];
      for (const y of years) {
        const list = games(y);
        const byWeek = {};
        list.forEach((g) => (byWeek[g.week] ||= []).push(g));
        for (const week of Object.values(byWeek)) {
          const mine = week.find((g) => g.team === team);
          if (!mine) continue;
          scores.push(mine.pf);
          for (const other of week) {
            if (other === mine) continue;
            if (mine.pf > other.pf) apW++; else if (mine.pf < other.pf) apL++; else apT++;
          }
        }
      }
      const r = teamLine(team, years);
      const allPlay = (apW + apT / 2) / Math.max(1, apW + apL + apT);
      const expected = allPlay * (r.w + r.l + r.t);
      return { team, r, apW, apL, allPlay, luck: r.w + r.t / 2 - expected, sd: spread(scores), avg: mean(scores),
        best: Math.max(0, ...scores), worst: scores.length ? Math.min(...scores) : 0 };
    }).sort((a, b) => b.allPlay - a.allPlay);
    const rows = lines.map((x) => `<tr>${teamCell(x.team)}<td class="num">${record(x.r)}</td><td class="num">${x.apW}-${x.apL}</td>` +
      `<td class="num">${(x.allPlay * 100).toFixed(1)}%</td><td class="num"><span class="${x.luck >= 0 ? "anup" : "andown"}">${x.luck >= 0 ? "+" : "−"}${Math.abs(x.luck).toFixed(1)}</span></td>` +
      `<td class="num">${x.avg.toFixed(1)}</td><td class="num">${x.sd.toFixed(1)}</td><td class="num">${x.best.toFixed(1)}</td><td class="num">${x.worst.toFixed(1)}</td></tr>`);
    const main = panel("target", `Power &amp; Luck (${label()})`, table([["Team"], ["Record", 1], ["All-Play", 1], ["All-Play %", 1], ["Luck", 1],
      ["Avg. Score", 1], ["Std. Dev.", 1], ["Best", 1], ["Worst", 1]], rows) +
      `<p class="annote">All-Play counts every team's score against every other team's score each week. Luck is actual wins minus the wins ` +
      `that all-play record would expect. Std. Dev. shows how up and down a team's scores are: lower is steadier.</p>`, " wide");
    const lucky = panel("flame", "Luckiest", hbars([...lines].sort((a, b) => b.luck - a.luck).slice(0, 6).map((x) =>
      [`<span class="anteam">${h.link(x.team.id)}</span>`, Math.max(0, x.luck), `${x.luck >= 0 ? "+" : "−"}${Math.abs(x.luck).toFixed(1)} wins`])));
    const unlucky = panel("shield", "Unluckiest", hbars([...lines].sort((a, b) => a.luck - b.luck).slice(0, 6).map((x) =>
      [`<span class="anteam">${h.link(x.team.id)}</span>`, Math.max(0, -x.luck), `${x.luck >= 0 ? "+" : "−"}${Math.abs(x.luck).toFixed(1)} wins`])));
    const steady = panel("bars", "Most Consistent", hbars([...lines].filter((x) => x.sd).sort((a, b) => a.sd - b.sd).slice(0, 6).map((x) =>
      [`<span class="anteam">${h.link(x.team.id)}</span>`, 1 / x.sd, `±${x.sd.toFixed(1)} pts`])));
    return `${main}<div class="anrow an3">${lucky}${unlucky}${steady}</div>`;
  }

  /* ---------- Trade Hindsight ---------- */

  /* How a trade looks in hindsight. Each side is everything a team received, counted in fantasy points:
       Points so far   the points the players have scored since the trade (his average a game this season times the
                       weeks played since; the weekly scores of traded players are not saved).
       Points to come  what his contract still has to give: his average times a season's weeks for each season he is signed
                       past this one, a little less each year (15% off per year).
       Contract cost   what the contract costs at the league's going rate (about how many points each extra $1 of salary buys): the salary (the rest of this season's share, then each
                       season to come) times the points a dollar buys across the league's rosters.
       Picks           each rookie pick a team ended up with, at its draft slot's price (round 1 about $35, round 2 about $11,
                       from the rookie scale in the Rules) turned into points the same way, halved because nobody is drafted
                       yet and 10% less for each year further out.
     Value = points so far + points to come + picks - contract cost. The side with more value won. The pick moves come from who
     holds each pick now, matched to a trade between the pick's original owner and its holder (picks-only returns first; unsure ones are left out). Cap money, FAB money, toppers,
     holdovers and BUK Tokens are not tracked anywhere on the site, so they are not counted. */
  const TRADE_CALLS = [[10, "Even"], [30, "Edge"], [60, "Win"], [100, "Big win"], [Infinity, "Steal"]];
  const callFor = (margin) => TRADE_CALLS.find(([most]) => Math.abs(margin) < most)[1];
  const playedWeeks = () => Math.max(0, ...teams().flatMap((t) => (t.seasons[latest()] || [])
    .filter((g) => g.pf !== null && !g.round && g.week <= h.league.regularWeeks).map((g) => g.week)));
  const signedPts = (n) => `${n < 0 ? "−" : "+"}${Math.abs(n).toFixed(1)}`;
  const gain = (n) => `<span class="${n >= 0 ? "anup" : "andown"}">${signedPts(n)}</span>`;
  const FADE = 0.85, PICK_SHARE = 0.5, PICK_FADE = 0.9;
  const PICK_PRICE = { 1: 35, 2: 11 };
  const ordinal = (n) => `R${n}`;

  /* What the ESPN records got wrong, put right by hand. Each fix names the entries it covers (the start of each id):
       - Trades with three teams went through the ESPN app as separate deals. A fix with "from" joins them into one trade: from says
         who gave up each player.
       - Rookie picks never show up in the records. "picks" adds them: to is the team that got it, from the team the pick belongs
         to, giver the team that handed it over (the same as from unless it was passed along first).
       "extra" notes something a team got that nobody wrote down. */
  const FIXES = [{
    // Week 1: Pug, Ludda and Swift.
    ids: ["1238d8d7", "d44f2756", "e50ea484"],
    from: { "Josh Allen": "ludda", "D'Andre Swift": "marco", "Malik Washington": "marco", "Sam Darnold": "wyatt", "Bucky Irving": "wyatt",
      "Mike Washington Jr.": "marco", "Derrick Henry": "ludda" },
    picks: [{ to: "ludda", year: 2027, round: 1, from: "wyatt", giver: "wyatt" }, { to: "ludda", year: 2027, round: 1, from: "ludda", giver: "wyatt" },
      { to: "marco", year: 2029, round: 2, from: "wyatt", giver: "wyatt" }], // Swift's "something else" (my guess: the pick Swift holds today)
  }, {
    // Week 1: Bukkak Boys got Swift's first round pick for Jordan Addison.
    ids: ["044b24fd"],
    picks: [{ to: "robby", year: 2027, round: 1, from: "marco", giver: "marco" }],
  }, {
    // Week 2: Bukkak Boys got Swift's second round pick for Rachaad White.
    ids: ["7122b1f4"],
    picks: [{ to: "robby", year: 2027, round: 2, from: "marco", giver: "marco" }],
  }, {
    // Week 7: Buuls, Bukkak Boys and Dalt and Pep.
    ids: ["dde3b3d0", "7a010911", "13398869"],
    from: { "Dak Prescott": "ludda", "Mike Washington Jr.": "ludda", "Tucker Kraft": "dalton", "Daniel Jones": "dalton",
      "Jalon Daniels": "robby", "Zachariah Branch": "robby", "Kenyon Sadiq": "robby" },
    picks: [{ to: "ludda", year: 2027, round: 2, from: "dylan", giver: "robby" }],
    skip: { ludda: ["Tucker Kraft"] }, // the records show him going to Ludda and on to Bukkak Boys
  }, {
    // Week 10: Dalt and Pep sent Jaylen Wright to Cero Fears only to keep the roster legal and got him straight back, so he does not count.
    ids: ["957b1e78", "7d6c2dc3"],
    from: { "Tony Pollard": "diego", "Sam LaPorta": "diego", "Kyle Pitts Sr.": "dalton", "Omarion Hampton": "dalton" },
    picks: [{ to: "diego", year: 2027, round: 2, from: "dalton", giver: "dalton" }],
    skip: { diego: ["Jaylen Wright"], dalton: ["Jaylen Wright"] },
  }, {
    // Week 1, Sep 7: Pug got a practice squad spot for Germie Bernard. A spot is not given a value here.
    ids: ["a651587a"],
    picks: [],
    extra: { wyatt: "a practice squad spot (not valued)" },
  },
  // Picks dated from the league sheet's edit history.
  { ids: ["091dc429"], picks: [{ to: "xavier", year: 2027, round: 2, from: "wyatt", giver: "wyatt" }] }, // Aug 15, Golden for Deebo
  { ids: ["3e7918e2"], picks: [{ to: "ludda", year: 2028, round: 1, from: "robby", giver: "robby" }] }, // Aug 31, Allen for White
  { ids: ["e2ed5240"], picks: [{ to: "marco", year: 2027, round: 2, from: "robby", giver: "robby" }] }, // Sep 30, Herbert and Bijan
  { ids: ["78768669"], picks: [{ to: "xavier", year: 2028, round: 1, from: "wyatt", giver: "wyatt" }] }]; // Oct 14, Odunze

  function tradeBook(years) {
    const L = h.league;
    const done = playedWeeks();
    const stats = window.ESPN?.rankings || {};
    const contracts = new Map();
    teams().forEach((t) => t.players.forEach((p) => { if (p.through >= L.season) { contracts.set(p.sleeper || p.name, p); contracts.set(p.name, p); } }));
    const now = {};
    Object.entries(window.ESPN?.teams || {}).forEach(([id, t]) => { now[id] = new Set((t.players || []).map((p) => p.name)); });
    // What an extra dollar of salary buys in a full season: how fast a player's points (his average a game times the season's games)
    // grow with his salary, across every contracted player with a score (a best-fit line through them).
    const dots = [];
    teams().forEach((t) => t.players.forEach((p) => {
      const r = stats[p.sleeper];
      if (r && p.salary > 0 && p.through >= L.season) dots.push([p.salary, r[1] * L.regularWeeks]);
    }));
    const mx = mean(dots.map((d) => d[0])), my = mean(dots.map((d) => d[1]));
    const sxx = sum(dots.map((d) => (d[0] - mx) ** 2));
    const rate = sxx ? Math.max(0, sum(dots.map((d) => (d[0] - mx) * (d[1] - my))) / sxx) : 0;
    const pickValue = (year, round) => (PICK_PRICE[round] || 10) * rate * PICK_SHARE * PICK_FADE ** Math.max(0, year - 2027);

    const asPlayer = (p, team, since, from) => {
      const r = stats[p.sleeper];
      const c = contracts.get(p.sleeper) || contracts.get(p.name);
      const salary = c?.salary || 0, left = c ? Math.max(0, c.through - L.season) : 0, avg = r ? r[1] : 0;
      const pts = r ? Math.min(r[0], avg * since) : 0;
      let fut = 0, cost = rate * salary * Math.min(1, since / Math.max(1, L.regularWeeks));
      for (let k = 1; k <= left; k++) { fut += avg * L.regularWeeks * FADE ** k; cost += rate * salary * FADE ** k; }
      return { ...p, from, pts, fut, cost, salary, through: c?.through || 0, value: pts + fut - cost, still: Boolean(now[team]?.has(p.name)) };
    };
    const inYears = (e) => years.includes(seasonOf(e.at));
    const entries = trades().filter(inYears);
    const joined = new Set();
    const make = (e) => {
      const since = Math.max(0, done - e.week + 1);
      const two = e.sides.length === 2;
      const sides = e.sides.map((side, k) => ({ team: side.team, picks: [],
        players: side.got.map((p) => asPlayer(p, side.team, since, two ? e.sides[1 - k].team : "")) }));
      return { id: e.id, week: e.week, at: e.at, sides, since };
    };
    const list = [];
    for (const fix of FIXES.filter((f) => f.from)) {
      const parts = entries.filter((e) => fix.ids.some((id) => e.id.startsWith(id)));
      if (parts.length !== fix.ids.length) continue;
      parts.forEach((e) => joined.add(e.id));
      const last = parts.reduce((a, b) => (a.at > b.at ? a : b));
      const since = Math.max(0, done - last.week + 1);
      const sides = {};
      parts.forEach((e) => e.sides.forEach((side) => {
        const mine = (sides[side.team] ||= { team: side.team, picks: [], players: [], extra: fix.extra?.[side.team] || "" });
        side.got.filter((p) => !fix.skip?.[side.team]?.includes(p.name)).forEach((p) => mine.players.push(asPlayer(p, side.team, since, fix.from[p.name] || "")));
      }));
      fix.picks.forEach((p) => {
        (sides[p.to] ||= { team: p.to, picks: [], players: [] }).picks.push({ year: p.year, round: p.round, from: p.from, giver: p.giver, holder: p.to, value: pickValue(p.year, p.round), known: true });
      });
      list.push({ id: last.id, week: last.week, at: last.at, sides: Object.values(sides), since, merged: true });
    }
    entries.filter((e) => !joined.has(e.id)).forEach((e) => {
      const trade = make(e);
      const fix = FIXES.find((f) => !f.from && f.ids.some((id) => e.id.startsWith(id)));
      if (fix) {
        trade.fixed = true;
        trade.sides.forEach((x) => { if (fix.extra?.[x.team]) x.extra = fix.extra[x.team]; });
        fix.picks.forEach((p) => trade.sides.find((x) => x.team === p.to)?.picks.push({ year: p.year, round: p.round, from: p.from, giver: p.giver, holder: p.to, value: pickValue(p.year, p.round), known: true }));
      }
      list.push(trade);
    });
    list.sort((a, b) => b.at - a.at);

    // Picks: who holds each moved pick now, matched to the trade that sent it to him.
    const loose = [];
    // A pick a fix already covers (same year, round and original owner) is not matched again.
    const covered = new Set(FIXES.flatMap((f) => f.picks.map((p) => `${p.year}|${p.round}|${p.from}`)));
    Object.entries(h.picks()).forEach(([py, list2]) => list2.filter((p) => p.holder !== p.from && !covered.has(`${py}|${p.round}|${p.from}`)).forEach((p) => {
      const pick = { year: Number(py), round: p.round, from: p.from, holder: p.holder, value: pickValue(Number(py), p.round) };
      // Only a trade between the pick's original owner and its holder can have sent it. A picks-only return wins; with no such
      // trade, a single trade between the two teams is taken; anything less sure stays unmatched.
      const between = list.filter((t) => !t.merged && !t.fixed && t.sides.some((s) => s.team === p.holder) && t.sides.some((s) => s.team === p.from));
      const bare = between.filter((t) => t.sides.find((s) => s.team === p.holder).players.length === 0);
      const best = bare.length ? bare[0] : between.length === 1 ? between[0] : null;
      if (best) { pick.from = p.from; best.sides.find((s) => s.team === p.holder).picks.push(pick); } else loose.push(pick);
    }));
    list.forEach((t) => {
      const two = t.sides.length === 2;
      t.sides.forEach((side, k) => {
        if (two) side.picks.forEach((p) => { p.from = p.from || t.sides[1 - k].team; });
        side.pts = sum(side.players.map((p) => p.pts)); side.fut = sum(side.players.map((p) => p.fut)); side.cost = sum(side.players.map((p) => p.cost));
        side.salary = sum(side.players.map((p) => p.salary));
        side.pickValue = sum(side.picks.map((p) => p.value));
        side.value = sum(side.players.map((p) => p.value)) + side.pickValue;
      });
      // What each side gave up is whatever the others received from it.
      const items = t.sides.flatMap((x) => [...x.players, ...x.picks]);
      t.sides.forEach((side) => {
        const gave = items.filter((p) => (p.giver || p.from) === side.team);
        side.gave = gave;
        side.gaveValue = sum(gave.map((p) => p.value));
        side.gavePts = sum(gave.map((p) => p.pts || 0));
        side.net = side.value - side.gaveValue;
      });
      t.scored = t.sides.every((x) => x.players.length > 0 || x.picks.length > 0 || x.extra) && items.every((p) => p.giver || p.from);
      t.margin = t.scored ? Math.max(...t.sides.map((x) => Math.abs(x.net))) : 0;
      const top = t.scored ? [...t.sides].sort((a, b) => b.net - a.net)[0] : null;
      t.winner = top && top.net >= TRADE_CALLS[0][0] ? top : null;
      t.call = t.scored ? callFor(t.margin) : "Not scored";
    });

    // One line for each team that traded.
    const lines = {};
    for (const t of list) {
      for (const side of t.sides) {
        const l = (lines[side.team] ||= { id: side.team, trades: 0, scored: 0, won: 0, lost: 0, even: 0, net: 0, ptsNet: 0, cashIn: 0, cashOut: 0, pIn: 0, pOut: 0, kIn: 0, kOut: 0 });
        l.trades++;
        l.pIn += side.players.length;
        l.pOut += side.gave.filter((p) => !("round" in p)).length;
        l.kIn += side.picks.length;
        l.kOut += side.gave.filter((p) => "round" in p).length;
        l.cashIn += side.salary;
        l.cashOut += sum(side.gave.map((p) => p.salary || 0));
        if (t.scored) {
          l.scored++;
          l.net += side.net;
          l.ptsNet += side.pts - side.gavePts;
          if (side.net >= TRADE_CALLS[0][0]) l.won++; else if (side.net <= -TRADE_CALLS[0][0]) l.lost++; else l.even++;
        }
      }
    }
    return { list, lines: Object.values(lines), done, rate, loose };
  }

  const money = (n) => (n < 0 ? "−" : "") + cash(Math.abs(n));
  const playerChip = (p) => `<li class="nohelm"><strong>${h.esc(p.name)}</strong> <small>${p.pos}${p.nfl ? ` · ${p.nfl}` : ""}` +
    `${p.salary ? ` · ${cash(p.salary)} thru ${p.through}` : ""}</small><b>${p.pts.toFixed(1)}</b></li>`;
  const pickChip = (p) => `<li class="nohelm anpick"><strong>${p.year} round ${p.round} pick</strong> <small>from ${h.esc(teams().find((t) => t.id === p.from)?.name || p.from)}</small><b>+${p.value.toFixed(1)}</b></li>`;
  // What one side of a trade added up to.
  const sideSum = (s) => `${s.pts.toFixed(1)} pts so far${s.fut ? ` + ${s.fut.toFixed(1)} to come` : ""}${s.pickValue ? ` + ${s.pickValue.toFixed(1)} picks` : ""}` +
    `${s.cost ? ` − ${s.cost.toFixed(1)} contract cost` : ""} = <b>${signedPts(s.value)} value</b>`;

  function tradeHindsight() {
    const years = chosen();
    const book = tradeBook(years);
    const L = h.league;
    if (!book.list.length) {
      return panel("swap", "Trade Hindsight", empty(years.some(tracked) ? "No trades in this season." : "Trades are tracked from 2026."), " wide");
    }
    const { list, lines } = book;
    const scored = list.filter((t) => t.scored);
    const movedPlayers = sum(list.map((t) => sum(t.sides.map((s) => s.players.length))));
    const best = [...lines].filter((l) => l.scored).sort((a, b) => b.net - a.net);
    const lopsided = [...scored].sort((a, b) => b.margin - a.margin);
    const name = (id) => h.link(id);

    const tiles = `<div class="antiles">` +
      tile("swap", "Total Trades", list.length, `${scored.length} scored · ${list.length - scored.length} not scored`) +
      tile("person", "Players & Picks Moved", `${movedPlayers} + ${sum(list.map((t) => sum(t.sides.map((s) => s.picks.length))))}`, `players + picks · ${lines.length} of ${teams().length} teams traded`) +
      tile("trophy", "Trade Winner", best[0] ? name(best[0].id) : "–", best[0] ? `${signedPts(best[0].net)} value from trades` : "Not enough yet") +
      tile("shield", "Trade Loser", best.length ? name(best[best.length - 1].id) : "–", best.length ? `${signedPts(best[best.length - 1].net)} value from trades` : "Not enough yet") +
      tile("flame", "Most Lopsided", lopsided[0] ? `${lopsided[0].margin.toFixed(0)} value` : "–", lopsided[0] ? `Week ${lopsided[0].week}: ${h.esc(teams().find((t) => t.id === lopsided[0].winner?.team)?.name || "even")}` : "No scored trades") + "</div>";

    // The scoreboard: every team that traded, best result first.
    const board = [...lines].sort((a, b) => b.net - a.net || b.trades - a.trades);
    const boardRows = board.map((l) => `<tr>${teamCell(teams().find((t) => t.id === l.id))}<td class="num">${l.trades}</td>` +
      `<td class="num">${l.won}-${l.lost}${l.even ? `-${l.even}` : ""}</td><td class="num">${l.scored ? `${Math.round(l.won / Math.max(1, l.scored) * 100)}%` : "–"}</td>` +
      `<td class="num">${l.scored ? gain(l.net) : "–"}</td><td class="num">${l.scored ? gain(l.ptsNet) : "–"}</td><td class="num">${l.pIn}-${l.pOut}</td>` +
      `<td class="num">${l.kIn}-${l.kOut}</td><td class="num">${money(l.cashIn - l.cashOut)}</td></tr>`);
    const scoreboard = panel("trophy", `Trade Scoreboard (${label()})`, table([["Team"], ["Trades", 1], ["W-L-E", 1], ["Win %", 1], ["Net Value", 1], ["Pts So Far", 1], ["Players In-Out", 1], ["Picks In-Out", 1], ["Salary Taken On", 1]], boardRows) +
      `<p class="annote">Net Value is everything a team got minus everything it gave up: points scored so far, points still to come on the contracts, rookie picks, ` +
      `minus what the contracts cost. W-L-E counts the scored trades a team won, lost or called even (within ${TRADE_CALLS[0][0]} value). Pts So Far is just the points since ` +
      `each trade. Salary Taken On is the contracts received minus the contracts sent out. How it all adds up is explained at the bottom of the page.</p>`, " wide");

    // The biggest verdicts, side by side.
    const card = (t) => {
      const verdictOf = (s) => (!t.scored ? "" : s.net >= TRADE_CALLS[0][0] ? "Won" : s.net <= -TRADE_CALLS[0][0] ? "Lost" : "");
      const sides = t.sides.map((s) => `<div class="anside${verdictOf(s) === "Won" ? " won" : ""}"><p class="nohelm">${name(s.team)}<span>${verdictOf(s)}</span></p>` +
        `<ul>${s.players.map(playerChip).join("")}${s.picks.map(pickChip).join("")}</ul>${s.extra ? `<p class="anextra">${h.esc(s.extra)}</p>` : ""}<p class="antotal">${sideSum(s)}${s.salary ? ` · ${cash(s.salary)} salary taken on` : ""}${t.merged ? ` · gave up ${s.gaveValue.toFixed(1)} value` : ""}</p></div>`).join("");
      return `<div class="anverdict"><header><b>${t.call}</b><span>Week ${t.week} · ${new Date(t.at).toLocaleDateString(undefined, { month: "short", day: "numeric" })}` +
        `${t.scored ? ` · ${t.margin.toFixed(1)} value gap` : ""}</span></header><div class="anverdictsides" style="--n:${t.sides.length}">${sides}</div></div>`;
    };
    const verdicts = panel("flame", "Biggest Verdicts", lopsided.length
      ? `<div class="anverdicts">${lopsided.slice(0, 3).map(card).join("")}</div>` : empty("No scored trades yet."));

    // Insights.
    const items = [];
    if (best.length > 1) {
      items.push(["trophy", `${h.esc(teams().find((t) => t.id === best[0].id).name)} is winning the trade market`,
        `${signedPts(best[0].net)} value from its trades, ${best[0].won} won and ${best[0].lost} lost.`]);
      const last = best[best.length - 1];
      items.push(["shield", `${h.esc(teams().find((t) => t.id === last.id).name)} has lost the most in trades`,
        `${signedPts(last.net)} value from its trades, ${last.won} won and ${last.lost} lost.`]);
    }
    const busy = [...lines].sort((a, b) => b.trades - a.trades)[0];
    items.push(["swap", `${h.esc(teams().find((t) => t.id === busy.id).name)} is the busiest trader`,
      `${busy.trades} trade${busy.trades === 1 ? "" : "s"}, ${busy.pIn} player${busy.pIn === 1 ? "" : "s"} and ${busy.kIn} pick${busy.kIn === 1 ? "" : "s"} in, ${busy.pOut} and ${busy.kOut} out.`]);
    const moved = list.flatMap((t) => t.sides.flatMap((s) => s.players.map((p) => ({ ...p, to: s.team, from: t.sides.find((x) => x !== s)?.team, week: t.week })))).sort((a, b) => b.pts - a.pts);
    if (moved[0] && moved[0].pts > 0) items.push(["flame", `${h.esc(moved[0].name)} is the best player moved`,
      `About ${moved[0].pts.toFixed(0)} pts for ${h.esc(teams().find((t) => t.id === moved[0].to).name)} since Week ${moved[0].week}.`]);
    const stay = moved.filter((p) => p.still).length;
    items.push(["target", `${Math.round(stay / Math.max(1, moved.length) * 100)}% of traded players are still with the team that got them`,
      `${stay} of ${moved.length} players are still on the roster they were traded to.`]);
    const insight = panel("bulb", "Trade Insights", `<ul class="aninsights">${items.slice(0, 5).map(([ico, title, text]) =>
      `<li>${icon(ico)}<div><strong class="nohelm">${title}</strong><p class="nohelm">${text}</p></div></li>`).join("")}</ul>`);

    // Trades by week.
    const byWeek = {};
    list.forEach((t) => { byWeek[t.week] = (byWeek[t.week] || 0) + 1; });
    const weeks = Object.keys(byWeek).map(Number);
    const span = [];
    for (let w = Math.min(...weeks); w <= Math.max(...weeks); w++) span.push([`W${w}`, byWeek[w] || 0]);
    const timeline = panel("bars", "Trades by Week", barChart(span, 0, false) +
      `<p class="annote">Week the trade was made. Busiest: Week ${weeks.sort((a, b) => byWeek[b] - byWeek[a])[0]} with ${Math.max(...Object.values(byWeek))}.</p>`);

    // Who trades with whom.
    const pairs = {};
    list.forEach((t) => {
      if (t.sides.length !== 2) return;
      const [a, b] = t.sides;
      const key = [a.team, b.team].sort().join("|");
      const p = (pairs[key] ||= { a: key.split("|")[0], b: key.split("|")[1], n: 0, net: 0 });
      p.n++;
      if (t.scored) p.net += a.team === p.a ? a.net : b.net;
    });
    const partners = panel("swap", "Trade Partners", hbars(Object.values(pairs).sort((x, y) => y.n - x.n).slice(0, 7).map((p) => [
      `<span class="anteam nohelm">${name(p.a)} <i class="anx">⇄</i> ${name(p.b)}</span>`, p.n, `${p.n} trade${p.n === 1 ? "" : "s"}`])) +
      `<p class="annote">Teams that traded with each other the most.</p>`);

    // Positions.
    const byPos = POSITIONS.map((pos) => {
      const ps = moved.filter((p) => p.pos === pos);
      return [pos, ps.length, sum(ps.map((p) => p.pts))];
    });
    const posPanel = panel("bars", "Positions Traded", hbars(byPos.map(([pos, n, pts]) => [pos, n, `${n} · ${n ? (pts / n).toFixed(1) : "0.0"} avg`])) +
      `<p class="annote">Players traded at each position, and the average points each has scored since his trade.</p>`);

    // Best players moved.
    const topMoved = panel("flame", "Top Players Moved", table([["Player"], ["From → To"], ["Pts Since", 1], ["Value", 1], ["Salary", 1]],
      moved.slice(0, 8).map((p) => `<tr><td class="nohelm"><strong>${h.esc(p.name)}</strong> <small>${p.pos}</small></td>` +
        `<td class="anteam nohelm">${p.from ? `${name(p.from)} → ` : ""}${name(p.to)}</td><td class="num">${p.pts.toFixed(1)}</td><td class="num">${gain(p.value)}</td><td class="num">${p.salary ? cash(p.salary) : "–"}</td></tr>`)) +
      `<p class="annote">The players who scored the most for their new team since being traded. Value adds the points still to come and takes off the contract cost.</p>`);

    // Did trading help? Results before and after a team's first trade.
    const around = lines.map((l) => {
      const team = teams().find((t) => t.id === l.id);
      const firstWeek = Math.min(...list.filter((t) => t.sides.some((s) => s.team === l.id)).map((t) => t.week));
      const gs = (team.seasons[latest()] || []).filter((g) => g.pf !== null && !g.round && g.week <= L.regularWeeks);
      const before = gs.filter((g) => g.week < firstWeek), after = gs.filter((g) => g.week >= firstWeek);
      const rec = (a) => `${a.filter((g) => g.pf > g.pa).length}-${a.filter((g) => g.pf < g.pa).length}`;
      const ppg = (a) => (a.length ? mean(a.map((g) => g.pf)) : null);
      return { team, firstWeek, before, after, rec, ppg };
    }).filter((x) => x.before.length && x.after.length).sort((a, b) => (b.ppg(b.after) - b.ppg(b.before)) - (a.ppg(a.after) - a.ppg(a.before)));
    const aroundRows = around.map((x) => {
      const d = x.ppg(x.after) - x.ppg(x.before);
      return `<tr>${teamCell(x.team)}<td class="num">Wk ${x.firstWeek}</td><td class="num">${x.rec(x.before)}</td><td class="num">${x.rec(x.after)}</td>` +
        `<td class="num">${x.ppg(x.before).toFixed(1)}</td><td class="num">${x.ppg(x.after).toFixed(1)}</td><td class="num">${gain(d)}</td></tr>`;
    });
    const results = panel("trend", "Did Trading Help?", around.length
      ? table([["Team"], ["1st Trade", 1], ["Rec. Before", 1], ["Rec. After", 1], ["PPG Before", 1], ["PPG After", 1], ["Change", 1]], aroundRows, " tight") +
        `<p class="annote">Each team's record and points per game before and after its first trade of the season.</p>`
      : empty("A team needs games before and after its first trade."));

    // Every trade.
    const wide = Math.max(2, ...list.map((t) => t.sides.length));
    const shown = tradeLog ? list : list.slice(0, 6);
    const rows = shown.map((t) => {
      const cells = t.sides.map((s) => `<td class="nohelm anlogside${t.winner === s ? " won" : ""}"><b class="anteam">${name(s.team)}</b> got<ul>` +
        `${s.players.length || s.picks.length ? s.players.map(playerChip).join("") + s.picks.map(pickChip).join("") : (s.extra ? '' : '<li class="annone">nothing tracked (cap or FAB money?)</li>')}</ul>` +
        `${s.extra ? `<p class="anextra">${h.esc(s.extra)}</p>` : ""}${s.players.length || s.picks.length ? `<p class="antotal">${sideSum(s)}</p>` : ""}</td>`);
      while (cells.length < wide) cells.push(cells.length === wide - 1 && t.sides.length < wide ? "<td></td>" : "");
      const verdict = t.scored ? `${t.winner ? `${name(t.winner.team)} ${gain(t.winner.net)}` : "Even"}<small>${t.call}${t.merged ? ` · ${t.sides.length}-team trade` : ""}</small>` : `<small>Not scored</small>`;
      return `<tr><td class="num">Wk ${t.week}<small>${new Date(t.at).toLocaleDateString(undefined, { month: "short", day: "numeric" })}</small></td>${cells.join("")}<td class="anverd nohelm">${verdict}</td></tr>`;
    });
    const more = list.length > 6 ? `<button type="button" class="anmore" data-an="tradelog">${tradeLog ? "Show the latest 6" : `Show all ${list.length} trades`}${icon("down")}</button>` : "";
    const log = panel("calendar", "Every Trade, in Hindsight", `<div class="anscroll"><table class="antable anlog"><thead><tr><th class="num">When</th>${Array.from({ length: wide }, (_, k) => `<th>Side ${k + 1} got</th>`).join("")}<th>Winner</th></tr></thead><tbody>${rows.join("")}</tbody></table></div>${more}` +
      `<p class="annote">The number beside each player is the points he is estimated to have scored for his new team since the trade, with his salary and contract end. Picks show their value in points.</p>`, " wide");

    // Picks that changed hands, and how everything is counted.
    const pickRows = list.flatMap((t) => t.sides.flatMap((x) => x.picks.map((p) => ({ ...p, week: t.week })))).concat(book.loose.map((p) => ({ ...p, week: 0 })))
      .sort((p, q) => p.year - q.year || p.round - q.round).map((p) => {
        const giver = p.giver || p.from;
        const own = p.from !== giver ? ` <small>(${h.esc(teams().find((t) => t.id === p.from)?.name || p.from)}'s pick)</small>` : "";
        return `<tr><td class="num">${p.year} R${p.round}</td><td class="anteam nohelm">${name(giver)} → ${name(p.holder)}${own}</td>` +
          `<td class="num">${p.week ? `Wk ${p.week}` : "–"}</td><td class="num">${p.value.toFixed(1)}</td></tr>`;
      });
    const pickPanel = panel("calendar", "Picks That Changed Hands", pickRows.length
      ? table([["Pick", 1], ["Passed From → To"], ["Trade", 1], ["Value", 1]], pickRows, " tight") +
        `<p class="annote">Rookie picks that changed hands: the ones you told me about, and every other pick not held by its original team. A pick is matched to a trade between its original owner and its holder; a week of "–" means that could not be told for sure, so it is not counted in any trade.</p>`
      : empty("No rookie picks have been traded."));
    const how = panel("bulb", "How a Trade Is Scored", `<ul class="anhow">` +
      `<li><b>Points so far</b> Points each player has scored for his new team since the trade, from his season average (the weekly scores of traded players are not saved).</li>` +
      `<li><b>Points to come</b> What his contract still has to give: his average over a season's games for each season he is signed past this one, 15% less each year.</li>` +
      `<li><b>Contract cost</b> The salary (the rest of this season, then each season to come) turned into points at the league's going rate: each extra $1 of salary has bought about <b>${book.rate.toFixed(2)} points a season</b> (a best-fit line through every contracted player).</li>` +
      `<li><b>Picks</b> A round 1 pick is priced at about $35 and a round 2 pick about $11 from the rookie scale, turned into points at the same rate, halved because the player is not picked yet, and 10% less for every year further out.</li>` +
      `<li><b>Value</b> = points so far + points to come + picks − contract cost. The side with more value wins. Under ${TRADE_CALLS[0][0]} is called Even.</li>` +
      `<li><b>Not counted</b> Cap money, FAB money, toppers, holdovers, practice squad spots, cuts and BUK Tokens: the site does not record them, so a trade that was only about those shows as not scored.</li></ul>`, " wide");

    return tiles + scoreboard + `<div class="anrow an2">${verdicts}${insight}</div><div class="anrow an3">${timeline}${partners}${posPanel}</div>` +
      `<div class="anrow an2">${topMoved}${results}</div>${log}<div class="anrow an2">${pickPanel}${how}</div>`;
  }

  /* ---------- one team's Team Analytics tab ---------- */

  let teamYear = "all"; // the tab's own season menu

  // Each regular season week the team played: its score, the opponent's, the league's average and its place that week.
  function weeksFor(team, years) {
    return years.flatMap((y) => {
      const list = games(y);
      const byWeek = {};
      list.forEach((g) => (byWeek[g.week] ||= []).push(g));
      return Object.entries(byWeek).map(([week, all]) => {
        const mine = all.find((g) => g.team === team);
        if (!mine) return null;
        const place = 1 + all.filter((g) => g.pf > mine.pf).length;
        return { year: y, week: Number(week), pf: mine.pf, pa: mine.pa, opponent: mine.opponent, league: mean(all.map((g) => g.pf)),
          place, size: all.length, beat: all.filter((g) => g !== mine && mine.pf > g.pf).length, lost: all.filter((g) => g !== mine && mine.pf < g.pf).length };
      }).filter(Boolean).sort((a, b) => a.week - b.week);
    });
  }

  // Where a team's figure ranks among every team (1 = best).
  const placeOf = (team, score, higher = true) => {
    const sorted = [...teams()].sort((a, b) => (higher ? score(b) - score(a) : score(a) - score(b)));
    return sorted.indexOf(team) + 1;
  };
  const nth = (n) => `${n}${["th", "st", "nd", "rd"][n % 100 > 10 && n % 100 < 14 ? 0 : n % 10] || "th"}`;
  const median = (list) => {
    const s = [...list].sort((a, b) => a - b);
    return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : 0;
  };

  // Each week's score as a bar (green won, red lost) with the league's average as a gold line.
  function weekChart(weeks) {
    if (!weeks.length) return empty("No games yet.");
    const top = Math.max(...weeks.flatMap((w) => [w.pf, w.pa, w.league])) * 1.1;
    const W = 1180, H = 270, left = 44, bottom = 236, inner = W - left - 10, gap = inner / weeks.length;
    const y = (n) => bottom - (n / top) * (bottom - 14);
    const ticks = [];
    for (let n = 0; n <= top; n += 50) ticks.push(n);
    const grid = ticks.map((n) => `<text class="antick" x="${left - 8}" y="${y(n) + 4}">${n}</text>` +
      `<line class="angrid" x1="${left}" x2="${W - 10}" y1="${y(n)}" y2="${y(n)}"/>`).join("");
    const bars = weeks.map((w, i) => {
      const x = left + gap * i + gap * .18, bw = gap * .64;
      // With more than one season, each season's first week shows the year.
      const first = i === 0 || weeks[i - 1].year !== w.year;
      const name = first && weeks[weeks.length - 1].year !== weeks[0].year ? String(w.year) : weeks.length > 18 ? `${w.week}` : `W${w.week}`;
      return `<rect class="${w.pf > w.pa ? "anwin" : w.pf < w.pa ? "anloss" : "anbar"}" x="${x}" y="${y(w.pf)}" width="${bw}" height="${bottom - y(w.pf)}" rx="2">` +
        `<title>${w.year} Week ${w.week}: ${w.pf.toFixed(2)} to ${w.pa.toFixed(2)}</title></rect>` +
        `<text class="anbarname" x="${x + bw / 2}" y="${bottom + 20}">${name}</text>`;
    }).join("");
    const line = weeks.map((w, i) => `${i ? "L" : "M"}${left + gap * i + gap / 2} ${y(w.league)}`).join(" ");
    return `<svg class="anchart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Weekly scores">${grid}${bars}<path class="anavg" d="${line}"/></svg>` +
      `<p class="anlegend"><i class="answatch win"></i>Win<i class="answatch loss"></i>Loss<i class="answatch cap"></i>League Average</p>`;
  }

  // Runs of wins or losses, oldest first: the longest of each and the one going now.
  function streaks(weeks) {
    let best = { n: 0 }, worst = { n: 0 }, run = null;
    for (const w of weeks) {
      const kind = w.pf > w.pa ? "W" : w.pf < w.pa ? "L" : "T";
      if (!run || run.kind !== kind) run = { kind, n: 0, from: w };
      run.n++;
      run.to = w;
      if (kind === "W" && run.n > best.n) best = { ...run };
      if (kind === "L" && run.n > worst.n) worst = { ...run };
    }
    return { best, worst, now: run };
  }
  const span = (r) => (r.n ? `${r.from.year} W${r.from.week}${r.to !== r.from ? `–${r.to.year !== r.from.year ? `${r.to.year} ` : ""}W${r.to.week}` : ""}` : "");

  function teamPage(team) {
    if (teamYear !== "all" && !played().includes(Number(teamYear))) teamYear = "all";
    const years = teamYear === "all" ? played() : [Number(teamYear)];
    const tag = teamYear === "all" ? "All Time" : String(teamYear);
    const weeks = weeksFor(team, years);
    const line = teamLine(team, years);
    const others = teams().map((t) => ({ t, line: teamLine(t, years), weeks: weeksFor(t, years) }));
    const per = (x) => x.weeks.length || 1;
    const ppg = line.pf / Math.max(1, weeks.length), papg = line.pa / Math.max(1, weeks.length);
    const apW = sum(weeks.map((w) => w.beat)), apL = sum(weeks.map((w) => w.lost));
    const allPlay = apW / Math.max(1, apW + apL);
    const luck = line.w + line.t / 2 - allPlay * (line.w + line.l + line.t);
    const scores = weeks.map((w) => w.pf);
    const options = [["all", "All Time"], ...[...played()].reverse().map((y) => [String(y), `${y} Season`])]
      .map(([v, text]) => `<option value="${v}"${v === String(teamYear) ? " selected" : ""}>${text}</option>`).join("");

    const head = `<header class="anteamhead">${icon("bars")}<div><h2 class="nohelm">Team Analytics</h2>` +
      `<p class="nohelm">In-depth numbers on ${h.esc(team.name)}: scoring, luck, matchups, money and roster.</p></div>` +
      `<select class="anyear" id="an-team-year" aria-label="Season">${options}</select></header>`;

    const rank = (score, higher) => nth(placeOf(team, (t) => score(others.find((o) => o.t === t)), higher));
    const tiles = `<div class="antiles six">` +
      tile("trophy", "Record", record(line), `${(line.pct * 100).toFixed(1)}% · ${rank((o) => o.line.pct + o.line.pf / 1e6)} in league`) +
      tile("flame", "Points / Game", one(ppg), `${rank((o) => o.line.pf / per(o))} in league`) +
      tile("shield", "Against / Game", one(papg), `${rank((o) => o.line.pa / per(o), false)} fewest`) +
      tile("target", "All-Play", `${apW}-${apL}`, `${(allPlay * 100).toFixed(1)}% · ${rank((o) => sum(o.weeks.map((w) => w.beat)) / Math.max(1, sum(o.weeks.map((w) => w.beat + w.lost))))}`) +
      tile("pie", "Luck", `${luck >= 0 ? "+" : "−"}${Math.abs(luck).toFixed(1)}`, luck >= 0 ? "Wins above all-play" : "Wins below all-play") +
      tile("coins", "Payroll", cash(line.spend), `${rank((o) => o.line.spend)} highest · ${line.spend ? (line.pf / line.spend).toFixed(2) : "–"} pts per $1`) + "</div>";

    // Scoring
    const highs = weeks.filter((w) => w.place === 1).length, lows = weeks.filter((w) => w.place === w.size).length;
    const aboveAvg = weeks.filter((w) => w.pf > w.league).length;
    const stat = (name, value) => `<div><dt>${name}</dt><dd>${value}</dd></div>`;
    const scoring = panel("flame", `Scoring Profile (${tag})`, `<dl class="anstats">` +
      stat("Average", one(mean(scores))) + stat("Median", one(median(scores))) +
      stat("Best Week", scores.length ? one(Math.max(...scores)) : "–") + stat("Worst Week", scores.length ? one(Math.min(...scores)) : "–") +
      stat("Std. Dev.", `±${one(spread(scores))}`) + stat("Above League Avg.", `${aboveAvg} of ${weeks.length}`) +
      stat("150+ Games", scores.filter((n) => n >= 150).length) + stat("Under 100", scores.filter((n) => n < 100).length) +
      stat("Top Score of Week", highs) + stat("Low Score of Week", lows) +
      stat("Avg. Weekly Place", weeks.length ? nth(Math.round(mean(weeks.map((w) => w.place)))) : "–") +
      stat("Avg. Margin", `${ppg >= papg ? "+" : "−"}${one(Math.abs(ppg - papg))}`) + "</dl>");

    // Close games and streaks
    const decided = (test) => {
      const list = weeks.filter(test);
      return `${list.filter((w) => w.pf > w.pa).length}-${list.filter((w) => w.pf < w.pa).length}`;
    };
    const run = streaks(weeks);
    const clutch = panel("target", "Close Games &amp; Streaks", `<dl class="anstats">` +
      stat("Within 5 Pts", decided((w) => Math.abs(w.pf - w.pa) < 5)) + stat("Within 10 Pts", decided((w) => Math.abs(w.pf - w.pa) < 10)) +
      stat("By 30 or More", decided((w) => Math.abs(w.pf - w.pa) >= 30)) + stat("By 50 or More", decided((w) => Math.abs(w.pf - w.pa) >= 50)) +
      stat("Scoring 120+", decided((w) => w.pf >= 120)) + stat("Scoring Under 110", decided((w) => w.pf < 110)) +
      stat("Longest Win Streak", run.best.n ? `${run.best.n} <small>${span(run.best)}</small>` : "0") +
      stat("Longest Losing Streak", run.worst.n ? `${run.worst.n} <small>${span(run.worst)}</small>` : "0") +
      stat("Current Streak", run.now ? `${run.now.kind}${run.now.n}` : "–") +
      stat("Points Left Behind", `${one(sum(weeks.filter((w) => w.pf < w.pa).map((w) => w.pa - w.pf)))} <small>in losses</small>`) + "</dl>");

    // Head to head
    // Every meeting counts here, playoff games too (not the consolation games); the rest of the page is the regular season.
    const playoffs = years.flatMap((y) => (team.seasons[y] || []).filter((g) => g.pf !== null && g.round && g.round !== "Consolation"));
    const versus = {};
    [...weeks, ...playoffs].forEach((w) => {
      const v = (versus[w.opponent] ||= { w: 0, l: 0, t: 0, pf: 0, pa: 0, n: 0 });
      v.n++; v.pf += w.pf; v.pa += w.pa;
      if (w.pf > w.pa) v.w++; else if (w.pf < w.pa) v.l++; else v.t++;
    });
    const h2hRows = Object.entries(versus).sort((a, b) => (b[1].w - b[1].l) - (a[1].w - a[1].l) || b[1].pf - a[1].pf)
      .map(([id, v]) => `<tr><td class="anteam">${h.link(id)}</td><td class="num">${record(v)}</td><td class="num">${one(v.pf / v.n)}</td>` +
        `<td class="num">${one(v.pa / v.n)}</td><td class="num"><span class="${v.pf >= v.pa ? "anup" : "andown"}">${v.pf >= v.pa ? "+" : "−"}${one(Math.abs(v.pf - v.pa) / v.n)}</span></td></tr>`);
    const h2h = panel("swap", `Head to Head (${tag})`, h2hRows.length ? table([["Opponent"], ["Record", 1], ["Pts For", 1], ["Pts Against", 1], ["Margin", 1]], h2hRows) : empty("No games yet."));

    // Season by season
    const seasonRows = [...played()].reverse().map((y) => {
      const r = teamLine(team, [y]);
      const wk = weeksFor(team, [y]);
      const pfRank = placeOf(team, (t) => teamLine(t, [y]).pf);
      return `<tr><td><strong>${y}</strong></td><td class="num">${record(r)}</td><td class="num">${r.pf.toFixed(1)} <small>${nth(pfRank)}</small></td>` +
        `<td class="num">${r.pa.toFixed(1)}</td><td class="num">${wk.length ? one(r.pf / wk.length) : "–"}</td>` +
        `<td class="num">${cash(r.spend)}</td><td class="num">${r.spend ? (r.pf / r.spend).toFixed(2) : "–"}</td><td class="num">${tracked(y) ? r.trades : "–"}</td></tr>`;
    });
    const seasons = panel("calendar", "Season by Season", table([["Season"], ["Record", 1], ["Points For", 1], ["Against", 1], ["Per Game", 1],
      ["Payroll", 1], ["Pts per $1", 1], ["Trades", 1]], seasonRows));

    // Roster: this season's ESPN points by position, against the league's average team.
    const espnTeams = window.ESPN?.teams || {};
    const posPoints = (id, pos) => sum((espnTeams[id]?.players || []).filter((p) => p.pos === pos).map((p) => p.total || 0));
    const posRows = POSITIONS.map((pos) => {
      const mine = posPoints(team.id, pos), avg = mean(teams().map((t) => posPoints(t.id, pos)));
      const place = placeOf(team, (t) => posPoints(t.id, pos));
      return `<tr><td><strong>${pos}</strong></td><td class="num">${one(mine)}</td><td class="num">${one(avg)}</td>` +
        `<td class="num"><span class="${mine >= avg ? "anup" : "andown"}">${mine >= avg ? "+" : "−"}${one(Math.abs(mine - avg))}</span></td><td class="num">${nth(place)}</td></tr>`;
    });
    const posPanel = panel("pie", `Points by Position (${window.ESPN?.season || h.league.season})`, Object.keys(espnTeams).length
      ? table([["Pos"], ["Points", 1], ["League Avg.", 1], ["Vs. Avg.", 1], ["Rank", 1]], posRows) + empty("Season points of every player on the roster now, bench included.")
      : empty("No ESPN points yet."));

    // Money: contracts by position and by the year they run out.
    const now = h.league.season;
    const contracts = team.players.filter((p) => p.through >= now && p.salary > 0);
    const byPos = POSITIONS.map((pos) => [pos, sum(contracts.filter((p) => p.pos === pos).map((p) => p.salary))]);
    const moneyPanel = panel("coins", `${now} Money by Position`, hbars(byPos.map(([pos, n]) => [pos, n, cash(n)])) +
      `<p class="annote">League average payroll: ${cash(mean(teams().map((t) => payroll(t, now))))}.</p>`);
    const future = [];
    for (let y = now; y <= Math.max(now, ...contracts.map((p) => p.through)); y++) future.push([String(y), payroll(team, y), y > now]);
    const futurePanel = panel("trend", "Committed by Season", barChart(future, h.league.cap) +
      `<p class="anlegend"><i class="answatch"></i>This Season<i class="answatch faded"></i>Future<i class="answatch cap"></i>Salary Cap</p>`);

    // Players: value for money this season.
    const espnPlayers = new Map((espnTeams[team.id]?.players || []).map((p) => [p.sleeper || p.name, p]));
    const priced = contracts.map((p) => ({ ...p, points: (espnPlayers.get(p.sleeper) || espnPlayers.get(p.name))?.total ?? null }));
    const playerRow = (p) => `<tr><td class="nohelm"><strong>${h.esc(p.name)}</strong> <small>${p.pos}</small></td><td class="num">${cash(p.salary)}</td>` +
      `<td class="num">${p.through}</td><td class="num">${p.points === null ? "–" : p.points.toFixed(1)}</td>` +
      `<td class="num">${p.points === null ? "–" : (p.points / p.salary).toFixed(2)}</td></tr>`;
    const heads = [["Player"], ["Salary", 1], ["Thru", 1], ["Points", 1], ["Pts per $1", 1]];
    const paid = panel("coins", "Biggest Contracts", table(heads, [...priced].sort((a, b) => b.salary - a.salary).slice(0, 8).map(playerRow)));
    const value = panel("flame", "Best Value", table(heads, priced.filter((p) => p.points !== null && p.points >= 30)
      .sort((a, b) => b.points / b.salary - a.points / a.salary).slice(0, 8).map(playerRow)));

    // Trades with each team.
    const mineTrades = trades().filter((e) => e.sides.some((s) => s.team === team.id) && years.includes(seasonOf(e.at)));
    const partners = {};
    mineTrades.forEach((e) => e.sides.filter((s) => s.team !== team.id).forEach((s) => (partners[s.team] = (partners[s.team] || 0) + 1)));
    const gotPlayers = sum(mineTrades.map((e) => e.sides.find((s) => s.team === team.id)?.got.length || 0));
    const tradePanel = panel("swap", `Trades (${tag})`, mineTrades.length
      ? `<p class="annote">${mineTrades.length} trade${mineTrades.length === 1 ? "" : "s"}, ${gotPlayers} player${gotPlayers === 1 ? "" : "s"} brought in. ` +
        `League average: ${one(mean(teams().map((t) => tradeCount(t.id, trades().filter((e) => years.includes(seasonOf(e.at)))))))} trades.</p>` +
        hbars(Object.entries(partners).sort((a, b) => b[1] - a[1]).map(([id, n]) => [`<span class="anteam">${h.link(id)}</span>`, n, `${n}`]))
      : empty(years.some(tracked) ? "No trades." : "Trades are tracked from 2026."));

    const chart = panel("bars", `Week by Week (${tag})`, weekChart(weeks), " wide");
    return `<div class="an anteampage">${head}${tiles}${chart}<div class="anrow an2">${scoring}${clutch}</div>` +
      `<div class="anrow an2">${h2h}${seasons}</div><div class="anrow an3">${posPanel}${moneyPanel}${futurePanel}</div>` +
      `<div class="anrow an3">${paid}${value}${tradePanel}</div></div>`;
  }

  /* ---------- page ---------- */

  // Takes everything about money out of a page: its panels, figures, table columns and sentences.
  // The same for the cap alone, in an added league that has salaries and no cap.
  function withoutCap(html) {
    const box = document.createElement("template");
    box.innerHTML = html;
    const all = (what) => [...box.content.querySelectorAll(what)];
    for (const x of all(".anpanel, .antile")) if (/\bcap room|league cap/i.test(x.querySelector("h2, .antiletop")?.textContent || "")) x.remove();
    for (const x of all(".antiles")) x.dataset.fit = "";
    for (const x of all(".antile small")) if (/\bcap$/.test(x.textContent)) x.textContent = "All teams together";
    for (const x of all(".ancap, .answatch.cap")) { if (x.nextSibling?.nodeType === 3) x.nextSibling.remove(); x.remove(); }
    for (const x of all(".annote")) if (/\bcap\b/i.test(x.textContent)) x.remove();
    for (const x of all(".aninsights p")) x.textContent = x.textContent.replace(/ \([\d.]+% of cap\)/, "");
    for (const x of all("h2 span")) x.textContent = x.textContent.replace("Salary Cap by Season", "Salaries by Season");
    for (const t of all(".antable")) {
      const out = [...t.querySelectorAll("thead th")].map((th, i) => (/ Room$|^Vs\. Cap$/.test(th.textContent) ? i : -1)).filter((i) => i >= 0).reverse();
      for (const row of t.rows) for (const i of out) row.cells[i]?.remove();
    }
    for (const td of all("td.andown")) if (/^\$/.test(td.textContent)) td.classList.remove("andown");
    for (const row of all(".an3")) if (row.children.length === 2) row.classList.replace("an3", "an2");
    return box.innerHTML;
  }
  function withoutMoney(html) {
    if (!NO_MONEY) return window.GUEST && !window.GUEST.money.limit ? withoutCap(html) : html;
    const box = document.createElement("template");
    box.innerHTML = html;
    const about = (el) => /\$|\b(cap|spend|spending|salary|payroll|contracts?|money|wins? cheap|cheapest|value|paid|roi)\b/i.test(el?.textContent || "");
    const all = (what) => [...box.content.querySelectorAll(what)];
    for (const x of all(".anpanel")) if (about(x.querySelector("h2")) && !/Trade/.test(x.querySelector("h2").textContent)) x.remove();
    for (const x of all(".anpanel")) if ([...x.querySelectorAll("svg text")].some((t) => /^\$/.test(t.textContent))) x.remove();
    for (const x of all(".anpanel li")) if (/^Contract cost/.test(x.textContent.trim())) x.remove();
    for (const x of all(".antiles")) x.dataset.fit = "";
    for (const x of all(".antile")) if (about(x.querySelector(".antiletop"))) x.remove();
    for (const x of all(".aninsights li, .annote, .anlegend, [data-an=leaders][data-key=spend]")) if (about(x)) x.remove();
    for (const x of all(".antimeline p")) if (/\$/.test(x.textContent)) x.textContent = x.textContent.split(" · ").filter((t) => !/\$/.test(t)).join(" · ");
    for (const t of all(".antable")) {
      const out = [...t.querySelectorAll("thead th")].map((th, i) => (/\$|spend|salary|payroll|cap|roi/i.test(th.textContent) ? i : -1)).filter((i) => i >= 0).reverse();
      for (const row of t.rows) for (const i of out) row.cells[i]?.remove();
    }
    for (const row of all(".anrow")) {
      const left = row.children.length;
      if (!left) row.remove(); else if (left < 3) { row.classList.remove("an3", "anlow"); row.classList.toggle("an2", left === 2); }
    }
    return box.innerHTML;
  }

  function render(wanted) {
    const asked = OLD[wanted] || wanted || "";
    const tab = TABS.some(([key]) => key === asked) ? asked : "";
    if (year !== "all" && !played().includes(Number(year))) year = "all";
    const body = { "": overview, financials, teams: teamAnalysis, trends, players: playerAnalytics, draft: draftAnalytics, advanced, tradeHindsight }[tab]();
    return `<div class="an">${header()}${tabs(tab)}${withoutMoney(body)}</div>`;
  }

  function attach(helpers) {
    h = helpers;
    document.addEventListener("change", (e) => {
      if (e.target.id === "an-year") year = e.target.value;
      else if (e.target.id === "an-team-year") teamYear = e.target.value;
      else return;
      h.redraw();
    });
    document.addEventListener("click", (e) => {
      const button = e.target.closest("[data-an]");
      if (!button || !button.closest(".an")) return;
      if (button.dataset.an === "full") fullTable = !fullTable;
      else if (button.dataset.an === "tradelog") tradeLog = !tradeLog;
      else if (button.dataset.an === "leaders") leaders = button.dataset.key;
      h.redraw();
    });
  }

  window.ANALYTICS = { attach, render, team: (team) => withoutMoney(teamPage(team)) };
})();
