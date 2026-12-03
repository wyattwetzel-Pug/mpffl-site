/* A team's Finances tab: salary schedule, cap by season, expiring contracts, money moves and draft picks. */
(function () {
  "use strict";

  let h; // helpers handed over by app.js

  const FIRST_ENFORCED_SEASON = 2027; // teams must be under the cap before this auction and later ones
  const FIRST_FAB_SEASON = 2027; // free agent budgets start when the league moves to CBS
  const POSITIONS = ["QB", "RB", "WR", "TE", "K"];

  const total = (list) => list.reduce((sum, n) => sum + n, 0);
  const empty = '<td class="num none">—</td>';

  function seasonsFor(team) {
    const season = h.league.season;
    const ends = [season + 1, ...team.players.map((p) => p.through), ...h.onBooks(team, season + 1).signed.map((s) => s.through),
      ...team.dead.flatMap((d) => Object.keys(d.charges).map(Number))];
    const last = Math.max(...ends);
    return Array.from({ length: last - season + 1 }, (_, i) => season + i);
  }

  function byYear(team, year) {
    const { players, signed, held: kept } = h.onBooks(team, year);
    const holding = total(kept.map((k) => k.price));
    const contracts = total([...players, ...signed].map((p) => p.salary));
    const cuts = total(team.dead.map((d) => d.charges[year] || 0));
    const cap = h.capFor(team, year);
    const committed = contracts + cuts + holding;
    return { year, cap, contracts, cuts, holding, committed, room: cap - committed, players: players.length + signed.length + kept.length };
  }

  function capTable(team, years) {
    const rows = years.map((year) => {
      const y = byYear(team, year);
      const traded = y.cap - h.league.cap;
      const change = traded ? `<small>${traded > 0 ? "+" : "-"}${h.money(Math.abs(traded))} traded</small>` : "";
      return `<tr><td><b>${year}</b></td><td class="num">${h.amount(y.cap)}${change}</td><td class="num extra">${h.amount(y.contracts)}</td>` +
        `<td class="num extra">${h.amount(y.cuts)}</td><td class="num"><b>${h.amount(y.committed)}</b>${y.holding ? `<small>incl. ${h.money(y.holding)} held over</small>` : ""}</td>` +
        `<td class="num ${y.room < 0 ? "short" : "spare"}">${y.room < 0 ? `${h.amount(-y.room)}<small>over</small>` : h.amount(y.room)}</td>` +
        `<td class="num extra">${y.players}</td></tr>`;
    });
    const next = byYear(team, h.league.season + 1);
    const warning = next.room < 0 && next.year >= FIRST_ENFORCED_SEASON
      ? `<p class="notice bad">${h.esc(team.name)} must clear ${h.money(-next.room)} before the ${next.year} auction.</p>` : "";
    return `<section class="card money"><h2>Cap by season</h2>${warning}` +
      h.table([["Season"], ["Cap", 1], ["Contracts", 1, 1], ["Cut charges", 1, 1], ["Committed", 1], ["Room", 1], ["Players", 1, 1]], rows) +
      `<p class="note">Counts contracts, cut charges, declared holdovers, BUK Token players and players signed at the ${h.league.season + 1} auction. ` +
      `Earlier one-year auction players and free agent pickups are not in the sheet. ` +
      `The cap is enforced starting with the ${FIRST_ENFORCED_SEASON} auction.</p></section>`;
  }

  function schedule(team, years) {
    const cells = (amounts) => amounts.map((n) => (n ? `<td class="num">${h.amount(n)}</td>` : empty)).join("") +
      `<td class="num sum">${h.amount(total(amounts), true)}</td>`;
    const row = (pos, name, amounts, tag = "") =>
      `<tr><td>${h.position(pos)}</td><td class="player">${h.playerName(name, tag)}</td>${cells(amounts)}</tr>`;
    const next = h.league.season + 1;
    const held = new Map(h.onBooks(team, next).held.map((k) => [k.key, k]));
    const signed = h.onBooks(team, next).signed;
    const gone = h.auction.replaced();
    const tag = (kept) => ` <span class="tag">${kept.buk ? "BUK Token" : "Holdover"}</span>`;
    const players = [...team.players].sort((a, b) => b.salary - a.salary || b.through - a.through).map((p) => {
      const key = window.AUCTION_ENGINE.keyOf(p);
      const kept = p.through < next ? held.get(key) : undefined;
      if (kept) held.delete(key);
      // A contract the auction replaced stops after this season.
      const paid = (y) => p.through >= y && !(y >= next && gone.has(key));
      return row(p.pos, p.name, years.map((y) => (paid(y) ? p.salary : kept && y === next ? kept.price : 0)), kept ? tag(kept) : "");
    });
    // Each contract from the auction has its own line.
    players.push(...signed.map((s) => row(s.pos, s.name, years.map((y) => (y >= next && s.through >= y ? s.salary : 0)),
      ` <span class="tag">${next} auction</span>`)));
    // Rookies, BUK Token players, and holdovers traded from another team.
    players.push(...[...held.values()].map((k) => row(k.pos, k.name, years.map((y) => (y === next ? k.price : 0)), tag(k))));
    const cuts = team.dead.map((d) => row(d.pos, d.player, years.map((y) => d.charges[y] || 0), ` <span class="tag">${d.how === "drop" ? "Dropped" : "Cut"}</span>`));
    const rows = [...players, ...cuts];
    if (!rows.length) return '<section class="card money"><h2>Salary schedule</h2><p class="sub">No salaries on the books.</p></section>';
    const totals = `<tr class="totals"><td></td><td>Total</td>${cells(years.map((y) => byYear(team, y).committed))}</tr>`;
    return '<section class="card money"><h2>Salary schedule</h2>' +
      h.table([["Pos"], ["Player"], ...years.map((y) => [y, 1]), ["Total", 1]], [...rows, totals]) + "</section>";
  }

  function byPosition(team) {
    const season = h.league.season;
    const spent = POSITIONS.map((pos) =>
      [pos, total(team.players.filter((p) => p.pos === pos && p.through >= season).map((p) => p.salary))]);
    spent.push(["Cuts", byYear(team, season).cuts]);
    const all = total(spent.map(([, n]) => n)) || 1;
    const bars = spent.filter(([pos, n]) => n || pos !== "Cuts").map(([pos, n]) =>
      `<li>${pos === "Cuts" ? '<span class="slot">Cuts</span>' : h.position(pos)}` +
      `<span class="bar" aria-hidden="true"><i style="width:${Math.round((n / all) * 100)}%"></i></span>` +
      `<b>${h.amount(n)}</b><small>${Math.round((n / all) * 100)}%</small></li>`).join("");
    return `<section class="card money"><h2>${season} spending</h2><ul class="spend">${bars}</ul></section>`;
  }

  // Each player coming off contract can be held over or sent to the auction, where he has a topper automatically.
  // The choice is the same one shown in the Auction page's setup.
  function choice(team, p) {
    const A = window.AUCTION_ENGINE;
    const key = A.keyOf(p);
    const keeper = h.auction.keeper(key);
    if (keeper && keeper.team !== team.id) {
      return `<span class="tag">${keeper.choice === "holdover" ? "Holdover" : "Topper"} used by ${h.esc(h.teamName(keeper.team))}</span>`;
    }
    const price = A.holdoverPrice(p.pos, p.salary);
    // Other teams can see the choice but not change it.
    if (!h.canManage(team.id)) {
      return `<span class="tag">${keeper?.choice === "holdover" ? `Hold over ${h.money(price)}` : "Goes to auction"}</span>`;
    }
    const chosen = keeper?.choice === "holdover" ? "holdover" : "";
    const choices = [["", "Goes to auction"], ["holdover", `Hold over ${h.money(price)}`]]
      .map(([value, label]) => `<option value="${value}"${value === chosen ? " selected" : ""}>${label}</option>`).join("");
    const off = !h.auction.ready() || h.auction.locked(key) ? " disabled" : "";
    return `<select class="yearpick" id="hold-${h.esc(key)}" data-keep="${h.esc(key)}" data-team="${team.id}" ` +
      `aria-label="Choice for ${h.esc(p.name)}"${off}>${choices}</select>`;
  }

  function expiring(team) {
    const season = h.league.season;
    const next = season + 1;
    const ending = team.players.filter((p) => p.through === season).sort((a, b) => b.salary - a.salary);
    const rows = ending.map((p) => `<tr><td class="player">${h.playerName(p.name, `<small>${h.esc(p.pos)} · ${h.money(p.salary)}</small>`)}</td>` +
      `<td class="num">${choice(team, p)}</td></tr>`);
    const retry = h.auction.unsaved() ? ' <button type="button" class="retry" data-resave>Save again</button>' : "";
    const problem = h.auction.problem() ? `<p class="notice bad" role="alert">${h.esc(h.auction.problem())}${retry}</p>` : "";
    const own = h.canManage(team.id);
    // Said plainly when the Admin switch is what allows the choice.
    const acting = own && team.id !== h.signedIn() ? `<p class="notice">Admin: you are making choices for <b>${h.esc(team.name)}</b>.</p>` : "";
    const visitor = window.MPFFL_ONLINE && !window.ACCOUNT.signedIn() ? ' <a href="#account">Sign in</a> if this is your team.' : "";
    const offline = !own ? `<p class="note"><b>Only ${h.esc(team.name)} can choose these.</b>${visitor}</p>`
      : h.auction.ready() ? "" : `<p class="note">${window.MPFFL_ONLINE ? "Loading your saved choices… If this stays, reload the page."
        : 'To make a choice, open the site with "Start MPFFL".'}</p>`;
    const now = byYear(team, next);
    const tokenUsed = h.holdovers(team.id).some((k) => k.buk); // counted with the holdovers
    const summary = `<p class="after">${next} holdovers${tokenUsed ? " and BUK Token" : ""}: <b>${h.money(now.holding)}</b> · ` +
      `${now.room < 0 ? `<b class="short">${h.money(-now.room)} over the cap</b>` : `<b>${h.money(now.room)}</b> of room`}</p>`;
    const body = rows.length
      ? h.table([["Player"], [`${next} choice`, 1]], rows) + summary + offline +
        `<p class="note">A holdover keeps the player for the price shown. Every player who goes to auction has a topper: after the bidding, ` +
        `${h.esc(team.name)} can take him for $1 more than the winning bid. Choices can be changed ` +
        `${window.MPFFL_ONLINE ? "until the auction starts" : "until he comes up in the auction"}.</p>`
      : `<p class="sub">No contracts end after ${season}, so there is nobody to hold over.</p>${now.holding ? summary : ""}`;
    return `<section class="card money"><h2>Expiring after ${season}</h2>${acting}${problem}${body}</section>`;
  }

  // Rookies this team took in the next rookie draft: hold over at the price for the pick, or send to the auction.
  function drafted(team) {
    const list = h.drafted(team.id);
    if (!list.length) return "";
    const own = h.canManage(team.id);
    const rows = list.map((p) => {
      const keeper = h.auction.keeper(p.key);
      const held = keeper?.rookie && keeper.team === team.id;
      const price = window.AUCTION_ENGINE.rookiePrice(p.pos, p.pick);
      const off = !h.auction.ready() || h.auction.locked(p.key) ? " disabled" : "";
      const choice = own
        ? `<select class="yearpick" id="rookie-${h.esc(p.key)}" data-rookie-keep="${h.esc(p.key)}" data-team="${team.id}" aria-label="Choice for ${h.esc(p.name)}"${off}>` +
          `<option value="">Goes to auction</option><option value="holdover"${held ? " selected" : ""}>Hold over ${h.money(price)}</option></select>`
        : `<span class="tag">${held ? `Hold over ${h.money(price)}` : "Goes to auction"}</span>`;
      return `<tr><td class="player">${h.playerName(p.name, `<small>${h.esc(p.pos)} · pick ${p.pick}</small>`)}</td><td class="num">${choice}</td></tr>`;
    });
    return `<section class="card money"><h2>${h.league.season + 1} rookies drafted</h2>${h.table([["Player"], ["Choice", 1]], rows)}` +
      `<p class="note">Rookies get no topper.${own ? "" : ` Only ${h.esc(team.name)} can choose these.`}</p></section>`;
  }

  // The team's BUK Token: the 1-year players it could be used on, what each would cost, and the choice.
  function buk(team) {
    const A = window.AUCTION_ENGINE;
    const season = h.league.season;
    const next = season + 1;
    const own = h.canManage(team.id);
    const tokens = h.bukTokens(team.id);
    const kept = h.auction.bukUses(team.id);
    const players = h.oneYearPlayers(team.id);
    // A player kept earlier stays listed even if the roster has changed since.
    players.unshift(...kept.filter((k) => !players.some((p) => A.keyOf(p) === k.key)));
    const swaps = tokens.traded ? ` Trades: ${tokens.traded > 0 ? "+" : "−"}${Math.abs(tokens.traded)}.` : "";
    const status = !tokens.done
      ? `Teams that miss the ${season} playoffs get one when the regular season ends.${swaps}`
      : tokens.held ? `<b>${h.esc(team.name)} has ${tokens.held} BUK Token${tokens.held === 1 ? "" : "s"}</b>, ${kept.length} used.`
        : `${h.esc(team.name)} has no BUK Token for ${next}.`;
    const rows = players.map((p) => {
      const key = A.keyOf(p);
      const mine = kept.find((k) => k.key === key);
      const other = !mine && h.auction.keeper(key);
      const price = A.bukPrice(p.pos, p.salary);
      let choice;
      let menu = false; // a menu hides its price until opened, so the price is then written under the name
      if (other) choice = `<span class="tag">Kept by ${h.esc(h.teamName(other.team))}</span>`;
      else if (own && (mine || tokens.held > kept.length)) {
        menu = true;
        const off = !h.auction.ready() || h.auction.locked(key) ? " disabled" : "";
        choice = `<select class="yearpick" id="buk-${h.esc(key)}" data-buk="${h.esc(key)}" data-team="${team.id}" aria-label="BUK Token for ${h.esc(p.name)}"${off}>` +
          `<option value="">Goes to auction</option>` +
          `<option value="holdover"${mine?.choice === "holdover" ? " selected" : ""}>Hold over ${h.money(price)}</option>` +
          `<option value="topper"${mine?.choice === "topper" ? " selected" : ""}>Topper</option></select>`;
      } else {
        choice = !mine ? `<b>${h.money(price)}</b>`
          : `<span class="tag">${mine.choice === "topper" ? "BUK topper" : `BUK holdover ${h.money(price)}`}</span>`;
      }
      return `<tr><td class="player">${h.playerName(p.name, `<small>${h.esc(p.pos)} · ${h.money(p.salary)}${menu ? ` → holdover ${h.money(price)}` : ""}</small>`)}</td><td class="num">${choice}</td></tr>`;
    });
    const only = own || !tokens.held ? "" : ` Only ${h.esc(team.name)} can use it.`;
    const closed = own && tokens.held && !h.auction.ready()
      ? `<p class="note">${window.MPFFL_ONLINE ? "Loading your saved choices… If this stays, reload the page." : 'To make a choice, open the site with "Start MPFFL".'}</p>` : "";
    const body = rows.length ? h.table([["1-year player"], ["Holdover price", 1]], rows)
      : '<p class="sub">No players on 1-year deals on the ESPN roster.</p>';
    return `<section class="card money"><h2>BUK Token</h2><p class="note">${status}${only}</p>${body}${closed}` +
      `<p class="note">A token is used one of two ways, before the auction. <b>Hold over:</b> keep him for the salary plus $25 for a QB or $20 ` +
      `for others, never under the holdover minimum; to make it a 3-year deal at that salary, tick 3-year in the auction Results. ` +
      `<b>Topper:</b> he goes to the auction, and after the bidding ${h.esc(team.name)} can take him for $1 more than the winning bid.</p></section>`;
  }

  function freeAgentMoney(team) {
    const traded = h.moves().filter((m) => m.type === "trade").reduce((sum, m) => {
      const mine = m.sides.findIndex((s) => s.team === team.id);
      return mine < 0 ? sum : sum + (m.sides[1 - mine].fab || 0) - (m.sides[mine].fab || 0);
    }, 0);
    const change = traded ? `<p>Traded since the sheet download: <b>${traded > 0 ? "+" : "-"}${h.money(Math.abs(traded))}</b></p>` : "";
    const started = h.league.season >= FIRST_FAB_SEASON;
    const status = started ? "Not recorded yet" : `Starts in ${FIRST_FAB_SEASON}`;
    const unused = started ? "" : ` Not used in ${h.league.season}.`;
    return `<section class="card money"><h2>Free agent money (FAB)</h2><p class="big">${status}</p>` +
      `${change}<p class="note">Auction money left unspent becomes the season's free agent budget.${unused}</p></section>`;
  }

  function moves(team) {
    const mine = h.moves().filter((m) => (m.type === "trade" ? m.sides.some((s) => s.team === team.id) : m.team === team.id));
    const items = [...mine].reverse().map((m) =>
      `<li><span class="tag">${h.esc(m.date)}</span>${h.describe(m).map((line) => `<div>${h.esc(line)}</div>`).join("")}</li>`).join("");
    return '<section class="card money"><h2>Trades and cuts</h2>' +
      (items ? `<ul class="history">${items}</ul>` : '<p class="sub">None recorded since the sheet was downloaded.</p>') + "</section>";
  }

  window.FINANCES = {
    attach(helpers) { h = helpers; },
    render(team) {
      const years = seasonsFor(team);
      return `<div class="teamcolumns finances"><div class="roster">${schedule(team, years)}${capTable(team, years)}</div>` +
        `<div class="side-cards">${byPosition(team)}${expiring(team)}${buk(team)}${drafted(team)}${freeAgentMoney(team)}${moves(team)}${h.pickCard(team)}</div></div>`;
    },
  };
})();
