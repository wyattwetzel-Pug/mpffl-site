// League rules for trades and cuts. The sheet data is the starting point and
// recorded moves are applied on top of it, in order.
(function () {
  "use strict";

  const FIRST_ENFORCED_SEASON = 2027; // from then on, a trade may not push a team over next season's cap
  const OTHER_ASSETS = [
    ["toppers", "topper"], ["holdovers", "holdover"], ["practice", "practice squad spot"],
    ["conditional", "conditional cut"], ["unconditional", "unconditional cut"],
    ["buk", "BUK Token"],
  ];
  const CUT_TYPES = {
    regular: "Regular cut", buyout: "Buyout", conditional: "Conditional cut", unconditional: "Unconditional cut",
  };

  const money = (n) => (n < 0 ? "-$" : "$") + Math.abs(n);
  const roundName = (r) => (r === 1 ? "1st" : "2nd");
  const wholeNumber = (n) => Number.isInteger(n) && n >= 0;

  function start(league) {
    const teams = {};
    for (const t of league.teams) {
      teams[t.id] = { ...t, players: t.players.map((p) => ({ ...p })), dead: [], capChange: {} };
    }
    const picks = {};
    for (const [year, list] of Object.entries(league.picks)) picks[year] = list.map((p) => ({ ...p }));
    return { teams, picks, cap: league.cap };
  }

  const clone = (state) => JSON.parse(JSON.stringify(state));

  function committed(team, year) {
    const roster = team.players.filter((p) => p.through >= year).reduce((sum, p) => sum + p.salary, 0);
    return roster + team.dead.reduce((sum, d) => sum + (d.charges[year] || 0), 0);
  }

  const capFor = (state, team, year) => state.cap + (team.capChange[year] || 0);

  /* What a cut leaves on the books, by season. The current season is already paid. */
  function cutCharges(player, how, season) {
    const charges = { [season]: player.salary };
    if (how === "regular") {
      for (let y = season + 1; y <= player.through; y++) charges[y] = player.salary;
    } else if (how === "conditional" && player.through > season) {
      charges[season + 1] = player.salary;
    } else if (how === "buyout") {
      charges[season] += player.salary * Math.max(0, player.through - season);
    }
    return charges;
  }

  function checkCut(state, move) {
    const errors = [];
    const warnings = [];
    const team = state.teams[move.team];
    const player = team && team.players.find((p) => p.name === move.player);
    if (!team) errors.push("Choose a team.");
    else if (!player) errors.push(move.player ? `${move.player} is not on ${team.name}'s contract list.` : "Choose a player.");
    if (!CUT_TYPES[move.how]) errors.push("Choose a type of cut.");
    if (errors.length) return { errors, warnings };

    const future = player.through - move.season;
    const special = move.how === "conditional" || move.how === "unconditional";
    if (special && move.period !== "offseason") {
      errors.push(`A ${CUT_TYPES[move.how].toLowerCase()} can only be used from the end of the season until the auction.`);
    }
    if (move.how !== "regular" && future <= 0) {
      errors.push(`${player.name}'s contract ends after ${move.season}, so there are no later seasons to remove.`);
    }
    if (errors.length) return { errors, warnings };

    if (move.how === "conditional") {
      warnings.push(`Make sure ${team.name} has a conditional cut to use.`);
      if (future === 1) warnings.push("This contract has no season after next season, so a conditional cut saves nothing.");
    }
    if (move.how === "unconditional") {
      warnings.push(`Make sure ${team.name} has an unconditional cut (from missing the playoffs, or from a trade).`);
    }
    if (move.how === "buyout") {
      const cost = player.salary * future;
      const unused = capFor(state, team, move.season) - committed(team, move.season);
      if (cost > unused) {
        warnings.push(`The buyout costs ${money(cost)}, but contracts alone leave ${money(unused)} unused in ${move.season}. ` +
          "Check the money is really available.");
      } else {
        warnings.push(`Check that ${team.name} still has ${money(cost)} unused this season for the buyout.`);
      }
    }
    return { errors, warnings };
  }

  function applyCut(state, move) {
    const team = state.teams[move.team];
    const player = team.players.find((p) => p.name === move.player);
    team.players = team.players.filter((p) => p !== player);
    team.dead.push({
      player: player.name, pos: player.pos, how: move.how, season: move.season,
      charges: cutCharges(player, move.how, move.season),
    });
  }

  function givesSomething(side) {
    return side.players.length || side.picks.length || side.nextCap || side.fab ||
      OTHER_ASSETS.some(([key]) => side[key]);
  }

  function applyTrade(state, move) {
    const [a, b] = move.sides;
    for (const [from, to] of [[a, b], [b, a]]) {
      const giver = state.teams[from.team];
      const taker = state.teams[to.team];
      for (const name of from.players) {
        const player = giver.players.find((p) => p.name === name);
        giver.players = giver.players.filter((p) => p !== player);
        taker.players.push(player);
      }
      for (const pick of from.picks) {
        state.picks[pick.year].find((p) => p.round === pick.round && p.from === pick.from).holder = to.team;
      }
      if (from.nextCap) {
        const year = move.season + 1;
        giver.capChange[year] = (giver.capChange[year] || 0) - from.nextCap;
        taker.capChange[year] = (taker.capChange[year] || 0) + from.nextCap;
      }
    }
  }

  function checkTrade(state, move) {
    const errors = [];
    const warnings = [];
    const [a, b] = move.sides;
    if (!state.teams[a.team] || !state.teams[b.team]) return { errors: ["Choose both teams."], warnings };
    if (a.team === b.team) return { errors: ["Choose two different teams."], warnings };
    if (move.period === "closed") errors.push("The trade deadline has passed. Trading reopens after the season.");
    if (!givesSomething(a) && !givesSomething(b)) errors.push("Choose what is being traded.");

    for (const side of [a, b]) {
      const team = state.teams[side.team];
      for (const name of side.players) {
        if (!team.players.some((p) => p.name === name)) errors.push(`${name} is not on ${team.name}'s contract list.`);
      }
      for (const pick of side.picks) {
        const found = (state.picks[pick.year] || []).find((p) => p.round === pick.round && p.from === pick.from);
        if (!found || found.holder !== side.team) {
          errors.push(`${team.name} does not hold that ${pick.year} ${roundName(pick.round)} round pick.`);
        }
      }
      const amounts = [side.nextCap, side.fab, ...OTHER_ASSETS.map(([key]) => side[key] ?? 0)]; // older trades lack newer items
      if (!amounts.every(wholeNumber)) errors.push("Amounts must be whole numbers, 0 or more.");
    }
    if (errors.length) return { errors, warnings };

    const after = clone(state);
    applyTrade(after, move);
    const next = move.season + 1;
    for (const side of [a, b]) {
      const overBy = (s) => committed(s.teams[side.team], next) - capFor(s, s.teams[side.team], next);
      const now = overBy(after);
      if (now > 0 && now > Math.max(0, overBy(state))) {
        const text = `This puts ${state.teams[side.team].name} ${money(now)} over the ${next} cap in contracts.`;
        if (move.season >= FIRST_ENFORCED_SEASON) errors.push(`${text} The trade is not allowed.`);
        else warnings.push(`${text} They must get under before the ${next} auction.`);
      }
    }
    if ([a, b].some((s) => s.fab || OTHER_ASSETS.some(([key]) => s[key]))) {
      warnings.push("Free agent money, toppers, holdovers, practice squad spots, cuts and BUK Tokens are written in the history, " +
        "but the site does not yet check who owns them.");
    }
    return { errors, warnings };
  }

  function check(state, move) {
    return move.type === "trade" ? checkTrade(state, move) : checkCut(state, move);
  }

  function apply(state, move) {
    if (move.type === "trade") applyTrade(state, move);
    else applyCut(state, move);
  }

  /* One plain sentence per part of a move, for the history list. */
  function describe(league, move) {
    const name = (id) => (league.teams.find((t) => t.id === id) || { name: id }).name;
    if (move.type === "cut") return [`${name(move.team)}: ${CUT_TYPES[move.how]} of ${move.player}`];
    return move.sides.map((side, i) => {
      const parts = [...side.players, ...extras(league, move, side)];
      return `${name(side.team)} sends ${name(move.sides[1 - i].team)}: ${parts.join(", ") || "nothing"}`;
    });
  }

  // Everything one side of a trade sends besides players, in words.
  function extras(league, move, side) {
    const name = (id) => (league.teams.find((t) => t.id === id) || { name: id }).name;
    const parts = side.picks.map((p) =>
      `${p.year} ${roundName(p.round)} round pick${p.from === side.team ? "" : ` (originally ${name(p.from)}'s)`}`);
    if (side.nextCap) parts.push(`${money(side.nextCap)} of ${move.season + 1} cap`);
    if (side.fab) parts.push(`${money(side.fab)} of free agent money`);
    for (const [key, label] of OTHER_ASSETS) {
      if (side[key]) parts.push(`${side[key]} ${label}${side[key] > 1 ? "s" : ""}`);
    }
    return parts;
  }

  /* Apply every recorded move. A move that no longer fits the data is skipped and reported. */
  function build(league, moves) {
    const state = start(league);
    const problems = {};
    for (const move of moves) {
      let errors;
      try {
        errors = check(state, move).errors;
        if (!errors.length) apply(state, move);
      } catch (error) {
        errors = ["This record could not be read."];
      }
      if (errors.length) problems[move.id] = errors;
    }
    return { state, problems };
  }

  window.ENGINE = { build, check, apply, clone, committed, capFor, describe, extras, money, OTHER_ASSETS, CUT_TYPES };
})();
