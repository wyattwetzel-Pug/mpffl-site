// Every league site the site can read. To add one, write its connector (see shared.js) and list it here.
import sleeper from "./sleeper.js";
import espn from "./espn.js";

export const SITES = [sleeper, espn];
export const siteOf = (id) => SITES.find((s) => s.id === id);
export { LeagueError } from "./shared.js";
