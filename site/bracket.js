/* The Playoffs page in the left bar, following the owner's picture: the bracket, the playoff
   standings and each team's chances. The numbers come from app.js. (The poster the Standings page opens is playoffs.js.) */
(function () {
  "use strict";

  let h; // helpers handed over by app.js
  let chosen = 0; // the week picked in the menu; 0 follows the season
  let tab = "bracket";

  const TABS = [["bracket", "Playoff Bracket"], ["standings", "Playoff Standings"], ["odds", "Probabilities"], ["games", "Games"]];
  const record = (t) => `${t.w} - ${t.l}${t.t ? ` - ${t.t}` : ""}`;
  const name = (t) => `<a href="#teams/${h.esc(t.id)}">${h.esc(t.name)}</a>`;
  // A team shows its logo (see LOGOS in helmets.js), or its helmet until its logo is added.
  const helmet = (id) => window.HELMETS.logo(id);

  /* ---------- the bracket, drawn in the picture's own measurements (972 wide by 526 tall) ---------- */

  const text = (x, y, value, cls, anchor = "start") => `<text class="${cls}" x="${x}" y="${y}" text-anchor="${anchor}">${value}</text>`;
  const path = (d) => `<path class="bk-line" d="${d}"/>`;

  // A long team name takes two lines, squeezed only if it still does not fit in "room".
  function named(x, y, value, room) {
    if (value.length <= 9) return text(x, y + 25, h.esc(value), "bk-name");
    const words = value.split(" ");
    let cut = 0;
    const longest = (n) => Math.max(words.slice(0, n).join(" ").length, words.slice(n).join(" ").length);
    for (let n = 1; n < words.length; n++) if (!cut || longest(n) < longest(cut)) cut = n;
    const lines = value.length > 13 && cut ? [words.slice(0, cut).join(" "), words.slice(cut).join(" ")] : [value];
    return lines.map((line, i) => `<text class="bk-name long" x="${x}" y="${y + (lines.length > 1 ? 18 + i * 14 : 25)}"` +
      `${line.length * 7.2 > room ? ` textLength="${room}" lengthAdjust="spacingAndGlyphs"` : ""}>${h.esc(line)}</text>`).join("");
  }

  // One team's box: its seed, name, record, helmet, and its score once that game is played.
  function entry(x, y, w, t, score, won) {
    if (!t) return `<rect class="bk-box" x="${x}" y="${y}" width="${w}" height="54" rx="9"/>`;
    return `<a href="#teams/${h.esc(t.id)}"><rect class="bk-box${t.clinched ? " clinched" : ""}${won ? " won" : ""}" x="${x}" y="${y}" width="${w}" height="54" rx="9"/>` +
      `<rect x="${x + 9}" y="${y + 9}" width="42" height="36" rx="6" fill="${t.clinched ? "url(#bk-gold)" : "#e9e2cf"}"/>${text(x + 30, y + 35, t.seed, "bk-seed", "middle")}` +
      `${named(x + 63, y, t.name, w - 63 - (t.name.length > 9 ? 46 : 58))}${text(x + 63, y + (t.name.length > 13 ? 48 : 45), record(t), "bk-record")}` +
      (score === undefined || score === null
        ? `<image href="${helmet(t.id)}" x="${x + w - (t.name.length > 9 ? 44 : 56)}" y="${y + 6}" width="${t.name.length > 9 ? 38 : 50}" height="42"/>`
        : text(x + w - 12, y + 35, score.toFixed(2), "bk-score", "end")) +
      (t.clinched ? `<title>${h.esc(t.name)} has clinched a playoff spot</title>` : "") + "</a>";
  }

  function bracket(d) {
    const side = (game, i) => entry(game.x, game.y + i * 58, game.w, game.teams[i], game.scores?.[i], game.winner && game.winner === game.teams[i]);
    const drawn = (game) => side(game, 0) + (game.teams.length > 1 ? side(game, 1) : "");

    // Wild card: 4 v 5, 3 v 6 and 2 v 7.
    const first = d.wildCard.map((game, i) => ({ x: 32, y: 130 + i * 131, w: 222, ...game }));
    // Semifinals: #1 against the lowest seed left, and the other two.
    const [top, bottom] = d.semis;
    const semis = [{ x: 317, y: 146, w: 212, ...top }, { x: 317, y: 350, w: 212, ...bottom }];
    const finals = d.final;

    const lines = [
      ...[186, 317, 448].map((y) => path(`M254 ${y - 29}h14v58h-14M268 ${y}h20`)),
      path("M288 186V448M288 231h29M288 377h29M288 435h29"),
      path("M529 173h30v58h-30M559 202h12v47h15M529 377h30v58h-30M559 406h12v-23h15"),
      path("M776 249h17v134h-17M793 316h14"),
    ].join("");

    // The #1 seed waits in the first semifinal.
    const one = top.teams[0];
    const bye = one ? '<path class="bk-ribbon" d="M345 200h156l-9 20h-138z"/>' + text(423, 214.5, "FIRST ROUND BYE", "bk-bye", "middle") : "";
    const slots = entry(317, 146, 212, one, top.scores?.[0], top.winner && top.winner === one) +
      entry(317, 226, 212, top.teams[1], top.scores?.[1], top.winner && top.winner === top.teams[1]) + bye +
      drawn(semis[1]) +
      entry(586, 222, 190, finals.teams[0], finals.scores?.[0], finals.winner && finals.winner === finals.teams[0]) +
      entry(586, 356, 190, finals.teams[1], finals.scores?.[1], finals.winner && finals.winner === finals.teams[1]);

    const champ = finals.winner;
    return '<div class="bk-scroll"><svg class="bk-art" viewBox="0 0 972 526" role="group" aria-label="Playoff bracket">' +
      '<defs><linearGradient id="bk-gold" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f4dc97"/><stop offset=".55" stop-color="#d4ae5c"/>' +
      '<stop offset="1" stop-color="#b08a3c"/></linearGradient></defs>' +
      '<image href="art/laurel.svg" x="348" y="20" width="48" height="44"/>' + text(410, 55, "MPFFL PLAYOFFS", "bk-title") +
      text(132, 97, "WILD CARD", "bk-head", "middle") + text(132, 116, "ROUND", "bk-round", "middle") +
      text(423, 97, "CONFERENCE", "bk-head", "middle") + text(423, 116, "CHAMPIONSHIP", "bk-round", "middle") +
      text(689, 104, "SUPER BOWL", "bk-head", "middle") +
      lines + first.map(drawn).join("") + slots +
      '<image href="art/trophy-gold.png" x="800" y="178" width="168" height="168"/>' +
      '<rect x="809" y="340" width="148" height="52" rx="6" fill="url(#bk-gold)"/>' +
      text(883, 362, champ ? "CHAMPION" : "MPFFL", "bk-plate", "middle") +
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
      item(d.seeds.length, "<strong>Teams</strong> make the playoffs") + item(1, "First round<br>bye") + item(3, "Wild card<br>matchups") +
      item(CUP, `<strong>Week ${d.lastWeek}</strong> Super Bowl`, "cup") + "</ul></section>";
  }

  /* ---------- the other two tabs ---------- */

  function standingsTable(d) {
    const rows = d.table.map((t, i) => `<tr class="${i < 7 ? "in" : ""}${t.id === h.signedIn() ? " mine" : ""}${i === 6 ? " cut" : ""}"><td><span class="bk-chip${i < 7 ? "" : " off"}">${i + 1}</span></td>` +
      `<td class="team">${name(t)}</td><td class="wide">${h.esc(t.division)}</td><td>${record(t)}</td><td>${i < 7 ? "—" : t.gb.toFixed(1)}</td>` +
      `<td class="wide">${t.pf.toLocaleString("en-US", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}</td><td class="status">${t.status}</td></tr>`);
    return '<section class="card bk-table"><h2>Playoff Standings</h2><div class="scroll"><table><thead><tr><th>Seed</th><th class="team">Team</th>' +
      '<th class="wide">Division</th><th>Record</th><th>GB</th><th class="wide">Points</th><th class="status">Status</th></tr></thead>' +
      `<tbody>${rows.join("")}</tbody></table></div><p class="note">The four division winners are the top four seeds, then three more by record. ` +
      `Ties go to ${d.tieRule}. GB is games behind the 7th seed.</p></section>`;
  }

  function oddsTable(d) {
    const percent = (p) => (p === 1 ? "100%" : p === 0 ? "0%" : p > 0.99 ? ">99%" : p < 0.01 ? "<1%" : `${Math.round(p * 100)}%`);
    const rows = d.odds().map((t) => `<tr${t.id === h.signedIn() ? ' class="mine"' : ""}><td class="team">${name(t)}</td><td>${record(t)}</td>` +
      `<td class="meter"><span><i style="width:${Math.round(t.playoffs * 100)}%"></i></span><b>${percent(t.playoffs)}</b></td>` +
      `<td class="wide">${percent(t.division)}</td><td class="wide">${percent(t.bye)}</td><td>${percent(t.title)}</td></tr>`);
    return '<section class="card bk-table"><h2>Probabilities</h2><div class="scroll"><table><thead><tr><th class="team">Team</th><th>Record</th>' +
      '<th class="meter">Make playoffs</th><th class="wide">Win division</th><th class="wide">Get the bye</th><th>Win it all</th></tr></thead>' +
      `<tbody>${rows.join("")}</tbody></table></div><p class="note">These are this site’s own estimates, not ESPN’s: the rest of the season is played ` +
      `${d.runs.toLocaleString("en-US")} times using each team’s scoring so far${d.espn ? ", with ESPN’s chances for this week’s games" : ""}.</p></section>`;
  }

  /* ---------- the Games tab: the first round, one card a game ---------- */

  const points = (n) => (n === null ? "—" : n.toFixed(1));
  const side = (t) => `<a class="wc-team${t.id === h.signedIn() ? " mine" : ""}" href="#teams/${h.esc(t.id)}">` +
    `<img src="${helmet(t.id)}" alt=""><span class="wc-seed">${t.seed}</span><b>${h.esc(t.name)}</b><small>${record(t)}</small></a>`;

  function matchup(game, i) {
    const [a, b] = game.sides;
    const scores = game.final || game.live;
    const middle = scores
      ? `<p class="wc-score"><b>${scores[0].toFixed(2)}</b><i>–</i><b>${scores[1].toFixed(2)}</b></p><small>${game.final ? "Final" : "Live"}</small>`
      : '<p class="wc-vs">VS</p>';
    const proj = !game.final && game.proj ? `<small>ESPN projects ${game.proj[0].toFixed(1)} – ${game.proj[1].toFixed(1)}</small>` : "";
    const rows = [["Points per game", "ppg"], ["Last 3 games", "recent"], ["Season high", "high"]].map(([label, key]) =>
      `<li><b class="${a[key] > b[key] ? "best" : ""}">${points(a[key])}</b><span>${label}</span><b class="${b[key] > a[key] ? "best" : ""}">${points(b[key])}</b></li>`);
    const met = game.meetings.map((g) => {
      const winner = g.pf === g.pa ? null : g.pf > g.pa ? a : b;
      const score = `${Math.max(g.pf, g.pa).toFixed(2)} – ${Math.min(g.pf, g.pa).toFixed(2)}`;
      const verb = g.guess ? "leads" : "won";
      return `Week ${g.week}: ${winner ? `${h.esc(winner.name)} ${verb}` : "Tied"} ${score}${g.guess ? " (not final)" : ""}`;
    });
    return `<section class="wc-game"><h2>Game ${i + 1}<span>No. ${a.seed} vs No. ${b.seed}</span></h2>` +
      `<div class="wc-faceoff">${side(a)}<div class="wc-middle">${middle}${proj}</div>${side(b)}</div>` +
      `<ul class="wc-stats">${rows.join("")}</ul>` +
      `<p class="wc-met">${met.length ? met.join("<br>") : "They have not played each other this season."}</p></section>`;
  }

  function games(d) {
    const note = d.projected
      ? `<p class="wc-note"><b>Projected.</b> Week ${d.lastRegular} isn’t over yet, so these matchups use this week’s scores and ESPN’s projections for the players still to play.</p>`
      : "";
    const t = d.bye;
    return `<div class="wc nohelm">${note}${d.games.map(matchup).join("")}` +
      `<section class="wc-game wc-bye"><h2>First Round Bye<span>No. 1 seed</span></h2>${side(t)}` +
      "<p class=\"wc-met\">Waits for the semifinals and plays the lowest seed left.</p></section></div>";
  }

  function render() {
    const d = h.data(chosen);
    const options = d.weeks.map((w) => `<option value="${w}"${w === d.week ? " selected" : ""}>${w > d.lastWeek ? "Final" : `Week ${w}`}</option>`).join("");
    const tabs = TABS.map(([id, label]) => `<button type="button" data-bk="${id}" aria-pressed="${tab === id}">${label}</button>`).join("");
    const weekend = tab === "games" ? h.wild() : null;
    const main = weekend ? games(weekend) : tab === "standings" ? standingsTable(d) : tab === "odds" ? oddsTable(d)
      : `<section class="bk-board">${bracket(d)}</section>` +
        '<p class="bk-note">Gold means that team has clinched a playoff spot. Seeds 1–4 are the four division winners and 5–7 are the wild cards. Teams are reseeded each round, so #1 plays the lowest seed left.</p>' +
        glance(d);
    return '<div class="bk-page"><header class="bk-head"><a class="bk-back" href="#home">← Standings</a>' +
      `<p class="bk-brand"><img src="art/laurel.svg" alt="">MPFFL</p><h1 class="nohelm">${weekend ? "Wild Card Weekend" : "Playoff Picture"}</h1>` +
      `<p class="bk-season">${d.season} Season${weekend ? ` · Week ${weekend.week}` : ""}</p>` +
      (weekend ? "" : `<select class="yearpick" id="bk-week" aria-label="As of week">${options}</select>`) + "</header>" +
      `<div class="bk-cols${weekend ? " one" : ""}"><div class="bk-main"><nav class="bk-tabs" aria-label="Playoff views">${tabs}</nav>${main}</div>${weekend ? "" : aside(d)}</div></div>`;
  }

  function attach(helpers) {
    h = helpers;
    const page = document.getElementById("page");
    page.addEventListener("click", (event) => {
      const button = event.target.closest("button[data-bk]");
      if (!button) return;
      tab = button.dataset.bk;
      h.redraw();
      page.querySelector(`button[data-bk="${tab}"]`)?.focus({ preventScroll: true });
    });
    page.addEventListener("change", (event) => {
      if (event.target.id !== "bk-week") return;
      chosen = Number(event.target.value);
      h.redraw();
      document.getElementById("bk-week")?.focus({ preventScroll: true });
    });
    // Leaving the page goes back to the latest week and the bracket.
    window.addEventListener("hashchange", () => {
      if (!location.hash.startsWith("#bracket")) { chosen = 0; tab = "bracket"; }
    }, true);
  }

  window.BRACKET = { attach, render };
})();
