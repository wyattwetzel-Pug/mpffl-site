/* BUK Tokens (see the Rules page): who holds one, and which players are on 1-year deals at what salary.
   The sheet only lists contracts, so a 1-year salary comes from the auction list. */
(function () {
  "use strict";

  const plain = (name) => name.toLowerCase().replace(/[^a-z ]/g, "").split(" ")
    .filter((word) => !["jr", "sr", "ii", "iii", "iv", "v"].includes(word)).join("");
  const same = (a, b) => Boolean(a.sleeper && b.sleeper && a.sleeper === b.sleeper) || (plain(a.name) === plain(b.name) && a.pos === b.pos);

  /* What a player on a 1-year deal is paid. Anyone bought at the auction keeps that winning bid, even if
     dropped and picked up since. Everyone else counts as a pickup, which is $0, as there were no free agent
     bids. (Both are the commissioner's choices.) */
  const salaryOf = (player, bought) => bought.find((b) => same(b, player))?.bid ?? 0;

  // The players on an ESPN roster who have no contract, dearest first.
  function oneYear(roster, contracts, bought) {
    return roster.filter((p) => ["QB", "RB", "WR", "TE", "K"].includes(p.pos) && !contracts.some((c) => same(c, p)))
      .map((p) => ({ name: p.name, pos: p.pos, nfl: p.nfl || "", sleeper: p.sleeper || "", salary: salaryOf(p, bought) }))
      .sort((a, b) => b.salary - a.salary || a.name.localeCompare(b.name));
  }

  window.BUK = { oneYear };
})();
