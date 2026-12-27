// The order of the teams, worked out the same way for every league site.
const pct = (t) => (t.w + t.t / 2) / Math.max(1, t.w + t.l + t.t);
// The league site's own seeds, where it gives them, have its tie-breakers in them. Otherwise points scored settles a tie.
const better = (a, b) => pct(b) - pct(a) || (a.seed && b.seed ? a.seed - b.seed : b.pf - a.pf);

export const ordered = (teams) => [...teams].sort(better);

// Best first for the playoffs: division leaders, then everyone else by record.
export function seeds(league) {
  if (league.teams.every((t) => t.seed)) return [...league.teams].sort((a, b) => a.seed - b.seed);
  const order = ordered(league.teams);
  const leaders = league.divisions.map((d) => order.find((t) => t.division === d)).filter(Boolean);
  const top = order.filter((t) => leaders.includes(t));
  return [...top, ...order.filter((t) => !top.includes(t))];
}

export function gamesBack(leader, t) {
  return Math.max(0, (leader.w - t.w + t.l - leader.l) / 2);
}

// "W3": how many in a row a team has won or lost.
export function streak(league, id) {
  let kind = "";
  let n = 0;
  const played = league.games.filter((g) => g.state === "done" && g.kind === "regular" && g.away && (g.home === id || g.away === id)).sort((a, b) => b.week - a.week);
  for (const g of played) {
    const [us, them] = g.home === id ? [g.hs, g.as] : [g.as, g.hs];
    const result = us > them ? "W" : us < them ? "L" : "T";
    if (kind && result !== kind) break;
    kind = result;
    n++;
  }
  return n ? kind + n : "—";
}

// Puts each round's games in the order of the games they lead to, so the bracket's lines of play read straight across.
export function aligned(rounds) {
  const out = rounds.map((r) => ({ ...r, matches: [...r.matches] }));
  for (let i = out.length - 2; i >= 0; i--) {
    const next = out[i + 1].matches.flatMap((m) => m.sides.map((s) => s?.team));
    const place = (m) => { const at = next.findIndex((t) => t && m.sides.some((s) => s?.team === t)); return at < 0 ? next.length : at; };
    out[i].matches.sort((a, b) => place(a) - place(b));
  }
  return out;
}

// The bracket as it would be if the season ended today, for a league whose playoffs are not set.
export function projected(league) {
  const n = league.playoffTeams;
  if (n < 2) return [];
  const inside = seeds(league).slice(0, n);
  const count = Math.ceil(Math.log2(n));
  let order = [1];
  while (order.length < 2 ** count) { const size = order.length * 2 + 1; order = order.flatMap((s) => [s, size - s]); }
  const rounds = [];
  for (let i = 0; i < count; i++) {
    const matches = [];
    for (let m = 0; m < 2 ** (count - 1 - i); m++) {
      const pair = i ? [null, null] : [inside[order[m * 2] - 1], inside[order[m * 2 + 1] - 1]];
      const sides = pair.map((t) => (t ? { team: t.id, score: null } : null));
      const bye = !i && sides.filter(Boolean).length === 1;
      matches.push({ sides: bye ? sides.filter(Boolean) : sides, winner: null, bye });
    }
    rounds.push({ weeks: [league.regularWeeks + 1 + i], matches });
  }
  return rounds;
}
