/* A league's own requirements for an award, typed or pasted by its admin on the Branding page. read() finds the things in
   the text the site has numbers for, and says line by line what it understood. awards-voting.js picks the nominees by
   the plan it makes. There is no AI here: only the words below are known, so a line about anything else is turned away. */

// What each kind of award can go by: [key, what it is called, the words for it]. The more exact ones come first,
// because words already used by one are not read again for the next.
const PLAYER = [
  ["late", "How he plays in the playoff weeks", /\b(clutch|playoff (weeks?|games?|performances?|points|run|scoring|production)|(in|during) the playoffs|down the stretch|when it (counts|matters)( most)?|end of the (season|year)|late[- ]season|late in the (season|year)|championship (week|game))\b/g],
  ["ppg", "Points a game", /\b((points?|pts|scoring) (a|per|each|every) (game|week)|ppg|per[- ]game( average)?|averag(e|es|ed|ing)( (points|score|scoring))?|consisten(t|cy|tly))\b/g],
  ["games", "How many games he played", /\b((number of |most )?games (he |they )?(played|started|missed)|(plays?|played|playing) (in )?(every|all|the most|most|more) (the |of the )?(games?|weeks?)|miss(ed|es|ing)? (the )?(fewest |any |few |no )?(games|time|weeks)|availab(le|ility)|stay(s|ed|ing)? healthy|healthy|health|durab(le|ility)|injur(y|ies|ed))\b/g],
  ["value", "How far he beat his preseason rank", /\b(adp|draft(ed)? (position|value|spot|slot|rank|round)|where (he|they) (was|were|got) drafted|preseason( rank(ing)?s?)?|(late|low)[- ]round( pick)?|(beat|beats|beating|exceed(s|ed)?|above|over|outperform(s|ed|ing)?|better than) (his |their |the )?(draft( position)?|expectations?|expected|projections?)|overperform(s|ed|ing)?|outperform(s|ed|ing)?|breakout|sleeper pick|draft steal|biggest steal|value)\b/g],
  ["edge", "Points a game above a typical starter at his position", /\b(positional (advantage|edge|value|scarcity)|(edge|advantage) (over|at) [a-z ]*position|(typical|average|replacement)[- ]?(level )?(starter|player)|above replacement|compared (to|with) (other|others|the rest)[a-z ]*|(better|best|more|higher) (than )?(others |everyone |everybody |the rest )?at (his|their|the) position|position(al)? rank(ing)?)\b/g],
  ["wins", "His team's record", /\b((team'?s? )?(wins?|winning|won|record|victor(y|ies))( percentage| rate)?|(best|better|good|great|top|winning) teams?|team success|standings|first place|seed(ing)?)\b/g],
  ["points", "Total points", /\b((total |most |fantasy |overall |season |high(est)? )*(points?|pts)( scored)?|scor(ing|es?|ed|ers?)|production|productive|(best|top|most valuable|most dominant|most outstanding) players?|dominan(t|ce)|dominat(es?|ed|ing)|stats|statistics|numbers|performances?)\b/g],
];
const TEAM = [
  ["improve", "Improvement on last season's win percentage", /\b(improv(e|es|ed|ing|ements?)|turn(ed)? ?around|turnaround|bounc(e|ed) back|comeback|(better|more wins|worse|bad|worst|losing|record|finish(ed)?|jump|up|change)[a-z ]* (last|previous|prior) (season|year)( to this (season|year))?|(last|previous|prior) (season|year)('?s)?( (record|wins))?|jump(ed)?|rebuil(d|t|ding)|rags to riches|worst to first)\b/g],
  ["streak", "Longest winning streak", /\b((win(ning)? )?streaks?|(wins )?in a row|hot streak|straight wins)\b/g],
  ["diff", "Points scored minus points against", /\b((points? |scoring )?differential|point difference|margins? of victory|blow ?outs?|winning margin|dominan(t|ce)|dominat(es?|ed|ing))\b/g],
  ["pa", "Points scored against them", /\b((most |fewest |least |lowest |highest |total )*points? (scored )?(against|allowed)( them)?|(hard(er|est)?|tough(er|est)?|difficult|strength of) (the )?(schedules?|opponents?|competition|matchups?)|schedules?|opponents?|competition|unluck(y|iest)|bad luck|adversity)\b/g],
  ["pf", "Points scored", /\b((total |most |fantasy |overall |season |high(est)? )*(points?|pts)( scored| for)?|scor(ing|es?|ed)|offen[cs]es?|production)\b/g],
  ["wins", "Win percentage", /\b((most |best |better |good |great |overall |team |regular season )*(wins?|winning|won|records?|victor(y|ies))( percentage| rate)?|(best|top) teams?|standings|first place|seed(ing)?|(best|top) (coach|manager|owner)(es|s)?|success)\b/g],
];
const GAME = [
  ["upset", "An upset: the team with the worse record won", /\b(upsets?|underdogs?|(worse|lower|bad)[- ](record|seed|ranked|team)s?( (won|wins|winning|beat|beats|beating)( [a-z]+)*)?|unexpected|surpris(e|ing)|david (vs?\.?|and) goliath)\b/g],
  ["late", "How late in the season it was", /\b(late[- ]season|late in the (season|year)|(end|final weeks?|last weeks?) of the (season|year))\b/g],
  ["stakes", "How much it mattered: playoff games, and games between playoff teams", /\b(playoffs?( (games?|matchups?|teams?|race|implications|spots?|berth))?|(high )?stakes|(mean|matter|meaning|importan|consequen)[a-z]*|championship( game)?|title game|super bowl|seed(ing)?|implications)\b/g],
  ["close", "How close the score was", /\b(clos(e|er|est|eness)( (games?|scores?|finish(es)?|final score))?|(final |small |smallest |narrow )*margins?( of victory)?|nail ?biters?|tight(est)?|narrow(est)?|down to the (wire|last)|last[- ](second|minute|play)|photo finish|decided by|won by|blow ?outs?|competitive)\b/g],
  ["total", "Points both teams scored together", /\b((high(est)?|most)?[- ]?(combined|total|overall) (points?|scores?|scoring)|shoot ?outs?|(high(est)?|most|lots of|a lot of|both teams|combined|total)?[- ]?(points?|pts|scor(ing|es?|ed))( scored)?|offen[cs]e|fireworks)\b/g],
];
export const KINDS = { MVP: "player", "League Winner of the Year": "player", "All Pro": "player", "Coach of the Year": "team", "Comeback Team of the Year": "team", "Game of the Year": "game" };
const PARTS = { player: PLAYER, team: TEAM, game: GAME };
// The site's own way, for when the text only takes something away ("wins don't matter").
const USUAL = {
  MVP: { points: 70, wins: 30 }, "League Winner of the Year": { value: 40, points: 30, edge: 20, games: 10 }, "All Pro": { points: 100 },
  "Coach of the Year": { wins: 34, pf: 33, pa: 33 }, "Comeback Team of the Year": { improve: 100 }, "Game of the Year": { close: 37, total: 37, stakes: 26 },
};
const EXAMPLES = {
  MVP: "60% total points\n40% his team's record\nMust be on a playoff team\nNo kickers", "League Winner of the Year": "50% draft value\n30% playoff weeks\n20% points per game\nAt least 8 games",
  "All Pro": "70% points per game\n30% games played", "Coach of the Year": "50% wins\n30% points scored\n20% tough schedule\nMust make the playoffs",
  "Comeback Team of the Year": "80% improvement from last season\n20% points scored\nMust have a winning record", "Game of the Year": "60% close score\n40% high scoring\nPlayoff games only",
};
export const example = (award) => EXAMPLES[award] || "";

const POSITIONS = [["QB", /\b(quarterbacks?|qbs?)\b/], ["RB", /\b(running ?backs?|rbs?)\b/], ["WR", /\b(wide ?receivers?|receivers?|wrs?|wideouts?)\b/], ["TE", /\b(tight ?ends?|tes?)\b/], ["K", /\b(kickers?|ks)\b/], ["DEF", /\b(defen[cs]es?|d\/?sts?|def)\b/]];
const PLACES = { QB: "quarterbacks", RB: "running backs", WR: "wide receivers", TE: "tight ends", K: "kickers", DEF: "defenses" };
// About fantasy football, but nothing the site has a number for.
const NO_NUMBER = /\b(touchdowns?|tds?|yards?|yardage|receptions?|catch(es)?|completions?|interceptions?|fumbles?|turnovers?|sacks?|targets?|carries|snaps?|red ?zone|big plays?|waivers?( wire)?|pick ?ups?|free agen(ts?|cy)|trades?( made)?|trading|auction|salar(y|ies)|contracts?|price|budget|faab|bench|line-?ups?( decisions)?|start\/sit|sportsmanship|activity|active|leadership|rookies?|matchup of the week|rival(s|ry|ries)?|division)\b/;
// Words that belong in a sentence about an award, beside the ones above.
const RELATED = new Set(("award awards mvp coach coaches manager managers owner owners player players team teams league leagues season seasons year years week weeks weekly game games fantasy football nfl roster rosters rostered " +
  "starter starters starting start started position positions playoff playoffs regular postseason championship champion champions title bowl winner winners loser losers won win wins winning lost lose loss losses record records " +
  "requirement requirements criteria criterion rule rules standard standards guidelines eligible eligibility qualify qualifies qualified qualification nominee nominees nominated candidate candidates vote votes voting voted voters pick picks picked selected selection considered consider consideration based factor factors weight weighted weighs " +
  "best better great good top highest higher high most more least less lowest low biggest bigger strong stronger strongest elite outstanding valuable value impact impactful dominant worst worse bad main mainly mostly primary primarily important importance matter matters emphasis especially heavily heavy slightly slight little bonus tiebreaker tiebreakers tie ties " +
  "point points pts score scores scored scoring scorer total overall average percent percentage rank ranks ranked ranking rankings stat stats statistics numbers performance performances production produce produced level minimum min maximum max least lead leads leader leading led carried carry help helped helps made make makes reach reached finish finished finishes beat beats beating traded trade injured injury ir healthy " +
  "schedule opponent opponents competition margin close closest comeback improved improvement expectations expected consistent consistently throughout entire full whole during half first second third last previous prior current next number amount count counts counting counted comes goes given gets get awarded").split(" "));
const SMALL = new Set(("a an the and or but nor so of to in on at by for from with without into over under above below than then that this these those there it its it's is are was were be been being has have had having do does did doing don't doesn't didn't isn't aren't can can't cannot could may might must should shall will would won't not no only just also as if when while who whom whose which what where how why he him his she her hers they them their theirs we us our you your i my me any all every each both either neither one two three four five six seven eight nine ten other others another same very much many some such own up down out off per etc eg ie s t vs still even too really always never ever need needs needed require requires required want wants look looks looking take takes taken into account be go use uses used thing things person people someone anyone whoever everyone out").split(" "));

const turnedName = (key, name) => (key === "pa" ? "Fewest points scored against them" : key === "close" ? "How big the win was" : `Lowest first: ${name[0].toLowerCase()}${name.slice(1)}`);
const NOT = /\b(no|not|don'?t|doesn'?t|do not|does not|isn'?t|aren'?t|ignore|ignored|without|never|exclude|excludes|excluding|except|can'?t|cannot|won'?t|shouldn'?t|irrelevant)\b/;
const tidy = (text) => text.toLowerCase().replace(/[’‘`]/g, "'").replace(/[“”]/g, '"').replace(/\bper cent\b|\bpercent\b(?! of games)/g, "%").replace(/(\d)\s+%/g, "$1%");
const NUMBERS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12 };

// The share of a line's real words that have to do with the award.
const FUN = ("trade trades trader draft drafts drafted drafter drafting luck lucky luckiest unlucky unluckiest name names logo logos bench benched lineup lineups waiver waivers pickup pickups free agent agents transactions moves trash talk talker funniest funny " +
  "rivalry rival rivals rookie rookies punishment sacko toilet place last-place blowout blowouts upset upsets choke choker collapse disappointing disappointment bust busts steal steals sleeper sleepers bold decision decisions active sportsmanship fair division chat group commissioner participation effort spirit mistake mistakes regret biggest").split(" ");
function related(line, used) {
  const all = line.replace(/[^a-z' ]/g, " ").split(/\s+/).map((w) => w.replace(/^'+|'+$/g, "").replace(/'s$/, "")).filter((w) => w.length > 1 && !SMALL.has(w));
  if (!all.length) return used.size ? 1 : 0;
  return all.filter((w) => used.has(w) || RELATED.has(w)).length / all.length;
}

/* Reads the text. Returns:
   lines: [{ text, state, says }], state "use" (it changes the picks), "ok" (about the award, but changes nothing),
          "cant" (about football, but the site has no number for it) or "off" (not about the award)
   plan:  { weights: { key: percent } or null for the site's own way, and the limits found }
   good:  whether it can be saved, and why not. */
export function read(award, text, { preseason = true, lastSeason = true, made = "" } = {}) {
  const kind = made || KINDS[award]; // made: "player" or "team" for an award the admin made up, which can be about more than the site has numbers for
  const extra = new Set(made ? FUN : []); // (not the words of its name, or "Pizza King" would let pizza in)
  const parts = PARTS[kind];
  const plan = { weights: null };
  const found = new Map(); // key -> { percent, push }
  const dropped = new Set();
  const lines = [];
  let listing = ""; // "no quarterbacks, kickers": the "no" goes for the whole list
  const pieces = tidy(text).split(/\n|;|•|\.(?=\s|$)|!|\?/).flatMap((line, row) => {
    listing = "";
    return line.split(/,(?!\d{3})|\s+(?:and|but|plus|then|&)\s+|\s+\+\s+/).map((p) => ({ row, p: p.replace(/^\s*([-*–—#]+|\d+[.)])\s*(?=\S)/, "").trim() }));
  });
  let lastRow = -1;
  for (const { row, p } of pieces) {
    if (!/[a-z]/.test(p)) continue;
    if (row !== lastRow) { listing = ""; lastRow = row; }
    let left = p;
    const used = new Set();
    const says = [];
    let cant = "";
    const eat = (pattern) => { // takes the words out of what is left to read, and remembers them
      const got = left.match(pattern);
      if (!got) return null;
      left = left.replace(got[0], " | ");
      got[0].replace(/[^a-z' ]/g, " ").split(/\s+/).forEach((w) => used.add(w.replace(/^'+|'+$/g, "").replace(/'s$/, "")));
      return got;
    };
    const no = NOT.test(p.replace(/\bnot (just|only)\b/g, "").replace(/\b(didn'?t|did not|doesn'?t|does not|never|not|no) (get |be |been )?(miss|injur)[a-z]*/g, ""));
    const count = (m) => Number(m) || NUMBERS[m] || 0;
    const N = "(\\d+(?:\\.\\d+)?|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)";
    const least = (what) => eat(new RegExp(`\\b(?:at least|minimum(?: of)?|min\\.?|more than|over|a minimum of) ${N} (?:total |fantasy |combined )*${what}|\\b${N}\\+ (?:total |fantasy |combined )*${what}|\\b${N} or more (?:total |fantasy |combined )*${what}|\\b${N} (?:total |fantasy |combined )*${what} (?:or more|minimum|min)`));
    const number = (m) => count(m.slice(1).find((x) => x && (Number(x) || NUMBERS[x])));

    // Limits: who or what can be picked at all.
    let m;
    if (kind === "game") {
      if ((m = eat(/\b(only playoff games?|playoff games? only|(must|has to|have to|needs? to|should) be (a |in the )?playoffs?( games?)?)\b/))) { plan.playoffGame = !no; says.push(no ? "It doesn't have to be a playoff game" : "Playoff games only"); }
      else if ((m = eat(/\b(both|two) (teams?|sides|playoff)[a-z' ]{0,30}playoffs?( teams?)?|between (two )?playoff teams\b/)) && !no) { plan.both = true; says.push("Both teams have to be in a playoff spot"); }
      else if ((m = eat(/\b(any (teams?|games?)|(doesn'?t|don'?t|does not|do not) (have|need) to (be|matter|include|involve)[a-z ]*playoffs?( teams?)?)\b/))) { plan.playoffs = false; says.push("Any teams can be in it"); }
      if ((m = eat(new RegExp(`\\b(?:within|under|less than|fewer than|by|no more than|at most|closer than) ${N} (?:points?|pts)(?: or (?:less|fewer))?`)))) { plan.within = number(m); says.push(`Decided by ${plan.within} points or less`); }
      else if ((m = least("(?:points?|pts)( combined| total| scored)?"))) { plan.combined = number(m); says.push(`At least ${plan.combined} points scored together`); }
    } else {
      if (eat(/\b((any|every) teams?|(doesn'?t|don'?t|does not|do not|not|no) (have|need|required?)[a-z ]*playoffs?( teams?| spot)?|(missed|missing|miss) the playoffs (is|are|can)[a-z ]*|playoffs? (doesn'?t|does not|don'?t) matter|(doesn'?t|does not) matter if [a-z ]*playoffs?)\b/)) { plan.playoffs = false; says.push(kind === "team" ? "Any team can win" : "He can be on any team"); }
      else if (!no && eat(/\b((must|has to|have to|had to|needs? to|should|only|required to|requires?)[a-z' ]{0,40}playoffs?( teams?| spot| berth)?|playoff teams?( only)?|(make|makes|made|making|reach(ed)?|qualif(y|ied) for) the playoffs?|in a playoff spot)\b/)) { plan.playoffs = true; says.push(kind === "team" ? "The team has to be in a playoff spot" : "His team has to be in a playoff spot"); }
      if (kind === "team") {
        if ((m = least("wins?|(?:games? )?won"))) { plan.wins = number(m); says.push(`At least ${plan.wins} wins`); }
        else if (eat(/\b(winning record|(above|over|better than) \.?500|more wins than losses)\b/)) { plan.winning = true; says.push("A winning record"); }
        if ((m = least("(?:points?|pts)( scored)?"))) { plan.points = number(m); says.push(`At least ${plan.points} points scored`); }
      } else {
        if ((m = least("(?:points?|pts) (?:a|per) (?:game|week)|ppg"))) { plan.ppg = number(m); says.push(`At least ${plan.ppg} points a game`); }
        if ((m = least("games?( played)?"))) { plan.games = number(m); says.push(`At least ${plan.games} games played`); }
        if ((m = least("(?:points?|pts)( scored)?"))) { plan.points = number(m); says.push(`At least ${plan.points} points`); }
        if (/\btraded?\b/.test(left) && !/\btrades\b/.test(left)) {
          if (no) { eat(/\btraded?\b( players?)?/); plan.traded = "none"; says.push("Players traded this season can't be picked"); }
          else if (eat(/\btraded?( players?)?\b[a-z ]*\b(can|are|allowed|count|counts|eligible|fine|ok|okay)\b/)) { plan.traded = "any"; says.push("Traded players can be picked"); }
        }
        const spots = POSITIONS.filter(([, words]) => words.test(left) && eat(words)).map(([pos]) => pos);
        if (spots.length && award !== "All Pro") {
          const way = no ? "no" : /\bonly\b/.test(p) ? "only" : listing;
          if (way) {
            listing = way;
            plan[way] = [...new Set([...(plan[way] || []), ...spots])];
            says.push(`${way === "no" ? "No" : "Only"} ${spots.map((s) => PLACES[s]).join(" or ")}`);
          } else cant = 'Say "only" or "no" with a position, like "no kickers"';
        } else if (spots.length) cant = "All-Pro always picks one player at each position";
      }
    }

    // Things that count, and how much.
    const share = left.match(/(\d+(?:\.\d+)?)%/);
    const push = /\b(most important|matters? (the )?most|mainly|mostly|primar[a-z]+|biggest|above all|heav[a-z]+|especially|a lot|double|first)\b/.test(left) ? 3
      : /\b(slight[a-z]*|a little|a bit|small|minor|tie-?breakers?|bonus|least important|less important)\b/.test(left) ? 0.5 : 1;
    for (const [key, name, words] of parts) {
      const got = eat(new RegExp(words.source));
      if (!got) continue;
      while (eat(new RegExp(words.source)));
      if (key === "value" && !preseason) { cant = "The site has no preseason ranks for this season"; continue; }
      if (key === "improve" && !lastSeason) { cant = "The site has no results from last season"; continue; }
      if (no) { dropped.add(key); says.push(`Doesn't count: ${name.toLowerCase()}`); continue; }
      const turned = (key === "pa" && /\b(fewest|least|lowest|low|easy|easiest)\b/.test(got[0])) || (key === "close" && /blow ?out/.test(got[0]))
        || (made && !["pa", "games"].includes(key) && /\b(fewest|least|lowest|worst)\b/.test(p.replace(/\bat least\b/g, "")));
      if (turned) (plan.turned ||= []).push(key);
      found.set(key, { percent: share ? Number(share[1]) : null, push, name });
      says.push(turned ? turnedName(key, name) : name);
    }
    const football = NO_NUMBER.test(left);
    if (football) eat(NO_NUMBER);
    if (football && !says.length) cant ||= "The site doesn't have a number for this";
    extra.forEach((w) => used.add(w));
    const fit = related(p, used);
    const state = fit < 0.5 ? "off" : says.length ? "use" : cant ? "cant" : "ok";
    if (state === "off") for (const key of parts.map(([k]) => k)) if (says.length) found.delete(key);
    lines.push({ text: p, state, says: state === "off" ? "This isn't about the award" : state === "use" ? [...new Set(says)].join(" · ") : cant || (made ? "A rule for you to go by" : "Doesn't change who gets picked") });
  }

  for (const key of dropped) found.delete(key);
  const limits = Object.keys(plan).some((k) => k !== "weights" && k !== "turned");
  if (found.size) {
    const given = [...found.values()].filter((f) => f.percent !== null);
    const sum = given.reduce((n, f) => n + f.percent, 0);
    const rest = [...found.values()].filter((f) => f.percent === null);
    const pushes = rest.reduce((n, f) => n + f.push, 0);
    const spare = !given.length ? 100 : sum < 100 ? 100 - sum : (sum / given.length) * rest.length;
    plan.weights = Object.fromEntries([...found].map(([key, f]) => [key, f.percent ?? (spare * f.push) / pushes]));
  } else if (dropped.size && USUAL[award]) {
    const kept = Object.entries(USUAL[award]).filter(([key]) => !dropped.has(key));
    if (kept.length) plan.weights = Object.fromEntries(kept);
  }
  if (plan.weights) {
    const all = Object.values(plan.weights).reduce((a, b) => a + b, 0);
    plan.weights = all > 0 ? Object.fromEntries(Object.entries(plan.weights).filter(([, n]) => n > 0).map(([k, n]) => [k, (n / all) * 100])) : null;
  }
  const works = Boolean(plan.weights) || limits;
  const why = lines.some((l) => l.state === "off") ? "Take out the lines marked ✗. They aren't about this award."
    : made && lines.length ? "" : !works ? (lines.length ? "Nothing here changes who gets picked yet. Say what should count, like the example." : "Type what should count first.") : "";
  const names = Object.fromEntries(parts.map(([key, name]) => [key, name]));
  const summary = plan.weights ? Object.entries(plan.weights).sort((a, b) => b[1] - a[1]).map(([key, n]) => [`${Math.round(n)}%`, plan.turned?.includes(key) ? turnedName(key, names[key]) : names[key]]) : [];
  return { lines, plan, good: !why, why, summary, works };
}
