/* The auction's rules and money. Everything here works on plain data and never touches the page,
   so the same rules can later run an auction where every owner bids from their own device.

   world = { state, season, capFor, committed }  (league data with recorded moves; season = the one being auctioned for)
   a     = the saved auction                                                                             */
(function () {
  "use strict";

  const MIN_BID = 1;
  const TOPPER_EXTRA = 1; // a topper wins the player for this much over the winning bid
  // Holdover prices (see the Rules page).
  const OWN = window.GUEST?.money; // an added league sets its own numbers
  const HOLDOVER_MINIMUM = OWN?.minimums || { QB: 60, RB: 50, WR: 40, TE: 30, K: 15 };
  const HOLDOVER_RAISE = OWN ? OWN.raise : 25;
  const BUK_RAISE = OWN ? OWN.tokenRaise : 20; // a BUK Token adds this to a 1-year salary; quarterbacks add the holdover raise
  const ROOKIE_PICK_ONE = { QB: 60, RB: 50, WR: 40, TE: 30, K: 16 };
  const ROOKIE_STEP = 2;
  const ROOKIE_FLOOR = 10;
  const ROOKIE_PICKS = 32;

  const added = (salary, n, by) => (by === "%" ? Math.round(salary * (1 + n / 100)) : salary + n);
  const set = () => (OWN ? null : window.LEAGUE_MONEY); // MPFFL's own changes on its Branding page (brand.js)
  const floorFor = (pos) => set()?.minimums?.[pos] ?? HOLDOVER_MINIMUM[pos] ?? 0;
  const holdoverPrice = (pos, salary) => Math.max(floorFor(pos), added(salary, set()?.raise ?? HOLDOVER_RAISE, OWN?.raiseBy));
  const bukPrice = (pos, salary) => Math.max(floorFor(pos), added(salary, pos === "QB" && !OWN ? set()?.raise ?? HOLDOVER_RAISE : set()?.tokenRaise ?? BUK_RAISE, OWN?.tokenRaiseBy));
  const rookiePrice = (pos, pick) => Math.max(ROOKIE_FLOOR, ROOKIE_PICK_ONE[pos] - ROOKIE_STEP * (pick - 1));

  const plain = (name) => name.toLowerCase().replace(/[^a-z ]/g, "").split(" ")
    .filter((word) => !["jr", "sr", "ii", "iii", "iv", "v"].includes(word)).join("");
  // Sleeper's number identifies a player even when the sheet spells the name differently.
  const keyOf = (p) => (p.sleeper ? `s${p.sleeper}` : `${plain(p.name)}|${p.pos}`);
  const total = (list, field) => list.reduce((sum, item) => sum + item[field], 0);

  function fresh(world) {
    return {
      season: world.season, settings: { spots: 20, fill: false, buyBackExtra: 0, clock: 30 },
      order: Object.keys(world.state.teams), turn: 0, keepers: {}, opened: [], block: null, sales: [], long: {}, timeouts: {},
    };
  }

  /* Contracts that run into the auctioned season. */
  const contracted = (world, teamId) => world.state.teams[teamId].players.filter((p) => p.through >= world.season)
    .map((p) => (p.pay ? { ...p, salary: p.pay[world.season] } : p));
  /* Players whose contracts end with the season before it. */
  const expiring = (world, teamId) => world.state.teams[teamId].players.filter((p) => p.through === world.season - 1);

  function findContract(world, key, list = contracted) {
    for (const id of Object.keys(world.state.teams)) {
      const player = list(world, id).find((p) => keyOf(p) === key);
      if (player) return { team: id, player };
    }
    return null;
  }

  const saleOf = (a, key) => a.sales.find((s) => s.key === key);
  // A contract still counts unless the auction has moved that player to a new price.
  const kept = (world, a, teamId) => contracted(world, teamId)
    .filter((p) => { const sale = saleOf(a, keyOf(p)); return !sale || sale.how === "stays"; });
  // A declaration stops counting if the player is cut or traded onto a longer deal; rookies have no contract.
  function keeperOf(world, a, key) {
    const keeper = a.keepers[key];
    if (keeper?.rookie) return keeper.choice === "holdover" ? keeper : undefined;
    // A BUK Token is for a player on a 1-year deal, so it lapses if he turns out to have a contract.
    if (keeper?.buk) return findContract(world, key) || findContract(world, key, expiring) ? undefined : keeper;
    return keeper && findContract(world, key, expiring) ? keeper : undefined;
  }
  const holdovers = (world, a, teamId) => Object.keys(a.keepers).map((key) => ({ ...keeperOf(world, a, key), key }))
    .filter((k) => k.choice === "holdover" && k.team === teamId);
  const wins = (a, teamId) => a.sales.filter((s) => s.team === teamId && s.how !== "stays");

  function summary(world, a, teamId) {
    const team = world.state.teams[teamId];
    const cap = world.capFor(world.state, team, world.season);
    const dead = team.dead.reduce((sum, d) => sum + (d.charges[world.season] || 0), 0);
    const contracts = total(kept(world, a, teamId), "salary");
    const held = total(holdovers(world, a, teamId), "price");
    const spent = total(wins(a, teamId), "price");
    const left = cap - dead - contracts - held - spent;
    const players = kept(world, a, teamId).length + holdovers(world, a, teamId).length + wins(a, teamId).length;
    // Optionally keep $1 back for every other empty roster spot.
    const reserve = a.settings.fill ? Math.max(0, a.settings.spots - players - 1) * MIN_BID : 0;
    return { cap, dead, contracts, held, spent, left, players, max: Math.max(0, left - reserve) };
  }

  /* The team that may top the winning bid. Every player coming off a contract has a topper without anyone
     declaring it: his previous team's, unless it was traded ("topper" entry) or he is held over.
     Rookies never have one: only players who were on contract do. */
  function topperOf(world, a, key) {
    if (OWN && !(OWN.on && OWN.toppers)) return "";
    const keeper = keeperOf(world, a, key);
    if (keeper) return keeper.choice === "topper" ? keeper.team : "";
    return findContract(world, key, expiring)?.team || "";
  }

  /* Whether a player can be put up for bids, with a short description either way. */
  function status(world, a, key) {
    const name = (id) => world.state.teams[id].name;
    const sale = saleOf(a, key);
    if (sale) {
      return { open: false, text: sale.how === "stays" ? `Stays with ${name(sale.team)}` : `Won by ${name(sale.team)}` };
    }
    const keeper = keeperOf(world, a, key);
    if (keeper?.buk && keeper.choice === "holdover") return { open: false, text: `Kept by ${name(keeper.team)} with a BUK Token` };
    if (keeper?.choice === "holdover") return { open: false, text: `Held over by ${name(keeper.team)}` };
    const held = findContract(world, key);
    if (held && !a.opened.includes(key)) return { open: false, text: `Under contract with ${name(held.team)}` };
    if (held) return { open: true, text: `Opened by ${name(held.team)} at $${held.player.salary}` };
    const topper = topperOf(world, a, key);
    return { open: true, text: topper ? `${name(topper)} has the topper` : "" };
  }

  const nominator = (a) => a.order[a.turn % a.order.length];

  function nominate(world, a, player) {
    const key = keyOf(player);
    if (a.block) return "Finish the player on the block first.";
    const found = status(world, a, key);
    if (!found.open) return `${player.name}: ${found.text}.`;
    const held = findContract(world, key);
    a.block = {
      key, name: player.name, pos: player.pos, nfl: player.nfl || "", sleeper: player.sleeper || "", bid: 0, team: "",
      opened: held ? { team: held.team, salary: held.player.salary } : null,
      topper: topperOf(world, a, key), pending: null,
    };
    return "";
  }

  // The lowest bid that can be placed now. An opened player needs at least $1 over his salary.
  const floor = (block) => (block.bid ? block.bid + MIN_BID : block.opened ? block.opened.salary + MIN_BID : MIN_BID);

  function checkBid(world, a, teamId, amount) {
    const block = a.block;
    if (!block || block.pending) return "No player is taking bids.";
    const team = world.state.teams[teamId];
    if (block.opened?.team === teamId) return `${team.name} opened this player and answers after the bidding.`;
    if (!Number.isInteger(amount) || amount < floor(block)) return `The next bid is at least $${floor(block)}.`;
    const { max } = summary(world, a, teamId);
    if (amount > max) return `${team.name} can bid up to $${max}.`;
    return "";
  }

  function bid(world, a, teamId, amount) {
    const error = checkBid(world, a, teamId, amount);
    if (!error) Object.assign(a.block, { bid: amount, team: teamId, bids: [...(a.block.bids || []), { team: teamId, amount }] });
    return error;
  }

  function finish(a, team, price, how) {
    const { key, name, pos, nfl, sleeper, opened, topper, bids = [] } = a.block;
    a.sales.push({ key, name, pos, nfl, sleeper, team, price, how, from: opened?.team || topper || "", turn: a.turn, bids });
    a.block = null;
    a.turn += 1;
  }

  /* Bidding is over. Some players then wait for their old team's answer. */
  function hammer(a) {
    const block = a.block;
    if (!block || block.pending) return "No player is taking bids.";
    if (!block.bid) {
      if (!block.opened) return "Nobody has bid. Take him off the block instead.";
      finish(a, block.opened.team, block.opened.salary, "stays");
    } else if (block.opened) {
      block.pending = { type: "buyback", team: block.opened.team, price: block.bid + a.settings.buyBackExtra };
    } else if (block.topper && block.topper !== block.team) {
      block.pending = { type: "topper", team: block.topper, price: block.bid + TOPPER_EXTRA };
    } else finish(a, block.team, block.bid, "bid");
    return "";
  }

  /* Whether the old team can afford to take the player. Winning back an opened player frees his old salary. */
  function checkTake(world, a) {
    const { pending, opened } = a.block;
    const room = summary(world, a, pending.team);
    const most = pending.type === "buyback" ? room.left + opened.salary : room.max;
    return pending.price <= most ? "" : `${world.state.teams[pending.team].name} can pay up to $${Math.max(0, most)}.`;
  }

  function decide(world, a, take) {
    const block = a.block;
    if (!block?.pending) return "Nothing is waiting for an answer.";
    if (!take) finish(a, block.team, block.bid, "bid");
    else {
      const error = checkTake(world, a);
      if (error) return error;
      finish(a, block.pending.team, block.pending.price, block.pending.type);
    }
    return "";
  }

  function undo(a) {
    const sale = a.sales.pop();
    if (!sale) return "There is nothing to undo.";
    delete a.long[sale.key];
    a.turn = sale.turn;
    a.block = null;
    return "";
  }

  window.AUCTION_ENGINE = {
    ROOKIE_PICKS, TOPPER_EXTRA, holdoverPrice, bukPrice, rookiePrice, keyOf, plain, fresh, contracted, expiring, findContract,
    keeperOf, topperOf, kept, holdovers, wins, summary, status, nominator, nominate, floor, checkBid, bid, hammer, checkTake, decide, undo,
  };
})();
