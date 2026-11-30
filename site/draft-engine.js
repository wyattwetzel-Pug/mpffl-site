/* The rookie slow draft's rules. Everything here works on plain data and never touches the page,
   so the same rules can later run a draft where every owner picks from their own device.

   world = { state, year }  (league data with recorded moves, and the draft year)
   d     = the saved draft for that year                                                     */
(function () {
  "use strict";

  const ROUNDS = 2;
  const HOURS_PER_PICK = 12; // the same every year
  const HOUR = 3600 * 1000;

  function fresh(world) {
    return {
      order: Object.keys(world.state.teams).map(() => ""), // original team of picks 1 to 16
      started: 0, clockFrom: 0, picks: {}, skipped: [], history: [], target: 0,
    };
  }

  const size = (world) => Object.keys(world.state.teams).length;
  const total = (world) => size(world) * ROUNDS;

  // Every team appears exactly once.
  const ready = (world, d) => new Set(d.order.filter((id) => world.state.teams[id])).size === size(world);

  /* One pick: its round, whose it was originally, and who holds it now. */
  function slot(world, d, number) {
    const n = size(world);
    const round = Math.ceil(number / n);
    const from = d.order[(number - 1) % n] || ""; // every round goes in the same order, as in the NFL
    const pick = (world.state.picks[world.year] || []).find((p) => p.from === from && p.round === round);
    return { number, round, inRound: (number - 1) % n + 1, from, holder: pick ? pick.holder : from };
  }

  const open = (d, number) => !d.picks[number] && !d.skipped.includes(number);

  /* The pick being made now: a skipped one that was chosen, otherwise the next one in line. 0 when none is left. */
  function current(world, d) {
    if (d.target && d.skipped.includes(d.target)) return d.target;
    for (let i = 1; i <= total(world); i++) if (open(d, i)) return i;
    return 0;
  }

  const deadline = (d) => d.clockFrom + HOURS_PER_PICK * HOUR;
  const taken = (d, key) => Object.values(d.picks).some((p) => p.key === key);

  function start(world, d, now) {
    if (!ready(world, d)) return "Give every team one place in the draft order first.";
    Object.assign(d, { started: now, clockFrom: now });
    return "";
  }

  function select(world, d, player, key, now) {
    const number = current(world, d);
    if (!d.started || !number) return "No pick is open.";
    if (taken(d, key)) return `${player.name} has already been drafted.`;
    const wasSkipped = d.skipped.includes(number);
    d.history.push({ type: "pick", number, clockFrom: d.clockFrom, wasSkipped });
    d.picks[number] = {
      key, name: player.name, pos: player.pos, nfl: player.nfl || "", sleeper: player.sleeper || "",
      team: slot(world, d, number).holder, at: now,
    };
    d.skipped = d.skipped.filter((n) => n !== number);
    d.target = 0;
    // Making up a skipped pick leaves the clock of the pick now in line alone.
    if (!wasSkipped) d.clockFrom = now;
    return "";
  }

  /* Pass over the pick in line; it can still be made later. */
  function skip(world, d, now) {
    const number = current(world, d);
    if (!d.started || !number || d.skipped.includes(number)) return "That pick cannot be skipped.";
    d.history.push({ type: "skip", number, clockFrom: d.clockFrom });
    d.skipped.push(number);
    d.clockFrom = now;
    return "";
  }

  function undo(d) {
    const last = d.history.pop();
    if (!last) return "There is nothing to undo.";
    if (last.type === "pick") {
      delete d.picks[last.number];
      if (last.wasSkipped) d.skipped.push(last.number);
    } else d.skipped = d.skipped.filter((n) => n !== last.number);
    d.clockFrom = last.clockFrom;
    d.target = 0;
    return "";
  }

  window.DRAFT_ENGINE = { ROUNDS, fresh, size, total, ready, slot, current, deadline, taken, start, select, skip, undo };
})();
