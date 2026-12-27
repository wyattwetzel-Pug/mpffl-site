/* What every connector uses, and the shape every connector returns. Pages only ever see this shape, so a new league
   site needs one new file here and one line in index.js.

   league = {
     site, id, name, logo, season, url, week,        // week: the one being played (or the last one, once finished)
     finished, regularWeeks, playoffTeams, divisions: [name],
     slots: [[label, count]],                        // the starting lineup
     notes: [text],                                  // rules worth telling people about
     teams: [{ id, name, owner, logo, division, w, l, t, pf, pa, seed, url }],
     games: [{ week, home, away, hs, as, state, kind, projHome, projAway }],
        // away is null for a bye; state: "done" | "live" | "next"; kind: "regular" | "playoff" | "consolation"
     bracket: [{ weeks: [n], matches: [{ sides: [{ team, score }], winner, bye }] }]  // [] until the playoffs are set
   }
   lineups(league, week) = { teamId: [{ id, name, pos, nfl, slot, starter, points, proj, injury, photo }] } */

export class LeagueError extends Error {}

export async function getJson(url, { headers = {}, missing } = {}) {
  let response;
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), 25000);
  try {
    response = await fetch(url, { headers, credentials: "omit", signal: stop.signal });
    if (response.ok) return await response.json();
  } catch {
    throw new LeagueError("The league site did not answer. Check your internet and try again.");
  } finally {
    clearTimeout(timer);
  }
  if (response.status === 404 && missing) throw new LeagueError(missing);
  const error = new LeagueError(`The league site answered with an error (${response.status}). Try again in a minute.`);
  error.status = response.status;
  throw error;
}

// Reuses an answer for "age" milliseconds. Two pages asking at once share one request; a failure is not kept.
const kept = new Map();
export function cached(key, age, make) {
  const entry = kept.get(key);
  if (entry && Date.now() - entry.at < age) return entry.value;
  const value = Promise.resolve().then(make);
  kept.set(key, { at: Date.now(), value });
  value.catch(() => { if (kept.get(key)?.value === value) kept.delete(key); });
  return value;
}

export const MINUTE = 60 * 1000;
export const FOREVER = Infinity;
export const round2 = (n) => Math.round(n * 100) / 100;

// Which NFL season and week it is. Sleeper publishes this for everyone, whichever site a league is on.
export const nflState = () => cached("nfl", 10 * MINUTE, () => getJson("https://api.sleeper.app/v1/state/nfl"));

// Only web addresses are used as pictures; anything else is dropped.
export const picture = (url) => (/^https:\/\//i.test(url || "") ? url : "");
