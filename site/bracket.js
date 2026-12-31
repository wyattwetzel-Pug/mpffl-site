/* The Playoffs page in the left bar, following the owner's picture: the bracket, the playoff
   standings and each team's chances. The numbers come from app.js. (The poster the Standings page opens is playoffs.js.) */
(function () {
  "use strict";

  let h; // helpers handed over by app.js
  const G = window.GUEST; // a league someone added, which can have any number of playoff teams
  let chosen = 0; // the week picked in the menu; 0 follows the season
  let year = 0; // the season picked in the menu; 0 is the one being played
  let tab = "bracket";
  let round = 0; // the playoff round picked on the Games tab; 0 follows the season

  const TABS = [["bracket", "Playoff Bracket"], ["games", "Games"], ["standings", "Playoff Standings"], ["odds", "Probabilities"]];
  const record = (t) => `${t.w} - ${t.l}${t.t ? ` - ${t.t}` : ""}`;
  const name = (t) => `<a class="bk-team nohelm" href="#teams/${h.esc(t.id)}"><img src="${helmet(t.id)}" alt="">${h.esc(t.name)}</a>`;
  // A team shows its logo (see LOGOS in helmets.js), or its helmet until its logo is added.
  const helmet = (id) => window.HELMETS.logo(id);

  /* ---------- the bracket, drawn in the picture's own measurements (972 wide by 526 tall) ---------- */

  const text = (x, y, value, cls, anchor = "start") => `<text class="${cls}" x="${x}" y="${y}" text-anchor="${anchor}">${value}</text>`;
  const path = (d) => `<path class="bk-line" d="${d}"/>`;

  /* Every team name is drawn in one size, on one line, after the seed and the logo. A name too long for that is
     squeezed a little. NAME_WIDTH is about how wide one letter is drawn. A score goes on the record's line. */
  const NAME_WIDTH = 9;
  const MARK = 36; // how big a team's logo is drawn in its box
  function named(x, y, value, room) {
    const squeeze = value.length * NAME_WIDTH > room ? ` textLength="${room}" lengthAdjust="spacingAndGlyphs"` : "";
    return `<text class="bk-name" x="${x}" y="${y + 25}"${squeeze}>${h.esc(value)}</text>`;
  }

  // One team's box: its seed, name, record, helmet, and its score once that game is played.
  function entry(x, y, w, t, score, won) {
    const scored = score !== undefined && score !== null;
    if (!t) return `<rect class="bk-box" x="${x}" y="${y}" width="${w}" height="54" rx="9"/>`;
    return `<a href="#teams/${h.esc(t.id)}"><rect class="bk-box${t.clinched ? " clinched" : ""}${won ? " won" : ""}" x="${x}" y="${y}" width="${w}" height="54" rx="9"/>` +
      `<rect x="${x + 8}" y="${y + 9}" width="32" height="36" rx="6" fill="${t.clinched ? "url(#bk-gold)" : "#e9e2cf"}"/>${text(x + 24, y + 35, t.seed, "bk-seed", "middle")}` +
      `<image href="${helmet(t.id)}" x="${x + 44}" y="${y + 9}" width="${MARK}" height="${MARK}"/>` +
      `${named(x + 49 + MARK, y, t.name, w - 49 - MARK - 8)}${text(x + 49 + MARK, y + 45, record(t), "bk-record")}` +
      (scored ? text(x + w - 10, y + 46, score.toFixed(2), "bk-score", "end") : "") +
      (t.clinched ? `<title>${h.esc(t.name)} has clinched a playoff spot</title>` : "") + "</a>";
  }

  function bracket(d) {
    const side = (game, i) => entry(game.x, game.y + i * 58, game.w, game.teams[i], game.scores?.[i], game.winner && game.winner === game.teams[i]);
    const drawn = (game) => side(game, 0) + (game.teams.length > 1 ? side(game, 1) : "");

    // Wild card: 4 v 5, 3 v 6 and 2 v 7.
    // With two byes there are only two wild card games: one beside each semifinal.
    const count = d.wildCard.length;
    const two = count === 2;
    // With no byes there are four, two beside each semifinal: 1 v 8 and 4 v 5, then 3 v 6 and 2 v 7.
    const four = count === 4;
    const first = (four ? [3, 0, 1, 2].map((i) => d.wildCard[i]) : d.wildCard).map((game, i) => ({ x: 32, y: four ? 122 + i * 118 : 130 + (two && i === 1 ? 2 : i) * 131, w: 222, ...game }));
    // Semifinals: #1 against the lowest seed left, and the other two.
    const [top, bottom] = d.semis;
    const semis = [{ x: 317, y: 146, w: 212, ...top }, { x: 317, y: 350, w: 212, ...bottom }];
    const finals = d.final;

    const lines = [
      ...(two ? [path("M254 157h14v58h-14M268 186h20M288 186V231h29"), path("M254 419h14v58h-14M268 448h20M288 448V435h29")]
        : four ? [path("M254 151h14v58h-14M268 180h20M254 269h14v58h-14M268 298h20M288 180V298M288 231h29"), path("M254 387h14v58h-14M268 416h20M254 505h14v58h-14M268 534h20M288 416V534M288 435h29")]
        : count < 2 ? [count ? path("M254 157h14v58h-14M268 186h20M288 186V231h29") : ""]
        : [...[186, 317, 448].map((y) => path(`M254 ${y - 29}h14v58h-14M268 ${y}h20`)), path("M288 186V448M288 231h29M288 377h29M288 435h29")]),
      path("M529 173h30v58h-30M559 202h12v47h15M529 377h30v58h-30M559 406h12v-23h15"),
      path("M786 249h11v134h-11M797 316h10"),
    ].join("");

    // The #1 seed waits in the first semifinal.
    const one = top.teams[0];
    const byes = d.byeCount ?? 1;
    const bye = one && count && byes ? '<path class="bk-ribbon" d="M345 200h156l-9 20h-138z"/>' + text(423, 214.5, "FIRST ROUND BYE", "bk-bye", "middle") : "";
    const slots = entry(317, 146, 212, one, top.scores?.[0], top.winner && top.winner === one) +
      entry(317, 226, 212, top.teams[1], top.scores?.[1], top.winner && top.winner === top.teams[1]) + bye +
      drawn(semis[1]) + (two || (count === 1 && byes > 1) ? '<path class="bk-ribbon" d="M345 326h156l-9 20h-138z"/>' + text(423, 340.5, "FIRST ROUND BYE", "bk-bye", "middle") : "") +
      entry(586, 222, 200, finals.teams[0], finals.scores?.[0], finals.winner && finals.winner === finals.teams[0]) +
      entry(586, 356, 200, finals.teams[1], finals.scores?.[1], finals.winner && finals.winner === finals.teams[1]);

    const champ = finals.winner;
    // On a phone the bracket scrolls sideways, so its title is written above it instead.
    return '<p class="bk-phonetitle">MPFFL Playoffs</p><div class="bk-scroll"><svg class="bk-art" viewBox="0 0 972 ' + (four ? 600 : 526) + '" role="group" aria-label="Playoff bracket">' +
      '<defs><linearGradient id="bk-gold" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f4dc97"/><stop offset=".55" stop-color="#d4ae5c"/>' +
      '<stop offset="1" stop-color="#b08a3c"/></linearGradient></defs>' +
      '<image class="bk-laurel" href="art/laurel.svg" x="348" y="20" width="48" height="44"/>' + (G ? `<text x="410" y="55" class="bk-title" style="font-size: ${Math.min(34, 880 / ([...G.name].length + 9))}px">${h.esc(G.name)} PLAYOFFS</text>` : text(410, 55, "MPFFL PLAYOFFS", "bk-title")) +
      (count ? text(132, 97, "WILD CARD", "bk-head", "middle") + text(132, 116, "ROUND", "bk-round", "middle") : "") +
      text(423, 97, "CONFERENCE", "bk-head", "middle") + text(423, 116, "CHAMPIONSHIP", "bk-round", "middle") +
      text(689, 104, "SUPER BOWL", "bk-head", "middle") +
      lines + first.map(drawn).join("") + slots +
      '<image href="art/trophy-gold.png" x="800" y="178" width="168" height="168"/>' +
      '<rect x="809" y="340" width="148" height="52" rx="6" fill="url(#bk-gold)"/>' +
      text(883, 362, champ ? "CHAMPION" : G ? "LEAGUE" : "MPFFL", "bk-plate", "middle") +
      (champ ? `<a href="#teams/${h.esc(champ.id)}">${text(883, 383, h.esc(champ.name), "bk-plate", "middle")}</a>`
        : text(883, 383, "CHAMPION", "bk-plate", "middle")) +
      "</svg></div>";
  }

  /* ---------- beside it, and under it ---------- */

  const TARGET = '<svg viewBox="0 0 40 40" aria-hidden="true"><circle cx="19" cy="21" r="15"/><circle cx="19" cy="21" r="8"/><circle cx="19" cy="21" r="1.5"/><path d="M19 21 34 6M30 4v6h6"/></svg>';
  const CROSS = '<svg viewBox="0 0 40 40" aria-hidden="true"><circle cx="18" cy="18" r="14"/><path d="m13 13 10 10M23 13 13 23M28 28l8 8"/></svg>';
  const BARS = '<svg viewBox="0 0 40 40" aria-hidden="true"><path d="M4 36V26h8v10ZM16 36V17h8v19ZM28 36V6h8v30Z"/></svg>';
  const CUP = '<svg viewBox="0 0 40 40" aria-hidden="true"><path d="M11 5h18v9a9 9 0 0 1-18 0ZM11 8H5c0 6 3 9 7 9M29 8h6c0 6-3 9-7 9M20 23v7M12 35h16M15 30h10v5H15Z"/></svg>';

  function aside(d) {
    const panel = (icon, title, head, rows, none) => `<section class="card bk-panel"><h2>${icon}${title}</h2>` +
      (rows.length ? `<table><thead><tr>${head}</tr></thead><tbody>${rows.join("")}</tbody></table>` : `<p class="note">${none}</p>`) + "</section>";
    const hunt = d.hunt.map((t) => `<tr><td><span class="bk-chip">${t.seed}</span></td><td class="team">${name(t)}</td><td>${record(t)}</td><td>${t.gb.toFixed(1)}</td></tr>`);
    const out = d.out.map((t) => `<tr><td class="team">${name(t)}</td><td>${record(t)}</td></tr>`);
    return '<aside class="bk-side">' +
      panel(TARGET, "In the Hunt", '<th>Seed</th><th class="team">Team</th><th>Record</th><th>GB</th>', hunt,
        d.done ? "The regular season is over." : "No other team is in the hunt.") +
      panel(CROSS, "Eliminated", '<th class="team">Team</th><th>Record</th>', out, "No team is eliminated yet.") + "</aside>";
  }

  function glance(d) {
    const item = (big, small, cls = "") => `<li class="${cls}"><b>${big}</b><span>${small}</span></li>`;
    return `<section class="card bk-glance"><h2>${BARS}Playoffs at a glance</h2><ul>` +
      item(d.seeds.length, "Teams make<br>the playoffs") + item(d.byeCount ?? 1, d.byeCount !== undefined && d.byeCount !== 1 ? "First round<br>byes" : "First round<br>bye") + item(d.wildCard.length, `Wild card<br>matchup${d.wildCard.length === 1 ? "" : "s"}`) +
      item(CUP, `Week ${d.lastWeek}<br>Super Bowl`, "cup") + "</ul></section>";
  }

  /* ---------- the other two tabs ---------- */

  function standingsTable(d) {
    const inside = d.inCount || 7;
    const rows = d.table.map((t, i) => `<tr class="${i < inside ? "in" : ""}${t.id === h.signedIn() ? " mine" : ""}${i === inside - 1 ? " cut" : ""}"><td><span class="bk-chip${i < inside ? "" : " off"}">${i + 1}</span></td>` +
      `<td class="team">${name(t)}</td><td class="wide">${h.esc(t.division)}</td><td>${record(t)}</td><td>${i < inside ? "—" : t.gb.toFixed(1)}</td>` +
      `<td class="wide">${t.pf.toLocaleString("en-US", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}</td><td class="status">${t.status}</td></tr>`);
    return '<section class="card bk-table"><h2>Playoff Standings</h2><div class="scroll"><table><thead><tr><th>Seed</th><th class="team">Team</th>' +
      '<th class="wide">Division</th><th>Record</th><th>GB</th><th class="wide">Points</th><th class="status">Status</th></tr></thead>' +
      `<tbody>${rows.join("")}</tbody></table></div><p class="note">` + (d.past ? `${d.season} final standings: the ${inside} teams that made the playoffs, how far each one went, and the teams that missed. ` +
        `Ties go to ${d.tieRule}. GB is games behind the last playoff spot.` : G ? `The top ${inside} teams make the playoffs${G.divided ? ", division winners first" : ""}. ` +
        `Ties go to ${d.tieRule}. GB is games behind the last playoff spot.` : `The four division winners are the top four seeds, then three more by record. ` +
      `Ties go to ${d.tieRule}. GB is games behind the 7th seed.`) + "</p></section>";
  }

  function oddsTable(d) {
    const percent = (p) => (p === 1 ? "100%" : p === 0 ? "0%" : p > 0.99 ? ">99%" : p < 0.01 ? "<1%" : `${Math.round(p * 100)}%`);
    const rows = d.odds().map((t) => `<tr${t.id === h.signedIn() ? ' class="mine"' : ""}><td class="team">${name(t)}</td><td>${record(t)}</td>` +
      `<td class="meter"><span><i style="width:${Math.round(t.playoffs * 100)}%"></i></span><b>${percent(t.playoffs)}</b></td>` +
      `<td class="wide">${percent(t.division)}</td><td class="wide">${percent(t.bye)}</td><td>${percent(t.title)}</td></tr>`);
    return '<section class="card bk-table"><h2>Probabilities</h2><div class="scroll"><table><thead><tr><th class="team">Team</th><th>Record</th>' +
      '<th class="meter">Make playoffs</th><th class="wide">Win division</th><th class="wide">Get the bye</th><th>Win it all</th></tr></thead>' +
      `<tbody>${rows.join("")}</tbody></table></div>` + (d.past ? `<p class="note">The ${d.season} season is over, so every chance is settled: 100% is what happened and 0% is what didn’t.</p></section>`
      : `<p class="note">These are this site’s own estimates, not ESPN’s: the rest of the season is played ` +
      `${d.runs.toLocaleString("en-US")} times using each team’s scoring so far${d.espn ? ", with ESPN’s chances for this week’s games" : ""}.</p></section>`);
  }

  /* ---------- the Games tab: one playoff round at a time, a card for each game ---------- */

  const ROUNDS = [["Wild Card", "Wild Card Weekend", "Game"], ["Conference Championship", "Conference Championship", "Semifinal"],
    ["Super Bowl", "Super Bowl", "Final"]];
  const points = (n) => (n === null || n === undefined ? "—" : n.toFixed(1));

  /* One team of a game card. A team on the right has its helmet turned to face the other way, on the right of its name,
     and its score tracker on the left of the name; a team on the left has the tracker on the right of its name.
     score: { value, label } for the tracker (value null until the game starts), or nothing for no tracker. */
  const side = (t, right, score) => {
    const tracker = !score ? "" : `<p class="wc-score"><b>${score.value === null ? "—" : score.value.toFixed(2)}</b><span>${score.label}</span></p>`;
    const cls = `wc-team${right ? " right" : ""}${tracker ? " scored" : ""}${t && t.id === h.signedIn() ? " mine" : ""}`;
    const art = (src) => `<span class="wc-art"><img src="${src}" alt=""></span>`;
    const put = (parts) => (right ? parts.reverse() : parts).join("");
    if (!t) return `<div class="${cls} open">${put([art("art/laurel.svg"), "<div><b>To be decided</b><small>—</small></div>", tracker])}</div>`;
    // Only the name is a link to the team; the rest of the card is for the matchup (see the click handler below).
    return `<div class="${cls}">` + put([art(window.HELMETS.now(t.id, right)),
      `<div><span class="wc-seed">#${t.seed}</span><a class="wc-name" href="#teams/${h.esc(t.id)}"><b>${h.esc(t.name)}</b></a><small>${record(t)}</small></div>`, tracker]) + "</div>";
  };

  // A team's numbers under its name. The big one is the game's score, ESPN's projection for it, or until then the
  // team's points a game.
  function numbers(game, i, right) {
    const t = game.sides[i];
    const score = game.final || game.live;
    const [big, label] = score ? [score[i].toFixed(2), game.final ? "Final" : "Live"]
      : game.proj ? [points(game.proj[i]), "Projected"] : [points(t?.ppg), "Per game"];
    return `<div class="wc-half${right ? " right" : ""}"><p class="wc-big"><b>${big}</b><span>${label}</span></p>` +
      `<p class="wc-more"><span><b>${points(t?.recent)}</b>Last 3 games</span><span><b>${points(t?.high)}</b>Season high</span></p></div>`;
  }

  function card(tag, top, game) {
    const [a, b] = game.sides;
    const score = (i) => {
      const shown = game.final || game.live;
      return { value: shown ? shown[i] : null, label: game.final ? "Final" : game.live ? "Live" : "Score" };
    };
    const linked = (game.link || game.past) && a && b;
    return `<section class="wc-game${linked ? " linked" : ""}"${linked ? ` data-matchup="${h.esc(a.id)}${game.link ? "" : `/${game.past}`}"` : ""}><h3>${tag}</h3><p class="wc-top">${top}</p>` +
      `<div class="wc-faceoff">${side(a, false, score(0))}<span class="wc-vs">VS</span>${side(b, true, score(1))}</div>` +
      `<div class="wc-nums">${numbers(game, 0)}${numbers(game, 1, true)}</div></section>`;
  }

  function games(d) {
    const [, , word] = ROUNDS[d.round - 1];
    const rounds = ROUNDS.map(([label], i) => `<button type="button" data-bk-round="${i + 1}" aria-pressed="${d.round === i + 1}">${label}</button>`).join("");
    const cards = d.games.map((game, i) => {
      const [a, b] = game.sides;
      const tag = d.games.length > 1 ? `${word} ${i + 1}` : "Super Bowl";
      return card(tag, a && b ? `#${a.seed} <em>vs</em> #${b.seed}` : "To be decided", game);
    });
    const bye = (d.byes || (d.bye ? [d.bye] : [])).map((t) => `<section class="wc-game wc-bye"><h3>Bye</h3><p class="wc-top">#${t.seed} seed</p>` +
      `<div class="wc-faceoff">${side(t)}<span class="wc-vs"></span><p class="wc-wait"><b>First Round Bye</b>` +
      `${d.past ? "Played in the Conference Championship." : G ? "Waits in the Conference Championship." : "Plays the lowest seed left in the Conference Championship."}</p></div>` +
      `<div class="wc-nums">${numbers({ sides: [t] }, 0)}</div></section>`).join("");
    const note = d.projected ? `<p class="wc-note">Projected matchups: Week ${d.lastRegular} isn’t over yet.</p>` : "";
    return `<div class="wc nohelm"><nav class="wc-rounds" aria-label="Playoff round">${rounds}</nav>` +
      `<h2 class="wc-title">Week ${d.week} Matchup${d.games.length > 1 ? "s" : ""}</h2>${cards.join("")}${bye}${note}</div>`;
  }

  // The page, with the season picked in the menu standing in for the one being played.
  function render() {
    return year && year !== h.current() ? h.inSeason(year, draw) : draw();
  }

  function draw() {
    const d = h.data(chosen);
    const options = d.weeks.map((w) => `<option value="${w}"${w === d.week ? " selected" : ""}>${w > d.lastWeek ? "Final" : `Week ${w}`}</option>`).join("");
    const shown = year || h.current();
    const seasons = `<select class="yearpick" id="bk-year" aria-label="Season">${h.years().map((y) => `<option value="${y}"${y === shown ? " selected" : ""}>${y} Season</option>`).join("")}</select>`;
    const tabs = TABS.map(([id, label]) => `<button type="button" data-bk="${id}" aria-pressed="${tab === id}">${label}</button>`).join("");
    const weekend = tab === "games" ? h.games(round || h.thisRound()) : null;
    const main = weekend ? games(weekend) : tab === "standings" ? standingsTable(d) : tab === "odds" ? oddsTable(d)
      : `<section class="bk-board">${bracket(d)}</section>` +
        (d.past ? G ? `<p class="bk-note">${d.season} playoffs: ${d.seeds.length} teams were seeded by record${d.byeCount ? ` and the top ${d.byeCount} had a first round bye` : ""}.</p>` : `<p class="bk-note">${d.season} playoffs: ${d.seeds.length} teams were seeded by record and the top ${d.byeCount} had a first round bye. Teams are reseeded each round, so #1 plays the lowest seed left.</p>`
          : G ? '<p class="bk-note">Gold means that team has clinched a playoff spot.</p>' : '<p class="bk-note">Gold means that team has clinched a playoff spot. Seeds 1–4 are the four division winners and 5–7 are the wild cards. Teams are reseeded each round, so #1 plays the lowest seed left.</p>') +
        glance(d);
    return `<div class="bk-page${weekend ? " games" : ""}"><header class="bk-head">` + (weekend ? "" : '<a class="bk-back" href="#home">← Standings</a>') +
      `<p class="bk-brand"><img src="art/laurel.svg" alt="">MPFFL</p>${weekend ? '<p class="bk-season bk-kicker">Playoffs</p>' : ""}<h1 class="nohelm">${weekend ? ROUNDS[weekend.round - 1][1] : "Playoff Picture"}</h1>` +
      `<p class="bk-season">${d.season} Season${weekend ? ` · Week ${weekend.week}` : ""}</p>` +
      `<div class="bk-picks">${seasons}${weekend || d.past ? "" : `<select class="yearpick" id="bk-week" aria-label="As of week">${options}</select>`}</div></header>` +
      `<div class="bk-cols${weekend ? " one" : ""}"><div class="bk-main"><nav class="bk-tabs" aria-label="Playoff views">${tabs}</nav>${main}</div>${weekend ? "" : aside(d)}</div></div>`;
  }

  // Whether a spot on the screen is on a word or number inside "box", rather than on the space around it. (A line of text is
  // a little taller than its letters, so a strip along its top and bottom counts as space.)
  function onWords(box, x, y) {
    const walker = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    while (walker.nextNode()) {
      if (!walker.currentNode.nodeValue.trim()) continue;
      range.selectNodeContents(walker.currentNode);
      if ([...range.getClientRects()].some((r) => x >= r.left && x <= r.right && y >= r.top + r.height * 0.15 && y <= r.bottom - r.height * 0.15)) return true;
    }
    return false;
  }

  function attach(helpers) {
    h = helpers;
    const page = document.getElementById("page");
    // A click anywhere on a game card opens the full matchup, except on its words and numbers. The pointer follows the same rule.
    const opens = (event) => {
      const card = event.target.closest?.(".wc-game.linked");
      return card && !event.target.closest("a, button") && !onWords(card, event.clientX, event.clientY) ? card : null;
    };
    page.addEventListener("click", (event) => {
      const card = opens(event);
      if (card) location.hash = `matchup/${card.dataset.matchup}`;
    });
    page.addEventListener("mousemove", (event) => {
      const card = event.target.closest?.(".wc-game.linked");
      if (card) card.classList.toggle("onwords", !opens(event));
    });
    page.addEventListener("click", (event) => {
      const shows = event.target.closest("button[data-bk-round]");
      if (shows) {
        round = Number(shows.dataset.bkRound);
        h.redraw();
        page.querySelector(`button[data-bk-round="${round}"]`)?.focus({ preventScroll: true });
        return;
      }
      const button = event.target.closest("button[data-bk]");
      if (!button) return;
      tab = button.dataset.bk;
      h.redraw();
      page.querySelector(`button[data-bk="${tab}"]`)?.focus({ preventScroll: true });
    });
    page.addEventListener("change", (event) => {
      if (event.target.id === "bk-year") {
        year = Number(event.target.value);
        chosen = 0;
        round = 0;
        h.redraw();
        document.getElementById("bk-year")?.focus({ preventScroll: true });
        return;
      }
      if (event.target.id !== "bk-week") return;
      chosen = Number(event.target.value);
      h.redraw();
      document.getElementById("bk-week")?.focus({ preventScroll: true });
    });
    // Leaving the page goes back to the latest week and the bracket, but looking at a matchup and coming back does not.
    window.addEventListener("hashchange", () => {
      if (!/^#(bracket|matchup)/.test(location.hash)) { chosen = 0; year = 0; tab = "bracket"; round = 0; }
    }, true);
  }

  window.BRACKET = { attach, render };
})();
