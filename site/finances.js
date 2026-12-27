/* A team's Finances tab, laid out like the owner's picture: four figures for the chosen season, then the salary
   schedule, cap by season, draft picks and cuts on the left, and spending, expiring contracts, the BUK Token,
   free agent money and trades down the right. */
(function () {
  "use strict";

  let h; // helpers handed over by app.js
  const M = window.GUEST?.money || null; // an added league's own choices (site/leagues/money.js); MPFFL never has them
  const part = (key) => !M || M[key];
  const CAP = !M || M.limit;
  let viewing = { team: "", year: 0 }; // the season picked for the figures at the top and the spending chart

  const FIRST_ENFORCED_SEASON = 2027; // teams must be under the cap before this auction and later ones
  const FIRST_FAB_SEASON = 2027; // free agent budgets start when the league moves to CBS
  const POSITIONS = ["QB", "RB", "WR", "TE", "K"];

  const total = (list) => list.reduce((sum, n) => sum + n, 0);
  const empty = '<td class="num none">—</td>';
  // A card with the dark green heading; "kind" picks its icon.
  const panel = (kind, title, body) => `<section class="card money fin-${kind}"><h2>${title}</h2>${body}</section>`;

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
      const change = traded ? `<small>${traded > 0 ? "+" : "-"}${h.money(Math.abs(traded))} ${M ? "added" : "traded"}</small>` : "";
      return `<tr><td><b>${year}</b></td>${CAP ? `<td class="num">${h.amount(y.cap)}${change}</td>` : ""}<td class="num extra">${h.amount(y.contracts)}</td>` +
        `<td class="num extra">${h.amount(y.cuts)}</td><td class="num"><b>${h.amount(y.committed)}</b>${y.holding ? `<small>incl. ${h.money(y.holding)} held over</small>` : ""}</td>` +
        (!CAP ? "" : `<td class="num ${y.room < 0 ? "short" : "spare"}">${y.room < 0 ? `${h.amount(-y.room)}<small>over</small>` : h.amount(y.room)}</td>`) +
        `<td class="num extra">${y.players}</td></tr>`;
    });
    const next = byYear(team, h.league.season + 1);
    const warning = CAP && next.room < 0 && (M || next.year >= FIRST_ENFORCED_SEASON)
      ? `<p class="notice bad clear">${h.esc(team.name)} must clear ${h.money(-next.room)} before the ${next.year} ${M ? "season" : "auction"}.</p>` : "";
    return panel("cap", CAP ? "Cap by Season" : "Money by Season", warning +
      h.table([["Season"], ...(CAP ? [["Cap", 1]] : []), ["Contracts", 1, 1], ["Cut charges", 1, 1], ["Committed", 1], ...(CAP ? [["Room", 1]] : []), ["Players", 1, 1]], rows) +
      (M ? `<p class="note">Counts contracts${M.cuts ? " and players cut before theirs ended" : ""}.</p>` : `<p class="note">Counts contracts, cut charges, declared holdovers, BUK Token players and players signed at the ${h.league.season + 1} auction. ` +
      `Earlier one-year auction players and free agent pickups are not in the sheet. ` +
      `The cap is enforced starting with the ${FIRST_ENFORCED_SEASON} auction.</p>`));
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
      return row(p.pos, p.name, years.map((y) => (paid(y) ? p.pay?.[y] ?? p.salary : kept && y === next ? kept.price : 0)), (kept ? tag(kept) : "") + (p.ir ? ' <span class="tag">IR</span>' : "") + (p.tag ? ` <span class="tag">${h.esc(p.tag)}</span>` : ""));
    });
    // Each contract from the auction has its own line.
    players.push(...signed.map((s) => row(s.pos, s.name, years.map((y) => (y >= next && s.through >= y ? s.salary : 0)),
      ` <span class="tag">${next} auction</span>`)));
    // Rookies, BUK Token players, and holdovers traded from another team.
    players.push(...[...held.values()].map((k) => row(k.pos, k.name, years.map((y) => (y === next ? k.price : 0)), tag(k))));
    const cuts = team.dead.map((d) => row(d.pos, d.player, years.map((y) => d.charges[y] || 0), ` <span class="tag">${d.how === "drop" ? "Dropped" : "Cut"}</span>`));
    const rows = [...players, ...cuts];
    if (!rows.length) return panel("salary", "Salary Schedule", '<p class="sub">No salaries on the books.</p>');
    const totals = `<tr class="totals"><td></td><td>Total</td>${cells(years.map((y) => byYear(team, y).committed))}</tr>`;
    return panel("salary", "Salary Schedule",
      h.table([["Pos"], ["Player"], ...years.map((y) => [y, 1]), ["Total", 1]], [...rows, totals]));
  }

  // A season's money by position, as a ring with its key. The parts add up to what is committed that season.
  function byPosition(team, season) {
    const { players, signed, held } = h.onBooks(team, season);
    const paid = [...players, ...signed].map((p) => [p.pos, p.salary]).concat(held.map((k) => [k.pos, k.price]));
    const spent = POSITIONS.map((pos) => [pos, total(paid.filter(([at]) => at === pos).map(([, n]) => n))]);
    const cuts = byYear(team, season).cuts;
    const others = total(paid.filter(([at]) => !POSITIONS.includes(at)).map(([, n]) => n)); // a defense, say
    if (others) spent.push(["Other", others]);
    if (cuts) spent.push(["Cuts", cuts]);
    const all = total(spent.map(([, n]) => n));
    let so = 0;
    const slices = spent.filter(([, n]) => n).map(([pos, n]) => {
      const from = (so / all) * 100;
      so += n;
      return `var(--ring-${pos}, #6f9a9a) ${from}% ${(so / all) * 100}%`;
    });
    const key = spent.map(([pos, n]) => `<li><i style="background:var(--ring-${pos}, #6f9a9a)" aria-hidden="true"></i><span>${pos}</span>` +
      `<b>${h.amount(n)}</b><small>${all ? Math.round((n / all) * 100) : 0}%</small></li>`).join("");
    const ring = slices.length ? `conic-gradient(${slices.join(", ")})` : "var(--beige)";
    return panel("spend", `${season} Spending`, `<div class="spendring"><div class="ring" style="background:${ring}">` +
      `<p><b>${h.amount(all)}</b>Committed</p></div><ul>${key}</ul></div>`);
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
    if (M) { // the choice isn't made here in an added league, so this says only what keeping each one would cost
      const list = ending.map((p) => `<tr><td class="player">${h.playerName(p.name, `<small>${h.esc(p.pos)} · ${h.money(p.salary)}</small>`)}</td>` +
        `${M.holdovers ? `<td class="num"><b>${h.money(window.AUCTION_ENGINE.holdoverPrice(p.pos, p.salary))}</b></td>` : ""}</tr>`);
      const notes = [M.holdovers && "A holdover keeps the player next season for the price shown. The commissioner puts in the new contract.",
        M.toppers && `Anyone who goes to auction has a topper: ${h.esc(team.name)} can take the player for $1 more than the winning bid.`].filter(Boolean);
      return panel("expiring", `Expiring after ${season}`, list.length ? h.table([["Player"], ...(M.holdovers ? [["Holdover price", 1]] : [])], list) + (notes.length ? `<p class="note">${notes.join(" ")}</p>` : "")
        : `<p class="sub">No contracts end after ${season}.</p>`);
    }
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
    return panel("expiring", `Expiring after ${season}`, acting + problem + body);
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
    return panel("rookies", `${h.league.season + 1} Rookies Drafted`, h.table([["Player"], ["Choice", 1]], rows) +
      `<p class="note">Rookies get no topper.${own ? "" : ` Only ${h.esc(team.name)} can choose these.`}</p>`);
  }

  // The team's BUK Token: the 1-year players it could be used on, what each would cost, and the choice.
  function buk(team) {
    const A = window.AUCTION_ENGINE;
    const season = h.league.season;
    const next = season + 1;
    const own = !M && h.canManage(team.id);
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
    const only = M || own || !tokens.held ? "" : ` Only ${h.esc(team.name)} can use it.`;
    const closed = own && tokens.held && !h.auction.ready()
      ? `<p class="note">${window.MPFFL_ONLINE ? "Loading your saved choices… If this stays, reload the page." : 'To make a choice, open the site with "Start MPFFL".'}</p>` : "";
    const body = rows.length ? h.table([["1-year player"], ["Holdover price", 1]], rows)
      : '<p class="sub">No players on 1-year deals on the ESPN roster.</p>';
    return panel("buk", "BUK Token", `<p class="note">${status}${only}</p>${body}${closed}` +
      (M ? '<p class="note">This keeps a player on a 1-year deal for next season at the price shown. The commissioner puts in the new contract.</p>' : `<p class="note">A token is used one of two ways, before the auction. <b>Hold over:</b> keep him for the salary plus $25 for a QB or $20 ` +
      `for others, never under the holdover minimum; to make it a 3-year deal at that salary, tick 3-year in the auction Results. ` +
      `<b>Topper:</b> he goes to the auction, and after the bidding ${h.esc(team.name)} can take him for $1 more than the winning bid.</p>`));
  }

  function freeAgentMoney(team) {
    if (M) return panel("fab", h.esc(M.names.fab), `<p class="big">${M.fabAmount ? h.money(M.fabAmount) : "Not set yet"}</p><p class="note">What each team gets for picking up players in a season.</p>`);
    const traded = h.moves().filter((m) => m.type === "trade").reduce((sum, m) => {
      const mine = m.sides.findIndex((s) => s.team === team.id);
      return mine < 0 ? sum : sum + (m.sides[1 - mine].fab || 0) - (m.sides[mine].fab || 0);
    }, 0);
    const change = traded ? `<p>Traded since the sheet download: <b>${traded > 0 ? "+" : "-"}${h.money(Math.abs(traded))}</b></p>` : "";
    const started = h.league.season >= FIRST_FAB_SEASON;
    const status = started ? "Not recorded yet" : `Starts in ${FIRST_FAB_SEASON}`;
    const unused = started ? "" : ` Not used in ${h.league.season}.`;
    return panel("fab", "Free Agent Money (FAB)", `<p class="big">${status}</p>` +
      `${change}<p class="note">Auction money left unspent becomes the season's free agent budget.${unused}</p>`);
  }

  function moves(team) {
    const mine = h.moves().filter((m) => (m.type === "trade" ? m.sides.some((s) => s.team === team.id) : m.team === team.id));
    const items = [...mine].reverse().map((m) =>
      `<li><span class="tag">${h.esc(m.date)}</span>${h.describe(m).map((line) => `<div>${h.esc(line)}</div>`).join("")}</li>`).join("");
    return panel("moves", "Trades and Cuts",
      items ? `<ul class="history">${items}</ul>` : M ? '<p class="sub">See the <a href="#transactions">Transactions page</a>.</p>' : '<p class="sub">None recorded since the sheet was downloaded.</p>');
  }

  // The title, the season menu and the four figures for that season.
  function top(team, years, year) {
    const y = byYear(team, year);
    const over = y.room < 0;
    const options = years.map((n) => `<option value="${n}"${n === year ? " selected" : ""}>${n} Season</option>`).join("");
    const tile = (kind, value, label) => `<li class="t-${kind}"><b>${value}</b><span>${label}</span></li>`;
    return `<div class="finhead"><div><h2>Finances</h2><p>Manage ${team.id === h.signedIn() ? "your" : "this team’s"} salary, cap, and future contract commitments.</p></div>` +
      `<select class="yearpick" id="fin-year" aria-label="Season for the figures and spending chart">${options}</select></div>` +
      `<ul class="fintiles">${tile("committed", h.amount(y.committed), `Committed (${year})`)}${CAP ? tile("cap", h.amount(y.cap), "Salary Cap") : ""}` +
      (!CAP ? "" : tile(over ? "over" : "room", h.amount(Math.abs(y.room)), over ? "Over the Cap" : "Cap Room")) +
      tile("players", y.players, year === h.league.season ? "Rostered Players" : "Players Signed") + "</ul>";
  }

  window.FINANCES = {
    attach(helpers) { h = helpers; },
    pick(year) { viewing.year = year; },
    render(team) {
      const years = seasonsFor(team);
      if (viewing.team !== team.id || !years.includes(viewing.year)) viewing = { team: team.id, year: h.league.season };
      return `<div class="finpage">${top(team, years, viewing.year)}` +
        `<div class="teamcolumns finances"><div class="roster">${schedule(team, years)}${capTable(team, years)}${h.pickCard(team)}</div>` +
        `<div class="side-cards">${byPosition(team, viewing.year)}${part("terms") ? expiring(team) : ""}${part("tokens") ? buk(team) : ""}${drafted(team)}${part("fab") ? freeAgentMoney(team) : ""}${moves(team)}</div></div></div>`;
    },
  };
})();
